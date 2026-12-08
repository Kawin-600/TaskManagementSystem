# Email Self-Registration with OTP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Anyone can sign up at `/register` with email + name + password, confirm a 6-digit OTP sent by email, and receive a sequential user ID `USR-0001…` with role `staff`.

**Architecture:** A pure server-side `registration` service (injected deps: user lookup, user insert, ID counter, pending store, mailer, clock) holds all rules and is unit-tested with in-memory fakes. Express routes in `server/authRoutes.ts` wire it to Mongo. Users still live in the workspace snapshot, so the insert goes through the existing `runWorkspace` queue and `repository.createUser` (extended to accept a fixed `id` and `passwordHash`). Login moves to the server so hashes never reach the browser.

**Tech Stack:** Express 5, mongodb driver v7, node:crypto (scrypt, randomInt, timingSafeEqual), nodemailer (new), React 18 + react-router v6, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-email-register-otp-design.md`

## Global Constraints
- ID format: `USR-` + seq padded to 4 digits (`USR-0001`; `USR-10000` past 9999). Existing IDs untouched.
- New users: role `staff`; email stored trimmed + lowercased.
- Password ≥ 8 chars; hash = scrypt, stored as `scrypt$<saltHex>$<hashHex>`.
- OTP: 6 digits, valid 10 min, max 5 wrong attempts, resend no sooner than 60 s.
- SMTP env: `SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM`; unset → log OTP to server console.
- User-facing error messages in Thai.
- `password`/`passwordHash` never returned to the browser.

## Review Focus
- Email with different case/spaces (`  A@x.com`) registering twice → second gets "อีเมลนี้มีอยู่ในระบบแล้ว" (Task 2 test `rejects duplicate email ignoring case`).
- Two verifies at the same moment → distinct IDs (Task 1 test `concurrent calls give distinct ids`).
- Re-requesting registration for a pending email after 60 s replaces the old OTP; the old OTP no longer works (Task 2 test `new request invalidates old otp`).
- Legacy user with no password logs in with `1234` and then has a hash (Task 3 test `legacy user without password`).
- `loadAll` result in the browser contains no `password`/`passwordHash` (Task 3 test `loadAll strips secrets`).

---

### Task 1: Sequential user ID counter

**Files:**
- Create: `server/userIdCounter.ts`
- Test: `server/__tests__/userIdCounter.test.ts`

**Interfaces:**
- Produces: `formatUserId(seq: number): string`; `createUserIdCounter(db: Db): () => Promise<string>` using `counters.findOneAndUpdate({_id:'userId'},{$inc:{seq:1}},{upsert:true,returnDocument:'after'})`.

- [ ] **Step 1: Failing tests** — `formatUserId(1) === 'USR-0001'`, `formatUserId(10000) === 'USR-10000'`; with a fake `db.collection()` whose `findOneAndUpdate` increments an in-memory number: `concurrent calls give distinct ids` (`Promise.all` of 5 → 5 unique, `USR-0001..0005`).
- [ ] **Step 2:** `npx vitest run server/__tests__/userIdCounter.test.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git commit -m "feat: sequential USR user ids"`

### Task 2: Password hashing + registration service

**Files:**
- Create: `server/passwords.ts`, `server/registration.ts`
- Modify: `src/types/models.ts` (`User.passwordHash?: string`; `CreateUserInput.id?: string`, `passwordHash?: string`), `src/services/workspaceRepository.ts` `createUser` (use `input.id ?? generateId('u')`; when `passwordHash` given store it and omit `password`)
- Test: `server/__tests__/passwords.test.ts`, `server/__tests__/registration.test.ts`, extend `src/services/__tests__/workspaceRepository.test.ts`

**Interfaces:**
- Produces:
  - `hashPassword(plain: string): Promise<string>`; `verifyPassword(plain: string, stored: string): Promise<boolean>`
  - `interface PendingRegistration { email; name; passwordHash; otpHash; expiresAt: Date; attempts: number; lastSentAt: Date }`
  - `interface RegistrationDeps { findUserByEmail(email): Promise<User|null>; insertUser(input: CreateUserInput): Promise<User>; nextUserId(): Promise<string>; pending: { get(email): Promise<PendingRegistration|null>; put(p): Promise<void>; remove(email): Promise<void> }; sendOtp(email: string, otp: string): Promise<void>; now(): Date; makeOtp?(): string }`
  - `createRegistration(deps)` → `{ request({email,name,password}): Promise<void>; verify({email,otp}): Promise<User> }`
  - Errors: `class RegistrationError extends Error { status: number }`. Messages: invalid email/short password 400 `ข้อมูลไม่ถูกต้อง`; duplicate 409 `อีเมลนี้มีอยู่ในระบบแล้ว`; resend <60 s 429 `กรุณารอสักครู่ก่อนขอรหัสใหม่`; no pending/expired 410 `รหัส OTP หมดอายุ กรุณาขอรหัสใหม่`; wrong 400 `รหัส OTP ไม่ถูกต้อง`; ≥5 attempts 429 `ใส่รหัสผิดเกินจำนวนครั้ง กรุณาขอรหัสใหม่` (and pending removed).

- [ ] **Step 1: Failing tests** (fakes + `makeOtp: () => '123456'`, controllable `now`): `hash round-trips and rejects wrong password`; `request sends otp and stores hashed otp` (stored `otpHash !== '123456'`); `rejects duplicate email ignoring case`; `rejects password shorter than 8`; `throttles resend within 60s`; `new request invalidates old otp`; `verify creates staff user with USR id and passwordHash` (id `USR-0001`, email lowercased, no `password`); `expired otp after 10 minutes` → 410; `fifth wrong attempt locks` → 429; repository test `createUser keeps given id and passwordHash`.
- [ ] **Step 2:** `npx vitest run server/__tests__/passwords.test.ts server/__tests__/registration.test.ts src/services/__tests__/workspaceRepository.test.ts` → FAIL.
- [ ] **Step 3:** Implement. OTP via `crypto.randomInt(0, 1e6)` padded to 6; compare OTP hashes with `timingSafeEqual`.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** `git commit -m "feat: registration service with email OTP"`

### Task 3: Mailer, server routes, server-side login

**Files:**
- Create: `server/mailer.ts`, `server/authRoutes.ts`
- Modify: `server/index.ts` (mount routes; strip secrets from `loadAll` response), `.env.example`, `package.json` (add `nodemailer`, `@types/nodemailer`)
- Test: `server/__tests__/authRoutes.test.ts`

**Interfaces:**
- Consumes: Task 1 counter, Task 2 `createRegistration`, `hashPassword`, `verifyPassword`.
- Produces:
  - `createMailer(env): { sendOtp(email, otp): Promise<void> }` — Thai subject `รหัสยืนยันการสมัคร TaskFlow`, body contains OTP and "หมดอายุใน 10 นาที".
  - `authRouter(deps: { registration; findUserByEmail; updateUserPassword(id, hash): Promise<void> }): express.Router` with
    - `POST /api/auth/register/request` → 204
    - `POST /api/auth/register/verify` → 200 `{ userId }`
    - `POST /api/auth/login {email,password}` → 200 `{ userId }` / 401 `อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง`. Legacy: if no `passwordHash`, compare with `password ?? '1234'`, then `updateUserPassword` with a hash (removing plain `password`).
  - `sanitizeUsers(users: User[]): User[]` (drops `password`, `passwordHash`).
  - Pending store in collection `pending_registrations` keyed by `_id: email`, TTL index on `expiresAt`.
- In `index.ts`, `insertUser`/`updateUserPassword` run through `runWorkspace` so snapshot writes stay queued.

- [ ] **Step 1: Failing tests** using `supertest`-style calls on an `express()` app with fake deps (no Mongo): `register request returns 204`; `verify returns userId`; `RegistrationError maps to its status and message`; `login with hash`; `legacy user without password` (logs in with `1234`, `updateUserPassword` called with a `scrypt$` string); `wrong password 401`; `loadAll strips secrets` (`sanitizeUsers`); mailer test: with no `SMTP_HOST`, `sendOtp` logs and resolves.
- [ ] **Step 2:** `npm i nodemailer && npm i -D @types/nodemailer supertest @types/supertest` (skip supertest if an existing helper in `server/__tests__/helpers` does requests), then `npx vitest run server/__tests__/authRoutes.test.ts` → FAIL.
- [ ] **Step 3:** Implement and wire in `server/index.ts`; add SMTP vars to `.env.example`.
- [ ] **Step 4:** Same command → PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5:** `git commit -m "feat: auth routes for OTP registration and server login"`

### Task 4: Client auth service + Register page

**Files:**
- Modify: `src/services/authService.ts`, `src/state/AuthContext.tsx`, `src/App.tsx`, `src/pages/LoginPage.tsx`
- Create: `src/pages/RegisterPage.tsx`
- Test: `src/services/__tests__/authService.test.ts`, `src/pages/__tests__/RegisterPage.test.tsx`

**Interfaces:**
- Consumes: Task 3 endpoints.
- Produces: `AuthService.requestRegistration(input: {email,name,password}): Promise<void>`; `verifyRegistration(email, otp): Promise<User>` (stores session `{userId}` then loads user); `login` now POSTs `/api/auth/login`, throws server's Thai message on non-2xx. `useAuth()` exposes both new methods.
- RegisterPage: step 1 form (ชื่อ, อีเมล, รหัสผ่าน, ยืนยันรหัสผ่าน — mismatch shows `รหัสผ่านไม่ตรงกัน` without calling server); step 2 OTP input (6 digits) + "ส่งรหัสอีกครั้ง" disabled with 60 s countdown; success → navigate `/`. Styling copies LoginPage. LoginPage gets link "สมัครสมาชิก" → `/register`; route added in `App.tsx`.

- [ ] **Step 1: Failing tests** (mock `fetch`): `login posts to /api/auth/login and stores session`; `login surfaces server error message`; `verifyRegistration stores session`; RegisterPage: `shows otp step after submit`, `password mismatch blocks submit`, `resend disabled for 60s` (fake timers), `successful otp navigates home`.
- [ ] **Step 2:** `npx vitest run src/services/__tests__/authService.test.ts src/pages/__tests__/RegisterPage.test.tsx` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS; then full `npm test` → all PASS (fix `LoginAndShell.test.tsx` if it relied on browser-side login).
- [ ] **Step 5:** `git commit -m "feat: register page with OTP step"`

### Task 5: End-to-end check
- [ ] Run app without SMTP vars (`npm run dev` or project start script), register a new email, copy OTP from server console, verify → lands logged in; Admin Users page shows `USR-0001` role staff; log out and log in again with the new password; log in as a seed user with its old password.
- [ ] Commit any fixes.
