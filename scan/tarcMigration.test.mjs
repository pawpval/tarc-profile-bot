import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {TARC_GROUPS,TARC_GROUP_LIST,currentTarcMemberships,republicMainDivisions,republicSubDivisions,fetchPublicGroupRoles} from "../tarcGroups.js";
import {parseMembershipQuestion,resolveMembershipTarget} from "../membershipLookup.js";
import {tarcGroupId} from "../tarcGroupId.js";
import {TARC_KNOWLEDGE} from "../tarcKnowledge.js";

test("all sixteen current group IDs match the owner-supplied migration",()=>{
  const expected=[15743057,1076106181,1079943154,328837656,588263252,438957801,389792193,986120669,256154843,1019422888,392327468,831469677,758496158,1083108769,85128957,349364598];
  assert.deepEqual(TARC_GROUP_LIST.map(x=>x.id),expected);
  assert.equal(new Set(expected).size,16);
  assert.equal(tarcGroupId,"15743057");
  for (const [key,group] of Object.entries(TARC_GROUPS)) assert.equal(TARC_KNOWLEDGE.groups[key].id,group.id);
  assert.equal(TARC_KNOWLEDGE.groups.group327th,undefined);
  assert.equal(TARC_KNOWLEDGE.groups.recon91st,undefined);
});
test("all current memberships are retained; old groups are excluded; CIS does not create Republic conflict",()=>{
  const roles=[...TARC_GROUP_LIST.map(group=>({group:{id:group.id},role:{name:"Member",rank:1}})),{group:{id:35324584},role:{name:"Owner",rank:255}},{group:{id:35326817},role:{name:"Commander",rank:20}}];
  const memberships=currentTarcMemberships(roles);
  assert.equal(memberships.length,16);
  assert.equal(republicMainDivisions(memberships).length,10);
  assert.equal(republicSubDivisions(memberships).length,1);
  assert.equal(memberships.filter(x=>x.category.startsWith("cis")).length,4);
});
test("group API rejects missing data, follows pagination and supports ordered roles",async()=>{
  await assert.rejects(fetchPublicGroupRoles(123,async()=>({})),/unavailable/);
  const first={group:{id:TARC_GROUPS.main.id},roles:[{id:1,name:"Officer",rank:9},{id:2,name:"Member",rank:1}]};
  const second={group:{id:TARC_GROUPS.bx.id},role:{name:"Captain",rank:5}};
  const result=await fetchPublicGroupRoles(123,async url=>url.includes("cursor=")?{data:[second]}:{data:[first],nextPageCursor:"next"});
  assert.deepEqual(currentTarcMemberships(result).map(x=>x.role),["Officer","Captain"]);
  assert.deepEqual(currentTarcMemberships(result)[0].additionalRoles,["Member"]);
});
test("plain language membership requests distinguish self, named players and non-membership questions",()=>{
  assert.deepEqual(parseMembershipQuestion("What groups am I in?"),{kind:"self"});
  assert.deepEqual(parseMembershipQuestion("What divisions am I in?"),{kind:"self"});
  assert.deepEqual(parseMembershipQuestion("What rank does Fazeey12 hold?"),{kind:"username",value:"Fazeey12"});
  assert.deepEqual(parseMembershipQuestion("What groups is PlayerOne in?"),{kind:"username",value:"PlayerOne"});
  assert.deepEqual(parseMembershipQuestion("What groups is <@123456789012345678> in?"),{kind:"discord",value:"123456789012345678"});
  assert.equal(parseMembershipQuestion("What rank comes after trooper?"),null);
  assert.equal(parseMembershipQuestion("What divisions can I join?"),null);
  assert.equal(parseMembershipQuestion("What groups are allied with TARC?"),null);
  assert.equal(parseMembershipQuestion("What rank is Supreme Chancellor?"),null);
  assert.deepEqual(parseMembershipQuestion("Tell me what groups Fazeey12 is in"),{kind:"username",value:"Fazeey12"});
});
test("self membership requires a verified RoWifi link; never guesses a nickname",async()=>{
  const interaction={user:{id:"123456789012345678",username:"NotRoblox"},guildId:"234567890123456789"};
  const deps={mainGuildId:"234567890123456789",rowifiToken:"test",resolveRobloxUsername:()=>{throw Error("must not guess")},fetchJson:async(url)=>url.includes("rowifi")?{robloxId:123}:{id:123,name:"VerifiedPlayer"}};
  const result=await resolveMembershipTarget({kind:"self"},interaction,deps);
  assert.equal(result.username,"VerifiedPlayer");
  assert.equal(await resolveMembershipTarget({kind:"self"},interaction,{...deps,rowifiToken:""}),null);
});

test("modified runtime modules are syntactically valid and owner scan is absent from registration",async()=>{
  for (const path of ["../server.js","../tarcAssistant.js","../tarcGroups.js","../membershipLookup.js","../tarcKnowledge.js","./serverScanCommand.js"]) {
    const r=spawnSync(process.execPath,["--check",fileURLToPath(new URL(path,import.meta.url))],{encoding:"utf8"});
    assert.equal(r.status,0,path+": "+r.stderr);
  }
  const server=await readFile(new URL("../server.js",import.meta.url),"utf8");
  assert.doesNotMatch(server,/getServerScanCommand\(\)/);
  assert.match(server,/handlePrivateServerScanMessage\(message\)/);
});
