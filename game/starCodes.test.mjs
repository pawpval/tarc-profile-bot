import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStarCodeRegistry, createStarCodeStore, getStarCodeCommand, parseStarCodeDuration, registerStarCodeRoutes, starCodeAuthorized, starCodeConfig, validateStarCode, STAR_CODE_MANAGER_ROLE_ID } from "../starCodes.js";

const guildId="123456789012345678", actor={id:"223456789012345678",guildId,hasManagerRole:true,robloxId:123};
const catalog={gamepass:{jetpack:{maxHours:168,permanent:true}},item:{blaster:{maxHours:24,permanent:false}}};
const base={code:"Video_123",creator:"CreatorName",creatorRobloxId:456,uses:3,cash:1000,xp:2};
const config={enabled:true,guildId,catalog,secret:"a".repeat(32),dir:"/tmp"};
function setup() {
  let records=[],at=1800000000000,counter=0;
  const store={async load(){return structuredClone(records)},async save(next){records=structuredClone(next)}};
  const registry=createStarCodeRegistry({config,store,now:()=>at,uuid:()=>String(++counter)});
  return {registry,store,advance:ms=>at+=ms};
}

test("strict code caps and multiple rewards",()=>{
  const d=validateStarCode({...base,gamepass:"Jetpack",gamepassDuration:"1 week",item:"blaster",itemDuration:"24 hours"},catalog);
  assert.equal(d.code,"VIDEO_123"); assert.equal(d.rewards.length,4); assert.equal(d.uses,3);
  for(const overrides of [{uses:0},{uses:11},{uses:"unlimited"},{cash:2501},{xp:3},{xp:0.5},{claimDays:31},{code:"hi!"},{gamepass:"admin",gamepassDuration:"1 day"},{gamepass:"jetpack"},{gamepass:"jetpack",gamepassDuration:"1 year"},{item:"blaster",itemDuration:"permanent"},{gamepass:"jetpack",gamepassDuration:"permanent",uses:4}]) assert.throws(()=>validateStarCode({...base,...overrides},catalog));
  assert.throws(()=>validateStarCode({...base,cash:null,xp:null},catalog));
  assert.equal(validateStarCode({...base,gamepass:"jetpack",gamepassDuration:"permanent"},catalog).permanentGrants,3);
});
test("duration parsing is bounded",()=>{
  assert.equal(parseStarCodeDuration("1 year"),365*86400);
  assert.equal(parseStarCodeDuration("2 months"),60*86400);
  assert.equal(parseStarCodeDuration("permanent"),null);
  for(const d of ["0 days","1.5 days","2 years","-1 day","unlimited","1 hour + 1 day"]) assert.throws(()=>parseStarCodeDuration(d));
});
test("fail closed unless configured",()=>{
  assert.equal(starCodeConfig({}).enabled,false);
  const env={TARC_MAIN_GUILD_ID:guildId,TARC_DATA_DIR:"/data",STAR_CODE_SECRET:"a".repeat(32),STAR_CODE_ENABLED:"true"};
  assert.equal(starCodeConfig(env).enabled,true);
  assert.equal(starCodeConfig({...env,TARC_DATA_DIR:"./data"}).enabled,false);
  assert.equal(starCodeConfig({...env,STAR_CODE_REWARDS_JSON:'{"item":{"x":{"maxHours":0,"permanent":true}}}'}).enabled,false);
  assert.equal(starCodeConfig({...env,STAR_CODE_SECRET:"abc"}).enabled,false);
});
test("command only authorizes exact manager role in main guild",()=>{
  const member={roles:[STAR_CODE_MANAGER_ROLE_ID]};
  assert.equal(starCodeAuthorized({guildId,member},config),true);
  assert.equal(starCodeAuthorized({guildId:"323456789012345678",member},config),false);
  assert.equal(starCodeAuthorized({guildId,member:{roles:["admin"]}},config),false);
  assert.equal(getStarCodeCommand().name,"starcode");
  assert.deepEqual(getStarCodeCommand().options.map(o=>o.name),["create","status"]);
});
test("serialized registry enforces guild-wide cooldown and quota including other managers",async()=>{
  const {registry,advance}=setup(), second={...actor,id:"323456789012345678"};
  await assert.rejects(registry.create(base,{...actor,hasManagerRole:false}));
  await assert.rejects(registry.create(base,{...actor,robloxId:0}));
  await assert.rejects(registry.create({...base,creatorRobloxId:0},actor));
  const results=await Promise.allSettled([registry.create(base,actor),registry.create({...base,code:"another"},second)]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  advance(3600000);
  await assert.rejects(registry.create({...base,code:"video_123"},actor),/already/);
  await registry.create({...base,code:"another"},second);
  advance(3600000);
  await registry.create({...base,code:"third"},actor);
  advance(3600000);
  await assert.rejects(registry.create({...base,code:"fourth"},second),/three-code/);
  advance(7*86400000);
  await registry.create({...base,code:"fourth"},second);
});
test("permanent budget counts every entitlement across codes",async()=>{
  const {registry,advance}=setup();
  await registry.create({...base,gamepass:"jetpack",gamepassDuration:"permanent"},actor);
  advance(3600000);
  await assert.rejects(registry.create({...base,code:"newcode",uses:1,gamepass:"jetpack",gamepassDuration:"permanent"},actor),/weekly permanent/);
});
test("pending registration is retryable and acknowledged idempotently",async()=>{
  const {registry,advance}=setup();
  const r=await registry.create(base,actor);
  const [d]=await registry.poll();
  assert.equal(d.issuerRobloxId,123); assert.equal(d.creatorRobloxId,456);
  assert.equal(d.id,r.id); assert.equal((await registry.poll())[0].id,r.id);
  assert.equal((await registry.complete(r.id,"registered")).status,"registered");
  assert.equal((await registry.complete(r.id,"registered")).status,"registered");
  await assert.rejects(registry.complete(r.id,"duplicate_code"),/conflicts/);
  assert.deepEqual(await registry.poll(),[]);
  advance(3600000);
  const pending=await registry.create({...base,code:"expire",claimDays:1},actor);
  advance(86400000);
  assert.deepEqual(await registry.poll(),[]);
  assert.equal((await registry.status(pending.code)).status,"pending");
});
test("durable registry survives process recreation",async()=>{
  const dir=await mkdtemp(join(tmpdir(),"tarc-starcode-test-"));
  try {
    const store=createStarCodeStore(dir);
    const first=createStarCodeRegistry({config,store});
    await first.create(base,actor);
    const next=createStarCodeRegistry({config,store:createStarCodeStore(dir)});
    assert.equal((await next.status(base.code)).code,"VIDEO_123");
    await assert.rejects(next.create({...base,code:"other"},actor),/one hour/);
  } finally { await rm(dir,{recursive:true,force:true}); }
});
test("API requires distinct secret and rejects disabled configuration",async()=>{
  const {registry}=setup(),routes={};
  registerStarCodeRoutes({post:(path,fn)=>routes[path]=fn},{config,registry});
  const call=async(path,secret,body={})=>{
    const result={status:200};
    const res={set(){return this},status(n){result.status=n;return this},json(data){result.data=data;return this}};
    await routes[path]({get:()=>secret,body},res); return result;
  };
  await registry.create(base,actor);
  assert.equal((await call("/roblox-starcodes/poll","wrong")).status,401);
  assert.equal((await call("/roblox-starcodes/poll",config.secret)).data.definitions.length,1);
  assert.equal((await call("/roblox-starcodes/complete",config.secret,{id:"bad",outcome:"registered"})).status,400);
  registerStarCodeRoutes({post:(path,fn)=>routes[path]=fn},{config:{...config,enabled:false},registry});
  assert.equal((await call("/roblox-starcodes/poll",config.secret)).status,401);
});
