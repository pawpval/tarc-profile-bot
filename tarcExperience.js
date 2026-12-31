// Single source of truth for public links to the current TARC Roblox place.
export const TARC_PLACE_ID = "74339128435815";
export const TARC_GAME_URL = `https://www.roblox.com/games/${TARC_PLACE_ID}`;

export function isTarcGameUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (url.hostname === "www.roblox.com" || url.hostname === "roblox.com") &&
      !url.port && !url.username && !url.password &&
      (url.pathname === `/games/${TARC_PLACE_ID}` ||
        url.pathname.startsWith(`/games/${TARC_PLACE_ID}/`));
  } catch {
    return false;
  }
}
