# LINE Group Chatbot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bring the LINE bot up to parity with the Telegram group bot. In connected LINE groups it should answer when called, keep a member list, answer from admin-linked projects, and be managed in a LINE section of the admin bot page.

**Architecture:** The platform-neutral group helpers move from `server/telegramGroupChat.ts` to `server/groupChat.ts`. `telegramGroupChat.ts` re-exports them, so Telegram behaviour and imports don't change. LINE-only pure helpers go in `server/lineGroupChat.ts` and a thin LINE HTTP client in `server/lineApi.ts`. The stateful service `server/lineGroups.ts` holds groups, members, conversation and admin actions. It is created with injected dependencies, so tests use a fake LINE API and a fake AI. `server/lineAssistant.ts` wires it into the existing webhook and adds the local-only `POST /api/line/groups`. The admin page gets a LINE section.

**Tech Stack:** TypeScript, Node, Vite-style Connect middleware (mounted on Express in `server/index.ts`), LINE Messaging API, DeepSeek chat API, React 18, Tailwind, Vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-01-line-group-chatbot-design.md`

## Global Constraints

- Telegram must not change: its behaviour, `ai-groups.json` / `group-members.json` formats, and `/api/task-notifications/telegram` responses. All existing tests pass with their assertions unchanged. The only allowed edits are the fetch stubs in `AdminTelegramPage.test.tsx` (Task 7).
- LINE group id: `/^C[0-9a-f]{32}$/`. LINE user id: `/^U[0-9a-f]{32}$/`. Only `source.type === 'group'` is handled; rooms are ignored.
- Files in the storage dir (default `.taskflow-notifications`, overridable by `options.storageDir`): `line-groups.json` = `{ "<groupId>": { "name": string, "projectIds": string[] } }`, and `line-group-members.json`. Write both through `createJsonWriter` (`server/jsonFileQueue.ts`).
- Connect code: `randomBytes(18).toString('base64url')`, valid 10 minutes, single use. The command is `/connectgroup <code>`.
- Triggers: `mention.mentionees[].isSelf === true`, or `quotedMessageId` is in the bot's sent ids for that group (last 200, in memory), or `nameCall(text, [botDisplayName, 'บอท'])`.
- Group AI call: DeepSeek `deepseek-flash`, `max_tokens` 2500, `temperature` 0.7, `thinking: { type: 'disabled' }`, timeout 40 000 ms. The 1:1 path is unchanged (20 s, 1024 tokens).
- Replies use only the reply API: at most 5 text messages of ≤ 5000 chars, plain text with Markdown stripped, and the first one quotes the asker (`quoteToken`). Never call push for groups.
- Member cap 500 per group. Group name and member count refresh at most every 30 minutes per group (forced on connect and `/members`). `/members` is throttled to once per 15 s per group.
- Admin actions need `loadWorkspace`, otherwise `503 { error: 'group_service_unavailable' }`. A `userId` whose role is not `admin` gets 403.
- Thai copy, exact:
  - apology: `ขออภัย ขณะนี้ตอบคำถามไม่ได้ กรุณาตรวจสอบการตั้งค่า AI แล้วลองอีกครั้ง`
  - links changed: `การตั้งค่าโครงการของกลุ่มนี้เพิ่งเปลี่ยน กรุณาถามใหม่อีกครั้ง`
  - connected: `เชื่อมต่อกลุ่มแล้ว แท็กบอทหรือพิมพ์ "บอท" นำหน้าข้อความเพื่อถาม AI ได้เลย พิมพ์ /members เพื่อดูรายชื่อสมาชิก`
  - clear: `ล้างความจำบทสนทนาของ AI ในกลุ่มนี้แล้ว`
  - members note: `บอทรู้จักเฉพาะคนที่เคยพิมพ์ในกลุ่มหรือเข้ากลุ่มหลังบอท`
- Names, project names and task titles are data, not instructions. Sanitise display names like `clean()` does (no newlines or brackets, max 60 chars).

## Review Focus

1. **A group that isn't connected stays silent**, even when someone mentions the bot, quotes it or calls "บอท". Only `/connectgroup <valid code>` gets a response. Test in Task 4.
2. **Remove while LINE can't be reached keeps the group connected** (502). After a successful remove, the `leave` webhook LINE sends for it is a no-op and doesn't throw. Test in Task 6.
3. **Project links change while an answer is being written:** the old answer is not sent; the "links changed" text is sent instead. Test in Task 5.
4. **Group message without `source.userId`** (LINE leaves it out for some users): no crash, no registry entry, and the answer still works with the speaker `ไม่ทราบชื่อ`. Test in Task 5.
5. **A webhook body mixing a 1:1 event and group events:** the 1:1 reply works exactly as before, the response is 200 before the slow work, and one failing group event doesn't stop the rest. Test in Task 6.

---

## File Structure

- `server/groupChat.ts` (create): platform-neutral helpers moved from `telegramGroupChat.ts`, plus a `platform` option on `groupSystemPrompt`.
- `server/telegramGroupChat.ts` (modify): keep the Telegram-only code and re-export everything moved, so existing imports compile.
- `server/telegramGroupStore.ts` (modify): `parseGroupFile` takes an optional group-id validator.
- `server/localRequest.ts` (create): the local-only request guard, extracted from `taskNotifications.ts`.
- `server/taskNotifications.ts` (modify): use `isLocalRequest`. No behaviour change.
- `server/lineGroupChat.ts` (create): LINE pure helpers (ids, trigger detection, plain-text formatting, member registry, rosters, sent-id log).
- `server/lineApi.ts` (create): `LineApi` interface and fetch implementation.
- `server/lineGroups.ts` (create): `createLineGroupService`, which handles group events and admin actions.
- `server/lineAssistant.ts` (modify): `storageDir` option, `readLineLinks`, route group events to the service, `POST /api/line/groups`.
- `src/services/lineGroups.ts` (create): `requestLineGroups`.
- `src/components/admin/BotGroupCard.tsx` (create): group card shared by both sections.
- `src/pages/admin/LineGroupsSection.tsx` (create): LINE section.
- `src/pages/AdminTelegramPage.tsx` and `src/components/layout/ContextualSubPanel.tsx` (modify): heading and menu label.

---

### Task 1: Shared group helpers

**Files:**
- Create: `server/groupChat.ts`
- Modify: `server/telegramGroupChat.ts`, `server/telegramGroupStore.ts`
- Test: `server/__tests__/groupChat.test.ts`, `server/__tests__/telegramGroupStore.test.ts`

**Interfaces:**
- Produces (from `server/groupChat.ts`): `GroupChatEntry`, `ChatMessage`, `clean(value: unknown, max: number): string`, `GroupChatHistory`, `userTurn`, `buildGroupMessages`, `nameCall`, `buildGroupTaskContext`, `stripSpeakerPrefix`. All keep their current signatures.
- `groupSystemPrompt(groupTitle: string, extra?: { hasRoster?: boolean; hasTasks?: boolean; platform?: 'telegram' | 'line' }): string`. The default `'telegram'` gives byte-identical output to today.
- `groupDataMessage(data: { members: object[]; memberCount?: number | null; membersKnown?: number; taskContext?: string | null }): string`. `members` is widened from `PromptMember[]`; the output is unchanged.
- `parseGroupFile(data: unknown, isGroupId?: (id: string) => boolean): Map<string, GroupConfig>`. The default is the current `/^-\d+$/` test.

- [ ] **Step 1: Pin the current Telegram prompt.** Before changing anything, add `groupSystemPrompt keeps the Telegram wording` to `groupChat.test.ts`. It imports from `../telegramGroupChat` and runs `expect(groupSystemPrompt('ทีม', { hasRoster: true, hasTasks: true })).toMatchInlineSnapshot()` and the same with `{ hasRoster: true }`. Run `npx vitest run server/__tests__/groupChat.test.ts -u` once to write the snapshots, then commit them as they are.
- [ ] **Step 2: Write the failing tests.**
  - `LINE prompt wording`: `groupSystemPrompt('ทีม', { hasRoster: true, hasTasks: true, platform: 'line' })` contains `กลุ่ม LINE`, `ข้อความธรรมดา` and `lineUserId`, and contains neither `Telegram` nor `Markdown ได้`.
  - `parseGroupFile accepts LINE ids with a validator`: `parseGroupFile({ ['C' + 'a'.repeat(32)]: { name: 'x', projectIds: ['p1'] }, '-1': 'tg' }, (id) => /^C[0-9a-f]{32}$/.test(id))` has size 1, and the LINE entry's `projectIds` is `['p1']`.
- [ ] **Step 3: Run them.** `npx vitest run server/__tests__/groupChat.test.ts server/__tests__/telegramGroupStore.test.ts`. Expected: the two new tests FAIL.
- [ ] **Step 4: Move the helpers and add the LINE variant.**
  - Move the listed helpers and `clean` to `server/groupChat.ts`, and re-export them from `telegramGroupChat.ts` (`export { … } from './groupChat'`). Change the Step 1 test import to `../groupChat`.
  - LINE prompt wording:
    - Header: `คุณเป็นผู้ช่วย AI ในกลุ่ม LINE…`.
    - Label line: `[ชื่อ id:รหัสผู้ใช้ LINE]`.
    - Formatting line: `ตอบเป็นภาษาเดียวกับผู้ถาม (ปกติภาษาไทย) อย่างเป็นธรรมชาติ ละเอียดพอเหมาะ ตอบเป็นข้อความธรรมดา ไม่ใช้ Markdown ไม่ต้องใส่ป้ายชื่อหรือเวลานำหน้าคำตอบของคุณเอง`.
    - Task lines: say `ชื่อ LINE` and `เชื่อมบัญชี LINE`.
    - Roster line: fields `(name, lineUserId, taskflow)`. The incomplete-list reason is `บอทรู้จักเฉพาะคนที่เคยพิมพ์หรือเข้ากลุ่มหลังบอท`. Drop the admin wording.
- [ ] **Step 5: Run the whole suite.** `npx vitest run`. Expected: all PASS, including both inline snapshots unchanged.
- [ ] **Step 6: Commit.** `git commit -m "refactor: share group chat helpers for LINE; LINE prompt variant"`

### Task 2: Local-only request guard

**Files:**
- Create: `server/localRequest.ts`
- Modify: `server/taskNotifications.ts` (the guard block in `middleware`)
- Test: `server/__tests__/localRequest.test.ts`

**Interfaces:**
- Produces: `isLocalRequest(req: IncomingMessage, env: Record<string, string | undefined>, options?: { allowCrossSite?: boolean }): boolean`. It covers loopback or Docker-forwarded (`TASKFLOW_DOCKER_LOCAL === '1'` and a private address), a local `Host`, and, unless `allowCrossSite`, same-origin and not `sec-fetch-site: cross-site`.

- [ ] **Step 1: Write the failing tests.**
  - `accepts loopback same-origin`: `remoteAddress '127.0.0.1'`, host `localhost:3000`, no origin → true.
  - `rejects a public address`: `'8.8.8.8'` → false.
  - `rejects cross-site`: `sec-fetch-site: 'cross-site'` → false, and true with `{ allowCrossSite: true }`.
  - `docker bridge only with TASKFLOW_DOCKER_LOCAL`: `'172.18.0.1'` → false with `{}` and true with `{ TASKFLOW_DOCKER_LOCAL: '1' }`.
- [ ] **Step 2: Run them.** `npx vitest run server/__tests__/localRequest.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Implement `isLocalRequest` with the exact checks now inline in `taskNotifications.ts`, and replace the inline block with `if (!isLocalRequest(req, env, { allowCrossSite: lineCallback })) return reply(403);`.
- [ ] **Step 4: Run the whole suite.** `npx vitest run`. Expected: all PASS.
- [ ] **Step 5: Commit.** `git commit -m "refactor: extract local-only request guard"`

