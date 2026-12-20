// Parse direct TARC membership/rank questions without guessing Roblox identity
// from a Discord nickname or arbitrary words in the question.
export function parseMembershipQuestion(question) {
  const raw = String(question || "").trim();
  const q = raw.toLowerCase().replace(/[’']/g, "'");
  if (/\b(?:xp\s+rank|rank\s+(?:tree|progression|requirements?)|what\s+rank\s+comes|how\s+(?:to|do)\s+(?:join|rank|promote|demote)|how\s+much\s+xp|who\s+(?:leads|commands|holds)|how\s+many\s+(?:groups|divisions))\b/i.test(q)) return null;
  const query = /\b(?:what|which|list|tell\s+me|show\s+me|check|find)\b/i.test(q) &&
    /\b(?:groups?|divisions?|factions?|memberships?|ranks?)\b/i.test(q);
  if (!query || /\b(?:can|could|should|may)\s+(?:i|we|they|he|she)\s+join\b/i.test(q) ||
      /\b(?:rank\s+up|rank\s+above|rank\s+below|groups?\s+(?:are|is)\s+(?:allied|associated|available)|groups?\s+(?:does|do)\s+\w+\s+own)\b/i.test(q)) return null;
  const mention = raw.match(/<@!?(\d{17,20})>/);
  if (mention) return {kind:"discord", value:mention[1]};
  const profile = raw.match(/https?:\/\/(?:www\.)?roblox\.com\/users\/(\d+)(?:\/profile)?\b/i);
  if (profile) return {kind:"id", value:profile[1]};
  const explicitId = raw.match(/\b(?:roblox\s+)?(?:user\s*id|userid)\s*[:=]?\s*(\d+)\b/i);
  if (explicitId) return {kind:"id", value:explicitId[1]};
  const explicit = raw.match(/\b(?:roblox\s+)?username\s*[:=]?\s*@?([A-Za-z0-9_]{3,20})\b/i);
  if (explicit) return {kind:"username", value:explicit[1]};
  const patterns = [
    /\b(?:groups?|divisions?|factions?|memberships?|ranks?)\s+(?:is|does|has|are|do)\s+@?([A-Za-z0-9_]{3,20})\b/i,
    /\b(?:groups?|divisions?|factions?|memberships?|ranks?)\s+@?([A-Za-z0-9_]{3,20})\s+(?:is\s+in|belongs\s+to|holds|has)\b/i,
    /\b(?:groups?|divisions?|factions?|memberships?|ranks?)\s+(?:of|for)\s+@?([A-Za-z0-9_]{3,20})\b/i,
    /\b(?:what|which)\s+@?([A-Za-z0-9_]{3,20})(?:'s|’s)\s+(?:groups?|divisions?|factions?|ranks?)\b/i,
    /\bwhat(?:'s|’s|\s+is)\s+@?([A-Za-z0-9_]{3,20})(?:'s|’s)\s+(?:groups?|divisions?|factions?|ranks?)\b/i
  ];
  const blocked = new Set(["this","that","the","they","them","their","person","player","someone","anyone","your","you","user","does","are","all","have","can","should","needed","required","available","there","tarc","republic","cis","main","current","allied","associated","supreme","vice","grand","marshal","commander","chancellor","officer","captain","sergeant","trooper","cadet","specialist","corporal","lieutenant","jedi","senate","infantry","sector","leadership","high","what","which"]);
  for (const pattern of patterns) {
    const match = raw.match(pattern);
    if (match && !blocked.has(match[1].toLowerCase())) return {kind:"username", value:match[1]};
  }
  if (/\b(?:am\s+i|do\s+i|have\s+i|i\s+(?:am|have|hold)|my\s+(?:roblox\s+)?(?:groups?|divisions?|factions?|memberships?|ranks?))\b/i.test(q)) return {kind:"self"};
  if (/\b(?:this|that)\s+(?:person|player|user)\b/i.test(q)) return {kind:"unknown"};
  return null;
}
function numericAt(object, paths) {
  for (const path of paths) {
    let value = object;
    for (const key of path.split(".")) value = value?.[key];
    if (/^\d+$/.test(String(value ?? "")) && Number(value) > 0) return String(value);
  }
  return "";
}
async function resolveById(id, fetchJson) {
  const user = await fetchJson("https://users.roblox.com/v1/users/" + encodeURIComponent(id));
  if (!user?.id || String(user.id) !== String(id) || !user.name) return null;
  return {id:Number(user.id), username:String(user.name), displayName:String(user.displayName || user.name)};
}
export async function resolveMembershipTarget(request, interaction, {mainGuildId, rowifiToken, fetchJson, resolveRobloxUsername}) {
  if (request.kind === "username") return resolveRobloxUsername(request.value);
  if (request.kind === "id") return resolveById(request.value, fetchJson);
  if (request.kind !== "self" && request.kind !== "discord") return null;
  const discordId = request.kind === "self" ? interaction?.user?.id : request.value;
  if (!rowifiToken || !/^\d{17,20}$/.test(String(discordId || ""))) return null;
  const guilds = [...new Set([mainGuildId, interaction?.guildId].filter(id => /^\d{17,20}$/.test(String(id || ""))))];
  for (const guildId of guilds) {
    try {
      const data = await fetchJson("https://api.rowifi.xyz/v2/guilds/" + guildId + "/members/" + discordId, {
        headers: {Authorization: "Bot " + rowifiToken}, signal: AbortSignal.timeout(7000)
      });
      const id = numericAt(data, ["robloxId","roblox_id","roblox.id","roblox.user.id","roblox_user.id","account.id"]);
      if (id) return resolveById(id, fetchJson);
    } catch { /* Try another authorised RoWifi guild binding. */ }
  }
  return null;
}
