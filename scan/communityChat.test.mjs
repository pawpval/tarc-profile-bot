import { test } from "node:test";
import assert from "node:assert/strict";
import { ChannelType } from "discord.js";
import { createCommunityChat, generateCommunityReply, generateUpdateStarter, validateGeneratedStarter, COMMUNITY_PROMPTS, communityChatConfig, DEFAULT_PUBLIC_CHAT_ID, PROMPT_INTERVAL, REPLY_WINDOW, IDLE_WINDOW } from "../communityChat.js";

const GUILD = "123456789012345678";
const CHANNEL = DEFAULT_PUBLIC_CHAT_ID;
const log = { log(){}, warn(){} };

function fixture({ saved = null, activeChat = false, guild = GUILD, enabled = true, wrongChannel = false, reply, manualPrompt = null, previousPost = null } = {}) {
  let time = 100000000;
  let current = saved;
  let recent = activeChat;
  let promptId = "prompt-1";
  let generated = [];
  const sent = [], replies = [];
  const config = {enabled, guildId: GUILD, channelId: CHANNEL, dataDir:"unused"};
  const channel = {
    id: CHANNEL, guildId:guild, type:wrongChannel ? ChannelType.GuildVoice : ChannelType.GuildText,
    messages:{fetch:async()=>new Map([...(recent ? [["recent",{createdTimestamp:time-IDLE_WINDOW+1}]] : []),...(previousPost ? [["previous",previousPost]] : [])])},
    send:async payload=>{sent.push(payload);return {id:promptId,createdTimestamp:time};}
  };
  const store = {load:async()=>current,save:async state=>{current=structuredClone(state);}};
  const client = {user:{id:"bot-id"},channels:{fetch:async()=>channel}};
  const make = () => createCommunityChat({client,config,store,manualPrompt,now:()=>time,random:()=>0,logger:log,
    generatePrompt:async()=>"",generateReply:async input=>{generated.push(input);return reply ? reply(input) : "That's a good shout!";}});
  const bot = make();
  function message(id, text="I'd like more events", extra={}) {
    return {author:{id,bot:false},guildId:GUILD,channelId:CHANNEL,createdTimestamp:time,
      content:text,reply:async p=>{replies.push({id,...p});},...extra};
  }
  return {bot,sent,replies,generated,message,make,advance:ms=>{time+=ms;},quiet:()=>{recent=false;},snapshot:()=>current};
}

test("uses the historical public channel only, with explicit env override and opt-out",()=>{
  assert.equal(communityChatConfig({GUILD_ID:GUILD}).channelId,DEFAULT_PUBLIC_CHAT_ID);
  assert.equal(communityChatConfig({TARC_MAIN_GUILD_ID:GUILD,TARC_COMMUNITY_CHAT_CHANNEL_ID:"999999999999999999"}).channelId,"999999999999999999");
  assert.equal(communityChatConfig({GUILD_ID:GUILD,TARC_COMMUNITY_CHAT_ENABLED:"false"}).enabled,false);
});

test("posts after eight hours, no immediate post or backlog, avoids repeating recent prompts",async()=>{
  const f=fixture();
  assert.equal(await f.bot.tick(),false);
  f.advance(PROMPT_INTERVAL-1);
  assert.equal(await f.bot.tick(),false);
  f.advance(1);
  assert.equal(await f.bot.tick(),true);
  assert.equal(f.sent.length,1);
  const first=f.sent[0].content;
  const restarted=f.make();
  assert.equal(await restarted.tick(),false);
  f.advance(PROMPT_INTERVAL*4);
  assert.equal(await restarted.tick(),true);
  assert.equal(f.sent.length,2);
  assert.notEqual(f.sent[1].content,first);
  assert.deepEqual(f.sent[1].allowedMentions,{parse:[],repliedUser:false});
  assert.equal(await restarted.tick(),false);
  assert.deepEqual(Object.keys(f.snapshot()).sort(),["nextAt","recent","recentGenerated","version"]);
});

