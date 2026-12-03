# Group Q&A Reads the Sheet Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group Q&A (LINE and Telegram) answers from the live sheet rows of sheet-linked projects, including Module and Feature, and falls back to the database when the read fails.

**Architecture:** server/sheetTaskReader.ts holds a 30 s cached reader and a helper that maps a group's linked projects to their sheet rows. `buildGroupTaskContext` accepts those rows. The LINE service and the Telegram handler call the helper before building the context. `createSheetUpdateService` reports writes, so the cache is dropped.

**Tech Stack:** TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-group-qa-reads-sheet-design.md`

## Global Constraints

- Cache TTL is 30000 ms per spreadsheet id. In-flight reads are shared. Failures are not cached.
- A project's rows are the rows whose `project` matches its name, trimmed and case-insensitive.
- A sheet task has `sheetOwner` set to the Owner text, or `'(ไม่ระบุในชีต)'` when blank. It has no priority.
- A read error for a sheet means its projects use database tasks. The answer is still sent.
- Server type check: strict tsc on the changed server files, as in the earlier plans.

## Review Focus

1. Two linked projects in one spreadsheet cause one read, not two.
2. A linked project with no rows in the sheet yet gives an empty task list from the sheet. It does not fall back to the database: the sheet is the source.
3. A question just after a confirmed write sees the written row, because the cache was forgotten.
4. A project without `sourceSheetUrl` keeps its database tasks.
5. The Telegram and LINE handlers behave as before when `readSheetRows` is absent.

---

### Task 1: cached sheet reader and project mapping

**Files:** Create `server/sheetTaskReader.ts`. Test: create `server/__tests__/sheetTaskReader.test.ts`.

**Interfaces (produces):**
```ts
export type SheetTaskReader = { rows(sheetUrl: string): Promise<SheetTaskRow[]>; forget(spreadsheetId: string): void };
export function createSheetTaskReader(deps: { sheets: Pick<GoogleSheets, 'readTaskSheet'>; ttlMs?: number; now?: () => number }): SheetTaskReader;
/** projectId → rows, for the linked projects that have a sheet URL and whose read succeeded. */
export function loadSheetRows(snapshot: Record<string, unknown>, projectIds: string[], read: (sheetUrl: string) => Promise<SheetTaskRow[]>): Promise<Map<string, SheetTaskRow[]>>;
```
`rows` throws for a URL with no spreadsheet id. `loadSheetRows` reads each distinct URL once and leaves out the projects whose read throws.

- [ ] Step 1: Write tests:
  - `caches for 30 s and shares an in-flight read`: two concurrent `rows()` calls give one `readTaskSheet` call. The same URL at +29 s gives no new read. At +31 s it reads again.
  - `does not cache a failure`: the first read rejects, the second resolves.
  - `forget drops the cache`.
  - `maps linked projects to their rows, one read per sheet`: p1 'Alpha' and p2 'beta' share a URL, p3 has no URL, p4 is not linked. Expect a map with p1 and p2 holding only their own rows (case-insensitive match), and `read` called once.
  - `leaves out a project whose sheet read fails`.
- [ ] Step 2: Run `npx vitest run server/__tests__/sheetTaskReader.test.ts`. Expected: FAIL (the module is missing).
- [ ] Step 3: Implement.
- [ ] Step 4: Run it again. Expected: PASS.
- [ ] Step 5: Commit `feat: cached reader for a group's sheet rows`.

### Task 2: context from sheet rows, with Module and Feature

**Files:** Modify `server/groupChat.ts` (`buildGroupTaskContext`, `groupSystemPrompt`). Test: `server/__tests__/groupChat.test.ts`.

**Interfaces:** `buildGroupTaskContext(snapshot, projectIds, askerUserId?, now?, sheetRows?: Map<string, SheetTaskRow[]>)`.

- Every task object gains `module` and `feature` when they are non-empty.
- Projects in `sheetRows` use the rows: `{ title, project, module, feature, sheetOwner, status, startDate: start, dueDate: end }`.
- `tasksPerSheetOwner` counts over the combined list.
- The prompt gains this line in the task lines (Thai): `แต่ละงานมี module และ feature บอกว่าอยู่ส่วนไหนของโครงการ ใช้ตอบคำถามว่างานอยู่ตรงไหน (ห้ามพูดชื่อฟิลด์ ให้เรียกว่า Module และ Feature)`.

- [ ] Step 1: Write tests:
  - `uses sheet rows for a project in sheetRows and keeps database tasks for others`: the database task of p1 is absent, the row title is present with module and feature, p2's database task is present, and the blank owner reads '(ไม่ระบุในชีต)'.
  - `adds module and feature to database tasks`.
  - `counts owners over sheet rows`.
  - The prompt test expects the new line.
- [ ] Step 2: Run `npx vitest run server/__tests__/groupChat.test.ts`. Expected: the new tests FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `npx vitest run server`. Expected: PASS.
- [ ] Step 5: Commit `feat: group answers can use sheet rows, with Module and Feature`.

### Task 3: wire LINE, Telegram and the write hook

**Files:**
- Modify `server/lineGroups.ts`: `LineGroupDeps.readSheetRows?`. Before `buildGroupTaskContext`, call `loadSheetRows(snapshot, projectIds, deps.readSheetRows)` when it is present, with a catch that falls back to an empty map.
- Modify `server/lineAssistant.ts`: pass the option through.
- Modify `server/taskNotifications.ts`: `options.readSheetRows?`, same use.
- Modify `server/groupSheetUpdates.ts`: `SheetUpdateDeps.onSheetWritten?(spreadsheetId)`, called after a successful `batchUpdate`.
- Modify `server/index.ts`: build `sheets` once, `reader = createSheetTaskReader({ sheets })` when sheets exist, and pass `readSheetRows: reader.rows`, `onSheetWritten: reader.forget`.
- Tests: `server/__tests__/lineGroups.test.ts`, `server/__tests__/telegramGroupAssistant.test.ts`, `server/__tests__/groupSheetUpdates.test.ts`.

- [ ] Step 1: Write tests:
  - LINE `answers from the sheet when readSheetRows is given`: the workspace project p1 has `sourceSheetUrl`. `readSheetRows` returns a row 'SheetRowTitle' with module 'ModA'. The AI data contains 'SheetRowTitle' and 'ModA', and not 'LinkedTaskTitle'.
  - LINE `falls back to the database when the sheet read fails`: the data contains 'LinkedTaskTitle'.
  - Telegram: the same pair, in the style of 'answers a name call with tasks of linked projects only'.
  - groupSheetUpdates: `onSheetWritten` is called with the spreadsheet id after a confirm writes. It is not called when nothing was written.
- [ ] Step 2: Run those three files. Expected: the new tests FAIL.
- [ ] Step 3: Implement.
- [ ] Step 4: Run `npx vitest run server` and the strict tsc on the changed files. Expected: all PASS. The only tsc error is the one that already exists at `taskNotifications(process.env…)` in index.ts.
- [ ] Step 5: Commit `feat: group bot answers from the live sheet`.
