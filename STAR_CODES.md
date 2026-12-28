# Star Creator giveaway integration (v1)

This is the Discord side of a limited creator giveaway system, NOT a replacement for TARC's existing code system. The bot cannot issue actual Roblox platform gamepass ownership. The game's existing internal entitlement, item, XP and cash services remain authoritative.

## Discord workflow
Main TARC guild only. The existing Content Creator Manager role (1485725468799008969) is required on every invocation, including reward autocomplete and status. A manager must have a verified RoWifi Roblox account. Managers generate limited codes and distribute them privately to Star Creators. No creator username or individual Ownership approval is required. No changes to /starcreator.

Use /starcode create with:
- codename: unique name
- uses: 1–10 unique recipients, never unlimited
- type: Gamepass, Item, XP or Cash
- reward: searchable autocomplete list of available gamepasses/items, for those types only
- amount: XP/Cash amount per recipient, for those types only
- duration: Unlimited (permanent) or Limited (temporary), for Gamepass/Item only
- length: if Limited, e.g. 24 hours, 3 days, 1 week, 1 month or 1 year, subject to the existing entitlement's supported maximum
- code_duration: optional expiry of the code itself, e.g. 1 week (1 hour to 30 days). Leave blank for no expiry; it remains usable until the finite recipient limit is reached or Ownership revokes it.

Discord slash options cannot appear conditionally in this form; validation ensures that irrelevant options are left empty and the selected type receives only the correct inputs. Cash and XP are permanent additions and never require a duration. Unlimited reward duration does NOT mean unlimited redemptions. Month = 30 days, year = 365 days. Temporary rewards start at successful redemption.

Examples:
- /starcode create codename:VIDEO123 uses:3 type:Cash amount:1000
- /starcode create codename:CREATORXP uses:5 type:XP amount:2
- /starcode create codename:JETPACKVIDEO uses:3 type:Gamepass reward:Jetpack duration:Limited length:24 hours
- /starcode create codename:WEAPONVIDEO uses:2 type:Item reward:ExampleWeapon duration:Unlimited code_duration:1 week

Item and gamepass choices in these examples are illustrative; use the real game catalogue. /starcode status codename:VIDEO123 checks pending, registered, rejected or expired. Only distribute after registered. The response is ephemeral; audit logs omit undistributed code text. Creation, rejection and registration are persistently logged with request ID and issuing account. Rejected/expired requests still count against rolling limits.

Existing safeguards in STAR_CODE_LIMITS remain: 3 requests per rolling 7 days across the guild, at least 1 hour between requests, 1–10 unique recipients per code, up to 2 XP and 2,500 cash per recipient, maximum 3 permanent item/pass entitlements per rolling week across all codes. Each new code grants one reward type. Code names are case-insensitive and never reused by this registry.

## Setup
Keep STAR_CODE_ENABLED unset/false until the Roblox integration is implemented and tested. Enabling requires an exact configured main guild (TARC_MAIN_GUILD_ID, GUILD_ID or first GUILD_IDS), an absolute path to a persistent Railway volume (TARC_DATA_DIR, RAILWAY_VOLUME_MOUNT_PATH or BGC_CACHE_DIR), and a dedicated STAR_CODE_SECRET of at least 32 characters. Confirm one writer/replica on that volume and preserve backups; file-backed quota locking is not safe across independent processes or replicas. Do not use ephemeral filesystem storage. No new secrets in source, client code, Discord or logs. Rotate the secret if exposed. The same secret is configured server-side in Roblox (use the existing secure secret-management workflow). Use distinct secrets/storage for live and test places.

Codex should inspect the original game's existing gamepass, item, rental and code reward definitions and generate STAR_CODE_REWARDS_JSON from the actual eligible public gamepasses and grantable tools. Use stable aliases and human-readable labels so the Discord reward field lists matching choices automatically; no per-code approval workflow or manually entering asset IDs. The list is a technical eligibility boundary, not a case-by-case Ownership approval queue. Never include developer/admin tools, private divisional equipment, restricted ranks or items that cannot be safely granted and revoked by the existing entitlement system.

Example structure (not real game IDs):
```json
{"gamepass":{"example_pass":{"label":"Example Pass","maxHours":8760,"permanent":true}},"item":{"example_item":{"label":"Example Item","maxHours":168,"permanent":false}}}
```

If not configured, item/gamepass options remain unavailable; cash/XP remain bounded. Set duration support from the actual game services. Roblox must independently validate the same catalogue and currency, quantity and duration caps. Keep the catalogue in sync when rewards change. If useful, integrate catalogue generation/synchronisation into the existing development workflow. Do not confuse internal entitlement with a Roblox purchase.

## Authenticated server-only API
Use HTTPS to the existing Railway bot service. POST only; header x-star-code-secret contains STAR_CODE_SECRET. No secret in URL, body logs or clients. Do not use the existing /roblox-actions/poll queue for this new code type. Existing XP/tag actions stay unchanged.

