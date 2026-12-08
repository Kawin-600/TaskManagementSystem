# Facebook Messenger QR Code Connect — Short Design

## Intent & Why
Users on desktop want to scan a QR code with their phone to link their Facebook Messenger account, instead of being forced into a new browser tab. `FacebookSettings.tsx` already receives `result.url` (the `m.me` link with a 10-minute ref token) from `/api/facebook/settings`, and `qrcode.react` is already installed in the project.

## Goals / Non-Goals
- **Goal:** Display a scannable QR code for `result.url` when the user clicks "เชื่อมต่อ Facebook Messenger", alongside a manual "เปิดใน Messenger" link/button for same-device users.
- **Non-Goal:** No backend changes to `/api/facebook/settings` or `server/facebookAssistant.ts` (the existing `connect` response and 3-second status polling remain unchanged).

## Approaches Considered
1. **Show QR Code on-page + separate "เปิดใน Messenger" link (Selected):** Clicking connect fetches `result.url`, renders a QR code via `qrcode.react`, and offers an explicit link/button to open Messenger. Avoids unwanted popup tabs when scanning from a phone.
2. **Auto-open new tab + show QR Code:** Keeps `window.open` on click while also rendering the QR code. Rejected because the popup tab interrupts desktop users who only want to scan.

## Design Decisions
- Store `connectUrl` in `FacebookSettings` state when `action === 'connect'` succeeds; clear it when connected (`result.configured`) or disconnected (`clear`).
- Render `QRCodeSVG` (from `qrcode.react`) when `connectUrl` is present and `!configured`.
- Provide an `<a href={connectUrl} target="_blank" rel="noopener noreferrer">` ("เปิดใน Messenger") next to/below the QR code.
- Update `src/pages/__tests__/FacebookSettings.test.tsx` to verify the QR code and link render without `window.open` being called.