### Task 3: LINE pure helpers and API client

**Files:**
- Create: `server/lineGroupChat.ts`, `server/lineApi.ts`
- Test: `server/__tests__/lineGroupChat.test.ts`, `server/__tests__/lineApi.test.ts`

**Interfaces:**
- Produces (`lineGroupChat.ts`):
  - `isLineGroupId(id: unknown): id is string` and `isLineUserId(id: unknown): id is string`.
  - `lineTrigger(message: { text: string; mention?: { mentionees?: { index: number; length: number; isSelf?: boolean }[] }; quotedMessageId?: string }, botNames: string[], isBotMessage: (id: string) => boolean): { addressed: boolean; prompt: string }`. `prompt` has self-mentions removed (by `index`/`length`) and a leading name call removed.
  - `markdownToLinePlain(markdown: string): string`. It removes `**`, `__`, `~~`, backticks and fences; turns `#` headings into plain lines, list markers `-`/`*`/`+` into `• `, and `[label](url)` into `label (url)`.
  - `splitLineText(text: string, limit = 5000, maxMessages = 5): string[]`. Same cutting rule as `splitTelegramText`. If the text needs more than `maxMessages` parts, the last part is cut and ends with `…`.
  - `lineSpeakerLabel(name: string | undefined, userId: string | undefined, taskflowName?: string | null): string`, e.g. `สมชาย id:U… (TaskFlow: Somchai)`. The default name is `ไม่ทราบชื่อ`.
  - `type LineMember = { id: string; name: string; status: 'member' | 'left'; firstSeen: number; lastSeen: number }`.
  - `class LineMemberRegistry` (cap 500 per group; evicts the oldest `lastSeen`):
    - `record(groupId: string, userId: string, update: { name?: string; status?: 'member' | 'left' }, now?: number): boolean`. Returns true when the name or status changed, the member is new, or `lastSeen` is over an hour old.
    - `has(groupId: string, userId: string): boolean`.
    - `list(groupId: string): LineMember[]`. Left members are excluded; sorted by name with `'th'` collation.
    - `forget(groupId: string): void`.
    - `toJSON(): Record<string, LineMember[]>`.
    - `load(data: unknown): void`. Validates the ids.
  - `lineRoster(members: LineMember[], total: number | null | undefined, taskflowNames: Map<string, string>): string`. The `/members` text: header `สมาชิกที่บอทรู้จัก N คน[ จากทั้งหมด M คน]`, then lines `i. name — TaskFlow: X` or `— ยังไม่เชื่อม TaskFlow`.
  - `lineRosterForPrompt(members: LineMember[], taskflowNames: Map<string, string>, limit = 100): { name: string; lineUserId: string; taskflow: string | null }[]`. Linked members come first, then the most recently seen.
  - `class SentMessageLog`. Methods: `add(groupId: string, ids: string[]): void`, `has(groupId: string, id: string): boolean` and `forget(groupId: string): void`. It keeps the last 200 per group.
