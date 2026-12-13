// Keep deployments with the previous Railway group setting on the migrated Republic.
const configured = String(process.env.ROBLOX_GROUP_ID || "").trim();
export const tarcGroupId = !configured || configured === "35324584" ? "15743057" : configured;
