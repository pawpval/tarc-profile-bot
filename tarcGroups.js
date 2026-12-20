// Current TARC groups, supplied by the owner on 20 December 2026.
// Keep all membership consumers on this single registry. Closed legacy groups
// and unrelated groups must not count as current divisional memberships.
export const TARC_GROUPS = Object.freeze({
  main: Object.freeze({ id: 15743057, name: "The Grand Republic Clone Army", aliases: Object.freeze(["tarc","republic army","main group"]), category: "republic-main" }),
  attack212th: Object.freeze({ id: 1076106181, name: "212th Attack Battalion", aliases: Object.freeze(["212th","212","212th attack battalion"]), category: "republic-division" }),
  elite41st: Object.freeze({ id: 1079943154, name: "41st Elite Corps", aliases: Object.freeze(["41st","41","41st elite corps"]), category: "republic-division" }),
  legion501st: Object.freeze({ id: 328837656, name: "501st Legion", aliases: Object.freeze(["501st","501","501st legion"]), category: "republic-division" }),
  arc: Object.freeze({ id: 588263252, name: "Advanced Recon Commandos", aliases: Object.freeze(["arc","advanced recon commandos","advanced recon commando"]), category: "republic-subdivision" }),
  cg: Object.freeze({ id: 438957801, name: "Coruscant Guard", aliases: Object.freeze(["cg","coruscant guard"]), category: "republic-division" }),
  rc: Object.freeze({ id: 389792193, name: "Republic Commandos", aliases: Object.freeze(["rc","republic commandos","republic commando"]), category: "republic-division" }),
  ri: Object.freeze({ id: 986120669, name: "Republic Intelligence", aliases: Object.freeze(["ri","republic intelligence"]), category: "republic-division" }),
  senate: Object.freeze({ id: 256154843, name: "Galactic Senate", aliases: Object.freeze(["galactic senate","senate"]), category: "republic-division" }),
  sg: Object.freeze({ id: 1019422888, name: "Senate Guard", aliases: Object.freeze(["sg","senate guard"]), category: "republic-division" }),
  rg: Object.freeze({ id: 392327468, name: "Red Guard", aliases: Object.freeze(["rg","red guard","red guards"]), category: "republic-division" }),
  jedi: Object.freeze({ id: 831469677, name: "The Jedi Order", aliases: Object.freeze(["jedi","jedi order","the jedi order"]), category: "republic-division" }),
  cis: Object.freeze({ id: 758496158, name: "Confederacy of Independent Systems", aliases: Object.freeze(["cis","confederacy","confederacy of independent systems","separatists","separatist","tarc cis"]), category: "cis-main" }),
  bx: Object.freeze({ id: 1083108769, name: "BX Commandos", aliases: Object.freeze(["bx","bx commandos","commando droids"]), category: "cis-division" }),
  magna: Object.freeze({ id: 85128957, name: "Magna Guards", aliases: Object.freeze(["magna guards","magna guard","magnaguards","magnaguard"]), category: "cis-division" }),
  deathWatch: Object.freeze({ id: 349364598, name: "Death Watch", aliases: Object.freeze(["death watch","deathwatch"]), category: "cis-division" })
});
export const TARC_GROUP_LIST = Object.freeze(Object.values(TARC_GROUPS));
export const TARC_GROUP_BY_ID = new Map(TARC_GROUP_LIST.map(group => [group.id, group]));

// The public API returns a primary role, and may also return an ordered roles
// array for unified groups. Never turn an unavailable response into "not in group".
export async function fetchPublicGroupRoles(userId, fetchJson) {
  const id = String(userId);
  if (!/^\d+$/.test(id) || Number(id) <= 0) throw new Error("Invalid Roblox user ID");
  const rows = [];
  const seen = new Set();
  let cursor = "";
  for (let page = 0; page < 50; page++) {
    if (seen.has(cursor)) throw new Error("Roblox group lookup repeated a cursor");
    seen.add(cursor);
    const url = new URL("https://groups.roblox.com/v2/users/" + id + "/groups/roles");
    if (cursor) url.searchParams.set("cursor", cursor);
    const result = await fetchJson(url.toString(), {signal: AbortSignal.timeout(10000)});
    if (!Array.isArray(result?.data)) throw new Error("Roblox group membership data unavailable");
    for (const entry of result.data) {
      if (!Number.isSafeInteger(Number(entry?.group?.id)) || Number(entry.group.id) <= 0) {
        throw new Error("Invalid group membership response");
      }
      const role = entry.role || (Array.isArray(entry.roles) ? entry.roles[0] : null);
      rows.push({...entry, role});
    }
    cursor = String(result.nextPageCursor || "");
    if (!cursor) return rows;
  }
  throw new Error("Roblox group lookup did not finish");
}
export function currentTarcMemberships(groupRoles) {
  const byId = new Map();
  for (const entry of groupRoles) {
    const group = TARC_GROUP_BY_ID.get(Number(entry?.group?.id));
    if (!group) continue;
    const primary = entry.role || (Array.isArray(entry.roles) ? entry.roles[0] : null);
    const roles = [primary, ...(Array.isArray(entry.roles) ? entry.roles : [])].filter(role => role && typeof role.name === "string" && role.name.trim());
    const unique = [...new Map(roles.map(role => [String(role.id ?? role.name), role])).values()];
    byId.set(group.id, {
      id: group.id, name: group.name, category: group.category,
      role: unique[0]?.name || "Rank unavailable",
      rank: unique[0]?.rank == null || !Number.isFinite(Number(unique[0].rank)) ? null : Number(unique[0].rank),
      additionalRoles: unique.slice(1).map(role => role.name)
    });
  }
  return TARC_GROUP_LIST.filter(group => byId.has(group.id)).map(group => byId.get(group.id));
}
export function republicMainDivisions(memberships) {
  return memberships.filter(group => group.category === "republic-division");
}
export function republicSubDivisions(memberships) {
  return memberships.filter(group => group.category === "republic-subdivision");
}
export function membershipRankLabel(entry) {
  return entry.role + (entry.rank == null ? "" : " (rank " + entry.rank + ")") +
    (entry.additionalRoles?.length ? "; also: " + entry.additionalRoles.join(", ") : "");
}