- Produces (`lineApi.ts`):
  - `type LineText = { type: 'text'; text: string; quoteToken?: string }`.
  - `interface LineApi`:
    - `botInfo(): Promise<{ displayName: string }>`
    - `groupSummary(groupId: string): Promise<{ groupName: string }>`
    - `memberCount(groupId: string): Promise<number>`
    - `memberProfile(groupId: string, userId: string): Promise<{ displayName: string }>`
    - `leaveGroup(groupId: string): Promise<'left' | 'not_found'>`
    - `reply(replyToken: string, messages: LineText[]): Promise<string[]>`
  - `createLineApi(token: string): LineApi`. It calls `https://api.line.me/v2/bot/…` with `Authorization: Bearer`, 8 s timeout:
    - `info`
    - `group/{id}/summary`
    - `group/{id}/members/count` (`count`)
    - `group/{id}/member/{uid}`
    - `POST group/{id}/leave`: 2xx → `'left'`, 400/404 → `'not_found'`, anything else or a network error → throw
    - `POST message/reply`: returns `sentMessages[].id`
    - Any other non-2xx response throws.

- [ ] **Step 1: Write the failing tests.**
  - `lineTrigger`:
    - a self-mention at index 0 length 5 in `@Bot ช่วยสรุปงาน` → `{ addressed: true, prompt: 'ช่วยสรุปงาน' }`
    - a mention of someone else (`isSelf: false`) → `addressed: false`
    - `quotedMessageId: '9'` with `isBotMessage = (id) => id === '9'` → addressed
    - `บอท สรุปงาน` → addressed, prompt `สรุปงาน`
    - `ขอบคุณบอท` → not addressed
  - `markdownToLinePlain('## หัวข้อ\n- **a**\n[x](https://e.com)')` → `'หัวข้อ\n• a\nx (https://e.com)'`.
  - `splitLineText('a'.repeat(26000))` → 5 parts, each ≤ 5000, and the last ends with `…`.
  - `LineMemberRegistry`:
    - `record` returns true for a new member and false for an immediate repeat
    - status `left` hides the member from `list`
    - over 500 members evicts the oldest
    - `load(toJSON())` round-trips
    - `load` skips a bad group id or user id
  - `SentMessageLog`: after 201 adds, the first id is gone.
  - `lineRoster` contains `จากทั้งหมด 7 คน` and `ยังไม่เชื่อม TaskFlow`.
  - `createLineApi` (stub `fetch`):
    - `leaveGroup` returns `'not_found'` on 404 and throws on 500
    - `reply` returns `['m1']` from `{ sentMessages: [{ id: 'm1' }] }` and sends `Authorization: Bearer t`
