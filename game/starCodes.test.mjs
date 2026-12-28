import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createStarCodeRegistry, createStarCodeStore, getStarCodeCommand, handleStarCodeInteraction, starCodeRewardChoices, parseStarCodeDuration, registerStarCodeRoutes, starCodeAuthorized, starCodeConfig, validateStarCode, STAR_CODE_MANAGER_ROLE_ID } from "../starCodes.js";

const guildId="123456789012345678", actor={id:"223456789012345678",guildId,hasManagerRole:true,robloxId:123};
const catalog={gamepass:{jetpack:{label:"Jetpack",maxHours:168,permanent:true}},item:{blaster:{label:"Blaster",maxHours:24,permanent:false}}};
const base={code:"Video_123",uses:3,type:"cash",amount:1000};
const pass={...base,type:"gamepass",amount:null,reward:"jetpack",duration:"unlimited"};
const config={enabled:true,guildId,catalog,secret:"a".repeat(32),dir:"/tmp"};
function setup() {
  let records=[],at=1800000000000,counter=0;
  const store={async load(){return structuredClone(records)},async save(next){records=structuredClone(next)}};
  const registry=createStarCodeRegistry({config,store,now:()=>at,uuid:()=>String(++counter)});
  return {registry,store,advance:ms=>at+=ms};
}

test("single reward, strict limits and optional code expiry",()=>{
  const d=validateStarCode(base,catalog);
  assert.equal(d.code,"VIDEO_123"); assert.deepEqual(d.rewards,[{kind:"cash",amount:1000}]); assert.equal(d.uses,3);
  assert.equal(d.expirySeconds,null);
  assert.equal(validateStarCode({...base,codeDuration:"1 week"},catalog).expirySeconds,604800);
  assert.deepEqual(validateStarCode({...base,type:"xp",amount:2},catalog).rewards,[{kind:"xp",amount:2}]);
  assert.deepEqual(validateStarCode({...pass,duration:"limited",length:"1 week"},catalog).rewards,[{kind:"gamepass",alias:"jetpack",durationSeconds:604800}]);
  assert.equal(validateStarCode(pass,catalog).permanentGrants,3);
  for(const overrides of [{uses:0},{uses:11},{uses:"unlimited"},{amount:2501},{type:"xp",amount:3},{type:"xp",amount:0.5},{codeDuration:"31 days"},{codeDuration:"permanent"},{code:"hi!"},{type:"admin"},{amount:null},{duration:"limited"},{length:"1 hour"},{reward:"blaster"}]) assert.throws(()=>validateStarCode({...base,...overrides},catalog));
  for(const overrides of [{reward:"admin"},{reward:null},{duration:null},{duration:"limited"},{duration:"limited",length:"1 year"},{duration:"limited",length:"permanent"},{length:"1 day"},{uses:4},{type:"item",reward:"blaster"},{amount:1}]) assert.throws(()=>validateStarCode({...pass,...overrides},catalog));
});
test("reward autocomplete only lists eligible matches for selected type",()=>{
  assert.deepEqual(starCodeRewardChoices(catalog,"gamepass","jet"),[{name:"Jetpack",value:"jetpack"}]);
  assert.deepEqual(starCodeRewardChoices(catalog,"item","jet"),[]);
  assert.deepEqual(starCodeRewardChoices(catalog,"cash"),[]);
  assert.equal(starCodeRewardChoices({item:Object.fromEntries(Array.from({length:40},(_,i)=>["item"+i,{label:"Item "+i}]))},"item").length,25);
});
test("autocomplete checks exact guild, role and enabled configuration",async()=>{
  let responses=[];
  const interaction={commandName:"starcode",isAutocomplete:()=>true,guildId,member:{roles:[STAR_CODE_MANAGER_ROLE_ID]},options:{getFocused:full=>full?{name:"reward",value:"jet"}:"jet",getString:()=> "gamepass"},respond:async options=>responses.push(options)};
  await handleStarCodeInteraction(interaction,{config});
  await handleStarCodeInteraction({...interaction,guildId:"323456789012345678"},{config});
  await handleStarCodeInteraction(interaction,{config:{...config,enabled:false}});
  assert.deepEqual(responses,[[{name:"Jetpack",value:"jetpack"}],[],[]]);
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
  const command=getStarCodeCommand();
  assert.deepEqual(command.options.map(o=>o.name),["create","status"]);
  assert.deepEqual(command.options[0].options.filter(o=>o.required).map(o=>o.name),["codename","uses","type"]);
  assert.equal(command.options[0].options.find(o=>o.name==="reward").autocomplete,true);
});
test("serialized registry enforces guild-wide cooldown and quota including other managers",async()=>{
  const {registry,advance}=setup(), second={...actor,id:"323456789012345678"};
  await assert.rejects(registry.create(base,{...actor,hasManagerRole:false}));
  await assert.rejects(registry.create(base,{...actor,robloxId:0}));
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
  await registry.create(pass,actor);
  advance(3600000);
  await assert.rejects(registry.create({...pass,code:"newcode",uses:1},actor),/weekly permanent/);
});
test("pending registration is retryable and acknowledged idempotently",async()=>{
  const {registry,advance}=setup();
  const r=await registry.create(base,actor);
  const [d]=await registry.poll();
  assert.equal(d.issuerRobloxId,123); assert.equal(d.redeemUntil,null);
  assert.equal(d.id,r.id); assert.equal((await registry.poll())[0].id,r.id);
  assert.equal((await registry.complete(r.id,"registered")).status,"registered");
  assert.equal((await registry.complete(r.id,"registered")).status,"registered");
  await assert.rejects(registry.complete(r.id,"duplicate_code"),/conflicts/);
  assert.deepEqual(await registry.poll(),[]);
  advance(3600000);
  const pending=await registry.create({...base,code:"expire",codeDuration:"1 day"},actor);
  advance(86400000);
  assert.deepEqual(await registry.poll(),[]);
  assert.equal((await registry.status(pending.code)).status,"pending");
  await registry.create({...base,code:"noexpiry"},actor);
  advance(365*86400000);
  assert.equal((await registry.poll())[0].code,"NOEXPIRY");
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
