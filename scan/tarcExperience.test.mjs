import test from "node:test";
import assert from "node:assert/strict";
import { TARC_PLACE_ID, TARC_GAME_URL, isTarcGameUrl } from "../tarcExperience.js";

test("TARC's current public place is the event default", () => {
  assert.equal(TARC_PLACE_ID, "74339128435815");
  assert.equal(TARC_GAME_URL, "https://www.roblox.com/games/74339128435815");
  assert.equal(isTarcGameUrl(TARC_GAME_URL), true);
});

test("event links allow normal Roblox game slugs and query strings", () => {
  for (const link of [
    TARC_GAME_URL + "/",
    TARC_GAME_URL + "/Coruscant-City-RP#!/game-instances",
    TARC_GAME_URL + "?privateServerLinkCode=example",
    TARC_GAME_URL.replace("www.", ""),
  ]) assert.equal(isTarcGameUrl(link), true, link);
});

test("event links reject the retired place, unrelated games and spoofed URLs", () => {
  for (const link of [
    "https://www.roblox.com/games/79834733161236/",
    TARC_GAME_URL + "0",
    "https://www.roblox.com/games/1",
    TARC_GAME_URL.replace("https:", "http:"),
    "https://www.roblox.com.evil.example/games/74339128435815",
    "https://www.roblox.com@evil.example/games/74339128435815",
    "https://user@www.roblox.com/games/74339128435815",
    "https://www.roblox.com:444/games/74339128435815",
    "not a URL",
  ]) assert.equal(isTarcGameUrl(link), false, link);
});
