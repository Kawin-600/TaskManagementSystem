import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type { CreateUserInput, User } from '../src/types/models';
import { hashPassword } from './passwords';

export interface PendingRegistration {
  email: string;
  name: string;
  passwordHash: string;
  otpHash: string;
  expiresAt: Date;
  attempts: number;
  lastSentAt: Date;
}

export interface RegistrationDeps {
  findUserByEmail(email: string): Promise<User | null>;
  insertUser(input: CreateUserInput): Promise<User>;
  nextUserId(): Promise<string>;
  pending: {
    get(email: string): Promise<PendingRegistration | null>;
    put(p: PendingRegistration): Promise<void>;
    remove(email: string): Promise<void>;
  };
  sendOtp(email: string, otp: string): Promise<void>;
  now(): Date;
  makeOtp?(): string;
}

export class RegistrationError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'RegistrationError';
    this.status = status;
  }
}

const OTP_TTL_MS = 10 * 60_000;
const RESEND_MS = 60_000;
const MAX_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const sha256 = (s: string) => createHash('sha256').update(s).digest();
const defaultOtp = () => String(randomInt(0, 1e6)).padStart(6, '0');

export function createRegistration(deps: RegistrationDeps) {
  const makeOtp = deps.makeOtp ?? defaultOtp;

  // In-process per-email serialization (single-process server).
  const tails = new Map<string, Promise<unknown>>();
  function withLock<T>(email: string, fn: () => Promise<T>): Promise<T> {
    const prev = tails.get(email) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => undefined);
    tails.set(email, tail);
    void tail.then(() => {
      if (tails.get(email) === tail) tails.delete(email);
    });
    return run;
  }

  return {
    request(input: { email: string; name: string; password: string }): Promise<void> {
      return withLock(String(input.email ?? '').trim().toLowerCase(), () => doRequest(input));
    },

    verify(input: { email: string; otp: string }): Promise<User> {
      return withLock(String(input.email ?? '').trim().toLowerCase(), () => doVerify(input));
    },
  };

  async function doRequest(input: { email: string; name: string; password: string }): Promise<void> {
      const email = String(input.email ?? '').trim().toLowerCase();
      const name = String(input.name ?? '').trim();
      const password = String(input.password ?? '');
      if (!EMAIL_RE.test(email) || !name || password.length < 8) {
        throw new RegistrationError(400, 'ข้อมูลไม่ถูกต้อง');
      }
      if (await deps.findUserByEmail(email)) {
        throw new RegistrationError(409, 'อีเมลนี้มีอยู่ในระบบแล้ว');
      }
      const now = deps.now();
      const existing = await deps.pending.get(email);
      if (existing && now.getTime() - existing.lastSentAt.getTime() < RESEND_MS) {
        throw new RegistrationError(429, 'กรุณารอสักครู่ก่อนขอรหัสใหม่');
      }
      const otp = makeOtp();
      await deps.pending.put({
        email,
        name,
        passwordHash: await hashPassword(password),
        otpHash: sha256(otp).toString('hex'),
        expiresAt: new Date(now.getTime() + OTP_TTL_MS),
        attempts: 0,
        lastSentAt: now,
      });
      try {
        await deps.sendOtp(email, otp);
      } catch (err) {
        // Don't leave a pending record that blocks resend for 60s when the email never went out.
        if (existing) await deps.pending.put(existing);
        else await deps.pending.remove(email);
        throw err;
      }
  }

  async function doVerify(input: { email: string; otp: string }): Promise<User> {
      const email = String(input.email ?? '').trim().toLowerCase();
      const otp = String(input.otp ?? '').trim();
      const p = await deps.pending.get(email);
      if (!p || deps.now().getTime() > p.expiresAt.getTime()) {
        if (p) await deps.pending.remove(email);
        throw new RegistrationError(410, 'รหัส OTP หมดอายุ กรุณาขอรหัสใหม่');
      }
      if (!timingSafeEqual(sha256(otp), Buffer.from(p.otpHash, 'hex'))) {
        const attempts = p.attempts + 1;
        if (attempts >= MAX_ATTEMPTS) {
          await deps.pending.remove(email);
          throw new RegistrationError(429, 'ใส่รหัสผิดเกินจำนวนครั้ง กรุณาขอรหัสใหม่');
        }
        await deps.pending.put({ ...p, attempts });
        throw new RegistrationError(400, 'รหัส OTP ไม่ถูกต้อง');
      }
      if (await deps.findUserByEmail(email)) {
        await deps.pending.remove(email);
        throw new RegistrationError(409, 'อีเมลนี้มีอยู่ในระบบแล้ว');
      }
      const user = await deps.insertUser({
        id: await deps.nextUserId(),
        name: p.name,
        email,
        role: 'staff',
        passwordHash: p.passwordHash,
      });
      await deps.pending.remove(email);
      return user;
  }
}
