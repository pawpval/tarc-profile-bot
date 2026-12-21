import {test} from "node:test";
import assert from "node:assert/strict";
import {resolveRoleRegistry,roleKey,hasModerationAccess,targetDenial,getModerationCommands,createModeration} from "../moderation.js";
const guildId="123456789012345678",owner="123456789012345679",moderator="123456789012345680",target="123456789012345681",higher="123456789012345682",botId="123456789012345683",hicom="123456789012345684",keyHolder="123456789012345685";
const r=(id,name,position)=>({id,name,position,managed:false});
const roles=[r(guildId,"@everyone",0),r("223456789012345678","Moderator",10),r("223456789012345679","¦ Management",20),r("223456789012345680",":/ LED Permission",25),r("223456789012345681","HICOM Permission",9),r("223456789012345682",":/ 🔑 Ownership Key",30),r("223456789012345683","¦ Supreme Commander",35),r("223456789012345684","MD ¦ Moderation",11),r("223456789012345685","Trial Moderator",8),r("223456789012345686","Officer Permission",7)];
const map=new Map(roles.map(r=>[r.id,r]));
const config={guildId,ownerId:owner,dataDir:"unused"};
function person(id,roleIds,position){
  return {id,user:{bot:false},roles:{cache:new Map(roleIds.map(i=>[i,map.get(i)])),highest:{position}},permissions:{has:()=>false}};
}
test("normalizes actual role labels, excludes Officer/HICOM/Ownership Key, and pins real IDs",()=>{
  assert.equal(roleKey(":/ 🔑 Ownership Key"),"ownership key");
  const registry=resolveRoleRegistry(map);
  assert.deepEqual(registry.active.map(x=>x.key).sort(),["led permission","management","md moderation","moderator","supreme commander","trial moderator"]);
  const g={id:guildId,ownerId:owner};
  assert.equal(hasModerationAccess(person(moderator,[roles[1].id],10),g,registry,config),true);
  assert.equal(hasModerationAccess(person(hicom,[roles[4].id],9),g,registry,config),false);
  assert.equal(hasModerationAccess(person(keyHolder,[roles[5].id],30),g,registry,config),false);
  const changed=new Map(map);
  changed.delete(roles[1].id);const fake=r("323456789012345678","Moderator",50);changed.set(fake.id,fake);
  assert.equal(resolveRoleRegistry(changed,registry.bindings).active.some(x=>x.id===fake.id),false);
  assert.equal(resolveRoleRegistry(changed,registry.bindings,true).active.some(x=>x.id===fake.id),true);
  const duplicate=new Map(map);duplicate.set(fake.id,fake);
  assert.equal(resolveRoleRegistry(duplicate).active.some(x=>x.key==="moderator"),false);
});
test("target hierarchy protects owners, self, same/higher ranks and the bot",()=>{
  const actor=person(moderator,[],10),b=person(botId,[],40),g={id:guildId,ownerId:owner};
  const check=t=>targetDenial({actor,target:t,bot:b,guild:g,config});
  assert.equal(check(person(target,[],1)),null);
  assert.match(check(person(higher,[],10)),/equal or higher/);
  assert.match(check(person(owner,[],0)),/Ownership/);
  assert.match(check(actor),/yourself/);
  assert.match(check(b),/TARC bot/);
  assert.match(targetDenial({actor:person(owner,[],50),target:person(higher,[],45),bot:b,guild:g,config}),/bot's highest role/);
});
test("moderation command definitions are main-guild only by registration and disabled for non-admins by default",()=>{
  const cmds=getModerationCommands();
  assert.deepEqual(cmds.map(c=>c.name),["ban","kick","mute","mod"]);
  assert.ok(cmds.every(c=>c.default_member_permissions==="0"));
  assert.ok(cmds[3].options.length>=15);
});
function fixture(){
  let time=Date.now(),saved={version:1,bindings:null,nextCase:1,cases:[],locks:{}},writes=0;
  const actions=[],messages=[];
  const people=new Map([
    [owner,person(owner,[],50)],[moderator,person(moderator,[roles[1].id],10)],
    [hicom,person(hicom,[roles[4].id],9)],[keyHolder,person(keyHolder,[roles[5].id],30)],
    [target,person(target,[],1)],[higher,person(higher,[roles[2].id],20)],[botId,person(botId,[],40)]
  ]);
  for(const p of people.values()){
    p.ban=async options=>actions.push(["ban",p.id,options]);
    p.kick=async reason=>actions.push(["kick",p.id,reason]);
    p.timeout=async(duration,reason)=>actions.push(["mute",p.id,duration,reason]);
    p.send=async payload=>actions.push(["dm",p.id,payload]);
  }
  const guild={id:guildId,ownerId:owner,roles:{fetch:async()=>map},members:{fetch:async({user})=>{const p=people.get(user);if(!p)throw Error("unknown");return p;},fetchMe:async()=>people.get(botId)}};
  const store={load:async()=>structuredClone(saved),save:async data=>{saved=structuredClone(data);writes++;}};
  const service=createModeration({client:{guilds:{fetch:async()=>guild}},config,store,now:()=>time,logger:{log(){},warn(){}}});
  function i(actor,commandName="ban",memberId=target,otherGuild=guildId,sub="warn"){
    return {isChatInputCommand:()=>true,commandName,guildId:otherGuild,user:{id:actor},options:{getUser:()=>({id:memberId}),getString:()=> "test reason",getInteger:()=>15,getSubcommand:()=>sub,getBoolean:()=>false},reply:async p=>messages.push(p),deferReply:async p=>messages.push(p),editReply:async p=>messages.push(p)};
  }
  return {service,i,actions,messages,snapshot:()=>saved,writes:()=>writes};
}
test("runtime denies unapproved roles, other guilds and hierarchy violations before any mutation",async()=>{
  const f=fixture();
  for(const interaction of [f.i(hicom),f.i(keyHolder),f.i(moderator,"ban",higher),f.i(moderator,"kick",owner),f.i(moderator,"ban",target,"999999999999999999")])await f.service.handle(interaction);
  assert.equal(f.actions.length,0);
  assert.equal(f.snapshot().cases.length,0);
});
test("authorized ban and timeout are audited, no historical messages are removed",async()=>{
  const f=fixture();
  await f.service.handle(f.i(moderator));
  await f.service.handle(f.i(moderator,"mute"));
  assert.equal(f.actions[0][0],"ban");
  assert.equal(f.actions[0][2].deleteMessageSeconds,0);
  assert.equal(f.actions[1][2],15*60000);
  assert.equal(f.snapshot().cases.length,2);
  assert.ok(f.snapshot().cases.every(c=>c.status==="completed"));
  assert.match(f.snapshot().cases[0].reason,/test reason/);
  assert.ok(f.messages.some(x=>x.ephemeral===true));
});
test("warning is recorded and the member receives a single private notice",async()=>{
  const f=fixture();
  await f.service.handle(f.i(moderator,"mod",target,guildId,"warn"));
  assert.equal(f.snapshot().cases[0].action,"warn");
  assert.equal(f.actions.filter(a=>a[0]==="dm").length,1);
});
