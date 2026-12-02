import { startBsaAutoRank } from "./bsa/bsaAutoRank.mjs";
import { getBlacklistCommands, handleBlacklistInteraction, blacklistSnapshot } from "./blacklistManager.js";
import { handleWorldInteraction } from "./game/worldSystem.js";
import { getChannelFormatCommands, handleChannelFormatInteraction } from "./channelFormatter.js";
import { getEventCommands, handleEventInteraction } from "./eventDM.js";
import { getEmbedCommands, handleEmbedInteraction } from "./embedEditor.js";
import { askTarcAssistant, teachTarcAssistant } from "./tarcAssistant.js";
import { handleGameInteraction } from "./game/gameSystem.js";
import { getGlobalGalacticCommands, getGuildGalacticCommands, handleGalacticInteraction, startGalacticScheduler } from "./game/galacticCommands.js";
import { getServerScanCommand, handleServerScanInteraction } from "./scan/serverScanCommand.js";
import { getScanRolesCommand, handleScanRolesInteraction } from "./scan/scanRolesCommand.js";
import { getBsaCommands, handleBsaInteraction } from "./bsa/bsaCommands.js";
import { getBsaFormatCommand, getBsaGuildFormatRegistration, handleBsaFormatInteraction } from "./bsa/channelFormatCommand.js";
import { getRegimentalCommands, handleRegimentalInteraction, registerRegimentalGuildCommands } from "./bsa/regimentalCommands.js";
import { getRtrReworkCommand, handleRtrRoleOnlyInteraction, registerRtrRoleOnlyGuildCommand } from "./bsa/rtrRoleOnlyCommand.js";
import { getUksfReworkCommand, handleUksfReworkInteraction, registerUksfReworkGuildCommand } from "./bsa/uksfOverhaulCommand.js";
import { syncUksfBranchTag } from "./bsa/uksfOverhaulCore.js";
import { UKSF_GUILD_ID } from "./bsa/uksfVerifiedLayout.js";
import { randomUUID } from "node:crypto";
import { createGalacticWebRouter } from "./game/galacticWeb.js";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import express from "express";
import {
  Client,
  GatewayIntentBits,
  EmbedBuilder,
  REST,
  Routes,
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  Events
} from "discord.js";

const app = express();
// Independent scheduler; failure cannot interrupt Discord startup or commands.
startBsaAutoRank();

// ==================== ENV ====================
const PORT = Number(process.env.PORT || 8080);
const DISCORD_TOKEN = String(process.env.DISCORD_TOKEN || "");
const SHARED_SECRET = String(process.env.SHARED_SECRET || "");
const CLIENT_ID = String(process.env.CLIENT_ID || "");
const GUILD_ID = String(process.env.GUILD_ID || "");
const GUILD_IDS = String(process.env.GUILD_IDS || GUILD_ID || "")
  .split(",")
  .map((x) => x.trim())
  .filter(Boolean);
const ROBLOX_GROUP_ID = String(process.env.ROBLOX_GROUP_ID || "35324584");
const ROBLOX_UNIVERSE_ID = String(process.env.ROBLOX_UNIVERSE_ID || "8990029422");

// Discord management command permissions
const OFFICER_PERMISSION_ROLE_ID = "1318210870207320146";
const CONTENT_CREATOR_MANAGER_ROLE_ID = "1485725468799008969";
const MAX_XP_PER_TARGET = 2;
const MAX_TARGETS_PER_COMMAND = 20;
const ACTION_TTL_MS = 24 * 60 * 60 * 1000;
const ACTION_CLAIM_MS = 60 * 1000;
const ACTION_LOG_CHANNEL_ID = String(process.env.ACTION_LOG_CHANNEL_ID || "");

// Roblox Open Cloud group ranking.
const ROBLOX_API_KEY = String(process.env.ROBLOX_API_KEY || "");
const ROWIFI_API_TOKEN = String(process.env.ROWIFI_API_TOKEN || "");
const ROWIFI_API_BASE = "https://api.rowifi.xyz/v2";
const ROBLOX_OPEN_CLOUD_BASE = "https://apis.roblox.com/cloud/v2";

// Discord permissions for Roblox ranking and RMP cleanup.
// Marshal Commander can use /promote, /demote, and /rmp.
// Administrator can use every management command, including /rmpall.
const MARSHAL_COMMANDER_ROLE_ID = "1318201599365091408";
const ADMINISTRATOR_ROLE_ID = "1433858724426158256";

// Consolidated enlisted Discord role setup.
const RMP_ROLE_ID = "1434174197738766396";
const OLD_ENLISTED_ROLE_IDS = [
  "1318201599327338524", // Warrant Officer
  "1318201599327338523", // Sergeant Major
  "1318201599327338522", // Master Sergeant
  "1318201599327338521", // Staff Sergeant
  "1318201599327338520", // Sergeant
  "1318201599327338519", // Corporal
  "1318201599327338518", // Specialist
  "1318201599327338517"  // Trooper
];

// Railway memory queue. Roblox claims and completes these actions.
const discordActionQueue = new Map();


// Optional image for non-BGC command embeds. Must be a real https:// image URL.
// file:///C:/Users/... will NOT work on Railway/Discord.
const COMMAND_IMAGE_URL = String(process.env.COMMAND_IMAGE_URL || "");

// ==================== CONFIG ====================
const BOT_STATUS_TEXT = "discord.gg/tarcs 🔥";
const BOT_STATUS_TYPE = 3; // 3 = Watching

const TARC_GROUP_LINK = `https://www.roblox.com/groups/${ROBLOX_GROUP_ID}/TARC`;
const TARC_GAME_LINK = "https://www.roblox.com/games/79834733161236";
const REPORTS_APPEALS_LINK = "https://discord.gg/TsvyxSav43";
const LAWBOOK_LINK = "https://trello.com/b/25mjJPCy/tarc-regulations-punishments";
const BOT_CMDS_CHANNEL_ID = "1318201600908460089";

const MAIN_GROUP_ID = 35324584;
const SUB_GROUP_IDS = new Set([35326812]); // Advanced Recon Commandos

const DIVISION_GROUPS = {
  35324584: "Republic Army",
  35326817: "91st Reconnaissance Corps",
  311903349: "501st Legion",
  35328710: "41st Elite Corps",
  688102798: "212th Attack Battalion",
  35326812: "Advanced Recon Commandos",
  35326815: "Coruscant Guard",
  35326827: "Red Guards",
  12658410: "Republic Commandos",
  35326830: "Republic Intelligence",
  33943342: "Galactic Senate",
  16060314: "Senate Guard",
  16282238: "The Jedi Order"
};

const DIVISION_ORDER = [
  35324584, 35326817, 311903349, 35328710, 688102798,
  35326812, 35326815, 35326827, 12658410, 35326830,
  33943342, 16060314, 16282238
];

const MULTI_MAIN_ALLOWED_RANK_NAMES = new Set([
  "Marshal Commander",
  "Sector Commander",
  "Supreme Commander",
  "Grand Marshal",
  "Vice Chancellor",
  "Supreme Chancellor",
  "Owner",
  "Group Owner"
]);

const STAR_WARS_QUOTES = [
  "May the Force be with you.", "Do. Or do not. There is no try.", "The Force will be with you. Always.",
  "This is the way.", "I have spoken.", "Never tell me the odds.", "So uncivilized.", "Hello there.",
  "General Kenobi.", "I find your lack of faith disturbing.", "Fear is the path to the dark side.",
  "Your focus determines your reality.", "The greatest teacher, failure is.", "Luminous beings are we, not this crude matter.",
  "No one's ever really gone.", "Rebellions are built on hope.", "I am one with the Force, and the Force is with me.",
  "There's always a bigger fish.", "The dark side clouds everything.", "Power! Unlimited power!",
  "You underestimate my power.", "It's over. I have the high ground.", "A surprise, to be sure, but a welcome one.",
  "Now this is podracing.", "I will do what I must.", "You were the chosen one.", "Always two there are, no more, no less.",
  "Good soldiers follow orders.", "For the Republic.", "Execute Order 66.",
  "I'm just a simple man trying to make my way in the universe.", "The mission always comes first.",
  "We are keepers of the peace, not soldiers.", "Only a Sith deals in absolutes.", "I have a bad feeling about this.",
  "Stay on target.", "It's a trap!", "The Force is strong with this one.",
  "Help me, Obi-Wan Kenobi. You're my only hope.", "These aren't the droids you're looking for.",
  "Let the Wookiee win.", "Strike me down and I shall become more powerful than you can possibly imagine.",
  "Great, kid. Don't get cocky.", "Laugh it up, fuzzball.", "I know.", "Size matters not.",
  "Wars not make one great.", "That is why you fail.", "You must unlearn what you have learned.",
  "Difficult to see. Always in motion is the future.", "Impressive. Most impressive.",
  "The Emperor is not as forgiving as I am.", "There is good in him. I've felt it.",
  "I am a Jedi, like my father before me.", "Your overconfidence is your weakness.",
  "Your faith in your friends is yours.", "Many Bothans died to bring us this information.",
  "Chewie, we're home.", "That's not how the Force works.", "Escape now, hug later.",
  "The garbage will do.", "A thousand generations live in you now.",
  "The belonging you seek is not behind you. It is ahead.", "Let the past die. Kill it if you have to.",
  "We are what they grow beyond.", "The spark that'll light the fire that'll burn the First Order down.",
  "I can bring you in warm, or I can bring you in cold.", "Wherever I go, he goes.",
  "Weapons are part of my religion.", "I like those odds.", "I am all the Jedi.",
  "A Jedi uses the Force for knowledge and defense.", "Patience you must have, my young Padawan.",
  "The shroud of the dark side has fallen.", "Begun, the Clone War has.",
  "One way out.", "Never more than twelve.", "Fight the Empire!",
  "The Empire is a disease that thrives in darkness.", "Hope is like the sun.",
  "The ability to speak does not make you intelligent.", "In my experience, there is no such thing as luck.",
  "Train yourself to let go of everything you fear to lose.", "Attachment is forbidden.",
  "Compassion is central to a Jedi's life.", "The negotiations were short.",
  "The circle is now complete.", "Apology accepted, Captain Needa.",
  "The Force is with you, young Skywalker.", "It's not impossible.", "I don't like sand.",
  "Wonderful girl. Either I'm going to kill her or I'm beginning to like her.",
  "The strongest stars have hearts of kyber.", "The axe forgets, but the tree remembers.",
  "I burn my life to make a sunrise that I know I'll never see.", "We have hope. Rebellions are built on hope."
];

const XP_RANKS = [
  { xp: 0, name: "Cadet" },
  { xp: 3, name: "Trooper" },
  { xp: 6, name: "Specialist" },
  { xp: 12, name: "Corporal" },
  { xp: 18, name: "Sergeant" },
  { xp: 28, name: "Staff Sergeant" },
  { xp: 35, name: "Master Sergeant" },
  { xp: 50, name: "Sergeant Major" },
  { xp: 75, name: "Warrant Officer" },
  { xp: 100, name: "Upper Warrant Officer" },
  { xp: 125, name: "Command Warrant Officer" },
  { xp: 200, name: "Chief Warrant Officer" },
  { xp: 300, name: "Elite Recruit" },
  { xp: 335, name: "Elite Sergeant" },
  { xp: 380, name: "Elite Lieutenant" },
  { xp: 500, name: "Elite Commander" }
];

const CHAIN_OF_COMMAND_ROLES = [
  "Supreme Chancellor",
  "Vice Chancellor",
  "Supreme Commander",
  "Grand Marshal"
];

// ==================== SAFETY / LOGGING ====================
process.on("uncaughtException", (err) => console.error("[FATAL] uncaughtException:", err));
process.on("unhandledRejection", (reason) => console.error("[FATAL] unhandledRejection:", reason));

app.use("/api/galactic", createGalacticWebRouter({
  discordUser: id => client.users.cache.get(id)
}));

app.use((req, res, next) => {
  console.log(`[HTTP] ${req.method} ${req.url}`);
  next();
});

app.use(express.json({ limit: "1mb" }));

app.use((err, req, res, next) => {
  console.error("[HTTP] JSON parse error:", err);
  res.status(400).json({ error: "Bad JSON body" });
});

// ==================== CACHE ====================
// IMPORTANT: This is in-memory. If Railway restarts, cached profiles reset until players rejoin.
const profileCache = new Map();      // userId -> profile
const usernameToUserId = new Map();  // lowercase username -> userId

