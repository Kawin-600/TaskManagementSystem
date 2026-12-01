# LINE group chatbot (parity with the Telegram group bot) — design

## Intent and why
Some of the team's groups are on LINE, others on Telegram. The user wants the LINE bot to do in LINE groups what the Telegram bot already does in Telegram groups (see `2026-12-01-telegram-group-chatbot-members-design.md`):
1. answer in the group when called, and stay quiet otherwise,
2. know who is in the group,
3. answer questions about TaskFlow work using the projects an admin has linked to that group,
4. be managed by admins from the admin bot page, next to the Telegram groups.

## Current state (before this work)
- `server/lineAssistant.ts` handles `POST /api/line/webhook` (signature-checked, 256 KB cap, skips redeliveries). It answers **only 1:1 chats** (`source.type === 'user'`); group and room events are ignored. A linked user (found through `.taskflow-notifications/*.line.json`) gets their visible tasks as context; DeepSeek `deepseek-flash`; reply via the LINE reply API (plain text).
- The webhook is public through `server/lineCallbackProxy.mjs` + cloudflared, which forwards only `/api/line/webhook` and the LINE login callback.
- Telegram group logic: platform-neutral pieces (conversation memory, name-call matching, task-context builder, prompt assembly, roster formatting) live in `server/telegramGroupChat.ts`; group config parsing/serialising in `server/telegramGroupStore.ts`; wiring and the admin API in `server/taskNotifications.ts`; admin UI `src/pages/AdminTelegramPage.tsx` at `/admin/telegram` (admin-only via `AdminRoute`).

## Goals
1. **Connecting a LINE group:** an admin creates a one-time code on the admin page (valid 10 minutes) and sends `/connectgroup <code>` in the LINE group. Only then does the bot answer there. Inviting the bot to a group does **not** connect it.
2. **Reply triggers (same rule as Telegram, option A):** in a connected group the bot answers when
   - it is mentioned (`message.mention.mentionees[].isSelf === true`), or
   - the message quotes one of the bot's own messages (`message.quotedMessageId` is an id the bot sent in that group), or
   - the message **starts with** the bot's display name or `บอท` (same `nameCall` rule as Telegram).
   Other text messages are remembered as conversation context only.
