import type { CreateUserInput, User, UserRole } from '../src/types/models';
import { hashPassword } from './passwords';
import { InviteError, type InviteCodeService } from './inviteCodeService';

export interface RegistrationDeps {
  findUserByEmail(email: string): Promise<User | null>;
  insertUser(input: CreateUserInput): Promise<User>;
  nextUserId(): Promise<string>;
  inviteService?: Pick<InviteCodeService, 'verifyInvite' | 'consumeInvite'>;
  requireInviteCode?: boolean;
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
    register(input: { email: string; name: string; password: string; inviteCode?: string }): Promise<User> {
      return withLock(String(input.email ?? '').trim().toLowerCase(), () => doRegister(input));
    },
  };

  async function doRegister(input: { email: string; name: string; password: string; inviteCode?: string }): Promise<User> {
    const email = String(input.email ?? '').trim().toLowerCase();
    const name = String(input.name ?? '').trim();
    const password = String(input.password ?? '');
    const inviteCode = String(input.inviteCode ?? '').trim();
    if (!EMAIL_RE.test(email) || !name || password.length < 8) {
      throw new RegistrationError(400, 'ข้อมูลไม่ถูกต้อง');
    }
    if (deps.requireInviteCode && !inviteCode) {
      throw new RegistrationError(400, 'กรุณากรอกรหัสเชิญ (Invite ID)');
    }
    if (await deps.findUserByEmail(email)) {
      throw new RegistrationError(409, 'อีเมลนี้มีอยู่ในระบบแล้ว');
    }

    let assignedRole: UserRole = 'staff';
    if (inviteCode && deps.inviteService) {
      const check = await deps.inviteService.verifyInvite(inviteCode, email);
      if (!check.valid) {
        throw new RegistrationError(400, check.reason ?? 'รหัสเชิญไม่ถูกต้อง');
      }
      if (check.role) assignedRole = check.role;
    }

    const userId = await deps.nextUserId();
    let permanentInviteCode: string | undefined;
    if (inviteCode && deps.inviteService) {
      try {
        const consumed = await deps.inviteService.consumeInvite(inviteCode, email, userId);
        assignedRole = consumed.role;
        permanentInviteCode = consumed.code;
      } catch (err) {
        if (err instanceof InviteError) {
          throw new RegistrationError(err.status, err.message);
        }
        throw err;
      }
    }

    return deps.insertUser({
      id: userId,
      name,
      email,
      ...(permanentInviteCode ? { inviteCode: permanentInviteCode } : {}),
      role: assignedRole,
      passwordHash: await hashPassword(password),
    });
  }
}