const BGC_CACHE_DIR = String(process.env.BGC_CACHE_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || "").trim();
const BGC_CACHE_FILE = BGC_CACHE_DIR ? join(BGC_CACHE_DIR, "bgc-profiles.json") : null;
let profileWriteTimer = null;

async function loadPersistentProfiles() {
  if (!BGC_CACHE_FILE) {
    console.warn("[BGC] No Railway volume mounted; game stats will reset on redeploy.");
    return;
  }
  try {
    const saved = JSON.parse(await readFile(BGC_CACHE_FILE, "utf8"));
    if (!Array.isArray(saved?.profiles)) return;
    for (const profile of saved.profiles.slice(-5000)) {
      const id = Number(profile?.userId);
      const username = String(profile?.username || "");
      if (!Number.isSafeInteger(id) || id <= 0 || !username) continue;
      profileCache.set(id, profile);
      usernameToUserId.set(username.toLowerCase(), id);
    }
    console.log(`[BGC] Restored ${profileCache.size} saved game profiles.`);
  } catch (error) {
    if (error?.code !== "ENOENT") console.warn("[BGC] Saved profile load failed:", error?.message || error);
  }
}

async function savePersistentProfiles() {
  if (!BGC_CACHE_FILE) return;
  const profiles = Array.from(profileCache.values())
    .sort((a, b) => Number(a.lastUpdateUnix || 0) - Number(b.lastUpdateUnix || 0))
    .slice(-5000);
  const temporaryFile = `${BGC_CACHE_FILE}.tmp`;
  await mkdir(BGC_CACHE_DIR, { recursive: true });
  await writeFile(temporaryFile, JSON.stringify({ version: 1, profiles }), { mode: 0o600 });
  await rename(temporaryFile, BGC_CACHE_FILE);
}

function queueProfileSave() {
  if (!BGC_CACHE_FILE || profileWriteTimer) return;
  profileWriteTimer = setTimeout(() => {
    profileWriteTimer = null;
    savePersistentProfiles().catch(error => console.warn("[BGC] Profile save failed:", error?.message || error));
  }, 3000);
  profileWriteTimer.unref();
}

await loadPersistentProfiles();


// ==================== MEDALS ====================
const MedalAssignments = {
  621243206: ["Medal Of Honor", "Distinguished Service", "Achivement Of Activity", "Medal Of Stars Honesty", "Leaderships Medal Of Honour", "Invaluted's Bravery"],
  2808148032: ["Achivement Of Activity"],
  1439310935: ["Medal Of Honor", "Achivement Of Activity"],
  2411349338: ["Medal Of Stars Honesty"],
  4278897258: ["Medal Of Dedication"],
  1301506053: ["Distinguished Service", "Medal Of Dedication"],
  3799212924: ["Leaderships Medal Of Honour", "Achivement Of Activity"],
  2493429350: ["Medal Of Stars Honesty"],
  4981240382: ["Medal Of Honor", "Distinguished Service", "Achivement Of Activity", "Medal Of Stars Honesty"],
  1120715283: ["Medal Of Honor", "Distinguished Service", "Medal Of Stars Honesty", "Leaderships Medal Of Honour", "Medal Of Dedication", "Achivement Of Activity"],
  1208840794: ["Medal Of Honor", "Distinguished Service", "Medal Of Stars Honesty", "Leaderships Medal Of Honour"]
};

function getMedals(userId) {
  const medals = MedalAssignments[userId];
  if (!medals || medals.length === 0) return "None";
  return medals.join(", ");
}

// ==================== HELPERS ====================
function safeTrim(text, max = 1024) {
  const str = String(text ?? "");
  return str.length > max ? `${str.slice(0, max - 3)}...` : str;
}

function formatNumber(num) {
  return Number(num || 0).toLocaleString("en-US");
}

function unixNow() {
  return Math.floor(Date.now() / 1000);
}

function formatCompactTime(seconds) {
  seconds = Math.max(0, Math.floor(Number(seconds) || 0));
  const d = Math.floor(seconds / 86400);
  seconds %= 86400;
  const h = Math.floor(seconds / 3600);
  seconds %= 3600;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;

  const parts = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0 || parts.length) parts.push(`${h}h`);
  if (m > 0 || parts.length) parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(" ");
}

function formatAccountAge(createdIso) {
  const created = new Date(createdIso);
  if (Number.isNaN(created.getTime())) return "Unknown";
  const now = new Date();
  if (created > now) return "Unknown";
  let years = now.getUTCFullYear() - created.getUTCFullYear();
  let months = now.getUTCMonth() - created.getUTCMonth();
  if (now.getUTCDate() < created.getUTCDate()) months--;
  if (months < 0) { years--; months += 12; }
  const days = Math.floor((now - created) / 86400000);
  const parts = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? "year" : "years"}`);
  if (months > 0) parts.push(`${months} ${months === 1 ? "month" : "months"}`);
  if (!parts.length) return `${days} ${days === 1 ? "day" : "days"}`;
  return parts.join(", ");
}

function applyCommandImage(embed) {
  if (COMMAND_IMAGE_URL.startsWith("https://")) {
    embed.setThumbnail(COMMAND_IMAGE_URL);
  }
  return embed;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text || res.statusText}`);
  }

  return data;
}

async function resolveRobloxUser(username) {
  const data = await fetchJson("https://users.roblox.com/v1/usernames/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      usernames: [username],
      excludeBannedUsers: false
    })
  });

  const found = data?.data?.[0];
  if (!found?.id) return null;

  return {
    userId: Number(found.id),
    username: String(found.name),
    displayName: String(found.displayName || found.name)
  };
}

async function getRobloxUserDetails(userId) {
  return await fetchJson(`https://users.roblox.com/v1/users/${userId}`);
}

async function getRobloxAvatarHeadshot(userId) {
  const data = await fetchJson(
    `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`
  );
  return data?.data?.[0]?.imageUrl || null;
}

async function getRobloxGroupStats() {
  return await fetchJson(`https://groups.roblox.com/v1/groups/${ROBLOX_GROUP_ID}`);
}

async function getRobloxGameStats() {
  const data = await fetchJson(`https://games.roblox.com/v1/games?universeIds=${ROBLOX_UNIVERSE_ID}`);
  return data?.data?.[0] || null;
}

async function getRobloxUserGroupRoles(userId) {
  const data = await fetchJson(`https://groups.roblox.com/v2/users/${userId}/groups/roles`);
  return data?.data || [];
}

async function getRobloxSocialStats(userId) {
  const [friends, followers] = await Promise.allSettled([
    fetchJson(`https://friends.roblox.com/v1/users/${userId}/friends/count`),
    fetchJson(`https://friends.roblox.com/v1/users/${userId}/followers/count`)
  ]);
  return {
    friends: friends.status === "fulfilled" ? Number(friends.value?.count || 0) : null,
    followers: followers.status === "fulfilled" ? Number(followers.value?.count || 0) : null
  };
}

async function getRobloxBadgeCount(userId) {
  // Roblox's inventory endpoint respects the target user's visibility settings.
  // Use Open Cloud when a key exists; the old public badge endpoint now restricts anonymous requests.
  const key = String(process.env.ROBLOX_BADGES_API_KEY || ROBLOX_API_KEY || "");
  if (key) {
    let count = 0, pageToken = "";
    for (let page = 0; page < 25; page++) {
      const params = new URLSearchParams({ filter: "badges=true", maxPageSize: "100" });
      if (pageToken) params.set("pageToken", pageToken);
      let response;
      try {
        response = await fetch(`https://apis.roblox.com/cloud/v2/users/${userId}/inventory-items?${params}`, {
          headers: { "x-api-key": key, Accept: "application/json" },
          signal: AbortSignal.timeout(6000)
        });
      } catch {
        return { count: null, status: "Unavailable" };
      }
      if (response.status === 403) return { count: null, status: "Restricted" };
      if (response.ok) {
        let data;
        try { data = await response.json(); } catch { return { count: null, status: "Unavailable" }; }
        if (!Array.isArray(data?.inventoryItems)) return { count: null, status: "Unavailable" };
        count += data.inventoryItems.length;
        pageToken = String(data.nextPageToken || "");
        if (!pageToken) return { count, status: "Public" };
        continue;
      }
      // Unauthorized or unsupported key: allow a read-only legacy fallback.
      if (response.status !== 401) return { count: null, status: "Unavailable" };
      break;
    }
    if (count > 0 && pageToken) return { count: null, status: "Too many to count" };
  }

  let count = 0, cursor = "";
  for (let page = 0; page < 25; page++) {
    const params = new URLSearchParams({ limit: "100", sortOrder: "Asc" });
    if (cursor) params.set("cursor", cursor);
    let response;
    try {
      response = await fetch(`https://badges.roblox.com/v1/users/${userId}/badges?${params}`, {
        signal: AbortSignal.timeout(5000)
      });
    } catch {
      return { count: null, status: "Unavailable" };
    }
    if (response.status === 401 || response.status === 403) {
      return { count: null, status: "Restricted" };
    }
    if (!response.ok) return { count: null, status: "Unavailable" };
    let data;
    try { data = await response.json(); } catch { return { count: null, status: "Unavailable" }; }
    if (!Array.isArray(data?.data)) return { count: null, status: "Unavailable" };
    count += data.data.length;
    cursor = String(data.nextPageCursor || "");
    if (!cursor) return { count, status: "Public" };
  }
  return { count: null, status: "Too many to count" };
}

function firstNumericValue(object, paths) {
  for (const path of paths) {
    let value = object;
    for (const key of path.split(".")) value = value?.[key];
    if (value !== undefined && value !== null && /^\d+$/.test(String(value))) return String(value);
  }
  return null;
}

async function rowifiRequest(path) {
  if (!ROWIFI_API_TOKEN) return null;
  try {
    return await fetchJson(`${ROWIFI_API_BASE}${path}`, {
      headers: { Authorization: `Bot ${ROWIFI_API_TOKEN}` }
    });
  } catch (err) {
    console.warn("[ROWIFI] Lookup failed:", err.message);
    return null;
  }
}

async function getRoWifiByRobloxId(robloxId, guildId) {
  if (!guildId) return null;
  const data = await rowifiRequest(`/guilds/${guildId}/members/roblox/${robloxId}`);
  if (!data) return null;
  const discordId = firstNumericValue(data, [
    "discordId","discord_id","discord.id","discord.user.id","user.id","member.user.id"
  ]);
  return discordId ? { discordId, raw: data } : null;
}

async function getRoWifiByDiscordId(discordId, guildId) {
  if (!guildId) return null;
  const data = await rowifiRequest(`/guilds/${guildId}/members/${discordId}`);
  if (!data) return null;
  const robloxId = firstNumericValue(data, [
    "robloxId","roblox_id","roblox.id","roblox.user.id","roblox_user.id","account.id"
  ]);
  return robloxId ? { robloxId: Number(robloxId), raw: data } : null;
}

async function resolveRobloxUserById(userId) {
  try {
    const data = await fetchJson("https://users.roblox.com/v1/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userIds: [Number(userId)], excludeBannedUsers: false })
    });
    const found = data?.data?.[0];
    if (!found?.id) return null;
    return { userId:Number(found.id), username:String(found.name), displayName:String(found.displayName || found.name) };
  } catch {
    const details = await getRobloxUserDetails(userId).catch(() => null);
    if (!details?.id) return null;
    return { userId:Number(details.id), username:String(details.name), displayName:String(details.displayName || details.name) };
  }
}

async function getDiscordBanStatus(guildId, discordId) {
  if (!guildId || !discordId) return { available: false, banned: false };
  try {
    const guild = await client.guilds.fetch(guildId);
    try {
      const ban = await guild.bans.fetch(String(discordId));
      return { available: true, banned: Boolean(ban) };
    } catch (error) {
      // Discord 10026 = Unknown Ban: a definitive negative result.
      if (error?.code === 10026 || (error?.status === 404 && error?.code !== 50001)) {
        return { available: true, banned: false };
      }
      throw error;
    }
  } catch (error) {
    console.warn("[BGC] Discord ban lookup unavailable:", error?.message || error);
    return { available: false, banned: false };
  }
}

function getMainGroupRoleFromGroupRoles(groupRoles) {
  const entry = groupRoles.find((item) => Number(item?.group?.id) === MAIN_GROUP_ID);
  return entry?.role?.name || "Not in group";
}