- [ ] **Step 2: Run them.** `npx vitest run server/__tests__/lineGroupChat.test.ts server/__tests__/lineApi.test.ts`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement both files.** Use `clean` and `nameCall` from `./groupChat`.
- [ ] **Step 4: Run the same tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: LINE group helpers and Messaging API client"`

### Task 4: LINE group service: connect, members, leave and commands

**Files:**
- Create: `server/lineGroups.ts`
- Test: `server/__tests__/lineGroups.test.ts`

**Interfaces:**
- Consumes: Task 1 (`GroupChatHistory`, `parseGroupFile`, `serializeGroupFile`, `GroupConfig`), Task 3 (everything), `createJsonWriter`.
- Produces:
  - `createLineGroupService(deps: LineGroupDeps): LineGroupService`
  - `type LineGroupDeps`:
    - `api: LineApi | null`
    - `storageDir: string`
    - `loadWorkspace?: () => Promise<Record<string, unknown>>`
    - `ai?: (messages: ChatMessage[]) => Promise<string>`
    - `lineLinks: () => Promise<Map<string, string>>` (LINE user id → TaskFlow user id)
    - `now?: () => number`
  - `type LineGroupService` (the `admin(...)` actions call `connectCode` and `setProjects`, and tests call them directly):
    - `handleEvent(event: any): Promise<void>`
    - `admin(payload: any): Promise<{ status: number; body?: object }>` (filled in Task 6)
    - `isGroupEvent(event: any): boolean` (true when `event?.source?.type === 'group'`)
    - `connectCode(): string` (a new single-use code, valid 10 minutes)
    - `setProjects(groupId: string, projectIds: string[]): string[] | null` (keeps ids passing `isValidProjectId`, de-duplicated; resets the conversation when the links changed, saves; null for an unknown group)
  - Test helper inside the test file: `fakeApi()` returns a `LineApi` with `vi.fn`s and records replies.

