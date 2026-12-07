import type { CreateUserInput, User } from '../src/types/models';
import { hashPassword } from './passwords';

export interface RegistrationDeps {
  findUserByEmail(email: string): Promise<User | null>;
  insertUser(input: CreateUserInput): Promise<User>;
  nextUserId(): Promise<string>;
}

export class RegistrationError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'RegistrationError';
    this.status = status;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createRegistration(deps: RegistrationDeps) {
  // In-process per-email serialization (single-process server) so two
  // simultaneous sign-ups with one email cannot both create an account.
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
    register(input: { email: string; name: string; password: string }): Promise<User> {
      return withLock(String(input.email ?? '').trim().toLowerCase(), () => doRegister(input));
    },
  };

  async function doRegister(input: { email: string; name: string; password: string }): Promise<User> {
    const email = String(input.email ?? '').trim().toLowerCase();
    const name = String(input.name ?? '').trim();
    const password = String(input.password ?? '');
    if (!EMAIL_RE.test(email) || !name || password.length < 8) {
      throw new RegistrationError(400, 'ข้อมูลไม่ถูกต้อง');
    }
    if (await deps.findUserByEmail(email)) {
      throw new RegistrationError(409, 'อีเมลนี้มีอยู่ในระบบแล้ว');
    }
    return deps.insertUser({
      id: await deps.nextUserId(),
      name,
      email,
      role: 'staff',
      passwordHash: await hashPassword(password),
    });
  }
}