function getMainGroupRankNumber(groupRoles) {
  const entry = groupRoles.find((item) => Number(item?.group?.id) === MAIN_GROUP_ID);
  return Number(entry?.role?.rank || 0);
}

function getDivisionsFromGroupRoles(groupRoles) {
  const byId = new Map();

  for (const item of groupRoles) {
    const groupId = Number(item?.group?.id);
    if (!DIVISION_GROUPS[groupId]) continue;

    byId.set(groupId, {
      id: groupId,
      name: DIVISION_GROUPS[groupId],
      role: String(item?.role?.name || "Member"),
      rank: Number(item?.role?.rank || 0)
    });
  }

  return DIVISION_ORDER.filter((id) => byId.has(id)).map((id) => byId.get(id));
}

function getMainDivisionsOnly(divisions) {
  return divisions.filter((d) => d.id !== MAIN_GROUP_ID && !SUB_GROUP_IDS.has(d.id));
}

function getSubDivisionsOnly(divisions) {
  return divisions.filter((d) => SUB_GROUP_IDS.has(d.id));
}

function isMultiMainAllowed(mainRankName, mainRankNumber) {
  const rankName = String(mainRankName || "").trim();
  if (MULTI_MAIN_ALLOWED_RANK_NAMES.has(rankName)) return true;
  return Number(mainRankNumber || 0) >= 18;
}

function getTarcStatus({ userDetails, divisions, mainRankName, mainRankNumber, punishments }) {
  const reasons = [];
  let level = "green";

  const created = new Date(userDetails.created);
  const ageDays = Number.isNaN(created.getTime()) ? 9999 : Math.floor((Date.now() - created.getTime()) / 86400000);
  const mainDivisions = getMainDivisionsOnly(divisions);
  const subDivisions = getSubDivisionsOnly(divisions);
  const allowedMultiMain = isMultiMainAllowed(mainRankName, mainRankNumber);

  if (userDetails.isBanned) {
    level = "red";
    reasons.push("Roblox account is banned.");
  }

  if (Array.isArray(punishments) && punishments.length > 0) {
    level = level === "red" ? "red" : "orange";
    reasons.push("Punishment history found.");
  }

  if (ageDays < 365) {
    level = level === "red" ? "red" : "orange";
    reasons.push("Account is under 1 year old.");
  }

  if (!allowedMultiMain && mainDivisions.length > 1) {
    level = "red";
    reasons.push(`In ${mainDivisions.length} main divisions.`);
  }

  if (subDivisions.length > 1) {
    level = level === "red" ? "red" : "orange";
    reasons.push(`In ${subDivisions.length} sub divisions.`);
  }

  if (level === "red") return { text: "🔴 High risk", reasons };
  if (level === "orange") return { text: "🟠 Caution", reasons };
  return { text: "🟢 Very safe", reasons: reasons.length ? reasons : ["No major issues found."] };
}

function extractPossibleUsernameFromMember(member) {
  const pieces = [member?.nickname, member?.displayName, member?.user?.username, member?.user?.globalName]
    .filter(Boolean)
    .map(String);

  const cachedUsernames = Array.from(usernameToUserId.keys()).sort((a, b) => b.length - a.length);
  for (const piece of pieces) {
    const lower = piece.toLowerCase();
    for (const username of cachedUsernames) {
      if (username.length >= 3 && lower.includes(username)) return username;
    }
  }

  for (const piece of pieces) {
    const cleaned = piece.replace(/\[[^\]]+\]/g, " ").replace(/[^\w]/g, " ").split(/\s+/).filter((x) => x.length >= 3 && x.length <= 20);
    if (cleaned.length) return cleaned[cleaned.length - 1];
  }

  return null;
}

function getCachedProfileByResolvedUser(resolved) {
  let profile = profileCache.get(resolved.userId);
  if (!profile) {
    const cachedId = usernameToUserId.get(resolved.username.toLowerCase());
    if (cachedId) profile = profileCache.get(cachedId);
  }
  return profile || null;
}

async function robloxOpenCloudRequest(path, options = {}) {
  if (!ROBLOX_API_KEY) {
    throw new Error("ROBLOX_API_KEY is missing from the Railway environment variables.");
  }

  const response = await fetch(`${ROBLOX_OPEN_CLOUD_BASE}${path}`, {
    ...options,
    headers: {
      "x-api-key": ROBLOX_API_KEY,
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });

  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = text; }

  if (!response.ok) {
    const details = typeof data === "string" ? data : JSON.stringify(data);
    throw new Error(`Roblox Open Cloud HTTP ${response.status}: ${details || response.statusText}`);
  }

  return data;
}

async function getAllOpenCloudGroupRoles() {
  const roles = [];
  let pageToken = "";

  do {
    const params = new URLSearchParams({ maxPageSize: "100" });
    if (pageToken) params.set("pageToken", pageToken);

    const data = await robloxOpenCloudRequest(
      `/groups/${ROBLOX_GROUP_ID}/roles?${params.toString()}`
    );

    roles.push(...(data.groupRoles || []));
    pageToken = data.nextPageToken || "";
  } while (pageToken);

  return roles;
}

async function getOpenCloudMembershipForUser(userId) {
  const params = new URLSearchParams({
    maxPageSize: "10",
    filter: `user == 'users/${userId}'`
  });

  const data = await robloxOpenCloudRequest(
    `/groups/${ROBLOX_GROUP_ID}/memberships?${params.toString()}`
  );

  return (data.groupMemberships || [])[0] || null;
}

async function setRobloxGroupRoleByExactName(usernameInput, targetRoleName, direction) {
  const resolved = await resolveRobloxUser(usernameInput);
  if (!resolved) throw new Error("That Roblox username was not found.");

  const [roles, membership] = await Promise.all([
    getAllOpenCloudGroupRoles(),
    getOpenCloudMembershipForUser(resolved.userId)
  ]);

  if (!membership) {
    throw new Error(`${resolved.username} is not a member of the TARC Roblox group.`);
  }

  const wanted = String(targetRoleName || "").trim().toLocaleLowerCase();
  const targetRole = roles.find((role) =>
    String(role.displayName || "").trim().toLocaleLowerCase() === wanted
  );

  if (!targetRole) {
    throw new Error(`No Roblox group rank exactly matches “${targetRoleName}”.`);
  }

  const currentRolePath = String(membership.role || "");
  const currentRole = roles.find((role) => String(role.path) === currentRolePath);
  const currentRank = Number(currentRole?.rank || 0);
  const targetRank = Number(targetRole.rank || 0);

  if (targetRank >= 255) throw new Error("The group owner rank cannot be assigned by this command.");
  if (targetRank <= 0) throw new Error("That target rank is not assignable.");
  if (String(currentRole?.path || "") === String(targetRole.path)) {
    throw new Error(`${resolved.username} is already ${targetRole.displayName}.`);
  }
  if (direction === "promote" && targetRank <= currentRank) {
    throw new Error(`/promote requires a rank above ${currentRole?.displayName || "the current rank"}.`);
  }
  if (direction === "demote" && targetRank >= currentRank) {
    throw new Error(`/demote requires a rank below ${currentRole?.displayName || "the current rank"}.`);
  }

  const membershipId = String(membership.path || "").split("/").pop();
  if (!membershipId) throw new Error("Roblox returned a membership without an ID.");

  await robloxOpenCloudRequest(
    `/groups/${ROBLOX_GROUP_ID}/memberships/${membershipId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ role: targetRole.path })
    }
  );

  return {
    resolved,
    oldRole: currentRole?.displayName || "Unknown",
    newRole: targetRole.displayName,
    oldRank: currentRank,
    newRank: targetRank
  };
}

async function getCommandMember(interaction) {
  if (!interaction.inGuild() || !interaction.guild) return null;
  return interaction.guild.members.fetch(interaction.user.id);
}

async function hasGameOwnerAccess(interaction) {
  if (!interaction.inGuild() || !interaction.guild) return false;
  try {
    const member = await getCommandMember(interaction);
    const possibleUsername = extractPossibleUsernameFromMember(member);
    if (!possibleUsername) return false;
    const resolved = await resolveRobloxUser(possibleUsername);
    if (!resolved) return false;
    const groupRoles = await getRobloxUserGroupRoles(resolved.userId);
    return getMainGroupRankNumber(groupRoles) === 255;
  } catch (err) {
    console.error("[TARC GAME] Owner verification failed:", err);
    return false;
  }
}

async function hasAdministratorAccess(interaction) {
  if (!interaction.inGuild() || !interaction.guild) return false;
  if (interaction.guild.ownerId === interaction.user.id) return true;
  const member = await getCommandMember(interaction);
  return Boolean(member?.roles.cache.has(ADMINISTRATOR_ROLE_ID));
}

async function hasRankManagementAccess(interaction) {
  if (!interaction.inGuild() || !interaction.guild) return false;
  if (interaction.guild.ownerId === interaction.user.id) return true;
  const member = await getCommandMember(interaction);
  return Boolean(
    member?.roles.cache.has(ADMINISTRATOR_ROLE_ID) ||
    member?.roles.cache.has(MARSHAL_COMMANDER_ROLE_ID)
  );
}

async function applyRmpDiscordRoles(member) {
  const removable = OLD_ENLISTED_ROLE_IDS.filter((roleId) => member.roles.cache.has(roleId));
  const hadRmp = member.roles.cache.has(RMP_ROLE_ID);

  if (removable.length) {
    await member.roles.remove(removable, "TARC enlisted roles consolidated into RMP");
  }
  if (!hadRmp) {
    await member.roles.add(RMP_ROLE_ID, "TARC enlisted roles consolidated into RMP");
  }

  return { removed: removable.length, addedRmp: !hadRmp };
}

// ==================== EMBEDS ====================
function memberHasRole(interaction, roleId) {
  const roles = interaction.member?.roles;
  if (!roles) return false;

  if (roles.cache?.has) return roles.cache.has(roleId);
  if (Array.isArray(roles)) return roles.includes(roleId);
  return false;
}

function parseUsernameList(raw) {
  const seen = new Set();
  return String(raw || "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean)
    .filter((name) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

async function resolveRobloxUsers(usernames) {
  const data = await fetchJson("https://users.roblox.com/v1/usernames/users", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      usernames,
      excludeBannedUsers: false
    })
  });

  const foundByInput = new Map();
  for (const user of data?.data || []) {
    foundByInput.set(String(user.requestedUsername || user.name).toLowerCase(), {
      userId: Number(user.id),
      username: String(user.name),
      displayName: String(user.displayName || user.name)
    });
  }

  return usernames.map((input) => ({
    input,
    resolved: foundByInput.get(input.toLowerCase()) || null
  }));
}

function queueDiscordAction({ type, operation, target, amount = null, reason, interaction }) {
  const id = randomUUID();
  const now = Date.now();

  const action = {
    id,
    type,
    operation,
    userId: target.userId,
    username: target.username,
    amount,
    reason,
    requestedByDiscordId: interaction.user.id,
    requestedByTag: interaction.user.tag || interaction.user.username,
    guildId: interaction.guildId,
    createdAt: now,
    expiresAt: now + ACTION_TTL_MS,
    status: "queued",
    claimedUntil: 0,
    result: null
  };

  discordActionQueue.set(id, action);
  return action;
}

async function sendActionAudit(interaction, title, description, color = 0x2b7fff) {
  if (!ACTION_LOG_CHANNEL_ID) return;

  try {
    const channel = await client.channels.fetch(ACTION_LOG_CHANNEL_ID);
    if (!channel?.isTextBased()) return;

    await channel.send({
      embeds: [
        new EmbedBuilder()
          .setColor(color)
          .setTitle(title)
          .setDescription(description)
          .setTimestamp()
      ]
    });
  } catch (err) {
    console.error("[AUDIT] Failed to send action log:", err);
  }
}

function cleanExpiredActions() {
  const now = Date.now();
  for (const [id, action] of discordActionQueue) {
    if (action.expiresAt <= now || (action.status === "completed" && now - action.completedAt > 60 * 60 * 1000)) {
      discordActionQueue.delete(id);
    } else if (action.status === "claimed" && action.claimedUntil <= now) {
      action.status = "queued";
      action.claimedUntil = 0;
    }
  }
}

setInterval(cleanExpiredActions, 5 * 60 * 1000).unref();

function buildProfileEmbed(profile) {
  const divisionsText =
    Array.isArray(profile.divisions) && profile.divisions.length > 0
      ? profile.divisions.map(d => `• ${d.name} — **${d.role}**`).join("\n")
      : "None";

  const joinedText = profile.firstJoinUnix ? `<t:${profile.firstJoinUnix}:D>` : "N/A";
  const updatedText = profile.lastUpdateUnix ? `<t:${profile.lastUpdateUnix}:R>` : "N/A";

  return new EmbedBuilder()
    .setColor(0x2b7fff)
    .setTitle(`${profile.username} | TARC PROFILE`)
    .setDescription([
      `**Rank**`,
      `${profile.mainRankName || "Unknown"}`,
      ``,
      `**Divisions**`,
      `${divisionsText}`,
      ``,
      `**Stats**`,
      `XP: ${profile.xp ?? "N/A"}`,
      `Kills: ${profile.kills ?? "N/A"}`,
      `Playtime: ${formatCompactTime(profile.playTimeSeconds)}`,
      ``,
      `**Medals**`,
      `${getMedals(profile.userId)}`,
      ``,
      `**Info**`,
      `First Joined: ${joinedText}`,
      `Last Update: ${updatedText}`
    ].join("\n"));
}

const BLACKLIST_BOARD_ID = "BYYGQkyr";
const BLACKLIST_INFO_LIST_ID = "6ab8f41fbcd51cf6d596d6c0";
const BLACKLIST_LIST_LABELS = new Map([
  ["6ab8f41fbcd51cf6d596d6c1", "Universal Blacklist"],
  ["6ab8f5cabd0756e6232c63a4", "Universal Divisional Blacklist"],
  ["6ab8f5c87f803ffda64a01fb", "RI Blacklist"],
  ["6ab8f41fbcd51cf6d596d6c2", "Officer / HICOM Blacklist"]
]);
let blacklistCache = { expires: 0, cards: null };

async function getBlacklistBoardCards() {
  if (blacklistCache.cards && blacklistCache.expires > Date.now()) return blacklistCache.cards;
  const params = new URLSearchParams({
    filter: "open",
    fields: "id,name,desc,shortUrl,idList,closed"
  });
  // The current blacklist board is public; credentials are optional.
  if (process.env.TRELLO_API_KEY && process.env.TRELLO_TOKEN) {
    params.set("key", process.env.TRELLO_API_KEY);
    params.set("token", process.env.TRELLO_TOKEN);
  }
  const response = await fetch(`https://api.trello.com/1/boards/${BLACKLIST_BOARD_ID}/cards?${params}`, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: "application/json" }
  });
  if (!response.ok) throw new Error(`Trello HTTP ${response.status}`);
  const cards = await response.json();
  if (!Array.isArray(cards)) throw new Error("Invalid Trello response");
  blacklistCache = { expires: Date.now() + 2 * 60 * 1000, cards };
  return cards;
}