test("skips busy chat, wrong guild, wrong channel type, and disabled worker",async()=>{
  const busy=fixture({activeChat:true});
  await busy.bot.tick();busy.advance(PROMPT_INTERVAL);
  assert.equal(await busy.bot.tick(),false);
  busy.quiet();busy.advance(PROMPT_INTERVAL);
  assert.equal(await busy.bot.tick(),true);
  for(const f of [fixture({guild:"999999999999999999"}),fixture({wrongChannel:true}),fixture({enabled:false})]) {
    await f.bot.tick();f.advance(PROMPT_INTERVAL);
    assert.equal(await f.bot.tick(),false);
    assert.equal(f.sent.length,0);
  }
});

test("only up to three different human members receive a reply, even concurrently",async()=>{
  const f=fixture();
  await f.bot.tick();f.advance(PROMPT_INTERVAL);await f.bot.tick();
  await Promise.all([
    f.bot.handleMessage(f.message("a")),
    f.bot.handleMessage(f.message("a","Second message")),
    f.bot.handleMessage(f.message("b","Sure",{reference:{messageId:"prompt-1"}})),
    f.bot.handleMessage(f.message("c")),
    f.bot.handleMessage(f.message("d")),
    f.bot.handleMessage(f.message("bot","hi",{author:{id:"bot",bot:true}}))
  ]);
  assert.deepEqual(f.replies.map(x=>x.id),["a","b","c"]);
  assert.equal(f.generated.length,3);
  assert.ok(f.replies.every(x=>x.allowedMentions.repliedUser===false && x.allowedMentions.parse.length===0));
});

test("ignores unrelated replies, private channels, bot/webhook messages and expired windows",async()=>{
  const f=fixture({reply:({text})=>text==="unrelated"?"":"Nice!"});
  await f.bot.tick();f.advance(PROMPT_INTERVAL);await f.bot.tick();
  for (const m of [f.message("1","hey",{guildId:null}),f.message("2","hey",{channelId:"other"}),
    f.message("3","hey",{webhookId:"webhook"}),f.message("4","hey",{reference:{messageId:"other"}})]) {
    assert.equal(await f.bot.handleMessage(m),false);
  }
  await f.bot.handleMessage(f.message("u","unrelated"));
  await f.bot.handleMessage(f.message("r","I like it"));
  assert.equal(f.replies.length,1);
  f.advance(REPLY_WINDOW+1);
  assert.equal(await f.bot.handleMessage(f.message("late")),false);
  assert.equal(f.generated.length,2);
});

test("at most six model attempts per prompt when messages are irrelevant",async()=>{
  const f=fixture({reply:()=>""});
  await f.bot.tick();f.advance(PROMPT_INTERVAL);await f.bot.tick();
  for(let i=0;i<20;i++)await f.bot.handleMessage(f.message(String(i)));
  assert.equal(f.generated.length,6);assert.equal(f.replies.length,0);
});

test("Gemini receives only conversation text and returns validated short replies",async()=>{
  const input={prompt:"Favourite event?",text:"Raids",direct:true};
  let calls=0;
  const mock=async(url,options)=>{
    calls++;
    assert.match(url,/generativelanguage\.googleapis\.com/);
    const payload=JSON.parse(options.body);
    assert.deepEqual(JSON.parse(payload.contents[0].parts[0].text),{conversationStarter:input.prompt,memberMessage:input.text,explicitReply:true});
    return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'{"reply":"Raids are a solid choice!"}'}]}}]})};
  };
  assert.equal(await generateCommunityReply(input,{apiKey:"test",fetchFn:mock}),"Raids are a solid choice!");
  assert.equal(await generateCommunityReply(input,{apiKey:"",fetchFn:mock}),"");
  assert.equal(calls,1);
  const bad=async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{text:'{"reply":"@everyone https://example.com"}'}]}}]})});
  assert.equal(await generateCommunityReply(input,{apiKey:"test",fetchFn:bad}),"");
});

