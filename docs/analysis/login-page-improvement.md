# Login Page Improvement — Investigation & Analysis

## 1. Current Implementation

- **Main page**: `src/pages/LoginPage.tsx:8-204`
  - **Route**: `/login` defined in `src/App.tsx:137`; unauthenticated users are redirected here by `ProtectedRoute` (`src/App.tsx:38-40`) and logout in `src/components/layout/IconRail.tsx:90`.
  - **Desktop layout (`lg:`)**: Split-screen (`src/pages/LoginPage.tsx:54-101`):
    - Left `aside` (`w-[46%]`): gradient `from-indigo-700 via-violet-700 to-fuchsia-700`, floating blur orbs (`animate-float`), 40px white grid overlay, "TaskFlow Pro" branding, headline, 3 feature bullets, and copyright footer.
    - Right form panel (`src/pages/LoginPage.tsx:104-201`): glassmorphic card (`max-w-md rounded-3xl`) containing logo, title (`TaskFlow PRO`), subtitle, error alert (`role="alert"`), Email + Password inputs (with show/hide toggle), primary submit button (`btn-primary`), and `<DemoQuickLogin />`.
  - **Mobile layout (`< lg`)**: Brand `aside` is hidden (`hidden ... lg:flex` at `src/pages/LoginPage.tsx:56`); only the centered card and a top-right blur orb are shown.
- **Demo Quick Login**: `src/components/auth/DemoQuickLogin.tsx:1-76`
  - Controlled by `ENABLE_DEMO_AUTH = true` (`src/config/appConfig.ts:1`).
  - Always expanded at the bottom of the login card (`mt-6 border-t border-dashed`), displaying 4 role buttons (`Admin`, `หัวหน้างาน`, `ผู้บริหาร`, `เจ้าหน้าที่`) and text `รหัสผ่านเริ่มต้น: 1234` (`src/components/auth/DemoQuickLogin.tsx:49-74`).
- **Register Page (Sibling Auth Screen)**: `src/pages/RegisterPage.tsx:140-344`
  - Uses a centered single-card layout (`max-w-md rounded-3xl`, `src/pages/RegisterPage.tsx:141-143`) rather than a split-screen.
  - Has a footer link back to `/login` (`src/pages/RegisterPage.tsx:336-341`), whereas **`LoginPage.tsx` has no link to `/register`**.
- **Backend Auth Contract**: `server/authRoutes.ts:16-21,51-74`
  - Only `POST /api/auth/login` and `POST /api/auth/register` exist (no password-reset or OAuth endpoints).
  - Returns specific Thai error messages (`EMAIL_REQUIRED`, `PASSWORD_REQUIRED`, `EMAIL_NOT_FOUND`, `WRONG_PASSWORD`) which `LoginPage.tsx:50-51` maps to field-level error highlights (`emailHasError`, `passwordHasError`).
- **Design Tokens**: `src/index.css:10-18,109-118`, `tailwind.config.js:6-56`
  - Fonts: `Prompt` / `Sarabun` (`index.html:10`).
  - Palette: Light `#f6f7fb` canvas with indigo/violet accents, `.btn-primary`, `.surface`, `.glass`, soft layered shadows (`shadow-card`, `shadow-xl`).

## 2. Identified Gaps & Improvement Opportunities

1. **Missing `/register` entry point**: Users on `/login` cannot navigate to `/register` (`src/App.tsx:138`), even though `RegisterPage.tsx:338` links back to `/login`.
2. **Visual & layout polish (good candidate for `(ให้เลือก)`)**:
   - Current left brand panel has generic marketing bullets (`src/pages/LoginPage.tsx:76-99`) and disappears completely on mobile.
   - Right card duplicates the `TaskFlow PRO` logo/title even on desktop when the left panel already shows `TaskFlow Pro` (`src/pages/LoginPage.tsx:70-75` vs `107-118`).
   - Opportunity to present 3 distinct, cohesive visual directions for the human to choose from:
     - **Option A — Refined Split-Screen (Interactive Preview / Rich Brand Panel)**: Upgraded split-screen with a clean mini workspace/KPI preview card on the left, tighter desktop/mobile hierarchy (no duplicate logo clutter), subtle elevation, and crisp `/register` footer link.
     - **Option B — Minimalist Centered Card (Unified with RegisterPage)**: Clean centered studio layout matching `RegisterPage.tsx`, light airy canvas, refined typography/spacing, compact pill-style Demo Quick Login strip, and seamless `/login` ↔ `/register` switch.
     - **Option C — Sleek Modern Executive (Dark Brand Panel + Crisp Light Form)**: High-contrast slate-950/indigo dark brand side with subtle spotlight/grid aesthetics paired with a sharp, clean light form side (no muddy glass-over-white), giving an enterprise-grade feel.
3. **Form UX & Accessibility (Agreed with `coder`)**:
   - Add `autoComplete="email"` / `autoComplete="current-password"` on inputs (`src/pages/LoginPage.tsx:137-149,162-174`).
   - Wire `aria-invalid` to `emailHasError` / `passwordHasError`, link `aria-describedby` to the error alert (`role="alert"`), and add `aria-pressed={showPassword}` on the password visibility toggle.
   - Show loading spinner (`Loader2` with `aria-hidden="true"`) and `aria-busy={isSubmitting}` during submit and Demo Quick Login.
   - Add `<Link to="/register">` footer matching `src/pages/RegisterPage.tsx:336-341` (`ยังไม่มีบัญชี? สมัครสมาชิก`).
   - For split-screen options (A & C): avoid repeating the `TaskFlow PRO` logo on the desktop form side (`lg:`), use a clear heading ("ยินดีต้อนรับกลับ" / "เข้าสู่ระบบ"), and render a compact brand header on mobile (`lg:hidden`).
   - Keep `DemoQuickLogin` clean and visually secondary to real credentials without breaking instant one-click access.

## 3. Test & Compatibility Constraints

Existing tests in `src/components/layout/__tests__/LoginAndShell.test.tsx` MUST remain passing:
- Line 50: `screen.getByLabelText(/อีเมล/i)`
- Lines 51–53, 55: `screen.getByRole('button', { name: /Admin/i })`, `/หัวหน้างาน/i`, `/เจ้าหน้าที่/i` (must be directly clickable in the DOM when `ENABLE_DEMO_AUTH` is true — do not hide behind a closed accordion by default!)
- Lines 255–258: `screen.findByLabelText(/อีเมล/i)`, `screen.getByLabelText(/^รหัสผ่าน/)`, `screen.getByRole('button', { name: /^เข้าสู่ระบบ$/ })` (any icon inside the submit button must carry `aria-hidden="true"`), `screen.findByRole('alert')`
- Environment notes (verified by `coder`):
  - Run `npm ci` in the main repo first (`node_modules` not yet installed; Node `v26.15.0` + `package-lock.json` present).
  - `package.json` defines `"test": "vitest run"`, so run `npm test -- src/components/layout/__tests__/LoginAndShell.test.tsx` (without `--run`), full `npm test`, and `npm run build`.
  - When testing inside temporary option worktrees, symlink `node_modules` from the main repo root (already gitignored) before running tests/build, then remove the worktree after committing.
- Post-approval tests: add assertions in `src/components/layout/__tests__/LoginAndShell.test.tsx` verifying the `/register` link, `autoComplete`, and accessibility attributes.