function trelloField(description, label) {
  const prefix = `${label.toLowerCase()}:`;
  for (const rawLine of String(description || "").split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^[-*]\s+/, "").replace(/\*{2}/g, "").trim();
    if (line.toLowerCase().startsWith(prefix)) return line.slice(prefix.length).trim();
  }
  return "";
}

function normalizeRobloxName(value) {
  return String(value || "").trim().replace(/^@/, "").toLowerCase();
}

function cleanBGCText(value, max = 120) {
  return String(value || "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/@/g, "@\u200b")
    .replace(/[*_`[\]<>]/g, "")
    .trim()
    .slice(0, max);
}

function findBlacklistRecords(cards, userId, username) {
  const id = String(userId);
  const user = normalizeRobloxName(username);
  const seen = new Set();
  const records = [];
  for (const card of cards) {
    if (!card || card.closed || card.idList === BLACKLIST_INFO_LIST_ID) continue;
    if (!BLACKLIST_LIST_LABELS.has(card.idList)) continue;
    const description = String(card.desc || "");
    const name = String(card.name || "");
    const declaredId = trelloField(description, "Roblox ID").match(/^\d+$/)?.[0] || "";
    const profileId = trelloField(description, "Roblox Profile").match(/roblox\.com\/users\/(\d+)/i)?.[1] || "";
    // An ID remains reliable even if the player later changes username.
    if (declaredId && profileId && declaredId !== profileId) continue;
    if (declaredId || profileId) {
      if ((declaredId || profileId) !== id) continue;
    } else {
      const declaredName = trelloField(description, "Roblox User");
      const titleName = name.split("|")[0]
        .replace(/\s+\bBL\s+from\b.*$/i, "")
        .replace(/\s*\([^)]*\)\s*$/, "").trim();
      if (normalizeRobloxName(declaredName || titleName) !== user) continue;
    }
    const recordId = String(card.id || card.shortUrl || name);
    if (seen.has(recordId)) continue;
    seen.add(recordId);

    const blFrom = `${name}\n${description}`.match(/\bBL\s+from\s+([^\r\n|.;]+)/i)?.[1]
      ?.replace(/\s+\b(?:for|because|due to)\b.*$/i, "").replace(/\*+$/g, "").trim();
    const heading = description.match(/^#\s+([^\r\n]+)/m)?.[1]?.trim();
    const category = blFrom ? `BL from ${cleanBGCText(blFrom, 60)}` :
      cleanBGCText(heading || BLACKLIST_LIST_LABELS.get(card.idList), 65);
    const reason = cleanBGCText(trelloField(description, "Reason"), 110);
    const url = /^https:\/\/trello\.com\/c\/[a-zA-Z0-9]+/.test(card.shortUrl || "")
      ? card.shortUrl : null;
    records.push({ category, reason, url });
  }
  return records;
}

function bgcRanks(groupRoles, groupsAvailable) {
  if (!groupsAvailable) return "Unavailable";
  const divisions = getDivisionsFromGroupRoles(groupRoles);
  const main = getMainGroupRoleFromGroupRoles(groupRoles);
  const rankLines = [
    `Main: ${cleanBGCText(main, 60)}`,
    ...divisions.filter(d => d.id !== MAIN_GROUP_ID)
      .map(d => `${cleanBGCText(d.name, 45)}: ${cleanBGCText(d.role, 60)}`)
  ];
  // Discord's -# markdown keeps rank details small without bullet decoration.
  const visible = rankLines.slice(0, 3);
  if (rankLines.length > visible.length) visible.push(`${rankLines.length - visible.length} more divisions`);
  return visible.map(line => `-# ${line}`).join("\n").slice(0, 1024);
}

async function resolveBGCInput(input) {
  const text = String(input || "").trim();
  const fromUrl = text.match(/roblox\.com\/users\/(\d+)/i)?.[1];
  const id = fromUrl || (/^\d+$/.test(text) ? text : "");
  return id ? resolveRobloxUserById(Number(id)) : resolveRobloxUser(text.replace(/^@/, ""));
}

async function buildBGCEmbed({ usernameInput, discordUser, guildId }) {
  let resolved = null;
  let verifiedDiscordId = null;
  if (usernameInput) resolved = await resolveBGCInput(usernameInput);
  if (discordUser) {
    const selectedLink = await getRoWifiByDiscordId(discordUser.id, guildId);
    if (!selectedLink?.robloxId) {
      return { error: "Couldn't verify a RoWifi-linked Roblox account for that Discord member." };
    }
    if (resolved && Number(selectedLink.robloxId) !== resolved.userId) {
      return { error: "That Roblox username and Discord member aren't linked to the same account." };
    }
    verifiedDiscordId = String(discordUser.id);
    if (!resolved) resolved = await resolveRobloxUserById(selectedLink.robloxId);
  }
  if (!resolved) return { error: "Couldn't find that Roblox user." };
  if (!verifiedDiscordId) {
    const link = await getRoWifiByRobloxId(resolved.userId, guildId);
    verifiedDiscordId = link?.discordId || null;
  }

  const results = await Promise.allSettled([
    getRobloxUserDetails(resolved.userId),
    getRobloxAvatarHeadshot(resolved.userId),
    getRobloxUserGroupRoles(resolved.userId),
    getRobloxSocialStats(resolved.userId),
    getRobloxBadgeCount(resolved.userId),
    getDiscordBanStatus(guildId, verifiedDiscordId),
    getBlacklistBoardCards()
  ]);
  const value = (index, fallback = null) => results[index].status === "fulfilled" ? results[index].value : fallback;
  const userDetails = value(0);
  if (!userDetails) return { error: "Couldn't retrieve this Roblox account. Please try again." };

  const avatarUrl = value(1);
  const groupsAvailable = results[2].status === "fulfilled";
  const groupRoles = value(2, []);
  const social = value(3, {});
  const badges = value(4, { count: null, status: "Unavailable" });
  const discordBan = value(5, { available: false, banned: false });
  const blacklistAvailable = results[6].status === "fulfilled";
  const blacklistRecords = blacklistAvailable ? findBlacklistRecords(value(6, []), resolved.userId, resolved.username) : [];
  const cachedProfile = getCachedProfileByResolvedUser(resolved);
  const gameHistoryAvailable = Array.isArray(cachedProfile?.punishments);
  const gamePunishments = gameHistoryAvailable
    ? cachedProfile.punishments.filter(item => item !== null && item !== "") : [];
  const punishmentCount = gamePunishments.length + blacklistRecords.length;
  const divisions = groupsAvailable ? getDivisionsFromGroupRoles(groupRoles) : [];
  const mainRank = groupsAvailable ? getMainGroupRoleFromGroupRoles(groupRoles) : "";
  const mainRankNumber = groupsAvailable ? getMainGroupRankNumber(groupRoles) : 0;
  const createdAt = new Date(userDetails.created);
  const ageDays = Number.isNaN(createdAt.getTime()) ? null :
    Math.max(0, Math.floor((Date.now() - createdAt.getTime()) / 86400000));

  const severe = [];
  const review = [];
  const missing = [];
  if (userDetails.isBanned) severe.push("Roblox account banned");
  if (discordBan.banned) severe.push("Discord server ban");
  if (gamePunishments.length) review.push(`${gamePunishments.length} reported game punishment record${gamePunishments.length === 1 ? "" : "s"}`);
  if (ageDays !== null && ageDays < 90) review.push("Roblox account under 90 days old");
  else if (ageDays !== null && ageDays < 365) review.push("Roblox account under one year old");
  if (groupsAvailable && !isMultiMainAllowed(mainRank, mainRankNumber)) {
    const mainDivisions = getMainDivisionsOnly(divisions);
    if (mainDivisions.length > 1) review.push(`Member of ${mainDivisions.length} main divisions`);
  }

  if (!groupsAvailable) missing.push("group ranks");
  if (results[3].status !== "fulfilled" || social.friends == null) missing.push("friends");
  // Badge inventories can be restricted by the player's Roblox privacy settings.
  // That should not turn an otherwise valid background check into "Incomplete".
  if (verifiedDiscordId && !discordBan.available) missing.push("Discord ban status");
  if (!blacklistAvailable) missing.push("Trello blacklists");
  if (ageDays === null) missing.push("account creation date");

  const status = (severe.length || blacklistRecords.length) ? "Flagged"
    : review.length ? "Review" : missing.length ? "Partial" : "Clear";
  const evidence = [
    ...blacklistRecords.slice(0, 4).map(record => {
      const label = record.url ? `[${record.category}](${record.url})` : record.category;
      return `${label}${record.reason ? ` — ${record.reason}` : ""}`;
    }),
    ...(blacklistRecords.length > 4 ? [`${blacklistRecords.length - 4} more blacklist records`] : []),
    ...severe,
    ...review
  ];
  const missingNote = missing.length ? `\n-# Checks unavailable: ${missing.join(", ")}` : "";
  // Trello blacklist cards are counted even without any in-game cache.
  const punishmentValue = blacklistAvailable || gameHistoryAvailable
    ? `${punishmentCount} found`
    : "Unavailable";

  const embed = new EmbedBuilder()
    .setColor(0x2b7fff)
    .setTitle(resolved.username)
    .setURL(`https://www.roblox.com/users/${resolved.userId}/profile`)
    .setDescription(`Background Check  |  **${status}**${missingNote}`)
    .addFields(
      { name: "Account Age", value: formatAccountAge(userDetails.created), inline: true },
      { name: "Friends", value: social.friends == null ? "Unavailable" : formatNumber(social.friends), inline: true },
      { name: "Badges", value: badges?.count == null ? (badges?.status || "Unavailable") : `${formatNumber(badges.count)} public`, inline: true },
      { name: "Playtime", value: cachedProfile?.playTimeSeconds == null ? "Not synced" : formatCompactTime(cachedProfile.playTimeSeconds), inline: true },
      { name: "Kills", value: cachedProfile?.kills == null ? "Not synced" : formatNumber(cachedProfile.kills), inline: true },
      { name: "Punishments", value: punishmentValue, inline: true },
      { name: "Ranks", value: bgcRanks(groupRoles, groupsAvailable) }
    )
    .setFooter({ text: `Roblox ID: ${resolved.userId}` });
  if (evidence.length) embed.addFields({ name: "Background", value: evidence.join("\n").slice(0, 1024) });
  if (avatarUrl) embed.setThumbnail(avatarUrl);
  return { embed };
}
async function buildChainOfCommandEmbed() {
  const rolesData = await fetchJson(`https://groups.roblox.com/v1/groups/${ROBLOX_GROUP_ID}/roles`);
  const roles = rolesData?.roles || [];
  const lines = [];

  for (const roleName of CHAIN_OF_COMMAND_ROLES) {
    const role = roles.find((r) => String(r.name).toLowerCase() === roleName.toLowerCase());
    if (!role) {
      lines.push(`**${roleName}:** Role not found`);
      continue;
    }

    try {
      const users = await fetchJson(
        `https://groups.roblox.com/v1/groups/${ROBLOX_GROUP_ID}/roles/${role.id}/users?limit=100&sortOrder=Asc`
      );
      const names = (users?.data || []).map((u) => u.username || u.name).filter(Boolean);
      lines.push(`**${roleName}:** ${names.length > 0 ? names.join(", ") : "Vacant"}`);
    } catch {
      lines.push(`**${roleName}:** Could not fetch`);
    }
  }

  return applyCommandImage(
    new EmbedBuilder()
      .setColor(0x2b7fff)
      .setTitle("TARC Chain of Command")
      .setDescription(lines.join("\n"))
      .setFooter({ text: "Pulled from Roblox group roles" })
  );
}

// ==================== ROUTES ====================
app.get("/", (req, res) => res.status(200).send("TARC profile bot running"));

app.post("/roblox-blacklist/snapshot", async (req,res)=>{
  try{const snapshot=await blacklistSnapshot(req.body?.secret);if(!snapshot)return res.status(401).json({error:"Unauthorized"});res.set("Cache-Control","no-store");return res.json(snapshot);}catch(e){console.error("[BLACKLIST SNAPSHOT]",e);return res.status(503).json({error:"Blacklist unavailable"});}
});

app.get("/health", (req, res) => {
  res.status(200).json({
    ok: true,
    cacheSize: profileCache.size
  });
});

app.get("/ingest", (req, res) => {
  res.status(200).json({ ok: true, route: "ingest-get" });
});

app.post("/ingest", (req, res) => {
  try {
    const body = req.body || {};

    if (body.secret !== SHARED_SECRET) {
      console.warn("[INGEST] Invalid secret");
      return res.status(401).json({ error: "Invalid secret" });
    }

    if (body.loaded !== true) {
      return res.status(200).json({ ok: true, skipped: true, reason: "NotLoaded" });
    }

    const userId = Number(body.userId);
    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(400).json({ error: "Bad userId" });
    }

    const username = String(body.username || `UserId:${userId}`);
    const now = unixNow();
    const existing = profileCache.get(userId);

    const profile = {
      userId,
      username,
      xp: body.xp !== undefined ? Number(body.xp) : (existing?.xp ?? null),
      kills: body.kills !== undefined ? Number(body.kills) : (existing?.kills ?? null),
      playTimeSeconds: body.playTimeSeconds !== undefined ? Number(body.playTimeSeconds) : (existing?.playTimeSeconds ?? null),
      cash: body.cash !== undefined ? Number(body.cash) : (existing?.cash ?? null),
      mainRankName: String(body.mainRankName || existing?.mainRankName || "Unknown"),
      divisions: Array.isArray(body.divisions) ? body.divisions : (existing?.divisions || []),
      punishments: Array.isArray(body.punishments) ? body.punishments : (existing?.punishments ?? null),
      firstJoinUnix: existing?.firstJoinUnix || (body.firstJoinUnix ? Number(body.firstJoinUnix) : now),
      lastUpdateUnix: now
    };

    profileCache.set(userId, profile);
    usernameToUserId.set(username.toLowerCase(), userId);
    queueProfileSave();

    console.log(`[INGEST] Stored ${username} (${userId}) XP=${profile.xp}`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("[INGEST] ERROR:", err);
    return res.status(500).json({ error: "Server error", details: String(err?.message || err) });
  }
});


// ==================== ROBLOX ACTION API ====================
// Roblox polls these routes to claim Discord-created XP / Star Creator actions.
app.get("/roblox-actions/health", (req, res) => {
  cleanExpiredActions();

  let queued = 0;
  let claimed = 0;
  let completed = 0;

  for (const action of discordActionQueue.values()) {
    if (action.status === "queued") queued += 1;
    else if (action.status === "claimed") claimed += 1;
    else if (action.status === "completed") completed += 1;
  }

  res.status(200).json({ ok: true, queued, claimed, completed });
});

app.post("/roblox-actions/poll", (req, res) => {
  try {
    const body = req.body || {};

    if (body.secret !== SHARED_SECRET) {
      return res.status(401).json({ error: "Invalid secret" });
    }

    cleanExpiredActions();

    const now = Date.now();
    const limit = Math.max(1, Math.min(20, Number(body.limit) || 10));
    const jobId = String(body.jobId || "unknown");
    const actions = [];

    for (const action of discordActionQueue.values()) {
      if (actions.length >= limit) break;
      if (action.status !== "queued") continue;
      if (action.expiresAt <= now) continue;

      action.status = "claimed";
      action.claimedUntil = now + ACTION_CLAIM_MS;
      action.claimedByJobId = jobId;
      action.claimedAt = now;

      actions.push({
        id: action.id,
        type: action.type,
        operation: action.operation,
        userId: action.userId,
        username: action.username,
        amount: action.amount,
        reason: action.reason
      });
    }

    return res.status(200).json({ ok: true, actions });
  } catch (err) {
    console.error("[ROBLOX ACTIONS] Poll failed:", err);
    return res.status(500).json({ error: "Poll failed" });
  }
});

app.post("/roblox-actions/complete", async (req, res) => {
  try {
    const body = req.body || {};

    if (body.secret !== SHARED_SECRET) {
      return res.status(401).json({ error: "Invalid secret" });
    }

    const actionId = String(body.actionId || "");
    const action = discordActionQueue.get(actionId);

    if (!action) {
      return res.status(404).json({ error: "Action not found or expired" });
    }

    // Ignore duplicate completion reports safely.
    if (action.status === "completed") {
      return res.status(200).json({ ok: true, duplicate: true });
    }

    const reportingJobId = String(body.jobId || "unknown");
    if (action.claimedByJobId && action.claimedByJobId !== reportingJobId) {
      return res.status(409).json({ error: "Action was claimed by another server" });
    }

    action.status = "completed";
    action.completedAt = Date.now();
    action.result = {
      success: body.success === true,
      message: String(body.message || ""),
      oldValue: body.oldValue ?? null,
      newValue: body.newValue ?? null,
      jobId: reportingJobId
    };

    const resultColor = action.result.success ? 0x31c48d : 0xff3b30;
    await sendActionAudit(
      { user: { id: action.requestedByDiscordId } },
      `${action.type === "xp" ? "XP" : "Star Creator"} Action Completed`,
      [
        `**Target:** ${action.username} (${action.userId})`,
        `**Action:** ${action.operation}`,
        action.amount != null ? `**Amount:** ${action.amount}` : null,
        `**Success:** ${action.result.success ? "Yes" : "No"}`,
        action.result.oldValue != null ? `**Old value:** ${action.result.oldValue}` : null,
        action.result.newValue != null ? `**New value:** ${action.result.newValue}` : null,
        `**Message:** ${action.result.message || "No message"}`,
        `**Reason:** ${action.reason}`,
        `**Requested by:** <@${action.requestedByDiscordId}>`
      ].filter(Boolean).join("\n"),
      resultColor
    );

    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("[ROBLOX ACTIONS] Completion failed:", err);
    return res.status(500).json({ error: "Completion failed" });
  }
});

// ==================== DISCORD ====================
const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.DirectMessages, GatewayIntentBits.MessageContent]
});

