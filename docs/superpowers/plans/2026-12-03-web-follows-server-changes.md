# Web Follows Server Changes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An open TaskFlow page reloads when the server's data version changes, without wiping anything being typed.

**Architecture:** `MongoWorkspaceStore.version()` returns `workspace_meta.current.generation`. `GET /api/workspace-version` serves it. `WorkspaceProvider` polls it every 15 s while visible and on focus or visibility change, and reloads when it differs. The reload waits while a dialog is open or a field is focused.

**Tech Stack:** TypeScript, Express, MongoDB, React, vitest + Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-03-web-follows-server-changes-design.md`

## Global Constraints

- Interval: 15000 ms. The poll runs only while `document.visibilityState === 'visible'`.
- Endpoint: `GET /api/workspace-version` → `{ version: string | null }` with header `Cache-Control: no-store`.
- Busy means `document.querySelector('[role="dialog"]')` is present, or `document.activeElement` is an INPUT, TEXTAREA or SELECT, or is contentEditable.
- Fetch errors are silent. A response whose `version` is `undefined` (not a string or null) stops polling.
- No toast on a background refresh.
- `src/state/__tests__/WorkspaceContext.test.tsx` already has 2 failing tests unrelated to this work, so new tests go in a new file.

## Review Focus

1. The user's own action reloads and moves the version. The next poll must not reload a second time.
2. A version change while a dialog is open is deferred, then applied on a later check once the dialog has closed.
3. An unmount during a pending fetch does not set state.
4. The first load and the version read race: a save between them causes at most one extra reload, never a missed one.
5. A hidden tab does not poll. Returning to it checks at once.

---

### Task 1: version endpoint

**Files:**
- Modify: `server/mongoWorkspaceStore.ts` (add `version()`)
- Modify: `server/index.ts` (route, before the `/api/workspace/:method` POST route)
- Test: `server/__tests__/mongoWorkspaceStore.test.ts` if it exists, otherwise the store is covered through a fake `db` in a new `server/__tests__/workspaceVersion.test.ts`

**Interfaces:**
- Produces: `MongoWorkspaceStore.version(): Promise<string | null>`

- [ ] **Step 1: Write the failing test.** Build a minimal fake `Db` whose `collection('workspace_meta').findOne({_id:'current'})` returns `{ generation: 'g1' }`, then null. Assert `await store.version()` is `'g1'`, then `null`.
- [ ] **Step 2: Run** `npx vitest run server/__tests__/workspaceVersion.test.ts`. Expected: FAIL (version is not a function).
- [ ] **Step 3: Implement** `version()` and the route: `app.get('/api/workspace-version', async (_req, res) => { … res.set('Cache-Control','no-store').json({ version }) })`, returning 500 `{ error }` on a throw.
- [ ] **Step 4: Run** `npx vitest run server`. Expected: all PASS. Type-check the changed server files with tsc `--strict` as in the earlier plans.
- [ ] **Step 5: Commit** `feat: server serves the workspace data version`.

### Task 2: WorkspaceProvider follows the version

**Files:**
- Modify: `src/state/WorkspaceContext.tsx`
- Test: create `src/state/__tests__/WorkspaceVersionPoll.test.tsx`

**Interfaces:**
- Consumes: the endpoint from Task 1.
- Produces: the `WorkspaceProvider` prop `fetchVersion?: () => Promise<string | null | undefined>`. Its default fetches `/api/workspace-version` and returns `body.version`. A non-OK or invalid response throws, which counts as a silent error.

Behaviour: `lastVersion` lives in a ref. The first load and `reload()` both do `const v = await fetchVersion().catch(() => lastVersion)` before `loadAll`, then store `v`. Checks run on a `setInterval(15000)`, on `visibilitychange` when it becomes visible, and on window `focus`. A check fetches the version. If it is `undefined`, polling stops for good. If it is different from `lastVersion`, the check reloads when not busy, and otherwise sets a pending flag so the next check retries even if the version is unchanged. Remove the listeners and the interval on unmount, and guard against setting state after unmount.

- [ ] **Step 1: Write the failing tests** with a LocalStorageRepository (as in WorkspaceContext.test.tsx), a mutable `version` variable, and `fetchVersion = vi.fn(async () => version)`. A harness shows `tasks.length` or a task title read from the repo. Trigger checks with `act(() => window.dispatchEvent(new Event('focus')))`.
  - `reloads when the version changes`: mount, wait for the load, change the repo data directly (`repo.createTask` or a localStorage edit) and set `version = 'v2'`, fire focus, then expect the new data shown.
  - `does not reload when the version is the same`: spy `repo.loadAll`. Fire focus twice with no version change, then expect the `loadAll` call count unchanged after mount.
  - `waits while a dialog is open`: render a `<div role="dialog">` from the harness behind a toggle. Change the data and version, fire focus, and expect the old data. Close the dialog, fire focus, and expect the new data.
  - `waits while a field is focused`: the same with `<input>` focused, then blurred.
  - `own reload takes the new version`: call `reload` (exposed by the context, or through an action such as `moveTaskStatus`) after setting `version = 'v3'`. Fire focus, then expect `loadAll` called exactly once more than before the action.
  - `stops polling when the endpoint is missing`: `fetchVersion` returns `undefined`. Fire focus twice. Expect `fetchVersion` called for the first load plus one check, and no more.
- [ ] **Step 2: Run** `npx vitest run src/state/__tests__/WorkspaceVersionPoll.test.tsx`. Expected: FAIL (the prop is ignored and nothing reloads).
- [ ] **Step 3: Implement** in WorkspaceContext.tsx as described.
- [ ] **Step 4: Run** the new file, then `npx vitest run src/state` and `npx tsc --noEmit -p tsconfig.app.json`. Expected: the new tests PASS. In src/state, only the 2 already-failing WorkspaceContext tests fail, plus whatever already failed in WorkspaceMilestones (compare with `git stash` if the count differs). tsc reports 0 errors.
- [ ] **Step 5: Commit** `feat: an open page reloads when the server data changes`.
