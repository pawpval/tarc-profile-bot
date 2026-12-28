import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { SlashCommandBuilder } from "discord.js";

export const STAR_CODE_MANAGER_ROLE_ID = "1485725468799008969";
export const STAR_CODE_LIMITS = Object.freeze({
  weeklyCodes: 3, weeklyPermanentGrants: 3, maxUses: 10,
  maxCash: 2500, maxXp: 2, maxClaimDays: 30, defaultClaimDays: 7,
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
        catalog[kind][alias] = { maxHours: settings.maxHours, permanent: settings.permanent };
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
  const creator = String(input.creator || "").trim();
  const uses = input.uses;
  const claimDays = input.claimDays ?? STAR_CODE_LIMITS.defaultClaimDays;
  if (!CODE.test(code)) fail("Code must be 4–32 letters, numbers, hyphens or underscores.");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(creator)) fail("Enter the Star Creator's Roblox username.");
  if (!Number.isInteger(uses) || uses < 1 || uses > STAR_CODE_LIMITS.maxUses) fail("Choose 1–10 unique recipients. Unlimited codes are not allowed.");
  if (!Number.isInteger(claimDays) || claimDays < 1 || claimDays > STAR_CODE_LIMITS.maxClaimDays) fail("Claim period must be 1–30 days.");
  const rewards = [];
  for (const [kind, amount, cap] of [["cash",input.cash,STAR_CODE_LIMITS.maxCash],["xp",input.xp,STAR_CODE_LIMITS.maxXp]]) {
    if (amount == null) continue;
    if (!Number.isInteger(amount) || amount < 1 || amount > cap) fail(kind.toUpperCase() + " must be between 1 and " + cap + ".");
    rewards.push({ kind, amount });
  }
  for (const kind of ["gamepass","item"]) {
    const alias = String(input[kind] || "").trim().toLowerCase();
    const rawDuration = input[kind + "Duration"];
    if (!alias && rawDuration == null) continue;
    if (!alias || rawDuration == null) fail("Enter both the " + kind + " alias and its reward duration.");
    const spec = ALIAS.test(alias) && Object.hasOwn(catalog[kind] || {}, alias) ? catalog[kind][alias] : null;
    if (!spec) fail("That " + kind + " is not approved for creator giveaways.");
    const durationSeconds = parseStarCodeDuration(rawDuration);
    if (durationSeconds === null ? !spec.permanent : durationSeconds > spec.maxHours * 3600) fail("That reward duration is not approved.");
    rewards.push({ kind, alias, durationSeconds });
  }
  if (!rewards.length) fail("Choose at least one reward.");
  const permanentGrants = uses * rewards.filter(r => r.durationSeconds === null).length;
  if (permanentGrants > STAR_CODE_LIMITS.weeklyPermanentGrants) fail("A maximum of three permanent entitlements can be issued per week.");
  return { code, creator, uses, claimDays, rewards, permanentGrants };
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
      if (!Number.isSafeInteger(input.creatorRobloxId) || input.creatorRobloxId <= 0) fail("The creator Roblox account could not be resolved.");
      const definition = validateStarCode(input,config.catalog);
      const records = await store.load();
      if (records.some(r => r.code === definition.code)) fail("This code name has already been used. Choose a new one.");
      const at = now();
      const recent = records.filter(r => r.createdAt > at - STAR_CODE_LIMITS.weekMs);
      if (recent.length >= STAR_CODE_LIMITS.weeklyCodes) fail("The server has reached its three-code limit for the rolling week.");
      if (recent.some(r => at - r.createdAt < STAR_CODE_LIMITS.minIntervalMs)) fail("Wait at least one hour between creator code requests.");
      if (recent.reduce((sum,r)=>sum+r.permanentGrants,0) + definition.permanentGrants > STAR_CODE_LIMITS.weeklyPermanentGrants) fail("The weekly permanent reward allowance has been reached.");
      const record = { ...definition,id:uuid(),createdAt:at,redeemUntil:at+definition.claimDays*86400000,
        requestedBy:actor.id,issuerRobloxId:actor.robloxId,creatorRobloxId:input.creatorRobloxId,guildId:actor.guildId,status:"pending" };
      records.push(record);
      await store.save(records);
      return record;
    }); },
    status(code) { return serial(async () => (await store.load()).find(r=>r.code===String(code).trim().toUpperCase()) || null); },
    poll() { return serial(async () => (await store.load()).filter(r=>r.status==="pending"&&r.redeemUntil>now()).slice(0,20).map(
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
    .addSubcommand(cmd=>cmd.setName("create").setDescription("Request a limited giveaway code")
      .addStringOption(o=>o.setName("code").setDescription("Unique giveaway code").setRequired(true).setMinLength(4).setMaxLength(32))
      .addStringOption(o=>o.setName("creator").setDescription("Star Creator's Roblox username").setRequired(true).setMinLength(3).setMaxLength(20))
      .addIntegerOption(o=>o.setName("uses").setDescription("Maximum unique recipients").setRequired(true).setMinValue(1).setMaxValue(STAR_CODE_LIMITS.maxUses))
      .addIntegerOption(o=>o.setName("cash").setDescription("Cash per recipient").setMinValue(1).setMaxValue(STAR_CODE_LIMITS.maxCash))
      .addIntegerOption(o=>o.setName("xp").setDescription("XP per recipient").setMinValue(1).setMaxValue(STAR_CODE_LIMITS.maxXp))
      .addStringOption(o=>o.setName("gamepass").setDescription("Approved gamepass reward alias").setMaxLength(40))
      .addStringOption(o=>o.setName("gamepass_duration").setDescription("e.g. 24 hours, 1 week, permanent (if approved)").setMaxLength(30))
      .addStringOption(o=>o.setName("item").setDescription("Approved item reward alias").setMaxLength(40))
      .addStringOption(o=>o.setName("item_duration").setDescription("e.g. 24 hours, 1 week, permanent (if approved)").setMaxLength(30))
      .addIntegerOption(o=>o.setName("claim_days").setDescription("Days recipients have to redeem (default 7)").setMinValue(1).setMaxValue(STAR_CODE_LIMITS.maxClaimDays)))
    .addSubcommand(cmd=>cmd.setName("status").setDescription("Check whether a requested code is registered")
      .addStringOption(o=>o.setName("code").setDescription("Giveaway code").setRequired(true).setMaxLength(32))).toJSON();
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

export async function handleStarCodeInteraction(interaction,{config,registry,resolveIssuer,resolveCreator,audit=async()=>{}}) {
  if (!interaction.isChatInputCommand?.() || interaction.commandName!=="starcode") return false;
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
      const r=await registry.status(o.getString("code",true));
      const status=r?.redeemUntil<=Date.now() ? "expired" : r?.status;
      await interaction.editReply({content:r ? "Code: `"+r.code+"`\nStatus: "+status+(r.outcome&&r.status==="rejected"?" ("+r.outcome+")":"") : "Code not found.",allowedMentions:NO_MENTIONS});
      return true;
    }
    const username=o.getString("creator",true).trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) fail("Enter the Star Creator\'s Roblox username.");
    const issuer=await resolveIssuer(interaction.user.id,interaction.guildId);
    if (!Number.isSafeInteger(issuer)||issuer<=0) fail("Verify your Roblox account with RoWifi before creating a code.");
    const creator=await resolveCreator(username);
    if (!creator?.userId) fail("The creator Roblox account could not be resolved.");
    const r=await registry.create({
      code:o.getString("code",true),creator:creator.username,creatorRobloxId:creator.userId,uses:o.getInteger("uses",true),
      cash:o.getInteger("cash"),xp:o.getInteger("xp"),gamepass:o.getString("gamepass"),gamepassDuration:o.getString("gamepass_duration"),
      item:o.getString("item"),itemDuration:o.getString("item_duration"),claimDays:o.getInteger("claim_days")
    },{id:interaction.user.id,guildId:interaction.guildId,hasManagerRole:true,robloxId:issuer});
    // Do not put the redeemable code itself in the shared audit channel.
    try { await audit(interaction,"Star Creator giveaway requested",["Request: "+r.id,"Creator: "+r.creator,"Recipients: "+r.uses,
      "Rewards: "+r.rewards.map(describeReward).join(", "),"Requested by: "+r.requestedBy].join("\n"),0xffcc00); } catch {}
    await interaction.editReply({content:"Requested `"+r.code+"` for "+r.creator+".\nRewards: "+r.rewards.map(describeReward).join(", ")+"\nRecipients: "+r.uses+"\nClaim deadline: <t:"+Math.floor(r.redeemUntil/1000)+":F>\nPending Roblox registration. Check /starcode status before distributing.",allowedMentions:NO_MENTIONS});
  } catch (err) {
    // Known validation errors are safe; don't expose storage paths/credentials.
    const message=err?.code || !(err instanceof Error) ? "Creator code storage is unavailable." : String(err.message);
    const safe=/^(Code must|Enter the Star|Choose 1|Claim period|CASH must|XP must|Enter both|That |Use a duration|Reward duration|Choose at least|A maximum|This code|The server|Wait at least|The weekly|Creator codes are|You need|Verify your Roblox|The creator Roblox)/.test(message);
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