function setBotStatus() {
  if (!client.user) return;
  client.user.setPresence({
    activities: [{ name: BOT_STATUS_TEXT, type: BOT_STATUS_TYPE }],
    status: "online"
  });
}

function getGlobalAskCommand() {
  const command = new SlashCommandBuilder()
    .setName("ask")
    .setDescription("Ask the TARC Assistant a question")
    .addStringOption(option =>
      option
        .setName("question")
        .setDescription("Your TARC-related question")
        .setRequired(true)
        .setMaxLength(1000)
    )
    .toJSON();

  // /ask is the one command that is deliberately available everywhere.
  // 0 = server install, 1 = user install.
  // 0 = server channel, 1 = bot DM, 2 = private/group DM.
  command.integration_types = [0, 1];
  command.contexts = [0, 1, 2];
  command.dm_permission = true;

  return command;
}


function makeEverywhereCommand(command) {
  const json = command.toJSON();
  // Deliberately identical to /ask's working User Install configuration.
  json.integration_types = [0, 1];
  json.contexts = [0, 1, 2];
  json.dm_permission = true;
  return json;
}

function getGlobalTeachCommand() {
  return makeEverywhereCommand(
    new SlashCommandBuilder()
      .setName("teach")
      .setDescription("Owner-only: teach a TARC fact or an exact code phrase")
      .addStringOption(o => o.setName("information").setDescription("A fact or instruction to save for /ask").setRequired(false).setMaxLength(1500))
      .addStringOption(o => o.setName("trigger").setDescription("Exact phrase for a custom reply").setRequired(false).setMaxLength(240))
      .addStringOption(o => o.setName("response").setDescription("Exact response to that phrase").setRequired(false).setMaxLength(1750))
      .addStringOption(o => o.setName("topic").setDescription("Category for a saved fact").setRequired(false).setMaxLength(80))
      .addStringOption(o => o.setName("visibility").setDescription("Whether a saved fact can be used by /ask").setRequired(false).addChoices(
        { name: "Public / usable by ask", value: "public" },
        { name: "Private / not used by ask", value: "private" }
      ))
  );
}

function getGlobalGameCommands() {
  return [
    ...getGlobalGalacticCommands(),
    makeEverywhereCommand(
      new SlashCommandBuilder()
        .setName("quiz")
        .setDescription("Start a TARC game quiz")
        .addUserOption(option =>
          option
            .setName("opponent")
            .setDescription("Optional player to challenge")
            .setRequired(false)
        )
    ),
    makeEverywhereCommand(
      new SlashCommandBuilder()
        .setName("quizleaderboard")
        .setDescription("Open the TARC game leaderboard")
    )
  ];
}