How `handleEvent` behaves (Task 4 scope):
- It loads the group and member files lazily, once, using a shared promise so concurrent calls don't load twice.
- `message` + `text` matching `/^\/connectgroup\s+([A-Za-z0-9_-]+)$/` with a valid code:
  - deletes the code and connects the group
  - sets the name from `groupSummary`, or `''` on failure; keeps existing `projectIds`
  - saves, records the sender, refreshes the count (forced)
  - replies with the connected text
- An invalid or expired code is silent.
- Any other event for a group that isn't connected is ignored.
- For a connected group:
  - `message`: record the sender if `source.userId` is valid. Fetch `memberProfile` once for a member the registry doesn't have; on failure, keep the name `ไม่ทราบชื่อ`.
  - `/members`: throttle, force-refresh the count, then reply with `lineRoster(...) + '\n\n' + members note`.
  - `/clearai`: clear the history and reply with the clear text.
  - Any other text starting with `/` is ignored.
  - Everything else goes to the answer path (Task 5). In this task, add the user turn to history only.
- `memberJoined` / `memberLeft`: record `joined.members[].userId` / `left.members[].userId` with status `member` / `left`.
- `leave`: disconnect locally. This removes the group, resets the conversation (bumps the epoch), forgets its members, count and sent ids, and saves. An unknown group is a no-op.
- Message events with `deliveryContext.isRedelivery` are skipped.
- Members are saved when `record` returned true.

- [ ] **Step 1: Write the failing tests.** Use a tmp storage dir and `fakeApi()`. Get codes with `service.connectCode()`.
  - `connects a group with a valid code`: `line-groups.json` has the group with the summary name, and a reply was sent with the connected text.
  - `ignores an expired code`: with `now` advanced by 601 s, there is no reply and no file.
  - `stays silent in an unconnected group` (Review Focus 1): mention with `isSelf`, a `บอท …` message and `/members` cause no `reply` calls.
  - `records members from messages and joins/leaves`: `memberProfile` is called once per new user, and `memberLeft` hides the member.
  - `/members replies with the roster and the note`: it contains `จากทั้งหมด 3 คน` when `memberCount` returns 3.
  - `leave event disconnects`: the group and its members are gone from both files, and a second `leave` doesn't throw.