3. **Member registry per LINE group:** LINE user id, display name, status (member / left), first/last seen. Learned from message senders, `memberJoined` / `memberLeft` events; display names from the group member profile API. Total from the member-count API. LINE groups have no admins, so there is no admin flag. Left members hidden.
4. **Seeing members:** `/members` in the group (names; says the list may be incomplete); the AI gets the roster, including which members are linked to TaskFlow users (via the existing LINE↔TaskFlow links); the admin page lists them with copyable LINE user ids.
5. **Project-linked task answers:** exactly as Telegram — zero or more projects per group, chosen by an admin; all tasks of those projects (same fields, today's date, cap 200 sorted by due date, truncation stated); if the asker's LINE account is linked, the prompt says which TaskFlow user is asking. No linked projects → no task data, point people to the private chat.
6. **Admin page:** `/admin/telegram` becomes a "group bots" page with a **Telegram** section (unchanged behaviour) and a **LINE** section: per LINE group — name and group id, project checkboxes (saved on change), member list and count, remove button; plus "create connect command" and LINE configuration warnings.
7. Private 1:1 LINE chat keeps working exactly as today.

## Non-goals
- Multi-person chats ("rooms", `source.type === 'room'`) — only groups.
- Task notifications or digests pushed into LINE groups.
- Creating or editing tasks from LINE.
- Groups configured by environment variable (Telegram has `TELEGRAM_AI_GROUP_IDS`; LINE gets none).
- Moving Telegram groups and LINE groups into one shared group model or file.

## Anti-goals
- Task data from projects not linked to that LINE group appearing in an answer there.
- The bot answering ordinary conversation, or answering in a LINE group nobody connected.
- The bot using **push** messages in groups (they consume the LINE monthly quota); group answers use the reply token only.
- Any change in Telegram group behaviour, stored file formats, or API responses.

## Constraints
- LINE only lets verified/premium accounts list group member ids; the registry is incomplete until people speak or join. Every place showing the list says so.
- The LINE Official Account must have "Allow bot to join group chats" enabled and webhooks on. The admin page shows this hint.
- LINE renders no Markdown: answers are sent as plain text (Markdown stripped), at most 5 text messages of ≤ 5000 chars per reply.
- A reply token can be used once and expires shortly (about a minute). If the reply API call fails, the answer is dropped (no push fallback).
- Admin check: group actions load the workspace and require the request's `userId` to be a user with role `admin` (403 otherwise), same accepted weakness as Telegram (no login session). The group API is local-only like `/api/task-notifications/*` and is **not** forwarded by `lineCallbackProxy.mjs`.
- Names, project names and task titles are data, not instructions (same sanitising and prompt wording as Telegram).
- File storage in `.taskflow-notifications/`, atomic tmp+rename writes: `line-groups.json` (`{ "<groupId>": { "name", "projectIds" } }`) and `line-group-members.json`.
- Webhook still acknowledges with 200 before doing the slow work.

## Approaches
- **A. Share the platform-neutral group helpers with Telegram; LINE-specific code in its own files; one admin page with two sections — chosen by the user.** Fixes to answer quality, memory or task context reach both platforms; admins see all groups in one place. Cost: small, behaviour-preserving moves/renames in the Telegram code, guarded by its existing tests.
- B. Separate LINE copy of everything and a separate `/admin/line` page — rejected: two copies of logic that just needed several race/persistence fixes; every fix would have to be made twice.
- C. One unified group model/file/API for both platforms — rejected: rewrites working Telegram storage and API for little gain.

## Decided by the user
- LINE groups should work like the Telegram groups (all four abilities above).
- Approach A.

- **Removing a LINE group from the admin page also makes the bot leave that LINE group** (`POST /v2/bot/group/{groupId}/leave`), then deletes its connection, members and project links. Re-using it later needs someone in the group to invite the bot again and send a new connect code. (Unlike Telegram, where Remove leaves the bot in the chat.)

## Builder's calls (Claude's proposals, not user decisions)
- Remove flow: call LINE `leave` first. Success, or a LINE "not found / not in group" response, then remove locally. Network or 5xx failure → return an error and keep the group connected so the admin can retry. The `leave` webhook that may follow is idempotent (an unknown group is ignored). The page's confirm text says the bot will leave the LINE group and must be invited again to come back.
- Move the platform-neutral helpers out of `server/telegramGroupChat.ts` into `server/groupChat.ts` (`GroupChatHistory`, `userTurn`, `buildGroupMessages`, `groupSystemPrompt` with a platform name parameter, `nameCall`, `buildGroupTaskContext`, `stripSpeakerPrefix`, roster/data-message builders). Telegram-only code (HTML conversion, Telegram statuses, the Telegram `GroupMemberRegistry` and roster formatting) stays unchanged; LINE gets its own small member registry keyed by LINE user id (no admin/username concepts), so the Telegram member file and code are untouched. Re-export or update imports; all existing Telegram tests must pass unchanged in behaviour.
- `parseGroupFile` / `serializeGroupFile` reused for `line-groups.json`; LINE group ids validated as `C` + 32 hex.
- LINE group code in `server/lineGroupChat.ts` (event parsing, trigger detection, member updates, plain-text formatting, unit-tested) and wiring in `server/lineAssistant.ts`. New local-only endpoint `POST /api/line/groups` with actions `group-status`, `group-connect`, `group-projects`, `group-remove`, in the LINE plugin.
- Bot display name from `GET /v2/bot/info`, cached; group name from the group summary API, refreshed at most every 30 min; member count likewise; member display names fetched once per new member and cached in the registry. Cap 500 members per group.
- The bot's sent message ids (from the reply API response `sentMessages`) are remembered per group (last 200, in memory) for the quote trigger; after a restart, quoting an older bot message does not trigger — mention or name call still works.
- Bot `leave` event (bot removed from the group): the group is disconnected and its members and links deleted, same as the Remove button.
- Project link change or removal clears that group's conversation memory and drops answers still being written (same epoch rule as Telegram).
- Admin page: keep the path `/admin/telegram` (avoids breaking links), rename the menu label and heading to "บอทกลุ่ม (Telegram / LINE)", reuse the group card component with platform-specific hints; each section polls its own API (15 s, 3 s while a connect code is waiting).
- Group answers use Telegram's group settings (`max_tokens` 2500) with a 40 s AI timeout, so the reply token is still valid. On AI failure or timeout the bot uses the reply token to send the same apology Telegram sends, not silence. 1:1 chat keeps its 20 s / 1024 tokens.
- `lineAssistant` is registered only in `server/index.ts` (used by `npm run dev`, `start` and Docker), not in `vite.config.ts`; under plain `vite` there is no LINE webhook or group API, the same as Telegram group management there.
- `/connectgroup` and `/members` in a LINE group work for anyone in the group, like Telegram; the code itself is the authorisation.
