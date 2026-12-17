# Chat Links & Bot Groups MongoDB Migration Design

## Intent & Why
Currently, user chat account links (Telegram, LINE, Facebook) and bot group/member records (Telegram, LINE) are stored as local `.json` files on disk. Moving them into MongoDB ensures all server-side state persists across container restarts/deployments and eliminates file-locking/sync issues.

## Scope
**In Scope:**
- Linked personal chat accounts:
  - Telegram (`<workspace>.<hexUserId>.json`)
  - LINE (`<workspace>.<hexUserId>.line.json`)
  - Facebook (`<workspace>.<hexUserId>.facebook.json`)
- Bot groups & members:
  - Telegram (`ai-groups.json`, `group-members.json`)
  - LINE (`line-groups.json`, `line-group-members.json`)
- One-time startup migration from existing `.json` files in `storageDir` into MongoDB (non-destructive: skips records that already exist in MongoDB).

**Out of Scope / Non-Goals:**
- `taskflow_v2_session` in browser `localStorage` remains client-side.
- No changes to the external Telegram/LINE/Facebook webhook APIs or frontend UI.

## Approaches Considered
1. **Unified collections by domain (Selected):** 3 collections (`chat_links`, `bot_groups`, `bot_group_members`) with a `platform` field (`'telegram' | 'line' | 'facebook'`). Clean schema, shared indexing, easy to extend.
2. **1-to-1 collections per file:** 7 separate collections mirroring the old JSON files. Rejected due to unnecessary collection sprawl and duplicated read/write logic.

## Data Model (MongoDB Collections)
1. `chat_links`
   - Fields: `platform` (`'telegram' | 'line' | 'facebook'`), `workspace`, `userId`, `externalId` (chatId / lineUserId / psid), `username` / `displayName` / `meta` (platform-specific fields), `updatedAt`
   - Indexes:
     - Unique: `{ platform: 1, workspace: 1, userId: 1 }`
     - Lookup: `{ platform: 1, externalId: 1 }`
2. `bot_groups`
   - Fields: `platform` (`'telegram' | 'line'`), `groupId`, `title`, `projectIds`, `updatedAt`, plus existing group metadata
   - Indexes:
     - Unique: `{ platform: 1, groupId: 1 }`
3. `bot_group_members`
   - Fields: `platform` (`'telegram' | 'line'`), `groupId`, `memberId`, `username`, `displayName`, `updatedAt`
   - Indexes:
     - Unique: `{ platform: 1, groupId: 1, memberId: 1 }`

## Architecture & Migration
- Create a `MongoChatStore` (or `chatStore.ts`) in `server/` that wraps `chat_links`, `bot_groups`, and `bot_group_members`.
- Update `taskNotifications.ts`, `telegramGroupStore.ts`, `lineGroups.ts`, `lineAssistant.ts`, and `facebookAssistant.ts` to read/write via the MongoDB store when `db` is configured (keeping existing function signatures or minimal dependency injection so unit tests remain fast and clean).
- On server startup (when MongoDB is connected), run an idempotent migration helper that reads any existing `.json` files in `storageDir` and upserts them into MongoDB if not already present.