function getSlashCommands() {
  return [
    ...getEventCommands(),
    ...getChannelFormatCommands(),
    ...getEmbedCommands(),
    ...["bgc", "bgcheck"].map(name =>
      new SlashCommandBuilder()
        .setName(name)
        .setDescription("Run a TARC background check")
        .addStringOption(option => option.setName("username").setDescription("Roblox username, ID, or profile URL").setRequired(false))
        .addUserOption(option => option.setName("member").setDescription("Discord user to check through RoWifi").setRequired(false))
        .toJSON()
    ),

    new SlashCommandBuilder()
      .setName("groupstats")
      .setDescription("Show TARC Discord, Roblox group, and game stats")
      .toJSON(),

    new SlashCommandBuilder()
      .setName("viewxp")
      .setDescription("Show your own cached XP using your Discord nickname")
      .toJSON(),

    new SlashCommandBuilder()
      .setName("ranks")
      .setDescription("Show TARC XP rank requirements")
      .toJSON(),

    new SlashCommandBuilder()
      .setName("quote")
      .setDescription("Generate a random Star Wars quote")
      .toJSON(),

    new SlashCommandBuilder()
      .setName("links")
      .setDescription("Show useful TARC links")
      .toJSON(),

    new SlashCommandBuilder()
      .setName("chainofcommand")
      .setDescription("Show TARC high command from Roblox group roles")
      .toJSON(),

    new SlashCommandBuilder()
      .setName("verify")
      .setDescription("How to verify with RoWifi")
      .toJSON(),

    new SlashCommandBuilder()
      .setName("xp")
      .setDescription("Add or remove up to 2 XP from Roblox users")
      .addStringOption(option =>
        option
          .setName("action")
          .setDescription("Whether to add or remove XP")
          .setRequired(true)
          .addChoices(
            { name: "Add", value: "add" },
            { name: "Remove", value: "remove" }
          )
      )
      .addStringOption(option =>
        option
          .setName("usernames")
          .setDescription("Roblox usernames separated by commas")
          .setRequired(true)
      )
      .addIntegerOption(option =>
        option
          .setName("amount")
          .setDescription("XP per user (maximum 2)")
          .setRequired(true)
          .setMinValue(1)
          .setMaxValue(MAX_XP_PER_TARGET)
      )
      .addStringOption(option =>
        option
          .setName("reason")
          .setDescription("Reason for this XP change")
          .setRequired(true)
          .setMaxLength(300)
      )
      .toJSON(),

    new SlashCommandBuilder()
      .setName("starcreator")
      .setDescription("Give or remove the permanent Star Creator tag")
      .addStringOption(option =>
        option
          .setName("action")
          .setDescription("Whether to give or remove the tag")
          .setRequired(true)
          .addChoices(
            { name: "Give", value: "give" },
            { name: "Remove", value: "remove" }
          )
      )
      .addStringOption(option =>
        option
          .setName("usernames")
          .setDescription("Roblox usernames separated by commas")
          .setRequired(true)
      )
      .addStringOption(option =>
        option
          .setName("reason")
          .setDescription("Reason for this change")
          .setRequired(true)
          .setMaxLength(300)
      )
      .toJSON(),

    new SlashCommandBuilder()
      .setName("promote")
      .setDescription("Promote a Roblox user to an exact TARC group rank name")
      .addStringOption(option => option.setName("username").setDescription("Exact Roblox username").setRequired(true))
      .addStringOption(option => option.setName("rank").setDescription("Exact Roblox group rank name").setRequired(true))
      .toJSON(),

    new SlashCommandBuilder()
      .setName("demote")
      .setDescription("Demote a Roblox user to an exact TARC group rank name")
      .addStringOption(option => option.setName("username").setDescription("Exact Roblox username").setRequired(true))
      .addStringOption(option => option.setName("rank").setDescription("Exact Roblox group rank name").setRequired(true))
      .toJSON(),

    new SlashCommandBuilder()
      .setName("rmp")
      .setDescription("Give one Discord member RMP and remove old enlisted roles")
      .addUserOption(option => option.setName("member").setDescription("Discord member to update").setRequired(true))
      .toJSON(),

    new SlashCommandBuilder()
      .setName("rmpall")
      .setDescription("Consolidate all old enlisted Discord roles into RMP")
      .addStringOption(option => option.setName("confirmation").setDescription("Type CONFIRM to run the server-wide update").setRequired(true))
      .toJSON(),

    // Player game/quiz commands are registered globally above. Registering the
    // same names in a guild creates two entries in Discord's slash picker.
    // Keep only the main-server ownership control as a guild command.
    ...getGuildGalacticCommands(),

    new SlashCommandBuilder()
      .setName("help")
      .setDescription("Show all TARC Bot commands")
      .toJSON()
  ];
}


function humanizeCommandDescription(command) {
  const name = String(command?.name || "").trim();
  const description = String(command?.description || "").trim();
  if (!name) return null;
  return `**/${name}**  ${description || "TARC Bot command"}`;
}

function getHelpCommandLines() {
  const allCommands = [getGlobalAskCommand(), getGlobalTeachCommand(), ...getGlobalGameCommands(), ...getSlashCommands()];
  const seen = new Set();
  const lines = [];

  for (const command of allCommands) {
    if (!command?.name || seen.has(command.name)) continue;
    seen.add(command.name);
    const line = humanizeCommandDescription(command);
    if (line) lines.push(line);
  }

  return lines;
}

client.once(Events.ClientReady, async () => {
  console.log(`[DISCORD] Logged in as ${client.user.tag}`);
  startGalacticScheduler(client);

  setBotStatus();
  setInterval(setBotStatus, 5 * 60 * 1000);

  try {
    const commands = getSlashCommands();
    const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

    // Global/User Install commands must be one authoritative set.
    // Bulk overwrite prevents a restart from leaving /ask registered while one
    // of the game commands silently fails or becomes stale.
    const globalCommands = [getGlobalAskCommand(), getGlobalTeachCommand(), getServerScanCommand(), ...getBsaCommands(), getBsaFormatCommand(), ...getRegimentalCommands(), getRtrReworkCommand(), getUksfReworkCommand(), ...getGlobalGameCommands(), ...getBlacklistCommands()];
    const registeredGlobalCommands = await rest.put(
      Routes.applicationCommands(CLIENT_ID),
      { body: globalCommands }
    );
    console.log("[DISCORD] Global commands confirmed:", registeredGlobalCommands.map(command =>
      `${command.name} integrations=${JSON.stringify(command.integration_types || [])} contexts=${JSON.stringify(command.contexts || [])}`
    ).join(" | "));

    for (const guildId of GUILD_IDS) {
      // The scanner is a single global Guild Install command, so it works in
      // all guilds containing this bot. Do not register a duplicate locally.
      await rest.put(Routes.applicationGuildCommands(CLIENT_ID, guildId), { body: commands });
      console.log(`[DISCORD] Guild slash commands registered for ${guildId}`);
    }

    if (!GUILD_IDS.length) {
      console.warn("[DISCORD] No GUILD_ID or GUILD_IDS configured.");
    }
  } catch (err) {
    console.error("[DISCORD] Command registration failed:", err);
  }

  // The new temporary formatter must be visible in BSA without waiting for
  // Discord's global-command propagation. POST upserts only this single
  // command in the exact configured BSA guild. It neither bulk-overwrites
  // existing guild commands nor touches the protected main TARC guild.
  // Register /scan roles directly in BSA for immediate availability (no global propagation wait).
  const bsaRolesGuildId = String(process.env.BSA_GUILD_ID || "").trim();
  if (/^\d{17,20}$/.test(bsaRolesGuildId) &&
      bsaRolesGuildId !== String(process.env.TARC_MAIN_GUILD_ID || GUILD_ID)) {
    try {
      const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
      const command = getScanRolesCommand();
      delete command.integration_types;
      delete command.contexts;
      delete command.dm_permission;
      await rest.post(Routes.applicationGuildCommands(CLIENT_ID, bsaRolesGuildId), { body: command });
      console.log("[SCAN ROLES] BSA guild command registered.");
    } catch (error) {
      console.error("[SCAN ROLES] Guild registration failed:", String(error?.code || error?.status || "unknown"));
    }
  } else {
    console.warn("[SCAN ROLES] BSA guild registration skipped: BSA_GUILD_ID missing or protected.");
  }

  const bsaFormatRegistration = getBsaGuildFormatRegistration();
  if (bsaFormatRegistration) {
    try {
      const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
      const route = Routes.applicationGuildCommands(CLIENT_ID, bsaFormatRegistration.guildId);
      const registered = await rest.post(route, { body: bsaFormatRegistration.command });
      const current = await rest.get(route);
      const verified = Array.isArray(current) &&
        current.some(c => c.id === registered.id && c.name === "bsa-format");
      if (!verified) throw new Error("Command not found in BSA guild registration after upsert");
      console.log("[BSA FORMAT] Guild-specific /bsa-format registration confirmed for configured BSA guild.");
    } catch (err) {
      console.error("[BSA FORMAT] Guild-specific command registration failed; code:",
        String(err?.code || err?.status || "unknown"));
    }
  } else {
    console.warn("[BSA FORMAT] Guild command not registered: BSA owner, target or protected TARC ID configuration invalid.");
  }

  // The new regimental servers have no predetermined IDs. Only register
  // instant guild commands if this Discord account owns the guild and its ID
  // is not the live TARC server, main BSA server, or any scanned TARC source.
  const regimentRest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
  for (const guild of client.guilds.cache.values()) {
    try {
      const result = await registerRegimentalGuildCommands(regimentRest,CLIENT_ID,guild);
      if(result.registered) console.log("[BSA REGIMENT] Commands registered in safe owner guild: "+result.guildId);
    } catch(e){
      console.error("[BSA REGIMENT] Guild command registration failed; code:",
        String(e?.code||e?.status||"unknown"));
    }
  }

  // Temporary, role-only RTR command. Register it in ONE explicitly
  // configured existing RTR guild, never through an all-guild bulk PUT.
  const rtrGuild = client.guilds.cache.get(String(process.env.BSA_RTR_GUILD_ID || ""));
  if (rtrGuild) {
    try {
      const result=await registerRtrRoleOnlyGuildCommand(regimentRest,CLIENT_ID,rtrGuild);
      if(result.registered)
        console.log("[BSA RTR] Role-only command registered in configured RTR guild.");
      else console.warn("[BSA RTR] Registration blocked:",result.reason);
    } catch(e) {
      console.error("[BSA RTR] Scoped registration failed:",String(e?.code||e?.status||"unknown"));
    }
  } else {
    console.warn("[BSA RTR] Set BSA_RTR_GUILD_ID to the exact existing RTR server ID to enable the role-only command there.");
  }

  // Exact verified UKSF guild, as provided by the owner in the Nov 23 scan.
  // No global server rebuild and no new Railway guild-ID variable required.
  const uksfGuild=client.guilds.cache.get(UKSF_GUILD_ID);
  if(uksfGuild){
    try{
      const registered=await registerUksfReworkGuildCommand(regimentRest,CLIENT_ID,uksfGuild);
      if(registered.registered)console.log("[UKSF REWORK] Scoped command ready in verified UKSF guild.");
      else console.warn("[UKSF REWORK] Registration blocked:",registered.reason);
    }catch(e){
      console.error("[UKSF REWORK] Registration failed; code:",String(e?.code||e?.status||"unknown"));
    }
  }
});

client.on(Events.GuildCreate, async guild => {
  try {
    const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);
    const result = await registerRegimentalGuildCommands(rest,CLIENT_ID,guild);
    if(result.registered) console.log("[BSA REGIMENT] Commands registered after invite: "+result.guildId);
    if(guild.id===String(process.env.BSA_RTR_GUILD_ID||"")) {
      const rtr=await registerRtrRoleOnlyGuildCommand(rest,CLIENT_ID,guild);
      if(rtr.registered)console.log("[BSA RTR] Scoped role-only command registered after invite.");
    }
    if(guild.id===UKSF_GUILD_ID) {
      const uksf=await registerUksfReworkGuildCommand(rest,CLIENT_ID,guild);
      if(uksf.registered)console.log("[UKSF REWORK] Scoped command registered after invite.");
    }
  } catch(e) {
    console.error("[BSA REGIMENT] New guild registration failed; code:",
      String(e?.code||e?.status||"unknown"));
  }
});

// /ask can be continued by replying to the bot in servers/regular bot DMs.
// In group DMs, Discord user-installed apps receive interactions but not normal
// chat message events. The Continue button + modal is the supported alternative.
const assistantReplyBusy = new Set();
const assistantMessages = new Map();
const ASSISTANT_MESSAGE_TTL_MS = 2 * 60 * 60 * 1000;

function askContinueRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId("tarc_ask_continue").setLabel("Continue conversation").setStyle(ButtonStyle.Secondary)
  );
}

function rememberAssistantMessage(message, question, answer) {
  if (!message?.id) return;
  const now = Date.now();
  for (const [id, entry] of assistantMessages) {
    if (now - entry.at > ASSISTANT_MESSAGE_TTL_MS) assistantMessages.delete(id);
  }
  assistantMessages.set(message.id, {
    question: String(question || "").slice(0, 1000),
    answer: String(answer || "").slice(0, 1950),
    channelId: message.channelId,
    at: now
  });
  if (assistantMessages.size > 600) assistantMessages.delete(assistantMessages.keys().next().value);
}

