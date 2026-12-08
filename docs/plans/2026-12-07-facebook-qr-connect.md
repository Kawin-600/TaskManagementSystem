# Facebook Messenger QR Code Connect Implementation Plan

> **For Antigravity:** REQUIRED WORKFLOW: Use `.agent/workflows/execute-plan.md` to execute this plan in single-flow mode.

**Goal:** Display a scannable QR code (`QRCodeSVG`) and a manual "เปิดใน Messenger" link on `FacebookSettings` when connecting, instead of auto-opening a new browser tab.

**Architecture:** `FacebookSettings.tsx` already fetches `result.url` from `/api/facebook/settings` on `connect` and polls `status` every 3 seconds. We replace the `window.open` popup with `connectUrl` state that renders `QRCodeSVG` from `qrcode.react` and an anchor link to `result.url`, clearing `connectUrl` once connected or disconnected.

**Tech Stack:** React 18, TypeScript, `qrcode.react` (`QRCodeSVG`), Vitest + `@testing-library/react`.

---

### Task 1: Update `FacebookSettings` to render QR Code and link

**Files:**
- Modify: `src/pages/FacebookSettings.tsx`
- Test: `src/pages/__tests__/FacebookSettings.test.tsx`

**Step 1: Write the failing test**

Update `src/pages/__tests__/FacebookSettings.test.tsx` so the connect test checks that `QRCodeSVG` (an `<svg>` element) and the `เปิดใน Messenger` link (`href="https://m.me/teampage?ref=abc"`) are rendered without calling `window.open`, and remove the `tab.close` assertion from the `page_unknown` error test.

```tsx
  it('shows a QR code and m.me link for this user when connecting', async () => {
    const calls = stubApi({ configured: false, botConfigured: true });
    const openSpy = vi.spyOn(window, 'open');
    const { container } = render(<FacebookSettings userId="u1" />);
    expect(await screen.findByText('ยังไม่ได้เชื่อมต่อ Facebook Messenger')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'เชื่อมต่อ Facebook Messenger' }));
    const link = await screen.findByRole('link', { name: 'เปิดใน Messenger' });
    expect(link).toHaveAttribute('href', 'https://m.me/teampage?ref=abc');
    expect(container.querySelector('svg')).toBeInTheDocument();
    expect(openSpy).not.toHaveBeenCalled();
    const connect = calls.find((c) => c.body.action === 'connect');
    expect(connect.url).toBe('/api/facebook/settings');
    expect(connect.body.userId).toBe('u1');
    expect(connect.headers['X-TaskFlow-Workspace']).toMatch(/^[0-9a-f-]{36}$/);
  });
```

And in the `page_unknown` test:

```tsx
  it('says FACEBOOK_PAGE_ID must be set when the server cannot find the page', async () => {
    stubApi({ configured: false, botConfigured: true }, new Response(JSON.stringify({ error: 'page_unknown' }), { status: 502 }));
    render(<FacebookSettings userId="u1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'เชื่อมต่อ Facebook Messenger' }));
    expect(await screen.findByText(/FACEBOOK_PAGE_ID/)).toBeInTheDocument();
  });
```

**Step 2: Run test to verify it fails**

Run: `npx vitest run src/pages/__tests__/FacebookSettings.test.tsx`
Expected: FAIL (cannot find link `เปิดใน Messenger`, `window.open` was called).

**Step 3: Write minimal implementation**

In `src/pages/FacebookSettings.tsx`:
- Import `{ QRCodeSVG } from 'qrcode.react'`.
- Add `const [connectUrl, setConnectUrl] = useState('');`.
- In `useEffect` `check`: when `result.configured && connecting`, also `setConnectUrl('')`.
- In `update(action)`:
  - Remove `window.open` and `tab?.close()`.
  - On `action === 'connect'`: `setConnectUrl(result.url); setConnecting(true); setFeedback('สแกน QR Code หรือกดเปิด Messenger แล้วกด "เริ่มต้นใช้งาน" ภายใน 10 นาที');`
  - On `action === 'clear'`: `setConfigured(false); setConnecting(false); setConnectUrl(''); setFeedback('ยกเลิกการเชื่อมต่อแล้ว');`
- In JSX, when `!configured && connectUrl`, render `QRCodeSVG` (`value={connectUrl}`, `size={160}`) and `<a href={connectUrl} target="_blank" rel="noopener noreferrer">เปิดใน Messenger</a>`.

**Step 4: Run test to verify it passes**

Run: `npx vitest run src/pages/__tests__/FacebookSettings.test.tsx`
Expected: PASS (4/4 tests passing).

**Step 5: Commit**

```bash
git add src/pages/FacebookSettings.tsx src/pages/__tests__/FacebookSettings.test.tsx
git commit -m "feat(facebook): show QR code and link when connecting Messenger"
```
