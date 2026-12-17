# Chat Links & Bot Groups MongoDB Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move personal chat account links (Telegram, LINE, Facebook) and bot group/member stores (Telegram, LINE) from local `.json` files into MongoDB (`chat_links`, `bot_groups`, `bot_group_members`), with idempotent startup migration from existing `.json` files.

**Architecture:** Introduce a dedicated `MongoChatStore` in `server/mongoChatStore.ts` that encapsulates the 3 MongoDB collections (`chat_links`, `bot_groups`, `bot_group_members`) and their indexes. Update `telegramGroupStore.ts`, `lineGroups.ts`, `taskNotifications.ts`, `lineAssistant.ts`, and `facebookAssistant.ts` to accept/use `MongoChatStore` when MongoDB is configured, falling back to existing file-based behavior when `db` is not provided (keeping existing unit tests and non-MongoDB local runs working seamlessly). Add an idempotent startup migration helper in `server/mongoChatMigration.ts` invoked from `server/index.ts`.

**Tech Stack:** TypeScript, Node.js, MongoDB (`mongodb` driver), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-08-chat-stores-mongodb-design.md`

## Global Constraints
- Preserve all existing function signatures or provide backward-compatible optional parameters so existing callers and tests do not break.
- `taskflow_v2_session` in browser `localStorage` remains untouched.
- Startup migration from `.json` files must be idempotent and non-destructive (do not overwrite existing MongoDB records, do not delete `.json` files).

---

### Task 1: Create `MongoChatStore` (`server/mongoChatStore.ts`)
- [ ] Create `server/mongoChatStore.ts` with interfaces for `ChatLinkRecord`, `BotGroupRecord`, and `BotGroupMemberRecord`.
- [ ] Implement `initialize()` creating unique indexes:
  - `chat_links`: `{ platform: 1, workspace: 1, userId: 1 }` (unique), `{ platform: 1, externalId: 1 }`
  - `bot_groups`: `{ platform: 1, groupId: 1 }` (unique)
  - `bot_group_members`: `{ platform: 1, groupId: 1, memberId: 1 }` (unique)
- [ ] Implement CRUD methods:
  - `upsertChatLink`, `getChatLink`, `deleteChatLink`, `listChatLinks`, `findChatLinkByExternalId`
  - `upsertBotGroup`, `getBotGroup`, `listBotGroups`, `deleteBotGroup`
  - `upsertBotGroupMember`, `listBotGroupMembers`, `deleteBotGroupMember`
- [ ] Add unit tests in `server/__tests__/mongoChatStore.test.ts` using an in-memory mock `Db`.

### Task 2: Create Idempotent Startup Migration (`server/mongoChatMigration.ts`)
- [ ] Create `server/mongoChatMigration.ts` with `migrateJsonChatStoresToMongo(storageDir, chatStore)`.
- [ ] Read and migrate:
  - `<workspace>.<hexUserId>.json` -> `chat_links` (`platform: 'telegram'`)
  - `<workspace>.<hexUserId>.line.json` -> `chat_links` (`platform: 'line'`)
  - `<workspace>.<hexUserId>.facebook.json` -> `chat_links` (`platform: 'facebook'`)
  - `ai-groups.json` -> `bot_groups` (`platform: 'telegram'`)
  - `group-members.json` -> `bot_group_members` (`platform: 'telegram'`)
  - `line-groups.json` -> `bot_groups` (`platform: 'line'`)
  - `line-group-members.json` -> `bot_group_members` (`platform: 'line'`)
- [ ] Use `insertIfMissing` / `$setOnInsert` so existing MongoDB records are never overwritten.
- [ ] Add unit tests in `server/__tests__/mongoChatMigration.test.ts`.

### Task 3: Wire `MongoChatStore` into `telegramGroupStore.ts` and `lineGroups.ts`
- [ ] Update `server/telegramGroupStore.ts` to support `MongoChatStore` when provided, keeping file-based fallback when omitted.
- [ ] Update `server/lineGroups.ts` to support `MongoChatStore` when provided, keeping file-based fallback when omitted.

### Task 4: Wire `MongoChatStore` into `taskNotifications.ts`, `lineAssistant.ts`, and `facebookAssistant.ts`
- [ ] Update `server/taskNotifications.ts` to read/write Telegram & LINE personal links and group/member records via `MongoChatStore` when configured.
- [ ] Update `server/lineAssistant.ts` to resolve LINE user links via `MongoChatStore` when configured.
- [ ] Update `server/facebookAssistant.ts` to read/write Facebook PSID links via `MongoChatStore` when configured.

### Task 5: Initialize `MongoChatStore` & Run Migration in `server/index.ts`
- [ ] In `server/index.ts`, when MongoDB `db` is connected:
  - Instantiate `MongoChatStore(db)` and call `await chatStore.initialize()`.
  - Run `await migrateJsonChatStoresToMongo(storageDir, chatStore)`.
  - Pass `chatStore` into the notification/assistant/group dependencies.
- [ ] Run `tsc --noEmit` to verify TypeScript compilation across the project.
