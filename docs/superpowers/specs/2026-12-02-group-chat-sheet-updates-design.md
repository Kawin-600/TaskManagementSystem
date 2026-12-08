# Group chat → Google Sheet task updates — design

## Intent and why
Teams talk about work in their LINE and Telegram groups: someone takes a task, finishes one, pushes a date, or a new piece of work comes up. The Google Sheets that feed TaskFlow are then updated by hand, which a supervisor or admin has to do. The user wants a supervisor or admin to be able to tell the group bot to **summarise**. The bot then reads what was said since the last summary, works out which tasks in the Google Sheet should be **added** or **changed**, shows that list, and writes it to the sheet once the supervisor confirms.

(The user did not say exactly what is painful today; "hand updating is slow and gets missed" is Claude's reading of it.)

## Current state (before this work)
- Group bots: LINE (`server/lineAssistant.ts`, `server/lineGroupChat.ts`) and Telegram (`server/taskNotifications.ts`, `server/telegramGroupChat.ts`), with shared helpers in `server/groupChat.ts`. They answer questions about tasks of the projects linked to the group and are explicitly **read-only**. The system prompt says the bot cannot create or edit tasks.
- Group memory is `GroupChatHistory`: in memory, at most 30 entries, about 12,000 chars and 6 hours per group, lost on restart. That is not enough to summarise a day of chat.
- Who is asking: LINE and Telegram accounts are linked to TaskFlow users (`.taskflow-notifications/*.line.json` and the Telegram equivalent). `User.role` is `admin | supervisor | executive | staff`. `Project.supervisorId` is the project's supervisor.
- Google Sheets are **read-only** today. `server/oneDriveImport.ts` downloads `https://docs.google.com/spreadsheets/d/<id>/export?format=xlsx` without auth. `src/services/excelProjectImport.ts` parses the first worksheet whose header has `ประเภท`, `Module` and `Task`. The columns are `ประเภท` (project), `Module`, `Feature`, `Task`, `Owner`, `Status`, `Start`, `End`, `เพิ่มเติม` (note). A blank `ประเภท` or `Module` cell carries the value from the rows above. `Feature` cells may be merged. `Owner` holds names that map to TaskFlow users by `User.excelAlias` (comma, slash or semicolon separated; first is assignee, rest collaborators). Status words: `Done/Doing/Review/Todo` (also Thai variants).
- Sheet → TaskFlow sync: `Project.sourceSheetUrl` records the sheet a project came from. Once a day after 07:00 Bangkok, a supervisor's open browser re-imports synced sheets (`ProjectsOverviewPage` → `ExcelProjectImportModal` → `importProjects` with `syncSheets: true`). That replaces **all** tasks and milestones of each matching project. Task ids are regenerated on every sync, so a TaskFlow task has no stable link to a sheet row. **The sheet is the source of truth.** A change made only in TaskFlow is lost at the next sync.
- Server workspace writes go through the serialized queue in `server/index.ts` (`POST /api/workspace/:method`, running `LocalStorageRepository` methods against `MongoWorkspaceStore`).
- Google Cloud is set up (2026-12-02). There is a project with the Sheets API enabled and a service account with no project roles. Its JSON key is in `.env.local` as `GOOGLE_SERVICE_ACCOUNT_JSON` (one line, single-quoted). `.env.local` is git-ignored and is loaded by both `npm run dev` and Docker `env_file`. A token request with scope `https://www.googleapis.com/auth/spreadsheets` succeeds, and the Sheets API answers. The user is sharing each sheet with the service account email as Editor.

## Goals
1. **Trigger:** in a connected LINE or Telegram group, an authorised person asks the bot to summarise.
2. **Who may:** only a person whose LINE or Telegram account is linked to a TaskFlow user with role `admin` or `supervisor`. Anyone else gets a short "only supervisors and admins can do this" reply. An unlinked account is told to link its account first.
3. **Which projects:** every project linked to that group that has a `sourceSheetUrl`, for **any** supervisor or admin. The admin linking a project to the group is the authorisation. `project.supervisorId` is **not** used: live data shows every sheet-backed project has the importing admin as `supervisorId`, because `importProjects` sets it to the importer. Linked projects without a sheet are mentioned as "cannot be updated, no sheet". The result is one shared chat log and checkpoint per group.
4. **What chat is read:** every text message in the group since the last summary of that group, kept on the server so a restart does not lose it.
5. **Proposal first:** the bot replies with a numbered list of proposed changes. Each is either *add task* or *change task*, with the fields involved, old → new values for changes, and who said it. **Nothing is written until confirmed.**
6. **Confirm:** the person replies to confirm all, confirm some by number, or cancel. Only confirmed items are applied.
7. **Apply:** confirmed items are written to the Google Sheet. The affected projects in TaskFlow are then refreshed from the sheet right away, so the website matches without waiting for the morning sync.
8. **Report:** the bot replies with what was written and what was skipped and why.
9. Works the same on LINE and Telegram.

## Non-goals
- Deleting tasks or rows.
- Editing anything other than task rows in sheets that are a linked project's `sourceSheetUrl`.
- Automatic or scheduled summaries; summaries in 1:1 chats; LINE rooms.
- Changing the daily sheet → TaskFlow sync, milestones, comments, or the read-only Q&A behaviour.
- A web UI for proposals. The flow lives in the chat.

## Anti-goals (failure even if it "works")
- A sheet change without an explicit confirmation from an authorised person.
- A change to a project that is not linked to the group where it was confirmed.
- Overwriting a cell someone else changed after the proposal was made.
- Chat text from one group reaching another group's prompt, or being kept after it was summarised.
- The service-account key appearing in git, logs, error messages or API responses.
- A new row the existing importer then reads wrongly (wrong project or module, or skipped).

## Constraints
- LINE: reply token only (no push, per the LINE group design), valid about a minute, plain text, ≤ 5 messages of ≤ 5000 chars. The proposal and the result each answer a message from the supervisor, so each has its own reply token. AI work must finish inside the token's life.
- Telegram: existing HTML formatting rules and length limits.
- Names, chat text, task titles and sheet contents are data, not instructions (same sanitising and prompt wording as the existing group bots).
- Sheets API quotas (about 300 requests per minute per project, from memory) are far above the expected use.
- File storage under `.taskflow-notifications/`, atomic tmp+rename writes, like the other group files.
- Existing Telegram and LINE tests keep passing.

## Approaches
- **A. Server writes to the sheet through the Google Sheets API with a service account. Chosen by the user.** Set up once, and a new sheet only needs to be shared with the service account. Everything lives in this repo and is testable. Costs: a Google Cloud account and a key on the server, and the code must handle the sheet's carried-down/merged layout itself. The Sheets API is free.
- B. Google Apps Script bound to each sheet, called by the server. No Google Cloud and runs as the sheet owner, but it must be installed and redeployed in every sheet, and the logic lives outside the repo. Kept as the fallback if a company Google Workspace policy blocks keys or sharing.
- C. Change TaskFlow only and push to the sheet later. Rejected: the daily sync replaces the project's tasks from the sheet, so the change would be lost first.

## Decided by the user
- The bot proposes and a person confirms before anything is written (rather than writing directly and reporting).
- Only supervisors and admins can summarise and confirm. Any supervisor or admin covers every sheet-backed project linked to the group.
- Cancel keeps the chat, so the summary can be run again.
- The bot may **create new tasks** when the chat shows one was agreed, including under a module that does not exist yet in that project. (Claude read this as: no new *projects* (`ประเภท`) in the sheet, and no changes to `ประเภท`/`Module` on existing rows. The user was told this and can correct it.)
- Once confirmed, changes apply straight away to the sheet and to TaskFlow.
- Chat volume: about 100 messages a day in the busiest group.
- The chat window is "since the last summary".
- Approach A (Sheets API, service account). Setup done as described above.

## Builder's calls (Claude's proposals, not user decisions)
**Trigger and confirmation**
- Trigger: the command `/summary` on both platforms, plus the bot being called in the usual way (mention, quote or name call) with a message containing `สรุป`. Other calls keep the normal Q&A.
- The proposal is answered by replying `ยืนยัน` (all), `ยืนยัน 1,3` (some), or `ยกเลิก`, either as a reply to the proposal message or as a name call. Only the person who asked can confirm or cancel, or an admin in the group. One open proposal per group. A new `/summary` replaces it and covers the same window plus newer messages.
- A proposal expires after 30 minutes. It is held in memory: after a restart it is gone and the person runs `/summary` again. Nothing was written, and the checkpoint did not move.
- If the AI finds nothing to change, it says so and the checkpoint moves.

**Chat log**
- New per-group log on disk: `.taskflow-notifications/group-chat-log.json`, keyed `<platform>:<groupId>`. Entries hold time, platform message id, sender id, sender display name, linked TaskFlow user name if any, and text. Only text messages from connected groups are kept, plus the bot's own answers marked as such. Commands and confirm/cancel replies are left out.
- Cap per group: 2,000 messages or 7 days, oldest dropped first. When the window was cut, the proposal says so.
- **Checkpoint:** when a proposal is confirmed (fully or partly), or the AI finds nothing to change, the log for that group is trimmed up to the last message the proposal covered. **Cancel does not move the checkpoint**, so a bad proposal can be retried with `/summary`.
- **Volume:** the busiest group has about 100 messages a day (user, 2026-12-02). One summary reads at most the oldest 300 unsummarised messages. If more are waiting, the proposal says "covered up to HH:MM, N messages left, run /summary again". The checkpoint moves only past what was read, so nothing is lost, and each AI call stays small enough for the LINE reply token.
- The existing in-memory `GroupChatHistory` stays as is for Q&A.

**AI proposal**
- Before calling the AI, read each allowed project's sheet **live** through the Sheets API (values plus merges), parse it with the same rules as `excelProjectImport.ts`, and give every task row a short reference (e.g. `R12`).
- The AI gets the chat window (time, speaker, TaskFlow name), the allowed projects' tasks with row references, the users' names and `excelAlias`es, and today's date. It returns strict JSON: `{ items: [{ kind: 'add' | 'update', project, ref?, module?, feature?, title?, owner?, status?, start?, end?, note?, evidence: { speaker, quote } }] }`.
- **Fields an update may change (Claude's call):** `Owner`, `Status`, `Start`, `End`, `เพิ่มเติม`, and `Task` (rename). Never `ประเภท` or `Module`: writing into a carried-down cell re-parents every row below it. `Feature` only when its cell is not part of a merge; otherwise the item is flagged "Feature is merged, change it in the sheet". Moving a task to another module or project is out of scope (it would need row moves or deletes). The stale check for a rename matches the row by its **old** title.
- Server-side validation drops or flags items that name a project outside the allowed set, a ref that does not exist, an unknown owner (owner must match a `User.excelAlias`), a bad date or status, or an update with no real change. Flagged items are shown with the reason and cannot be confirmed.
- Prompt rules: propose only what the chat clearly states or agrees. Hedged talk ("น่าจะ", "ลองดู") and questions are not changes. Do not invent dates. `review` means waiting for review, not done.
- AI: the existing DeepSeek client with `max_tokens` large enough for the JSON. Timeout 45 s on LINE (reply token); on timeout or failure, the bot apologises using the token and the checkpoint does not move. Telegram uses the same timeout for simplicity.

**Writing to the sheet**
- Auth: sign a JWT with the service-account key (RS256, `node:crypto`), exchange it for an access token, and cache the token until shortly before it expires. Use `fetch` against the REST API, with no new dependency. The spreadsheet id comes from `sourceSheetUrl`. The worksheet is the first one with the `ประเภท/Module/Task` header, as in the importer.
- **Stale check:** at confirm time, re-read the sheet. For each update, the row at the reference must still have the same project/module/title, and the cells being changed must still hold the values shown as "old". Otherwise the item is skipped and reported ("someone changed this row").
- Updates: write only the changed cells (`values.batchUpdate`, `USER_ENTERED`).
- Adds: insert a row right after the last row of that module inside that project (`insertDimension` with `inheritFromBefore: true`, so formatting carries over), leaving `ประเภท` and `Module` blank so the importer carries them down, and fill Feature/Task/Owner/Status/Start/End/เพิ่มเติม. If the module does not exist in the project, add the row after the project's last row with `Module` filled. Apply inserts bottom-up so earlier row numbers stay valid. Then parse the sheet again and check the new task appears under the intended project and module.
- Values: `Status` as `Todo/Doing/Review/Done`. `Owner` as `excelAlias` names joined by `, `. Dates entered as `YYYY-MM-DD`, then displayed with the format copied from the row above.
- A sheet that is not shared with the service account (403) causes every item for it to be skipped. The report gives the service-account email to share with.

**Refreshing TaskFlow**
- **Parse source for the refresh (Claude's call):** download the same unauthenticated xlsx export the morning sync uses (`server/oneDriveImport.ts` logic) and parse it with `parseProjectExcel`, so the refresh and the morning sync produce identical tasks and the website does not change twice. (Live check 2026-12-02: one sheet, "Work plan Test", holds 4 linked projects and is readable both by link and by the service account.) Sheets API reads are used only for the proposal, the stale check and the row positions. Note that Google's export can lag a few seconds behind API writes. Retry the refresh once if the written values are not visible yet.
- **Which projects are refreshed (Claude's call):** only the projects that received writes, not every project in the sheet.
- After a sheet's writes succeed, re-import the affected projects from that sheet on the server through the same serialized workspace queue as `/api/workspace/*`. Use `importProjects` with `syncSheets: true`, each project's own `supervisorId`, and owner names mapped to users through `excelAlias` as `ExcelProjectImportModal` does. Extract the queue into a small shared function so the endpoint and the bot use the same one.
- This replaces those projects' tasks the same way the daily sync already does (including regenerated ids).
- If the refresh fails, the sheet stays correct and the bot says the website will catch up at the next sync.

**Structure**
- New platform-neutral module `server/groupSheetUpdates.ts`: chat log, proposal store, AI request and response validation, the confirm parser and message formatting, with no I/O, unit-tested. New `server/googleSheets.ts`: token, read, row insert and cell write, with `fetch` injectable for tests. Sheet row parsing is shared with `excelProjectImport.ts` where practical. Wiring goes into the LINE and Telegram group handlers.
- The group system prompt's "you cannot create or edit tasks" line stays for normal Q&A. The summary flow uses its own prompt.

## Left to the builder
- Exact wording of bot messages (Thai, short, consistent with existing bot messages).
- Splitting long proposals across LINE's 5-message limit (cap at 20 items and say how many more were left out).
- Test layout, and whether the proposal JSON is requested with DeepSeek's JSON mode.