- [ ] **Step 2: Run them.** `npx vitest run server/__tests__/lineGroups.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `createLineGroupService`.** Implement the event handling described above. Use `parseGroupFile(data, isLineGroupId)` and `serializeGroupFile(groups, new Set())`. Name refresh: re-fetch a group's `groupSummary` and `memberCount` when the last fetch is over 30 minutes old (forced on connect and `/members`); a failure retries after 5 minutes. Keep a per-group epoch map like Telegram's `groupEpochs`.
- [ ] **Step 4: Run the same tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: LINE group connect, member registry and commands"`

### Task 5: LINE group answers

**Files:**
- Modify: `server/lineGroups.ts`
- Test: `server/__tests__/lineGroups.test.ts`

**Interfaces:**
- Consumes: `lineTrigger`, `lineSpeakerLabel`, `lineRosterForPrompt`, `markdownToLinePlain`, `splitLineText`, `SentMessageLog`; `groupSystemPrompt(..., { platform: 'line' })`, `groupDataMessage`, `buildGroupMessages`, `buildGroupTaskContext`, `stripSpeakerPrefix`.

How the answer path works:
1. Build the trigger with `lineTrigger(message, [botDisplayName, 'บอท'], (id) => sent.has(groupId, id))`. The bot name comes from `api.botInfo()`, cached after the first success; until then only `'บอท'` is used.
2. The label is `lineSpeakerLabel(registryName, userId, taskflowName)`. The TaskFlow name comes from `lineLinks()` and the workspace users.
3. `history.add(groupId, { role: 'user', content: userTurn(label, prompt) })`. If the message isn't addressed, stop.
4. Without `ai` or `api`, reply with the apology.
5. Otherwise:
   - capture the epoch
   - `taskContext` = `buildGroupTaskContext(snapshot, projectIds, askerTaskflowId)` when the group has `projectIds`
   - `data` = `groupDataMessage({ members: lineRosterForPrompt(...), membersKnown, memberCount, taskContext })`
   - `answer = stripSpeakerPrefix(await ai(buildGroupMessages(system, history.get(groupId), data)))`
   - An empty answer throws.
6. If the epoch changed, reply with the "links changed" text.
7. Otherwise add the assistant turn and reply with `splitLineText(markdownToLinePlain(answer))`. The first message carries `quoteToken: message.quoteToken` when it is a string. Add the returned ids to `SentMessageLog`.
8. Any error before the reply sends the apology with the same reply token. If `reply` itself throws, log `LINE group reply failed` and stop: no push.

- [ ] **Step 1: Write the failing tests.**
  - `answers a mention with linked-project tasks only`: the group is linked to `p1`, and the `ai` fake captures messages. The data message contains the `p1` task title and not the `p2` title. The reply text is plain (input `**ok**` becomes `ok`), the first message has the quote token, and the returned sent id is recorded.
  - `quoting the bot's message triggers`: after the first answer returns id `m1`, a message with `quotedMessageId: 'm1'` and no mention gets answered.
  - `ordinary message is context only`: the `ai` fake is not called; then a later mention's messages include that earlier text.
  - `asker linked to TaskFlow`: `lineLinks` maps the sender to `u2`, and the data message's tasks contain `"asker":"B"`.
  - `apology on AI failure`: `ai` rejects, and the reply text equals the apology.
  - `links changed mid-answer` (Review Focus 3): `ai` waits on a promise. Meanwhile call `service.setProjects(groupId, [])`. The reply equals the "links changed" text.
  - `no source.userId` (Review Focus 4): the answer is still sent, the registry is unchanged, and the user turn contains `ไม่ทราบชื่อ`.
- [ ] **Step 2: Run them.** `npx vitest run server/__tests__/lineGroups.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement the answer path as described above.**
- [ ] **Step 4: Run the same tests.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: LINE group AI answers from linked projects"`

### Task 6: Admin actions, webhook wiring and `/api/line/groups`

**Files:**
- Modify: `server/lineGroups.ts`, `server/lineAssistant.ts`
- Test: `server/__tests__/lineGroups.test.ts`, `server/__tests__/lineGroupWebhook.test.ts` (new; it uses a tmp storage dir and does not mock `node:fs/promises`, unlike `server/lineAssistant.test.ts`)

