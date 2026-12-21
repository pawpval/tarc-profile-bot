import {test} from "node:test";
import assert from "node:assert/strict";
import {ChannelType} from "discord.js";
import {canUseChannel,inferChannelPurpose,closingTime,pickEvidence,buildServerKnowledge} from "../serverKnowledge.js";
const guild={id:"123456789012345678",roles:{everyone:{id:"everyone"}}};
const member={id:"member"},bot={id:"bot"};
function channel({id="123456789012345679",name="new-channel",publicView=true,userView=true,botView=true,type=ChannelType.GuildText,topic="",messages=[]}={}) {
  return {id,guildId:guild.id,name,topic,type,permissionsFor:subject=>({has:()=>subject.id==="everyone"?publicView:subject.id==="member"?userView:botView}),
    messages:{fetch:async()=>new Map(messages.map(m=>[m.id,m]))}};
}
test("public access is never expanded to staff channels; private mode needs caller and bot permission",()=>{
  const ctx={guild,member,bot};
  const privateChannel=channel({publicView:false});
  assert.equal(canUseChannel(privateChannel,ctx),false);
  assert.equal(canUseChannel(privateChannel,{...ctx,privateMode:true}),true);
  assert.equal(canUseChannel(channel({userView:false}),{...ctx,privateMode:true}),false);
  assert.equal(canUseChannel(channel({botView:false}),{...ctx,privateMode:true}),false);
  assert.equal(canUseChannel(channel({name:"mod-logs"}),{...ctx,privateMode:true}),false);
  assert.equal(canUseChannel(channel({type:ChannelType.PrivateThread}),ctx),false);
  assert.equal(canUseChannel(channel(),ctx,privateChannel),false);
});
test("channel purpose can be inferred from real text even if the name was never configured",()=>{
  assert.match(inferChannelPurpose({name:"unknown"},[{text:"Coruscant Guard academy applications and recruitment open."}]).purpose,/recruitment/);
  assert.match(inferChannelPurpose({name:"game-media"},[]).purpose,/screenshots/);
  assert.match(inferChannelPurpose({name:"memes"},[]).purpose,/humour/);
});
test("explicit relative and Discord timestamp deadlines are calculated without guessing",()=>{
  const date=Date.UTC(2026,11,21);
  assert.equal(closingTime("Academy expires in 48 hours",date),date+48*3600000);
  assert.equal(closingTime("Applications close <t:1798000000:F>",date),1798000000000);
  assert.equal(closingTime("We hosted 48 hours of events",date),null);
  assert.equal(closingTime("Academy is open",date),null);
  const old=Date.now()-3*86400000;
  const evidence=pickEvidence([{id:"1",channelId:"2",channelName:"recruitment",createdAt:old,text:"Academy applications expire in 2 days",author:"Member",link:"https://discord.com/channels/1/2/1"}],["academy"],false,true);
  assert.match(evidence.join("\n"),/passed/);
});
test("discovery reads unfamiliar public and permitted private feeds without exposing private feeds to public queries",async()=>{
  const now=Date.now();
  const publicChannel=channel({name:"recruitment",messages:[{id:"m1",createdTimestamp:now,content:"Academy applications expire in 48 hours",author:{username:"recruiter"}}]});
  const privateChannel=channel({id:"123456789012345680",name:"staff-planning",publicView:false,messages:[{id:"m2",createdTimestamp:now,content:"Internal planning note",author:{username:"staff"}}]});
  const inaccessible=channel({id:"123456789012345681",name:"other-staff",publicView:false,userView:false,messages:[{id:"m3",createdTimestamp:now,content:"Never expose this"}]});
  guild.channels={fetch:async()=>new Map([publicChannel,privateChannel,inaccessible].map(c=>[c.id,c])),fetchActiveThreads:async()=>({threads:new Map()})};
  const common={guild,member,bot};
  const pub=await buildServerKnowledge("summarize recent activity",{}, {},{access:{...common,privateMode:false}});
  assert.match(pub,/Academy applications/);
  assert.doesNotMatch(pub,/staff-planning|Internal planning note|other-staff/);
  const priv=await buildServerKnowledge("summarize recent activity",{}, {},{access:{...common,privateMode:true}});
  assert.match(priv,/Internal planning note/);
  assert.doesNotMatch(priv,/Never expose this|other-staff/);
});