test("large starter variety and exactly one short acknowledgement without follow-up",async()=>{
  assert.ok(COMMUNITY_PROMPTS.length>=100);
  assert.equal(PROMPT_INTERVAL,8*60*60*1000);
  const f=fixture({reply:()=> "Nice idea! What else would you add?"});
  await f.bot.tick();f.advance(PROMPT_INTERVAL);await f.bot.tick();
  for(const s of ["hi","yo","<@123456789012345678> want to join?","@friend hey"]) await f.bot.handleMessage(f.message(s,s));
  assert.equal(f.generated.length,0);
  await f.bot.handleMessage(f.message("one","More civilian jobs"));
  assert.equal(f.replies.length,0);
});
test("announcement starters never include sensitive topics or links",async()=>{
  assert.equal(validateGeneratedStarter("What do you think of the recent termination?"),"");
  assert.equal(validateGeneratedStarter("What do you think about @user?"),"");
  assert.equal(validateGeneratedStarter("What do you think of the latest update?"),"What do you think of the latest update?");
  const channelId="1318201600216666241";
  const client={channels:{fetch:async id=>({id,guildId:GUILD,guild:{roles:{everyone:{}}},permissionsFor:()=>({has:()=>true}),messages:{fetch:async()=>new Map([["1",{createdTimestamp:100000000,content:id===channelId?"We'd love your game suggestions for the next content update.":"A member was blacklisted following an investigation."}]])}})}};
  const q=await generateUpdateStarter({client,config:{guildId:GUILD}},{apiKey:"",now:()=>100000001});
  assert.match(q,/suggestions channel/);
  const denied={channels:{fetch:async id=>({id,guildId:GUILD,guild:{roles:{everyone:{}}},permissionsFor:()=>({has:()=>false}),messages:{fetch:async()=>{throw Error("must not fetch");}}})}};
  assert.equal(await generateUpdateStarter({client:denied,config:{guildId:GUILD}},{apiKey:""}),"");
});

test("one explicit owner startup question posts even in active chat, resets the eight-hour interval, and does not repeat on restart",async()=>{
  const prompt={id:"one-time-test",issuedAt:99999999,expiresAt:100000000+60*60*1000,text:"What would you like added in the next update?"};
  const f=fixture({manualPrompt:prompt,activeChat:true});
  assert.equal(await f.bot.tick(),true);
  assert.equal(f.sent.length,1);
  assert.equal(f.sent[0].content,prompt.text);
  assert.equal(f.snapshot().nextAt,100000000+PROMPT_INTERVAL);
  assert.equal(f.snapshot().consumedManualPrompt,prompt.id);
  assert.equal(await f.bot.tick(),false);
  await f.bot.handleMessage(f.message("member","More quests"));
  assert.equal(f.replies.length,1);
  assert.equal(await f.make().tick(),false);
  assert.equal(f.sent.length,1);
  f.advance(PROMPT_INTERVAL-1);
  f.quiet();
  assert.equal(await f.bot.tick(),false);
  f.advance(1);
  assert.equal(await f.bot.tick(),true);
  assert.equal(f.sent.length,2);
});
test("a one-time prompt expires, respects disabled or wrong-guild settings, and checks Discord history after lost state",async()=>{
  const prompt={id:"one-time-test",issuedAt:99999999,expiresAt:100000000+3600000,text:"What would you like added in the next update?"};
  for(const f of [fixture({manualPrompt:{...prompt,expiresAt:99999999}}),fixture({manualPrompt:prompt,enabled:false}),fixture({manualPrompt:prompt,guild:"999999999999999999"})]){
    assert.equal(await f.bot.tick(),false);
    assert.equal(f.sent.length,0);
  }
  const f=fixture({manualPrompt:prompt,previousPost:{id:"existing",author:{id:"bot-id"},createdTimestamp:100000000,content:prompt.text}});
  assert.equal(await f.bot.tick(),false);
  assert.equal(f.sent.length,0);
  assert.equal(f.snapshot().consumedManualPrompt,prompt.id);
  assert.equal(f.snapshot().nextAt,100000000+PROMPT_INTERVAL);
});
