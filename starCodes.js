import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { SlashCommandBuilder } from "discord.js";

export const STAR_CODE_MANAGER_ROLE_ID = "1485725468799008969";
export const STAR_CODE_LIMITS = Object.freeze({
  weeklyCodes: 3, weeklyPermanentGrants: 3, maxUses: 10,
  maxCash: 2500, maxXp: 2, maxClaimDays: 30,
  minIntervalMs: 60 * 60 * 1000, weekMs: 7 * 86400000
});
const SNOWFLAKE = /^\d{17,20}$/;
const CODE = /^[A-Z0-9_-]{4,32}$/;
const ALIAS = /^[a-z0-9_-]{1,40}$/;
const NO_MENTIONS = { parse: [], repliedUser: false };
const fail = message => { throw new Error(message); };

export function starCodeConfig(env = process.env) {
  const guildId = String(env.TARC_MAIN_GUILD_ID || env.GUILD_ID || String(env.GUILD_IDS || "").split(",")[0] || "").trim();
  const dir = String(env.TARC_DATA_DIR || env.RAILWAY_VOLUME_MOUNT_PATH || env.BGC_CACHE_DIR || "").trim();
  const secret = String(env.STAR_CODE_SECRET || "");
  let catalog = {}, validCatalog = true;
  try {
    const parsed = JSON.parse(env.STAR_CODE_REWARDS_JSON || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error();
    for (const [kind, entries] of Object.entries(parsed)) {
      if (!["item","gamepass"].includes(kind) || !entries || typeof entries !== "object" || Array.isArray(entries)) throw Error();
      catalog[kind] = Object.create(null);
      for (const [alias, settings] of Object.entries(entries)) {
        if (!ALIAS.test(alias) || !settings || !Number.isSafeInteger(settings.maxHours) ||
          settings.maxHours < 1 || settings.maxHours > 8760 || typeof settings.permanent !== "boolean") throw Error();
        const label = typeof settings.label === "string" && settings.label.trim() ? settings.label.trim().slice(0, 80) : alias;
        catalog[kind][alias] = { maxHours: settings.maxHours, permanent: settings.permanent, label };
      }
    }
  } catch { validCatalog = false; catalog = {}; }
  return { guildId, dir, secret, catalog,
    enabled: /^true$/i.test(String(env.STAR_CODE_ENABLED || "")) && SNOWFLAKE.test(guildId) &&
      isAbsolute(dir) && secret.length >= 32 && validCatalog };
}

export function parseStarCodeDuration(raw) {
  const value = String(raw || "").trim().toLowerCase();
  if (value === "permanent") return null;
  const match = /^(\d{1,4})\s*(h|hours?|d|days?|w|weeks?|m|months?|y|years?)$/.exec(value);
  if (!match) fail("Use a duration such as 24 hours, 3 days, 1 week, 1 month or permanent.");
  const unit = match[2][0];
  const hours = Number(match[1]) * ({h:1,d:24,w:168,m:720,y:8760}[unit]);
  if (!Number.isSafeInteger(hours) || hours < 1 || hours > 8760) fail("Reward duration must be between 1 hour and 1 year.");
  return hours * 3600;
}

export function validateStarCode(input, catalog = {}) {
  const code = String(input.code || "").trim().toUpperCase();
  const uses = input.uses;
  const type = String(input.type || "").toLowerCase();
  if (!CODE.test(code)) fail("Code must be 4–32 letters, numbers, hyphens or underscores.");
  if (!Number.isInteger(uses) || uses < 1 || uses > STAR_CODE_LIMITS.maxUses) fail("Choose 1–10 unique recipients. Unlimited uses are not allowed.");
  if (!["gamepass","item","xp","cash"].includes(type)) fail("Choose Gamepass, Item, XP or Cash.");
  let expirySeconds = null;
  if (input.codeDuration != null) {
    expirySeconds = parseStarCodeDuration(input.codeDuration);
    if (expirySeconds === null || expirySeconds > STAR_CODE_LIMITS.maxClaimDays * 86400) fail("Code expiry must be between 1 hour and 30 days. Leave it blank for no expiry.");
  }
  let reward;
  if (type === "cash" || type === "xp") {
    const cap = type === "cash" ? STAR_CODE_LIMITS.maxCash : STAR_CODE_LIMITS.maxXp;
    if (!Number.isInteger(input.amount) || input.amount < 1 || input.amount > cap) fail(type.toUpperCase() + " must be between 1 and " + cap + ".");
    if (input.reward != null || input.duration != null || input.length != null) fail("Cash and XP only need an amount; they do not expire.");
    reward = {kind:type,amount:input.amount};
  } else {
    if (input.amount != null) fail("For an item or gamepass, choose a reward instead of an amount.");
    const alias = String(input.reward || "").trim().toLowerCase();
    const spec = ALIAS.test(alias) && Object.hasOwn(catalog[type] || {}, alias) ? catalog[type][alias] : null;
    if (!spec) fail("Choose an available " + type + " from the reward list.");
    let durationSeconds;
    if (input.duration === "unlimited") {
      if (input.length != null) fail("Leave reward length blank when duration is Unlimited.");
      if (!spec.permanent) fail("That reward is only available for a limited duration.");
      durationSeconds = null;
    } else if (input.duration === "limited") {
      durationSeconds = parseStarCodeDuration(input.length);
      if (durationSeconds === null || durationSeconds > spec.maxHours * 3600) fail("That reward duration exceeds the available limit.");
    } else fail("Choose Unlimited or Limited for the reward duration.");
    reward = {kind:type,alias,durationSeconds};
  }
  const permanentGrants = reward.durationSeconds === null ? uses : 0;
  if (permanentGrants > STAR_CODE_LIMITS.weeklyPermanentGrants) fail("A maximum of three permanent entitlements can be issued per week.");
  return {code,uses,expirySeconds,rewards:[reward],permanentGrants};
}

export function starCodeRewardChoices(catalog,type,query="") {
  if (!["gamepass","item"].includes(type)) return [];
  const q=String(query).trim().toLowerCase();
  return Object.entries(catalog[type] || {})
    .map(([alias,spec])=>({name:spec.label || alias,value:alias}))
    .filter(x=>x.name.toLowerCase().includes(q)||x.value.includes(q))
    .sort((a,b)=>a.name.localeCompare(b.name)).slice(0,25);
}

export function createStarCodeStore(dir) {
  const file = join(dir, "tarc-star-codes-v1.json");
  return {
    async load() {
      try {
        const data = JSON.parse(await readFile(file, "utf8"));
        if (data.version !== 1 || !Array.isArray(data.records)) throw Error("Invalid creator code registry");
        return data.records;
      } catch (err) { if (err.code === "ENOENT") return []; throw err; }
    },
    async save(records) {
      await mkdir(dir, { recursive:true });
      const temp = file + "." + randomUUID() + ".tmp";
      await writeFile(temp, JSON.stringify({version:1,records}), {encoding:"utf8",mode:0o600,flag:"wx"});
      await rename(temp,file);
    }
  };
}

export function createStarCodeRegistry({config, store = createStarCodeStore(config.dir), now = Date.now, uuid = randomUUID}) {
  // One writer per Railway deployment. Keep the registry on a persistent volume.
  let tail = Promise.resolve();
  const serial = fn => {
    const job = tail.then(fn);
    tail = job.catch(() => {});
    return job;
  };
  return {
    create(input, actor) { return serial(async () => {
      if (!config.enabled) fail("Creator codes are not enabled yet.");
      if (actor.guildId !== config.guildId || actor.hasManagerRole !== true || !SNOWFLAKE.test(actor.id)) fail("You need the Content Creator Manager role in the main TARC server.");
      if (!Number.isSafeInteger(actor.robloxId) || actor.robloxId <= 0) fail("Verify your Roblox account with RoWifi before creating a code.");
      const definition = validateStarCode(input,config.catalog);
      const records = await store.load();
      if (records.some(r => r.code === definition.code)) fail("This code name has already been used. Choose a new one.");
      const at = now();
      const recent = records.filter(r => r.createdAt > at - STAR_CODE_LIMITS.weekMs);
      if (recent.length >= STAR_CODE_LIMITS.weeklyCodes) fail("The server has reached its three-code limit for the rolling week.");
      if (recent.some(r => at - r.createdAt < STAR_CODE_LIMITS.minIntervalMs)) fail("Wait at least one hour between creator code requests.");
      if (recent.reduce((sum,r)=>sum+r.permanentGrants,0) + definition.permanentGrants > STAR_CODE_LIMITS.weeklyPermanentGrants) fail("The weekly permanent reward allowance has been reached.");
      const record = { ...definition,id:uuid(),createdAt:at,redeemUntil:definition.expirySeconds===null?null:at+definition.expirySeconds*1000,
        requestedBy:actor.id,issuerRobloxId:actor.robloxId,guildId:actor.guildId,status:"pending" };
      records.push(record);
      await store.save(records);
      return record;
    }); },
    status(code) { return serial(async () => (await store.load()).find(r=>r.code===String(code).trim().toUpperCase()) || null); },
    poll() { return serial(async () => (await store.load()).filter(r=>r.status==="pending"&&(r.redeemUntil===null||r.redeemUntil>now())).slice(0,20).map(
      ({id,code,creator,creatorRobloxId,issuerRobloxId,uses,rewards,createdAt,redeemUntil})=>({id,code,creator,creatorRobloxId,issuerRobloxId,uses,rewards,createdAt,redeemUntil})
    )); },
    complete(id, outcome) { return serial(async () => {
      if (!["registered","duplicate_code","unsupported_reward","invalid_definition"].includes(outcome)) fail("Invalid registration outcome.");
      const records = await store.load();
      const record = records.find(r=>r.id===id);
      if (!record) return null;
      if (record.status !== "pending") {
        if (record.outcome !== outcome) fail("Registration outcome conflicts with an existing acknowledgement.");
        return record;
      }
      record.status = outcome==="registered" ? "registered" : "rejected";
      record.outcome=outcome;
      record.completedAt=now();
      await store.save(records);
      return record;
    }); }
  };
}

export function getStarCodeCommand() {
  return new SlashCommandBuilder().setName("starcode").setDescription("Manage limited TARC Star Creator giveaways")
    .addSubcommand(cmd=>cmd.setName("create").setDescription("Create a limited giveaway code")
      .addStringOption(o=>o.setName("codename").setDescription("Unique giveaway code").setRequired(true).setMinLength(4).setMaxLength(32))
      .addIntegerOption(o=>o.setName("uses").setDescription("Number of people who can claim it").setRequired(true).setMinValue(1).setMaxValue(STAR_CODE_LIMITS.maxUses))
      .addStringOption(o=>o.setName("type").setDescription("Reward type").setRequired(true).addChoices(
        {name:"Gamepass",value:"gamepass"},{name:"Item",value:"item"},{name:"XP",value:"xp"},{name:"Cash",value:"cash"}))
      .addStringOption(o=>o.setName("reward").setDescription("Choose a gamepass or item from the list").setAutocomplete(true).setMaxLength(40))
      .addIntegerOption(o=>o.setName("amount").setDescription("Amount of XP or Cash per person").setMinValue(1).setMaxValue(STAR_CODE_LIMITS.maxCash))
      .addStringOption(o=>o.setName("duration").setDescription("How long the gamepass or item lasts").addChoices(
        {name:"Unlimited (permanent)",value:"unlimited"},{name:"Limited (temporary)",value:"limited"}))
      .addStringOption(o=>o.setName("length").setDescription("If Limited, e.g. 24 hours, 3 days, 1 week").setMaxLength(30))
      .addStringOption(o=>o.setName("code_duration").setDescription("Optional code expiry, e.g. 1 week; leave blank for no expiry").setMaxLength(30)))
    .addSubcommand(cmd=>cmd.setName("status").setDescription("Check whether a code is registered")
      .addStringOption(o=>o.setName("codename").setDescription("Giveaway code").setRequired(true).setMaxLength(32))).toJSON();
}

export function starCodeAuthorized(interaction,config) {
  const roles=interaction.member?.roles;
  return SNOWFLAKE.test(config.guildId) && interaction.guildId===config.guildId &&
    (roles?.cache?.has?.(STAR_CODE_MANAGER_ROLE_ID) === true || (Array.isArray(roles)&&roles.includes(STAR_CODE_MANAGER_ROLE_ID)));
}

function describeReward(r) {
  if (r.kind==="cash"||r.kind==="xp") return r.amount+" "+r.kind.toUpperCase();
  return r.kind+" "+r.alias+" ("+(r.durationSeconds===null?"permanent":r.durationSeconds/3600+" hours")+")";
}

export async function handleStarCodeInteraction(interaction,{config,registry,resolveIssuer,audit=async()=>{}}) {
  if (interaction.commandName!=="starcode") return false;
  if (interaction.isAutocomplete?.()) {
    const choices = config.enabled && starCodeAuthorized(interaction,config) && interaction.options.getFocused(true).name === "reward"
      ? starCodeRewardChoices(config.catalog,interaction.options.getString("type"),interaction.options.getFocused()) : [];
    await interaction.respond(choices);
    return true;
  }
  if (!interaction.isChatInputCommand?.()) return false;
  if (!starCodeAuthorized(interaction,config)) {
    await interaction.reply({content:"You need the Content Creator Manager role in the main TARC server.",ephemeral:true,allowedMentions:NO_MENTIONS}); return true;
  }
  if (!config.enabled) {
    await interaction.reply({content:"Star Creator codes are not enabled yet. The game integration must be configured first.",ephemeral:true,allowedMentions:NO_MENTIONS}); return true;
  }
  await interaction.deferReply({ephemeral:true});
  try {
    const o=interaction.options;
    if (o.getSubcommand()==="status") {
      const r=await registry.status(o.getString("codename",true));
      const status=r?.redeemUntil!=null && r.redeemUntil<=Date.now() ? "expired" : r?.status;
      await interaction.editReply({content:r ? "Code: `"+r.code+"`\nStatus: "+status+(r.outcome&&r.status==="rejected"?" ("+r.outcome+")":"") : "Code not found.",allowedMentions:NO_MENTIONS});
      return true;
    }
    const input={
      code:o.getString("codename",true),uses:o.getInteger("uses",true),type:o.getString("type",true),
      reward:o.getString("reward"),amount:o.getInteger("amount"),duration:o.getString("duration"),
      length:o.getString("length"),codeDuration:o.getString("code_duration")
    };
    validateStarCode(input,config.catalog);
    const issuer=await resolveIssuer(interaction.user.id,interaction.guildId);
    if (!Number.isSafeInteger(issuer)||issuer<=0) fail("Verify your Roblox account with RoWifi before creating a code.");
    const r=await registry.create(input,{id:interaction.user.id,guildId:interaction.guildId,hasManagerRole:true,robloxId:issuer});
    // Do not put the redeemable code itself in the shared audit channel.
    try { await audit(interaction,"Star Creator giveaway requested",["Request: "+r.id,"Recipients: "+r.uses,
      "Rewards: "+r.rewards.map(describeReward).join(", "),"Requested by: "+r.requestedBy].join("\n"),0xffcc00); } catch {}
    await interaction.editReply({content:"Requested `"+r.code+"`.\nReward: "+r.rewards.map(describeReward).join(", ")+"\nRecipients: "+r.uses+"\nCode expiry: "+(r.redeemUntil===null?"None (until all uses are claimed)":"<t:"+Math.floor(r.redeemUntil/1000)+":F>")+"\nPending Roblox registration. Check /starcode status before distributing.",allowedMentions:NO_MENTIONS});
  } catch (err) {
    // Known validation errors are safe; don't expose storage paths/credentials.
    const message=err?.code || !(err instanceof Error) ? "Creator code storage is unavailable." : String(err.message);
    const safe=/^(Code must|Choose |Code expiry|Cash and XP|CASH must|XP must|For an item|Leave reward|That |Use a duration|Reward duration|A maximum|This code|The server|Wait at least|The weekly|Creator codes are|You need|Verify your Roblox)/.test(message);
    await interaction.editReply({content:safe?message:"Could not process the creator code request.",allowedMentions:NO_MENTIONS});
  }
  return true;
}

function authorizedSecret(req,config) {
  if (!config.enabled) return false;
  const supplied=req.get("x-star-code-secret");
  if (typeof supplied!=="string"||!supplied) return false;
  const digest=s=>createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(supplied),digest(config.secret));
}

export function registerStarCodeRoutes(app,{config,registry}) {
  app.post("/roblox-starcodes/poll",async(req,res)=>{
    res.set("Cache-Control","no-store");
    if(!authorizedSecret(req,config)) return res.status(401).json({error:"Unauthorized"});
    try { return res.json({version:1,definitions:await registry.poll()}); }
    catch { return res.status(503).json({error:"Creator code registry unavailable"}); }
  });
  app.post("/roblox-starcodes/complete",async(req,res)=>{
    res.set("Cache-Control","no-store");
    if(!authorizedSecret(req,config)) return res.status(401).json({error:"Unauthorized"});
    const {id,outcome}=req.body||{};
    if(typeof id!=="string" || !/^[0-9a-f-]{36}$/i.test(id) || !["registered","duplicate_code","unsupported_reward","invalid_definition"].includes(outcome)) return res.status(400).json({error:"Invalid acknowledgement"});
    try { const r=await registry.complete(id,outcome); return r?res.json({ok:true,status:r.status}):res.status(404).json({error:"Unknown request"}); }
    catch { return res.status(409).json({error:"Acknowledgement unavailable or conflicting"}); }
  });
}