POST /roblox-starcodes/poll with an empty JSON object returns:
```json
{"version":1,"definitions":[{"id":"request-uuid","code":"VIDEO123","issuerRobloxId":123,"uses":3,"rewards":[{"kind":"gamepass","alias":"example_pass","durationSeconds":86400}],"createdAt":1800000000000,"redeemUntil":null}]}
```
Timestamps are UTC Unix milliseconds. durationSeconds is seconds, null (or nil after Roblox JSON decoding) for a permanent item/pass; currency rewards have no duration. redeemUntil is a Unix millisecond timestamp only when code_duration was supplied; null/nil means no code expiry. New definitions contain one reward and do not require creator fields. Preserve compatibility with any previously persisted definitions, including optional old creator fields and multi-reward records. Poll returns only pending, unexpired definitions, max 20; multiple game servers can see the same record. Retry with backoff; do not treat the response as a direct player award. No public/client access.

POST /roblox-starcodes/complete with JSON {"id":"request-uuid","outcome":"registered"} after durable registration, or outcome duplicate_code, unsupported_reward or invalid_definition for a definitive rejection. Duplicate identical acknowledgements are idempotent. Do not reject for transient DataStore/HTTP errors; retry. Only report registered once the game has committed the definition; if the acknowledgement fails, subsequent polling must detect the same UUID and acknowledge without resetting the code or its claims.

## Required Roblox/Codex work before release
1. Inspect current code server logic, Star Creator data and tag, XP/Cash and reward services, existing timed rentals, permanent internal entitlements, tools, permissions and save architecture. Preserve all ordinary/manual codes, static definitions and redemption UI. Identify any existing in-game generate-code command before adding another. Do not touch backpack or faction systems.
2. Add an authenticated server-side importer for these definitions, using the existing secure HTTP integration. Verify schema, optional expiry timestamps, unique request UUID, issuer ID, exact limits, catalogue and reward durations independently. Do not require a creator username for new codes. Use game-authoritative catalog aliases mapped to existing internal reward IDs/services. Fail closed for unknown values. Reject collisions with current and historical normal/creator codes; never overwrite a code. No client-controlled reward definitions.
3. Store creator code definitions durably in a Roblox DataStore with globally case-normalized keys and atomic UpdateAsync registration. Do not use per-server counters or only MemoryStore/in-memory state. Repeated import of same UUID must be idempotent. A different UUID with same code is a collision. Avoid polling every frame; use suitable intervals, jitter, backoff and budget-aware shared coordination. Isolate development/test from production. A single registration should be visible to all servers via authoritative read on redemption.
4. Integrate into existing redemption logic. Enforce hard unique recipient limit across concurrent servers and exactly one redemption per Roblox user per code. Reject expired (only if an expiry is defined), disabled/revoked, exhausted or nonexistent codes, and the issuing manager's verified Roblox user ID (do not allow staff self-redemption). Use atomic claim reservation with durable per-user claim/transaction ID; do not perform reward side effects in a DataStore UpdateAsync callback. Make reward grants idempotent using existing durable per-player data/entitlement transaction mechanisms, with retry/reconciliation for interrupted or partially completed multi-reward grants. Never mark complete or release a reservation incorrectly on transient error. Do not promise exactly-once semantics unless the actual save architecture supports them. Test concurrency, retries and rejoining before launch.
5. Award XP/cash through existing authoritative persistence, not direct client values. Item/pass grant should use existing rental/internal entitlement paths and preserve legitimate ownership. Permanent means persistent in-game entitlement, NOT Roblox platform ownership. Temporary grants expire reliably across servers, deaths, respawns and reconnects, without removing separately owned entitlements. Do not accidentally extend a timed grant on retries.
6. Implement Ownership-only disable/revoke capability with durable audit history, stopping future claims (no automatic confiscation of already redeemed legitimate rewards). Expose useful audit evidence to Ownership without exposing undistributed codes publicly. Keep the existing quota policy and security restrictions; do not introduce manual approval for individual codes. Populate the reward catalogue from the original game before enabling. Do not add new broad privileges for creators or managers.
7. Test: role restrictions, wrong guild, verification failure, invalid secret, unlimited/cap attempts, duplicate code, quota across users/restarts, concurrent final claims, same-user reuse, crash/recovery, optional expiry and no-expiry exhaustion, revocation, static codes, ordinary purchase/legacy entitlements, temporary and permanent rewards. Test in private place with isolated DataStores and credentials; verify end-to-end registration and actual redemption before enabling on live.

The existing /starcreator command confirms the permanent tag mechanism but does not prove any additional in-game perks. Review the original TARC game and permitted reference games for worthwhile Star Creator / Content Creator benefits. Preserve existing perks and consider practical creator-friendly perks without giving gameplay or staff authority advantages, excessive progression, or unfair monetisation. Preserve original gameplay permissions and discuss consequential new creator benefits with Ownership.