client.on(Events.MessageCreate, async message => {
  if (message.author.bot || !message.reference?.messageId || !message.content?.trim()) return;
  const key = message.author.id + ":" + message.channelId;
  if (assistantReplyBusy.has(key)) return;
  try {
    const referenced = await message.fetchReference().catch(() => null);
    if (!referenced || referenced.author?.id !== client.user.id) return;
    const previous = assistantMessages.get(referenced.id);
    const isAsk = referenced.interactionMetadata?.name === "ask" || referenced.interaction?.commandName === "ask";
    const isFollowUp = referenced.content?.startsWith("🤖 ");
    if (!previous && !isAsk && !isFollowUp) return;
    assistantReplyBusy.add(key);
    await message.channel.sendTyping().catch(() => {});
    const question = message.content.slice(0, 1000);
    const replyContext = previous
      ? `Previous question: ${previous.question}\nPrevious answer: ${previous.answer}`
      : String(referenced.content || "").slice(0, 1600);
    const answer = await askTarcAssistant({
      question,
      interaction: { user: message.author, channelId: message.channelId, guildId: message.guildId },
      client,
      replyContext
    });
    const sent = await message.reply({
      content: "🤖 " + String(answer).slice(0, 1950),
      components: [askContinueRow()],
      allowedMentions: { repliedUser: false, parse: [] }
    });
    rememberAssistantMessage(sent, question, answer);
  } catch (error) {
    console.error("[ASK REPLY]", error);
    await message.reply({ content: "I couldn't answer that just now. Try again shortly.", allowedMentions: { repliedUser: false, parse: [] } }).catch(() => {});
  } finally {
    assistantReplyBusy.delete(key);
  }
});

// UKSF role identity: when leadership assigns a confirmed SAS/SRR rank,
// give its persistent tag. Never automatically promote/switch/delete a rank.
client.on(Events.GuildMemberUpdate, async (before,after) => {
  if(after.guild?.id!==UKSF_GUILD_ID)return;
  try{
    const status=await syncUksfBranchTag(before,after);
    if(status?.conflict)console.warn("[UKSF BRANCH] Manual review:",status.conflict);
  }catch(e){
    console.error("[UKSF BRANCH] Sync rejected:",String(e?.code||e?.status||"unknown"));
  }
});

