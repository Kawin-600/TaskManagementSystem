# Design: Self-registration by email with OTP + generated user ID

## Context
Today only admins can create users (AdminUsersPage / CreateUserModal); IDs come from `generateId('u')` (`u_<ts>_<rand>`) in `src/services/workspaceRepository.ts:76`; login compares plain-text passwords in the browser (`src/services/authService.ts`). There is no mail library. Goal (user): people sign up themselves without waiting for an admin, proving their email with an OTP, and get a readable ID.

## Goals / non-goals
- Goals: `/register` page → email+name+password → 6-digit OTP emailed → verify → account created with ID `USR-0001…` (sequential), role `staff`, auto-login.
- Non-goals: changing existing IDs (`u1`, `u_...` stay), password reset, social login.
- Anti-goal: anyone being able to create accounts/forge users from the browser; duplicate IDs under concurrent signups.

## Approaches (user picked: OTP by email)
- A: server register, no verification — rejected by user.
- B: email link verification — user preferred OTP instead.
- **Chosen: server register + email OTP.**

## Design
**Server (`server/`)**
- `server/mailer.ts`: nodemailer transport from env `SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM` (add to `.env.example`). If SMTP unset in dev, log OTP to console.
- `server/authRoutes.ts` (mounted in `server/index.ts`):
  - `POST /api/auth/register/request {email,name,password}` → validate email format, password ≥ 8, email not already a user (case-insensitive) → store in `pending_registrations` {email, name, passwordHash (crypto.scrypt + salt), otpHash, expiresAt = +10 min, attempts:0, lastSentAt} (upsert by email) → send OTP. Resend throttled to 1/60s.
  - `POST /api/auth/register/verify {email, otp}` → check expiry, max 5 attempts, timing-safe compare → `nextUserId()` → insert user {id, name, email, passwordHash, role:'staff', avatar initials, color} → delete pending → return `{userId}`.
  - `POST /api/auth/login {email,password}` → verify scrypt hash; legacy users with plain `password` (or none → '1234' rule kept) are accepted and rehashed on success.
- `nextUserId()` in `server/mongoWorkspaceStore.ts`: `counters.findOneAndUpdate({_id:'userId'},{$inc:{seq:1}},{upsert:true, returnDocument:'after'})` → `USR-${String(seq).padStart(4,'0')}`.
- Unique index on users.email (lowercased); TTL index on `pending_registrations.expiresAt`.
- Strip `password`/`passwordHash` from any user data returned to the client via the workspace RPC.

**Client**
- `src/services/authService.ts`: add `requestRegistration`, `verifyRegistration`; `login` calls `/api/auth/login`; session stays `{userId}` in localStorage.
- `src/state/AuthContext.tsx`: expose the new methods.
- `src/pages/RegisterPage.tsx`: step 1 form, step 2 OTP input + resend countdown; route `/register` in `src/App.tsx`; link from `LoginPage.tsx`.
- `User` type gets optional `passwordHash` server-side only.

**Left to builder**: exact UI styling (follow LoginPage Tailwind), error messages in Thai.

## Verification
- Vitest: `server/__tests__/authRoutes.test.ts` (OTP expiry, attempts, duplicate email, sequential IDs incl. concurrent calls, legacy login rehash); update `src/services/__tests__/authService.test.ts`, add RegisterPage test.
- `npm test`, then run app without SMTP: register, read OTP from server console, verify, see `USR-0001` in Admin Users page, log out/in.

Steps: commit this design to `docs/superpowers/specs/2026-12-07-email-register-otp-design.md`, then superpowers:writing-plans → TDD implementation.

## Update 2026-12-07
OTP removed at the user's request: `POST /api/auth/register {email,name,password}` creates the `USR-xxxx` staff user immediately and logs in. Mailer, pending store and nodemailer removed; retrievable from git history (commits 5fd096e..a167334).
