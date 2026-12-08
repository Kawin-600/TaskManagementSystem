# TaskFlow web follows changes made elsewhere

Date: 2026-12-03. Size: small change.

## Why

When the group bot writes to the sheet, the server refreshes the TaskFlow data. The nightly sync and other people's edits also change it. A TaskFlow page that is already open still shows the old data until someone presses F5, because `WorkspaceProvider` (src/state/WorkspaceContext.tsx) loads once on mount. After that it reloads only after the user's own actions. The user wants the web to update after the bot edits the sheet.

## Goal

An open page shows server-side changes within about 15 seconds of them being saved, or as soon as the tab is visible again. It must not throw away anything the user is typing.

Non-goals:
- Instant push.
- Showing what changed.
- The bot reading a stale sheet export 2 s after its write. That is a separate fix, if it still happens.

Anti-goal: a background reload that wipes an open form. `TaskDetailModal` resets its fields whenever its task object changes.

## Approaches

- A. Reload everything every 30 s. Simple, but it moves the whole workspace every time, even with no changes.
- **B. Poll a version number and reload only when it changes. Picked by the user.**
- C. Server-sent events. Fastest, but more code, and a long-lived connection through the LINE tunnel setup.

## Design

**Version.** `MongoWorkspaceStore` already writes a new `generation` id to `workspace_meta` (`_id: 'current'`) on every save. It gains `version(): Promise<string | null>`, which returns that id, or null when no meta exists yet.

**Endpoint.** `GET /api/workspace-version` in server/index.ts returns `{ version: string | null }` with `Cache-Control: no-store`. It is not routed through the workspace queue, because it is a single read.

**Web.** `WorkspaceProvider` keeps the last version it loaded:
- `reload()` and the first load read the version before `loadAll`, so the user's own saves do not trigger a second reload.
- Every 15 s while the page is visible, and right away when the tab becomes visible or the window gets focus, it fetches the version. If the version differs, it calls the existing reload path.
- **Do not disturb:** if a dialog is open (`[role="dialog"]`, which the shared `Modal` renders) or the focused element is an input, textarea, select or contenteditable, the reload waits. It is retried on each later check until the user is free.
- Fetch errors are ignored silently and the next tick tries again. A missing endpoint (version `undefined`) disables polling.
- The fetch sits behind a `fetchVersion` option of `WorkspaceProvider`, defaulting to the endpoint, so tests inject their own.

## Calls made by Claude (check these)

- The interval is 15 s.
- No toast or notice when data refreshes in the background.
- Pending reloads wait for an open dialog or a focused field, not just for the task detail modal.

## Left to the builder

Hook or effect structure inside WorkspaceContext, and the test layout. Follow src/state/__tests__/WorkspaceContext.test.tsx and server/__tests__.
