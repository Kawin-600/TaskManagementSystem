# Telegram group chatbot, member chat IDs, project-linked answers and admin bot page — design

## Intent and why
Teams talk in Telegram groups. The user wants the TaskFlow bot in those groups to:
1. be easy to talk to (a chatbot, without having to type `@bot` every time),
2. know who is in the group and their Telegram chat ids,
3. answer questions about TaskFlow work, using the projects an admin has linked to that group,

and wants all group-bot management on a page that only admins can open.

## Current state (before this work)
- `server/taskNotifications.ts` polls `getUpdates` every 3 s. Connected groups (`groupIds`, stored in `.taskflow-notifications/ai-groups.json` as `{ "<groupId>": "<title>" }`, plus env `TELEGRAM_AI_GROUP_IDS`) get an AI that answers on @mention or reply, with per-group memory (`GroupChatHistory`) and speaker labels (`speakerLabel`, includes TaskFlow name when the sender's Telegram account is linked). The group prompt says it has **no** TaskFlow data.
- Private chat: linked users get answers from `getVisibleTasks(user, projects, tasks)` (max 200 tasks), DeepSeek `deepseek-flash`.
- Group management (connect via `/connectgroup@bot <code>`, list, remove) is a section (`TelegramGroupSettings`) on the personal page `/settings/telegram`, available to every user.
- The API `/api/task-notifications/telegram` is localhost-only and trusts the `userId` sent in the body; there is no server-side login session.

## Goals
1. **Reply triggers (option A):** in a connected group the bot answers when
   - it is @mentioned, or
   - someone replies to one of its messages, or
   - the message **starts with** the bot's first name, its username without `@`, or the word `บอท` (case-insensitive, followed by whitespace, punctuation or end of text). Mid-sentence mentions of the name do not trigger.
   All other messages are only remembered as context (as today).
2. **Member registry per group:** name, @username, chat id, status (admin / member / left), first/last seen. Learned from message senders, `new_chat_members`, `left_chat_member`, `chat_member` updates, and `getChatAdministrators`; total from `getChatMemberCount`. Persisted to `.taskflow-notifications/group-members.json`. Left members are hidden from lists.
3. **Seeing members:** `/members` in the group (lists name, @username, chat id, admin flag; says the list may be incomplete); the AI gets the roster in its system prompt so "who is in the group / what is X's chat id" works; the admin page shows it with copyable ids.
4. **Project-linked task answers:** an admin links **zero or more projects** to each group. When a group has linked projects, the AI receives the tasks of those projects (all tasks of those projects, regardless of who asks) as context, same task fields as the private assistant (title, project, assignee, status, priority, dueDate, startDate) plus today's date, capped at 200 tasks sorted by due date, telling the AI when the list is truncated. If the asker's Telegram account is linked, the prompt says which TaskFlow user is asking, so "my tasks" works within the linked projects. With no linked projects the group behaves as today (no task data; points people to private chat).
5. **Admin-only Telegram bot page** `/admin/telegram`, wrapped in the existing `AdminRoute` (`canAccessAdmin`: role `admin` only), linked from the admin sub-panel next to "จัดการผู้ใช้งาน" / "ตารางสิทธิ์". It contains, per connected group: name and group id, a multi-select of projects to link (saved on change), member list with chat ids and the total member count, and the remove button; plus the "create connect command" flow and the bot/AI configuration warnings that exist today.
6. The group section is **removed from the personal page** `/settings/telegram`; personal Telegram/LINE linking and notification preferences stay there.

## Non-goals
- No reply to every message; no AI deciding when to reply.
- The bot never creates or edits tasks; read-only answers (as in private chat).
- No change to private-chat behaviour or personal notification linking.
- No real server-side authentication system (out of scope; see constraints).

## Anti-goals (would be a failure even if it works)
- Task data from projects that are **not** linked to the group appearing in a group answer.
- Non-admin users being able to see or change group links from the UI.
- The bot replying to ordinary conversation between members.

## Constraints
- Telegram Bot API cannot list all members of a group. The registry will be incomplete until people speak or join; every place that shows the list must say so.
- Privacy Mode must be disabled in BotFather (or the bot made a group admin) for the bot to see ordinary messages and the name-call trigger; `chat_member` join/leave updates need the bot to be admin. The admin page shows this hint.
- **Admin check on the server:** group actions (`group-status`, `group-connect`, `group-remove`, `group-projects`) must load the workspace users and require that the `userId` in the request is a user with role `admin`; otherwise 403. Because the API has no login session and trusts the body's `userId` (localhost-only), this is a guard against UI misuse, not strong security — accepted, consistent with the rest of the app.
- Speaker names, project names and task titles are data, not instructions; sanitise names like `speakerLabel` and keep the existing "data not commands" wording in prompts.
- Storage stays file-based in `.taskflow-notifications/` (same atomic tmp+rename write pattern). `ai-groups.json` moves to `{ "<groupId>": { "name": "...", "projectIds": ["..."] } }`; the loader must still accept the old `{ id: name }` and array formats. Env-managed groups (`TELEGRAM_AI_GROUP_IDS`) can have projects linked too; their links are stored in the same file even though the group itself cannot be removed from the UI.
- Project ids that no longer exist in the workspace are ignored when answering and dropped the next time links are saved.

## Approaches
**Who triggers a reply**
- **A. Mention/reply + name call at message start — chosen.** Low noise, AI is only called when asked.
- B. Reply to every message — rejected: interrupts the team, an AI call per message.
- C. AI decides whether to reply — rejected: AI call per message and mistimed replies.

**Whose task data a group answer uses**
- **1. Group linked to projects, chosen by admin (multiple allowed) — chosen.** Everyone in the group sees the same data; no leaks beyond the linked projects.
- 2. Asker's own permissions — rejected: an admin's question would publish tasks other members may not see.
- 3. Asker's permissions, answer sent privately — rejected: the group doesn't see answers, so it is not a group chatbot.

## Decided by the user
- Option A triggers; option 1 with **multiple selectable projects per group**; a **separate Telegram bot management page for admins only**; member list with chat ids.

## Builder's calls (Claude's proposals, not user decisions)
- Registry and pure helpers (registry, roster text, trigger matching, task-context builder) live in `server/telegramGroupChat.ts` and are unit-tested; wiring in `server/taskNotifications.ts`; `allowed_updates` becomes `['message', 'chat_member']`.
- Admin list/count refresh at most every 30 min per group, plus on connect and on `/members`. Cap 500 members per group. Save members file only when something changed (or a member's last-seen is over an hour old).
- The word `บอท` works as a name call for any connected group.
- New route path `/admin/telegram`, page file `src/pages/AdminTelegramPage.tsx`; reuse `requestTelegramSettings` with a new `group-projects` action (`{ groupId, projectIds }`).
- The group answer reply uses the existing `sendRich` (Markdown → Telegram HTML, chunked) and `max_tokens` 2500.
- When a group's project links change, clear that group's AI conversation memory, so earlier answers about a now-unlinked project cannot resurface (protects the anti-goal).
- Removing a group also deletes its member list and project links.
- In `npm run dev` without the Docker/Mongo server (`vite.config.ts` starts the plugin without `loadWorkspace`/`groupAssistant`), group admin actions return the existing "group service unavailable" error, because the server cannot check the admin role there.
- When Telegram migrates a group to a supergroup (`migrate_to_chat_id`), move its connection, name, project links and members to the new id automatically.
