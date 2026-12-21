import fs from "node:fs/promises";
import path from "node:path";
import { SlashCommandBuilder, ChannelType, PermissionFlagsBits } from "discord.js";

const ID=/^\d{17,20}$/;
const PRIVATE={ephemeral:true,allowedMentions:{parse:[],repliedUser:false}};
const ACTIONS=new Set(["ban","kick","mute","mod"]);
const OWNER_KEYS=new Set(["owner","co owner","coowner","ownership","tarc owner","tarc co owner"]);
const ALLOWED_KEYS=new Set([
  ...OWNER_KEYS,"leadership","led permission","leadership permission",
  "supreme chancellor","vice chancellor","supreme commander","grand marshal","management",
  "moderation director","head moderator","senior moderator","moderator","junior moderator",
  "trial moderator","md moderation","moderation team","moderation"
]);
export function roleKey(name) {
  return String(name||"").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
}
export function moderationConfig(env=process.env) {
  return {
    guildId:String(env.TARC_MAIN_GUILD_ID||env.GUILD_ID||String(env.GUILD_IDS||"").split(",")[0]||"").trim(),
    ownerId:String(env.TARC_MOD_OWNER_ID||env.TARC_SCAN_OWNER_ID||"").trim(),
    dataDir:env.TARC_DATA_DIR||env.RAILWAY_VOLUME_MOUNT_PATH||env.BGC_CACHE_DIR||"./data"
  };
}
// Resolve the actual role IDs. Existing bindings cannot silently be hijacked
// by a newly created or renamed lookalike role. Owner can explicitly refresh.
export function resolveRoleRegistry(roles, previous=null, refresh=false) {
  const matches=new Map();
  for(const role of roles.values()) {
    const key=roleKey(role.name);
    if(!ALLOWED_KEYS.has(key)||role.managed||!ID.test(String(role.id)))continue;
    if(!matches.has(key))matches.set(key,[]);
    matches.get(key).push(role);
  }
  const bindings=previous&&!refresh?{...previous}:{};
  if(!previous||refresh)for(const [key,found] of matches)if(found.length===1)bindings[key]=String(found[0].id);
  const active=[],problems=[];
  for(const [key,found] of matches) {
    if(found.length!==1){problems.push(key+": duplicate role names");continue;}
    if(bindings[key]!==String(found[0].id)){problems.push(key+": owner refresh required");continue;}
    active.push({key,id:String(found[0].id),name:found[0].name});
  }
  for(const key of Object.keys(bindings))if(!matches.has(key))problems.push(key+": bound role missing or renamed");
  return {bindings,active,problems};
}
function isOwner(guild,member,config) {
  return !!member&&(String(member.id)===String(guild.ownerId)||(ID.test(config.ownerId)&&String(member.id)===config.ownerId));
}
export function hasModerationAccess(member,guild,registry,config) {
  if(isOwner(guild,member,config))return true;
  if(!member)return false;
  return registry.active.some(role=>member.roles?.cache?.has(role.id));
}
function above(a,b) {
  const x=a?.roles?.highest,y=b?.roles?.highest;
  if(!x||!y)return false;
  if(typeof x.comparePositionTo==="function")return x.comparePositionTo(y)>0;
  return Number(x.position)>Number(y.position);
}
export function targetDenial({actor,target,bot,guild,config}) {
  if(!actor||!target||!bot)return "Could not verify the current member and bot role hierarchy.";
  if(String(target.id)===String(actor.id))return "You cannot moderate yourself.";
  if(String(target.id)===String(bot.id))return "You cannot moderate the TARC bot.";
  if(isOwner(guild,target,config))return "Ownership is protected.";
  if(String(actor.id)!==String(guild.ownerId)&&!above(actor,target))return "You cannot moderate someone with an equal or higher Discord role.";
  if(!above(bot,target))return "The bot's highest role must be above the target's highest role.";
  return null;
}
const command=(name,description)=>new SlashCommandBuilder().setName(name).setDescription(description).setDefaultMemberPermissions(0n);
const member=o=>o.setName("member").setDescription("Discord member").setRequired(true);
const reason=o=>o.setName("reason").setDescription("Reason for this action").setRequired(true).setMaxLength(400);
const minutes=o=>o.setName("minutes").setDescription("Timeout duration in minutes (max 28 days)").setMinValue(1).setMaxValue(40320).setRequired(true);
const caseId=o=>o.setName("case_id").setDescription("Moderation case number").setMinValue(1).setRequired(true);
export function getModerationCommands() {
  const ban=command("ban","Moderation: ban a member").addUserOption(member).addStringOption(reason);
  const kick=command("kick","Moderation: kick a member").addUserOption(member).addStringOption(reason);
  const mute=command("mute","Moderation: temporarily timeout a member").addUserOption(member).addIntegerOption(minutes).addStringOption(reason);
  const mod=command("mod","Private TARC moderation tools")
    .addSubcommand(c=>c.setName("unban").setDescription("Remove a Discord ban").addStringOption(o=>o.setName("user_id").setDescription("Banned Discord user ID").setRequired(true)).addStringOption(reason))
    .addSubcommand(c=>c.setName("unmute").setDescription("Remove a Discord timeout").addUserOption(member).addStringOption(reason))
    .addSubcommand(c=>c.setName("warn").setDescription("Issue a recorded warning").addUserOption(member).addStringOption(reason))
    .addSubcommand(c=>c.setName("warnings").setDescription("View a member's warnings privately").addUserOption(member))
    .addSubcommand(c=>c.setName("clearwarn").setDescription("Revoke a warning without deleting its history").addIntegerOption(caseId).addStringOption(reason))
    .addSubcommand(c=>c.setName("history").setDescription("View recent moderation cases for a member").addUserOption(member))
    .addSubcommand(c=>c.setName("case").setDescription("Read a moderation case privately").addIntegerOption(caseId))
    .addSubcommand(c=>c.setName("purge").setDescription("Delete up to 100 recent lower-ranked member messages; pinned messages kept").addIntegerOption(o=>o.setName("amount").setDescription("Number of recent messages to check").setMinValue(1).setMaxValue(100).setRequired(true)).addStringOption(reason))
    .addSubcommand(c=>c.setName("slowmode").setDescription("Set slowmode in this text channel").addIntegerOption(o=>o.setName("seconds").setDescription("Seconds between messages, 0 disables").setMinValue(0).setMaxValue(21600).setRequired(true)).addStringOption(reason))
    .addSubcommand(c=>c.setName("lock").setDescription("Disable @everyone sending in this public text channel").addStringOption(reason))
    .addSubcommand(c=>c.setName("unlock").setDescription("Restore the previous send permission after a bot lock").addStringOption(reason))
    .addSubcommand(c=>c.setName("nickname").setDescription("Set or reset a member nickname").addUserOption(member).addStringOption(reason).addStringOption(o=>o.setName("name").setDescription("New nickname; leave blank to reset").setMaxLength(32)))
    .addSubcommand(c=>c.setName("voice-mute").setDescription("Server-mute a member in voice").addUserOption(member).addStringOption(reason))
    .addSubcommand(c=>c.setName("voice-unmute").setDescription("Remove server voice mute").addUserOption(member).addStringOption(reason))
    .addSubcommand(c=>c.setName("deafen").setDescription("Server-deafen a member in voice").addUserOption(member).addStringOption(reason))
    .addSubcommand(c=>c.setName("undeafen").setDescription("Remove server voice deafen").addUserOption(member).addStringOption(reason))
    .addSubcommand(c=>c.setName("disconnect").setDescription("Disconnect a member from voice").addUserOption(member).addStringOption(reason))
    .addSubcommand(c=>c.setName("access").setDescription("Ownership only: inspect or refresh the moderation role registry").addBooleanOption(o=>o.setName("refresh").setDescription("Explicitly approve new unique role ID bindings")));
  return [ban,kick,mute,mod].map(c=>c.toJSON());
}
export function createModerationStore(dir) {
  const file=path.join(dir,"tarc-moderation.json");
  return {
    async load(){
      try{
        const state=JSON.parse(await fs.readFile(file,"utf8"));
        if(state.version!==1||!Number.isSafeInteger(state.nextCase)||!Array.isArray(state.cases)||!state.locks)throw Error("Invalid moderation store");
        return state;
      }catch(e){if(e.code==="ENOENT")return {version:1,bindings:null,nextCase:1,cases:[],locks:{}};throw e;}
    },
    async save(state){
      await fs.mkdir(dir,{recursive:true});
      const tmp=file+"."+process.pid+".tmp";
      await fs.writeFile(tmp,JSON.stringify(state),{encoding:"utf8",mode:0o600});
      await fs.rename(tmp,file);
    }
  };
}
function deny(text){throw new Error(text);}
function integer(value,min,max){if(!Number.isInteger(value)||value<min||value>max)deny("Invalid numeric option.");return value;}
function reasonText(i){const reason=String(i.options.getString("reason",true)||"").trim();if(!reason||reason.length>400)deny("A valid reason is required.");return reason;}
function safeText(text){return String(text||"").replace(/@everyone|@here/gi,"[mention]").replace(/<[@#][^>]+>/g,"[mention]").replace(/[\r\n]+/g," ").slice(0,500);}
function caseLine(c){
  return "#"+c.id+" • "+c.action+" • "+c.status+(c.revokedAt?" (revoked)":"")+" • "+new Date(c.at).toISOString().slice(0,16)+" UTC\nReason: "+safeText(c.reason).slice(0,180);
}
function currentSendOverwrite(channel,guild){
  const overwrite=channel.permissionOverwrites.cache.get(guild.id);
  if(overwrite?.deny?.has(PermissionFlagsBits.SendMessages))return false;
  if(overwrite?.allow?.has(PermissionFlagsBits.SendMessages))return true;
  return null;
}
function channelAccess(channel,actor,bot,guild){
  const both=subject=>channel?.permissionsFor?.(subject)?.has([PermissionFlagsBits.ViewChannel,PermissionFlagsBits.ReadMessageHistory]);
  return channel?.guildId===guild.id&&channel.type===ChannelType.GuildText&&both(actor)&&both(bot);
}
function publicChannel(channel,guild){return channel.permissionsFor(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel);}
async function fetchMember(guild,id,{strict=false}={}){
  try{return await guild.members.fetch({user:id,force:true});}
  catch(error){
    // Unknown Member is the only definitive absence. Network/permission errors
    // must never be interpreted as absence when checking a private case target.
    if(strict && Number(error?.code)!==10007)throw error;
    return null;
  }
}
export function createModeration({client,config=moderationConfig(),store=createModerationStore(config.dataDir),logger=console,now=Date.now}={}) {
  let state=null,chain=Promise.resolve();
  function serial(work){const p=chain.then(work);chain=p.catch(()=>{});return p;}
  async function getState(){if(!state)state=await store.load();return state;}
  async function getRegistry(guild,refresh=false){
    const data=await getState();
    const roles=await guild.roles.fetch();
    const registry=resolveRoleRegistry(roles,data.bindings,refresh);
    if(data.bindings===null||refresh){data.bindings=registry.bindings;await store.save(data);}
    return registry;
  }
  async function initialize(){
    if(!ID.test(config.guildId))return;
    await serial(async()=>{
      try{
        const guild=await client.guilds.fetch(config.guildId);
        const registry=await getRegistry(guild);
        logger.log("[TARC MOD] Resolved "+registry.active.length+" eligible moderation roles; "+registry.problems.length+" unresolved.");
      }catch(e){logger.warn("[TARC MOD] Registry unavailable:",String(e?.code||e?.name||"unknown"));}
    });
  }
  async function handle(interaction){
    if(!interaction.isChatInputCommand?.()||!ACTIONS.has(interaction.commandName))return false;
    if(!ID.test(config.guildId)||interaction.guildId!==config.guildId){
      await interaction.reply({content:"TARC moderation commands are restricted to the main TARC server.",...PRIVATE}).catch(()=>{});
      return true;
    }
    await interaction.deferReply(PRIVATE).catch(()=>{});
    await serial(async()=>{
      let data,entry,actionCompleted=false;
      const respond=content=>interaction.editReply({content:String(content).slice(0,1950),allowedMentions:PRIVATE.allowedMentions});
      try{
        const guild=await client.guilds.fetch(config.guildId);
        const [actor,bot]=await Promise.all([fetchMember(guild,interaction.user.id),guild.members.fetchMe()]);
        const registry=await getRegistry(guild);
        if(!actor||!bot||!hasModerationAccess(actor,guild,registry,config))deny("You do not have an authorised TARC moderation, Management or Leadership role.");
        data=await getState();
        const opts=interaction.options;
        const action=interaction.commandName==="mod"?opts.getSubcommand(true):interaction.commandName;
        if(action==="access"){
          if(!isOwner(guild,actor,config))deny("Only ownership can inspect or refresh the moderation role registry.");
          const current=opts.getBoolean("refresh")===true?await getRegistry(guild,true):registry;
          await respond("**Moderation role bindings**\n"+(current.active.map(r=>safeText(r.name)+": \`"+r.id+"\`").join("\n")||"No recognised roles found.")+
            (current.problems.length?"\nUnresolved: "+current.problems.join("; "):"")+
            "\nDiscord slash visibility is managed separately in Server Settings → Integrations.");
          return;
        }
        const ensureTarget=async(id,{allowAbsent=false}={})=>{
          if(!ID.test(String(id)))deny("Provide a valid Discord member ID.");
          if(String(id)===String(guild.ownerId)||String(id)===config.ownerId)deny("Ownership is protected.");
          const target=await fetchMember(guild,id,{strict:allowAbsent});
          if(!target){if(allowAbsent)return null;deny("That user is not a verified current member of this server.");}
          const problem=targetDenial({actor,target,bot,guild,config});
          if(problem)deny(problem);
          return target;
        };
        if(action==="warnings"||action==="history"){
          const id=opts.getUser("member",true).id;
          await ensureTarget(id,{allowAbsent:true});
          const found=data.cases.filter(c=>c.targetId===id&&(action!=="warnings"||c.action==="warn")).slice(-8).reverse();
          await respond(found.length?found.map(caseLine).join("\n\n"):"No recorded "+(action==="warnings"?"warnings":"moderation cases")+" for that user.");
          return;
        }
        if(action==="case"){
          const id=integer(opts.getInteger("case_id",true),1,Number.MAX_SAFE_INTEGER);
          const found=data.cases.find(c=>c.id===id);
          if(!found)deny("Case not found.");
          if(found.targetId)await ensureTarget(found.targetId,{allowAbsent:true});
          else if(found.channelId){
            const source=await client.channels.fetch(found.channelId).catch(()=>null);
            if(!channelAccess(source,actor,bot,guild))deny("You cannot view moderation cases for that channel.");
          }
          await respond(caseLine(found)+"\nModerator ID: "+found.actorId+"\nTarget: "+(found.targetId||found.channelId||"n/a"));
          return;
        }
        const reason=reasonText(interaction);
        let targetId=null,channelId=null,run,detail="";
        if(action==="unban"){
          targetId=String(opts.getString("user_id",true)).trim();
          if(!ID.test(targetId)||targetId===String(guild.ownerId)||targetId===config.ownerId||targetId===String(bot.id)||targetId===String(actor.id))deny("Invalid or protected user ID.");
          const ban=await guild.bans.fetch(targetId).catch(()=>null);
          if(!ban)deny("No current Discord ban was found for that ID.");
          run=async audit=>{await guild.bans.remove(targetId,audit);return "Discord ban removed.";};
        }else if(action==="clearwarn"){
          const id=integer(opts.getInteger("case_id",true),1,Number.MAX_SAFE_INTEGER);
          const warning=data.cases.find(c=>c.id===id&&c.action==="warn"&&c.status==="completed"&&!c.revokedAt);
          if(!warning)deny("No active warning with that case number.");
          targetId=warning.targetId;
          await ensureTarget(targetId);
          // Do not allow a lower/equal-ranked moderator to revoke a superior's warning.
          const issuer=await fetchMember(guild,warning.actorId,{strict:true});
          if(issuer&&issuer.id!==actor.id&&!isOwner(guild,actor,config)&&!above(actor,issuer))deny("Only the issuing moderator or a higher-ranked member can revoke this warning.");
          if(!issuer&&!isOwner(guild,actor,config)&&warning.actorId!==actor.id)deny("Ownership must review warnings whose original issuer is no longer in the server.");
          detail="warning #"+id;
          run=async()=>{warning.revokedAt=now();warning.revokedBy=actor.id;return "Warning #"+id+" revoked; original history retained.";};
        }else if(["purge","slowmode","lock","unlock"].includes(action)){
          const channel=await client.channels.fetch(interaction.channelId);
          if(!channelAccess(channel,actor,bot,guild))deny("This action requires a text channel both you and the bot can read.");
          channelId=channel.id;
          if(action==="slowmode"){
            const seconds=integer(opts.getInteger("seconds",true),0,21600);
            detail=String(seconds)+" seconds";
            run=async audit=>{await channel.setRateLimitPerUser(seconds,audit);return seconds?"Slowmode set to "+seconds+" seconds.":"Slowmode disabled.";};
          }else if(action==="purge"){
            const amount=integer(opts.getInteger("amount",true),1,100);
            detail="up to "+amount+" messages";
            run=async()=>{
              const recent=await channel.messages.fetch({limit:amount});
              const ids=[],members=new Map();
              for(const message of recent.values()){
                if(message.pinned||message.system||message.author?.bot||!message.author?.id||now()-message.createdTimestamp>=13.9*86400000)continue;
                const id=message.author.id;
                if(!members.has(id))members.set(id,await fetchMember(guild,id));
                if(!targetDenial({actor,target:members.get(id),bot,guild,config}))ids.push(message.id);
              }
              if(!ids.length)return "No eligible messages to delete.";
              const deleted=await channel.bulkDelete(ids,true);
              return "Deleted "+deleted.size+" eligible messages; higher/equal-ranked members and pinned messages were protected.";
            };
          }else{
            if(!publicChannel(channel,guild))deny("Lock/unlock is limited to public text channels; restricted channels must be managed manually.");
            const previous=currentSendOverwrite(channel,guild);
            if(action==="lock"){
              if(data.locks[channelId]||previous===false)deny("This channel is already locked or has an existing send deny.");
              detail="previous send overwrite: "+String(previous);
              run=async audit=>{
                await channel.permissionOverwrites.edit(guild.roles.everyone,{SendMessages:false},{reason:audit});
                data.locks[channelId]={previous,by:actor.id,at:now()};
                return "Channel locked for @everyone. Explicit role overrides can still allow sending.";
              };
            }else{
              const lock=data.locks[channelId];
              if(!lock||previous!==false)deny("No matching bot-created lock was found. Existing permissions were left unchanged.");
              run=async audit=>{
                await channel.permissionOverwrites.edit(guild.roles.everyone,{SendMessages:lock.previous},{reason:audit});
                delete data.locks[channelId];return "Previous @everyone send permission restored.";
              };
            }
          }
        }else if(["ban","kick","mute","unmute","warn","nickname","voice-mute","voice-unmute","deafen","undeafen","disconnect"].includes(action)){
          targetId=opts.getUser("member",true).id;
          const target=await ensureTarget(targetId);
          if(action==="ban"){
            if(target.bannable===false)deny("The bot lacks permission or hierarchy to ban this member.");
            run=async audit=>{await target.ban({reason:audit,deleteMessageSeconds:0});return "Member banned. Message history was not deleted.";};
          }else if(action==="kick"){
            if(target.kickable===false)deny("The bot lacks permission or hierarchy to kick this member.");
            run=async audit=>{await target.kick(audit);return "Member kicked.";};
          }else if(action==="mute"||action==="unmute"){
            if(target.user?.bot||target.permissions?.has(PermissionFlagsBits.Administrator)||target.moderatable===false)deny("Discord does not permit the bot to timeout this member.");
            const duration=action==="mute"?integer(opts.getInteger("minutes",true),1,40320)*60000:null;
            detail=duration?String(duration/60000)+" minutes":"remove timeout";
            run=async audit=>{await target.timeout(duration,audit);return duration?"Member timed out for "+duration/60000+" minutes.":"Member timeout removed.";};
          }else if(action==="warn"){
            run=async()=>{
              let delivered=false;
              try{await target.send({content:"You received a warning in TARC.\nReason: "+safeText(reason),allowedMentions:{parse:[]}});delivered=true;}catch{}
              return "Warning recorded."+(delivered?" Member notified privately.":" The member's DMs were unavailable.");
            };
          }else if(action==="nickname"){
            const name=opts.getString("name")||null;
            if(name&&name.length>32)deny("Nickname must be no longer than 32 characters.");
            run=async audit=>{await target.setNickname(name,audit);return name?"Nickname updated.":"Nickname reset.";};
          }else{
            if(!target.voice?.channelId)deny("That member is not connected to voice.");
            run=async audit=>{
              if(action==="voice-mute"||action==="voice-unmute")await target.voice.setMute(action==="voice-mute",audit);
              else if(action==="deafen"||action==="undeafen")await target.voice.setDeaf(action==="deafen",audit);
              else await target.voice.disconnect(audit);
              return "Voice moderation action completed.";
            };
          }
        }else deny("Unknown moderation action.");
        // Durable pending case before any mutation; failures are retained for review.
        entry={id:data.nextCase++,action,actorId:actor.id,targetId,channelId,reason,detail,at:now(),status:"pending"};
        data.cases.push(entry);
        await store.save(data);
        const audit=("TARC case #"+entry.id+" by "+actor.id+": "+reason).slice(0,512);
        const outcome=await run(audit);actionCompleted=true;
        entry.status="completed";entry.result=String(outcome);entry.completedAt=now();
        await store.save(data);
        await respond("**Case #"+entry.id+"** — "+outcome);
      }catch(error){
        if(entry&&data&&!actionCompleted){
          entry.status="failed";entry.failure=String(error?.code||error?.name||"unknown");
          await store.save(data).catch(()=>{});
        }
        logger.warn("[TARC MOD] Action stopped:",String(error?.code||error?.name||"unknown"));
        if(actionCompleted)await respond("The Discord action was performed, but the audit write or response could not be confirmed. Review the case before retrying.").catch(()=>{});
        else {
          // Discord HTTP error bodies may contain sensitive information.
          const msg=error?.code||error?.status?"Discord rejected the action or the moderation service was unavailable. Check the bot's permissions and role hierarchy.":String(error?.message||"Moderation action failed.");
          await respond(msg).catch(()=>{});
        }
      }
    });
    return true;
  }
  return {initialize,handle};
}
