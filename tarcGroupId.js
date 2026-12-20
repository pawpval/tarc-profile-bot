import { TARC_GROUPS } from "./tarcGroups.js";

// The current Republic community is authoritative. An old Railway variable
// must not silently send rank lookups or mutations to a retired group.
export const tarcGroupId = String(TARC_GROUPS.main.id);
