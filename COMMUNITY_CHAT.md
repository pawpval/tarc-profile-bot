# Public community chat

This restores the previous public-chat conversation starters, with a eight-hour check interval and a 15-minute quiet-chat safeguard. The original channel ID is `1380623761778151485`; the worker only runs in the configured main TARC guild and only in that text channel. It won't post immediately on a fresh install or send a backlog after downtime.

The bot considers up to six distinct members' messages for 15 minutes after a prompt and sends at most three short, relevant Gemini-generated replies without follow-up questions, one per person. Explicit replies to another message are not intercepted. No pings, auto-DMs, or broad history collection. Only the prompt and single incoming public message are sent to the existing Gemini provider; it does not call /ask, retrieve private Discord channels, or perform administrative actions. If Gemini is unavailable, conversation replies are skipped.

Configuration (optional):
- `TARC_COMMUNITY_CHAT_ENABLED=false` pauses the feature.
- `TARC_COMMUNITY_CHAT_CHANNEL_ID` overrides the original public-chat ID.
- `TARC_MAIN_GUILD_ID` (or existing `GUILD_ID` / first `GUILD_IDS`) identifies the intended server.
- Existing `GEMINI_API_KEY` and `GEMINI_MODEL` power replies.
- Schedule and recent prompt indexes are stored in `tarc-community-chat.json` in the existing TARC data directory/volume; no member messages or author IDs are saved by this feature. A persistent Railway volume is recommended for continuity across redeployments.

Test suite: `npm test` (includes mock scheduler and reply tests under scan/).

The starter bank contains 120 questions. Occasionally a new question is generated from recent, public, non-sensitive development/community updates; serious announcements and personal or disciplinary matters are excluded. Greetings, pings to other users and unrelated replies are ignored. The bot never turns these replies into an extended conversation.

The owner-requested 21 December one-time startup prompt is explicitly time-limited, records its consumed ID before sending, checks recent Discord history to avoid duplicates, and resets the normal interval to eight hours from the post. It does not change subsequent scheduled quiet-chat safeguards.
