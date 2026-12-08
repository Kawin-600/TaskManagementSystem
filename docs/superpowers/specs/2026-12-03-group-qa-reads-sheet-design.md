# Group bot answers from the live sheet

Date: 2026-12-03. Size: small change.

## Why

When someone asks the group bot (LINE or Telegram) about tasks, it answers from TaskFlow's database. The database matches the sheet only after a confirmed bot write, the nightly sync, or the "อัปเดตทันที" button. If someone edits the sheet by hand, the bot answers from the old data. The task data sent to DeepSeek also has no Module or Feature, so "งาน X อยู่ Module ไหน" cannot be answered. The user wants the bot to read the sheet when it answers.

## Goal

For a group's projects that are linked to a Google Sheet, a Q&A answer uses the sheet's rows as they are now, including Module and Feature.

Non-goals:
- Updating the TaskFlow database or the web from these reads. Those keep their existing triggers.
- Changing /summary, which already reads the sheet.

Anti-goal: the bot stops answering because Google is slow or down.

## Approaches

- **A. Read the sheet at answer time and use its rows in place of the database tasks for sheet-linked projects. Picked by the user.**
- B. Sync the sheet into the database before each answer. Rejected: it takes seconds, writes the database on every chat message, and the xlsx export can be stale.

## Design

**Reader.** A small cached reader in a new file, server/sheetTaskReader.ts:
- `createSheetTaskReader({ sheets, ttlMs = 30000, now })` provides `rows(sheetUrl): Promise<SheetTaskRow[]>` and `forget(spreadsheetId)`.
- It calls the existing `sheets.readTaskSheet` and `parseTaskGrid`, and caches per spreadsheet for 30 s.
- Two questions at the same moment share one read: the in-flight promise is cached too.
- A failed read is not cached.

**Context.** `buildGroupTaskContext` (server/groupChat.ts) takes an optional `sheetRows: Map<projectId, SheetTaskRow[]>`.
- For a project in the map, its tasks come from those rows: title, project, module, feature, `sheetOwner` (the Owner text, or "(ไม่ระบุในชีต)" when blank, as today), status, startDate, dueDate.
- Projects not in the map keep their database tasks.
- Every task now also carries `module` and `feature` when present, database tasks included.
- `tasksPerSheetOwner`, `totalTasks` and the 200 shown limit work as before over the combined list.

**Callers.** The LINE group service (server/lineGroups.ts) and the Telegram group handler (server/taskNotifications.ts) get an optional `readSheetRows(sheetUrl)` dependency.
- Before they build the context, they read each distinct sheet URL of the group's linked projects.
- Each project keeps the rows whose project name matches its own, trimmed and case-insensitive, the same rule /summary uses.
- If any read throws, that project falls back to its database tasks. The answer still goes out.

**Freshness after a bot write.** `createSheetUpdateService` gets an optional `onSheetWritten(spreadsheetId)`. index.ts wires it to `reader.forget`, so a question right after a confirmed write reads the new sheet.

**Prompt.** `groupSystemPrompt`'s task lines gain one sentence: every task has `module` and `feature` showing which part of the project it belongs to. Use them to answer "where" questions, and do not name the field keys.

## Calls made by Claude (check these)

- The cache lasts 30 s. A hand edit can take up to 30 s to show in answers.
- Priority is left out for sheet tasks, because the sheet has no priority column.
- A failed sheet read falls back silently to the database. No notice is shown in the answer.

## Left to the builder

Names inside the new file, and the test layout. Follow server/__tests__/groupChat.test.ts, lineGroups.test.ts and telegramGroupAssistant.test.ts.