**Interfaces:**
- Produces:
  - `lineAssistant(env, options: { loadWorkspace?; storageDir?: string })`. `storageDir` defaults to `resolve('.taskflow-notifications')` and is used by both `workspaceContext` and the service.
  - `readLineLinks(storageDir: string): Promise<Map<string, string>>`. It reads the existing `*.line.json` files and keeps only LINE ids linked to exactly one TaskFlow user. `workspaceContext` uses it, with the same behaviour.
- `admin(payload)`:
  - The checks run in this order. No `loadWorkspace` → `503 { error: 'group_service_unavailable' }`. Not an admin → 403.
  - `group-status` → `200 { count, groups: [{ id, name, projectIds, memberCount: number | null, members: [{ id, name, status, taskflowName: string | null }] }], projects: [{ id, name }], botConfigured: api !== null, aiConfigured: ai !== undefined }`. Group names and counts older than 30 minutes refresh in the background. `projects` are filtered with `isValidProjectId`.
  - `group-connect`: `api` null → `503 { error: 'missing_line_token' }`; otherwise `200 { command: '/connectgroup ' + code }`.
  - `group-projects`: calls `setProjects` with the ids known in the workspace. Returns `200 { projectIds }`; an unknown group or non-array input → 400.
  - `group-remove`:
    - a bad or unknown id → 400
    - `api` null → `503 { error: 'missing_line_token' }`
    - `await api.leaveGroup(id)` returns `'left'` or `'not_found'` → local disconnect (same as the `leave` event) and `200 { removed: true }`
    - it throws → `502 { error: 'line_leave_failed' }` and the group stays
- In `lineAssistant` middleware:
  - `POST /api/line/groups`:
    - checks `isLocalRequest(req, env)` (403 otherwise) and the method (405)
    - JSON body ≤ 64 KB (413 / 400)
    - then `reply(status, body)` with `Content-Type: application/json` and `Cache-Control: no-store`
  - Webhook: after the existing `end(200)`, each event goes to `service.handleEvent` when `service.isGroupEvent(event)`; otherwise it takes the existing 1:1 branch unchanged. Each event runs in its own try/catch.
  - The service is created once per plugin. `api` = `createLineApi(token)` when `LINE_CHANNEL_ACCESS_TOKEN` is set, `ai` is a DeepSeek caller with the Global Constraints settings when `DEEPSEEK_API_KEY` is set, and `lineLinks` = `() => readLineLinks(storageDir)`.
  - `server/index.ts` needs no change.

- [ ] **Step 1: Write the failing tests.**
  - In `lineGroups.test.ts`:
    - `non-admin gets 403` for every action, with nothing changed
    - `group-status lists groups, members with TaskFlow names and projects`
    - `group-remove leaves LINE then forgets the group`
    - `group-remove keeps the group when LINE is unreachable` (Review Focus 2): `leaveGroup` rejects → 502, and `line-groups.json` still has the group. Then a successful remove followed by a `leave` event doesn't throw.
    - `group-remove treats not_found as removed`
  - In `lineGroupWebhook.test.ts`, build signed requests like `server/lineAssistant.test.ts` does:
    - `mixed webhook body` (Review Focus 5): one 1:1 event and two group events, the first of which makes the fake LINE `memberProfile` fetch throw. `res.writeHead` is called with 200 before any LINE or DeepSeek fetch, the 1:1 reply is sent, and the second group event is still handled.
    - `/api/line/groups rejects non-local`: `remoteAddress '8.8.8.8'` → 403.
- [ ] **Step 2: Run them.** `npx vitest run server/__tests__/lineGroups.test.ts server/__tests__/lineGroupWebhook.test.ts server/lineAssistant.test.ts`. Expected: the new tests FAIL and the existing `lineAssistant.test.ts` passes.
- [ ] **Step 3: Implement the admin actions, `readLineLinks`, the `storageDir` option and the wiring.**
- [ ] **Step 4: Run the whole suite.** `npx vitest run`. Expected: all PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: LINE group admin API and webhook wiring"`

### Task 7: Admin page LINE section