client.on(Events.InteractionCreate, async interaction => {
  if (await handleUksfReworkInteraction(interaction)) return;
  if (await handleRtrRoleOnlyInteraction(interaction)) return;
  if (await handleRegimentalInteraction(interaction)) return;
  if (await handleBsaFormatInteraction(interaction)) return;
  if (await handleBsaInteraction(interaction)) return;
  if (await handleScanRolesInteraction(interaction)) return;
  if (await handleServerScanInteraction(interaction)) return;
  if (await handleEmbedInteraction(interaction)) return;
  if (await handleBlacklistInteraction(interaction)) return;
  if (await handleWorldInteraction(interaction)) return;
  if (await handleChannelFormatInteraction(interaction)) return;
  if (await handleEventInteraction(interaction)) return;
  try {
    if (await handleGalacticInteraction(interaction, { isGameOwner: hasGameOwnerAccess })) return;
    if (await handleGameInteraction(interaction, { isGameOwner: hasGameOwnerAccess })) return;
  } catch (err) {
    const action = String(interaction.customId || interaction.commandName || "game").split(":").slice(0,2).join(":");
    const errorId = randomUUID().slice(0, 8);
    console.error(`[TARC GAME] Interaction failed [${errorId}] action=${action} user=${interaction.user?.id || "unknown"}:`, err);
    const payload = {
      content: `This action didn't display correctly. Open /game to check your current cards and Credits, then try again. Error ID: \`${errorId}\``,
      ephemeral: true
    };
    try {
      if (interaction.deferred || interaction.replied) await interaction.followUp(payload);
      else await interaction.reply(payload);
    } catch {}
    return;
  }

  if (interaction.isButton() && interaction.customId === "tarc_ask_continue") {
    try {
      const modal = new ModalBuilder()
        .setCustomId(`tarc_ask_followup:${interaction.message.id}`)
        .setTitle("TARC Assistant")
        .addComponents(
          new ActionRowBuilder().addComponents(
            new TextInputBuilder()
              .setCustomId("question")
              .setLabel("Your follow-up question")
              .setPlaceholder("Ask about TARC or continue the conversation")
              .setStyle(TextInputStyle.Paragraph)
              .setRequired(true)
              .setMaxLength(1000)
          )
        );
      return await interaction.showModal(modal);
    } catch (error) {
      console.error("[ASK CONTINUE BUTTON]", error);
      if (!interaction.replied && !interaction.deferred) return interaction.reply({ content: "Couldn't open the question form. Try /ask again.", ephemeral: true });
    }
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith("tarc_ask_followup:")) {
    try {
      const previousId = interaction.customId.slice("tarc_ask_followup:".length);
      const previous = assistantMessages.get(previousId);
      const question = interaction.fields.getTextInputValue("question").trim();
      await interaction.deferReply();
      const replyContext = previous
        ? `Previous question: ${previous.question}\nPrevious answer: ${previous.answer}`
        : String(interaction.message?.content || "").slice(0, 1600);
      const answer = await askTarcAssistant({ question, interaction, client, replyContext });
      const sent = await interaction.editReply({
        content: String(answer).slice(0, 1950),
        components: [askContinueRow()],
        allowedMentions: { parse: [] }
      });
      rememberAssistantMessage(sent, question, answer);
    } catch (error) {
      console.error("[ASK CONTINUE MODAL]", error);
      const payload = { content: "I couldn't continue that conversation. Please try /ask again.", allowedMentions: { parse: [] } };
      if (interaction.deferred || interaction.replied) await interaction.editReply(payload).catch(() => {});
      else await interaction.reply({ ...payload, ephemeral: true }).catch(() => {});
    }
    return;
  }

  if (!interaction.isChatInputCommand()) return;

  if (interaction.commandName === "ask") {
    try {
      const question = interaction.options.getString("question", true).trim();
      await interaction.deferReply();

      const answer = await askTarcAssistant({
        question,
        interaction,
        client
      });

      const sent = await interaction.editReply({
        content: answer,
        components: [askContinueRow()],
        allowedMentions: { parse: [] }
      });
      rememberAssistantMessage(sent, question, answer);
      return;
    } catch (err) {
      console.error("[DISCORD] /ask failed:", err);
      const message = "I couldn't reach the TARC Assistant right now. Please try again shortly.";
      if (interaction.deferred || interaction.replied) {
        return interaction.editReply({ content: message });
      }
      return interaction.reply({ content: message, ephemeral: interaction.inGuild() });
    }
  }

  if (interaction.commandName === "teach") {
    try {
      // Verify the actual owner of the main TARC server, even when this
      // user-installed command is run in a personal DM or group DM.
      const mainGuildId = String(process.env.TARC_MAIN_GUILD_ID || GUILD_ID || GUILD_IDS[0] || "");
      const mainGuild = mainGuildId ? await client.guilds.fetch(mainGuildId).catch(() => null) : null;
      if (!mainGuild || String(mainGuild.ownerId) !== String(interaction.user.id)) {
        return interaction.reply({
          content: "Only the owner of the main TARC server can use /teach.",
          ephemeral: true,
          allowedMentions: { parse: [] }
        });
      }

      const information = interaction.options.getString("information")?.trim() || "";
      const trigger = interaction.options.getString("trigger")?.trim() || "";
      const response = interaction.options.getString("response")?.trim() || "";
      const topic = interaction.options.getString("topic")?.trim() || "general";
      const visibility = interaction.options.getString("visibility") || "public";
      if ((!information && (!trigger || !response)) || (information && (trigger || response))) {
        return interaction.reply({ content: "Enter **information** for a saved fact, or both **trigger** and **response** for a code word.", ephemeral: true });
      }
      if ((trigger || response) && visibility === "private") {
        return interaction.reply({ content: "Code words are designed to respond in /ask. Use the default Public visibility.", ephemeral: true });
      }

      await interaction.deferReply({ ephemeral: true });
      const entry = await teachTarcAssistant({ information, trigger, response, topic, visibility, interaction });
      if (entry.trigger) {
        return interaction.editReply({
          content: `Code phrase saved. When someone asks **${entry.trigger.replace(/[*_~]/g, "")}**, /ask will return your custom response (case and punctuation don't matter).\nID: \`${entry.id}\``,
          allowedMentions: { parse: [] }
        });
      }
      return interaction.editReply({
        content: `Taught the assistant under **${entry.topic}** (${entry.visibility}).\nID: \`${entry.id}\`\n\n${entry.visibility === "public" ? "This information can now be used by /ask." : "This was saved as a private note and will not be exposed through /ask."}`,
        allowedMentions: { parse: [] }
      });
    } catch (err) {
      console.error("[DISCORD] /teach failed:", err);
      const message = String(err?.message || "The teaching could not be saved.");
      return interaction.deferred
        ? interaction.editReply({ content: message, allowedMentions: { parse: [] } })
        : interaction.reply({ content: message, ephemeral: true, allowedMentions: { parse: [] } });
    }
  }

  if (interaction.commandName === "xp") {
    try {
      if (!memberHasRole(interaction, OFFICER_PERMISSION_ROLE_ID)) {
        return interaction.reply({
          content: "You need the **Officer Permission** role to use this command.",
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      const operation = interaction.options.getString("action", true);
      const amount = interaction.options.getInteger("amount", true);
      const reason = interaction.options.getString("reason", true).trim();
      const usernames = parseUsernameList(interaction.options.getString("usernames", true));

      if (amount < 1 || amount > MAX_XP_PER_TARGET) {
        return interaction.editReply(`Amount must be between 1 and ${MAX_XP_PER_TARGET} XP.`);
      }
      if (!reason) return interaction.editReply("A reason is required.");
      if (!usernames.length) return interaction.editReply("Enter at least one Roblox username.");
      if (usernames.length > MAX_TARGETS_PER_COMMAND) {
        return interaction.editReply(`You can target a maximum of ${MAX_TARGETS_PER_COMMAND} users at once.`);
      }

      const results = await resolveRobloxUsers(usernames);
      const lines = [];
      const queued = [];

      for (const result of results) {
        if (!result.resolved) {
          lines.push(`❌ **${result.input}** — Roblox user not found`);
          continue;
        }

        const action = queueDiscordAction({
          type: "xp",
          operation,
          target: result.resolved,
          amount,
          reason,
          interaction
        });

        queued.push(action);
        lines.push(`✅ **${result.resolved.username}** — queued ${operation === "add" ? "+" : "-"}${amount} XP`);
      }

      const embed = new EmbedBuilder()
        .setColor(queued.length ? 0x2b7fff : 0xff3b30)
        .setTitle("XP Management")
        .setDescription([
          ...lines,
          "",
          `**Reason:** ${reason}`,
          `**Requested by:** <@${interaction.user.id}>`,
          "**Delivery:** Roblox servers normally apply queued changes within several seconds."
        ].join("\n"))
        .setTimestamp();

      await sendActionAudit(
        interaction,
        "XP Management Request",
        [`**Action:** ${operation}`, `**Amount:** ${amount}`, `**Targets:** ${queued.map(a => a.username).join(", ") || "None"}`, `**Reason:** ${reason}`, `**Staff:** <@${interaction.user.id}>`].join("\n")
      );

      return interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.error("[DISCORD] /xp failed:", err);
      const message = "Something went wrong while queueing the XP action.";
      return interaction.deferred ? interaction.editReply(message) : interaction.reply({ content: message, ephemeral: true });
    }
  }

  if (interaction.commandName === "starcreator") {
    try {
      if (!memberHasRole(interaction, CONTENT_CREATOR_MANAGER_ROLE_ID)) {
        return interaction.reply({
          content: "You need the **Content Creator Manager** role to use this command.",
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });

      const operation = interaction.options.getString("action", true);
      const reason = interaction.options.getString("reason", true).trim();
      const usernames = parseUsernameList(interaction.options.getString("usernames", true));

      if (!reason) return interaction.editReply("A reason is required.");
      if (!usernames.length) return interaction.editReply("Enter at least one Roblox username.");
      if (usernames.length > MAX_TARGETS_PER_COMMAND) {
        return interaction.editReply(`You can target a maximum of ${MAX_TARGETS_PER_COMMAND} users at once.`);
      }

      const results = await resolveRobloxUsers(usernames);
      const lines = [];
      const queued = [];

      for (const result of results) {
        if (!result.resolved) {
          lines.push(`❌ **${result.input}** — Roblox user not found`);
          continue;
        }

        const action = queueDiscordAction({
          type: "starcreator",
          operation,
          target: result.resolved,
          reason,
          interaction
        });

        queued.push(action);
        lines.push(`✅ **${result.resolved.username}** — queued Star Creator ${operation}`);
      }

      const embed = new EmbedBuilder()
        .setColor(queued.length ? 0xffcc00 : 0xff3b30)
        .setTitle("Star Creator Management")
        .setDescription([
          ...lines,
          "",
          `**Reason:** ${reason}`,
          `**Requested by:** <@${interaction.user.id}>`,
          "**Delivery:** Online users update immediately after Roblox applies it; offline users update on their next join."
        ].join("\n"))
        .setTimestamp();

      await sendActionAudit(
        interaction,
        "Star Creator Request",
        [`**Action:** ${operation}`, `**Targets:** ${queued.map(a => a.username).join(", ") || "None"}`, `**Reason:** ${reason}`, `**Staff:** <@${interaction.user.id}>`].join("\n"),
        0xffcc00
      );

      return interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.error("[DISCORD] /starcreator failed:", err);
      const message = "Something went wrong while queueing the Star Creator action.";
      return interaction.deferred ? interaction.editReply(message) : interaction.reply({ content: message, ephemeral: true });
    }
  }

  if (interaction.commandName === "promote" || interaction.commandName === "demote") {
    const direction = interaction.commandName;
    try {
      if (!(await hasRankManagementAccess(interaction))) {
        return interaction.reply({
          content: "You must be **Marshal Commander or higher** to use this command.",
          ephemeral: true
        });
      }

      await interaction.deferReply({ ephemeral: true });
      const username = interaction.options.getString("username", true).trim();
      const rankName = interaction.options.getString("rank", true).trim();
      const result = await setRobloxGroupRoleByExactName(username, rankName, direction);

      await sendActionAudit(
        interaction,
        `Roblox ${direction === "promote" ? "Promotion" : "Demotion"}`,
        [
          `**User:** ${result.resolved.username} (${result.resolved.userId})`,
          `**Old rank:** ${result.oldRole} (${result.oldRank})`,
          `**New rank:** ${result.newRole} (${result.newRank})`,
          `**Staff:** <@${interaction.user.id}>`
        ].join("\n"),
        direction === "promote" ? 0x31c48d : 0xff9500
      );

      return interaction.editReply(
        `✅ **${result.resolved.username}** was ${direction === "promote" ? "promoted" : "demoted"} from **${result.oldRole}** to **${result.newRole}**.`
      );
    } catch (err) {
      console.error(`[DISCORD] /${direction} failed:`, err);
      const message = `❌ ${err.message || "The Roblox rank change failed."}`;
      return interaction.deferred ? interaction.editReply(message) : interaction.reply({ content: message, ephemeral: true });
    }
  }

  if (interaction.commandName === "rmp") {
    try {
      if (!(await hasRankManagementAccess(interaction))) {
        return interaction.reply({ content: "You must be **Marshal Commander or higher** to use this command.", ephemeral: true });
      }

      await interaction.deferReply({ ephemeral: true });
      const user = interaction.options.getUser("member", true);
      const member = await interaction.guild.members.fetch(user.id);
      const result = await applyRmpDiscordRoles(member);

      if (!result.removed && !result.addedRmp) {
        return interaction.editReply(`ℹ️ ${member} already has RMP and has no old enlisted roles.`);
      }

      return interaction.editReply(
        `✅ Updated ${member}: ${result.addedRmp ? "added RMP" : "kept RMP"}; removed ${result.removed} old enlisted role(s).`
      );
    } catch (err) {
      console.error("[DISCORD] /rmp failed:", err);
      const message = `❌ ${err.message || "The Discord role update failed."}`;
      return interaction.deferred ? interaction.editReply(message) : interaction.reply({ content: message, ephemeral: true });
    }
  }

  if (interaction.commandName === "rmpall") {
    try {
      if (!(await hasAdministratorAccess(interaction))) {
        return interaction.reply({ content: "You need the **Administrator** role to use the mass RMP command.", ephemeral: true });
      }

      const confirmation = interaction.options.getString("confirmation", true).trim();
      if (confirmation !== "CONFIRM") {
        return interaction.reply({ content: "Cancelled. Enter **CONFIRM** exactly to run the server-wide role cleanup.", ephemeral: true });
      }

      await interaction.deferReply({ ephemeral: true });
      await interaction.guild.members.fetch();

      const candidates = interaction.guild.members.cache.filter((member) =>
        !member.user.bot && (
          member.roles.cache.has(RMP_ROLE_ID) ||
          OLD_ENLISTED_ROLE_IDS.some((roleId) => member.roles.cache.has(roleId))
        )
      );

      let changed = 0;
      let unchanged = 0;
      let failed = 0;
      let processed = 0;

      for (const member of candidates.values()) {
        try {
          const result = await applyRmpDiscordRoles(member);
          if (result.removed || result.addedRmp) changed += 1;
          else unchanged += 1;
        } catch (err) {
          failed += 1;
          console.error(`[RMPALL] Failed for ${member.user.tag} (${member.id}):`, err);
        }

        processed += 1;
        if (processed % 25 === 0) {
          await interaction.editReply(`Processing RMP cleanup… ${processed}/${candidates.size}`);
        }
      }

      await sendActionAudit(
        interaction,
        "Discord RMP Bulk Cleanup",
        [
          `**Candidates:** ${candidates.size}`,
          `**Changed:** ${changed}`,
          `**Already clean:** ${unchanged}`,
          `**Failed:** ${failed}`,
          `**Staff:** <@${interaction.user.id}>`
        ].join("\n"),
        failed ? 0xff9500 : 0x31c48d
      );

      return interaction.editReply(
        `✅ RMP cleanup complete. **Candidates:** ${candidates.size} | **Changed:** ${changed} | **Already clean:** ${unchanged} | **Failed:** ${failed}`
      );
    } catch (err) {
      console.error("[DISCORD] /rmpall failed:", err);
      const message = `❌ ${err.message || "The bulk Discord role update failed."}`;
      return interaction.deferred ? interaction.editReply(message) : interaction.reply({ content: message, ephemeral: true });
    }
  }

  if (interaction.commandName === "bgc" || interaction.commandName === "bgcheck") {
    const usernameInput = interaction.options.getString("username", false);
    const discordUser = interaction.options.getUser("member", false);
    if (!usernameInput && !discordUser) {
      return interaction.reply({ content: "Choose a Roblox username or Discord member to background check.", ephemeral: true });
    }
    try {
      await interaction.deferReply();
      const result = await buildBGCEmbed({ usernameInput, discordUser, guildId: interaction.guildId || GUILD_ID });
      if (result.error) return interaction.editReply(result.error);
      return interaction.editReply({ embeds: [result.embed] });
    } catch (err) {
      console.error(`[DISCORD] /${interaction.commandName} failed:`, err);
      return interaction.editReply("Something went wrong running that background check.");
    }
  }

  if (interaction.commandName === "groupstats") {
    try {
      await interaction.deferReply();

      const robloxGroup = await getRobloxGroupStats();
      const gameStats = await getRobloxGameStats();

      let discordMembers = 0;
      try {
        const guild = await client.guilds.fetch(interaction.guildId || GUILD_ID);
        const fullGuild = await guild.fetch();
        discordMembers = fullGuild.memberCount || 0;
      } catch {
        discordMembers = interaction.guild?.memberCount || 0;
      }

      const embed = applyCommandImage(
        new EmbedBuilder()
          .setColor(0x2b7fff)
          .setTitle("TARC Group Stats")
          .setDescription([
            `**Discord**`,
            `Members: ${formatNumber(discordMembers)}`,
            ``,
            `**Roblox Group**`,
            `Members: ${formatNumber(robloxGroup.memberCount || 0)}`,
            ``,
            `**Game**`,
            `Current Players: ${formatNumber(gameStats?.playing || 0)}`,
            `Visits: ${formatNumber(gameStats?.visits || 0)}`,
            ``,
            `Last Updated: <t:${unixNow()}:R>`
          ].join("\n"))
      );

      return interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.error("[DISCORD] /groupstats failed:", err);
      return interaction.editReply("Something went wrong fetching group stats.");
    }
  }

  if (interaction.commandName === "viewxp") {
    try {
      await interaction.deferReply({ ephemeral: true });

      const possibleUsername = extractPossibleUsernameFromMember(interaction.member);
      if (!possibleUsername) {
        return interaction.editReply("I couldn’t detect your Roblox username from your Discord nickname.");
      }

      const resolved = await resolveRobloxUser(possibleUsername);
      if (!resolved) {
        return interaction.editReply("I found a possible name in your nickname, but it was not a valid Roblox username.");
      }

      const profile = getCachedProfileByResolvedUser(resolved);
      if (!profile) {
        return interaction.editReply("I found your Roblox user, but I do not have cached game data for you yet. Join the game first.");
      }

      const embed = new EmbedBuilder()
        .setColor(0x2b7fff)
        .setTitle(`${profile.username} | XP`)
        .setDescription([
          `**XP:** ${profile.xp ?? "N/A"}`,
          `**Kills:** ${profile.kills ?? "N/A"}`,
          `**Playtime:** ${formatCompactTime(profile.playTimeSeconds)}`
        ].join("\n"));

      return interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.error("[DISCORD] /viewxp failed:", err);
      return interaction.editReply("Something went wrong checking your XP.");
    }
  }

  if (interaction.commandName === "quote") {
    const quote = STAR_WARS_QUOTES[Math.floor(Math.random() * STAR_WARS_QUOTES.length)];
    const embed = applyCommandImage(
      new EmbedBuilder()
        .setColor(0x2b7fff)
        .setTitle("Star Wars Quote")
        .setDescription(`“${quote}”`)
    );

    return interaction.reply({ embeds: [embed] });
  }

  if (interaction.commandName === "ranks") {
    const lines = XP_RANKS.map((rank) => `• **${rank.name}** — ${rank.xp} XP`).join("\n");
    const embed = applyCommandImage(
      new EmbedBuilder()
        .setColor(0x2b7fff)
        .setTitle("TARC XP Rank Requirements")
        .setDescription(lines)
    );
    return interaction.reply({ embeds: [embed] });
  }

  if (interaction.commandName === "links") {
    const embed = applyCommandImage(
      new EmbedBuilder()
        .setColor(0x2b7fff)
        .setTitle("TARC Links")
        .setDescription([
          `**[Roblox Group](${TARC_GROUP_LINK})**`,
          `**[TARC Game](${TARC_GAME_LINK})**`,
          `**[Reports & Appeals Server](${REPORTS_APPEALS_LINK})**`,
          `**[Republic Lawbook Trello](${LAWBOOK_LINK})**`
        ].join("\n"))
    );
    return interaction.reply({ embeds: [embed] });
  }

  if (interaction.commandName === "chainofcommand") {
    try {
      await interaction.deferReply();
      const embed = await buildChainOfCommandEmbed();
      return interaction.editReply({ embeds: [embed] });
    } catch (err) {
      console.error("[DISCORD] /chainofcommand failed:", err);
      return interaction.editReply("Something went wrong fetching chain of command.");
    }
  }

  if (interaction.commandName === "verify") {
    const embed = applyCommandImage(
      new EmbedBuilder()
        .setColor(0x2b7fff)
        .setTitle("How To Verify")
        .setDescription([
          `**1. Join the TARC Roblox group**`,
          `[Click here to join the group](${TARC_GROUP_LINK})`,
          ``,
          `**2. Go to <#${BOT_CMDS_CHANNEL_ID}>**`,
          `Run \`/verify\` with RoWifi. If you are already connected, run \`/update\`.`,
          ``,
          `**3. Your roles should update**`,
          `You can always run \`/update\` after ranking up in-game or in the group.`
        ].join("\n"))
    );
    return interaction.reply({ embeds: [embed] });
  }

  if (interaction.commandName === "help") {
    const lines = getHelpCommandLines();
    const embed = applyCommandImage(
      new EmbedBuilder()
        .setColor(0x2b7fff)
        .setTitle("TARC Bot Commands")
        .setDescription(lines.join("\n"))
    );
    return interaction.reply({ embeds: [embed] });
  }
});

client.login(DISCORD_TOKEN).catch(err => {
  console.error("[DISCORD] Login failed:", err);
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`[HTTP] Listening on port ${PORT}`);
});