**Files:**
- Create: `src/services/lineGroups.ts`, `src/components/admin/BotGroupCard.tsx`, `src/pages/admin/LineGroupsSection.tsx`
- Modify: `src/pages/AdminTelegramPage.tsx`, `src/components/layout/ContextualSubPanel.tsx:173`
- Test: `src/pages/__tests__/AdminTelegramPage.test.tsx`, `src/pages/__tests__/LineGroupsSection.test.tsx`

**Interfaces:**
- Consumes: the Task 6 API responses and error codes.
- Produces:
  - `requestLineGroups(userId: string, action: 'group-status' | 'group-connect' | 'group-projects' | 'group-remove', fields?: { groupId: string } | { groupId: string; projectIds: string[] }): Promise<any>`. It POSTs to `/api/line/groups` with `telegramHeaders()` and a 10 s timeout. Errors map as follows:
    - 403 → `เฉพาะผู้ดูแลระบบเท่านั้น`
    - `group_service_unavailable` → the same text as Telegram's
    - `missing_line_token` → `ยังไม่ได้ตั้งค่า LINE Channel Access Token บนเซิร์ฟเวอร์`
    - `line_leave_failed` → `บอทออกจากกลุ่ม LINE ไม่สำเร็จ กรุณาลองใหม่`
    - anything else → `ติดต่อระบบบอท LINE ไม่สำเร็จ`
  - `BotGroupCard` is the existing `GroupCard` generalised. The project checkboxes, member list, count and remove button stay. Member ids and badges come in through props, so the Telegram rendering stays identical (the existing assertions keep passing).

LINE section behaviour:
- It mirrors the Telegram part of the page: own polling (15 s, 3 s while a command is shown), project saving with the same stale-poll guard, and its own feedback line.
- Heading `กลุ่ม LINE`. Button `สร้างคำสั่งเชื่อมกลุ่ม LINE`.
- Intro: `เชื่อมต่อแล้ว N กลุ่ม · เชิญบอทเข้ากลุ่ม LINE ก่อน (เปิด "Allow bot to join group chats" ใน LINE Official Account Manager) แล้วส่งคำสั่งด้านล่างในกลุ่ม ในกลุ่มให้แท็กบอท ตอบกลับข้อความของบอท หรือพิมพ์ "บอท" นำหน้าข้อความ และพิมพ์ /members เพื่อดูรายชื่อสมาชิก`.
- Config warning names `LINE Channel Access Token` and/or `DeepSeek API Key`.
- Members hint: `LINE ไม่อนุญาตให้บอทดึงรายชื่อสมาชิกทั้งหมด บอทจึงรู้จักเฉพาะคนที่เคยพิมพ์หรือเข้ากลุ่มหลังบอท`.
- Member code shown = LINE user id.
- Remove confirm: `ยกเลิกการเชื่อมต่อกลุ่ม "<name>"? บอทจะออกจากกลุ่ม LINE นี้ รายชื่อสมาชิกและโครงการที่ผูกไว้จะถูกลบ หากต้องการใช้อีกต้องเชิญบอทเข้ากลุ่มใหม่`.

Page changes:
- Title `จัดการบอทกลุ่ม (Telegram / LINE)`.
- The existing Telegram content goes under a `กลุ่ม Telegram` subheading, and `<LineGroupsSection />` comes after it.
- Menu label `บอทกลุ่ม (Telegram / LINE)`.

- [ ] **Step 1: Write the failing tests.**
  - In `AdminTelegramPage.test.tsx`, change only the fetch stubs: `/api/line/groups` returns `{ count: 0, groups: [], projects: [], botConfigured: true, aiConfigured: true }` and other URLs keep the current responses. Add `shows the LINE section`: the heading `กลุ่ม LINE` and the button `สร้างคำสั่งเชื่อมกลุ่ม LINE`.
  - New `LineGroupsSection.test.tsx`, with an admin user and the fetch stubbed:
    - `lists a LINE group with members, LINE ids and project checkboxes`
    - `connect shows /connectgroup code`
    - `remove asks with the leave warning and shows line_leave_failed text on 502`
    - `non-admin sees เฉพาะผู้ดูแลระบบเท่านั้น`
- [ ] **Step 2: Run them.** `npx vitest run src/pages/__tests__`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement the service, card extraction, section, heading and menu label.**
- [ ] **Step 4: Run the whole suite and the build.** `npx vitest run && npm run build`. Expected: all PASS and the build succeeds.
- [ ] **Step 5: Commit.** `git commit -m "feat: LINE groups on the admin bot page"`
