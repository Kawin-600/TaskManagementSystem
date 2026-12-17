import { draftLogin } from './draftWeb';
import express from 'express';
import type { User } from '../src/types/models';
import { RegistrationError, type createRegistration } from './registration';
import { hashPassword, verifyPassword } from './passwords';

export function sanitizeUsers(users: User[]): User[] {
  return users.map(({ password: _p, passwordHash: _h, ...rest }) => rest);
}

export interface AuthDeps {
  registration: ReturnType<typeof createRegistration>;
  findUserByEmail(email: string): Promise<User | null>;
  updateUserPassword(id: string, hash: string): Promise<void>;
}

const GENERIC_ERROR = 'เกิดข้อผิดพลาดของระบบ กรุณาลองใหม่อีกครั้ง';
const EMAIL_REQUIRED = 'กรุณากรอกอีเมลผู้ใช้งาน';
const PASSWORD_REQUIRED = 'กรุณากรอกรหัสผ่าน';
const EMAIL_NOT_FOUND = 'ไม่พบอีเมลนี้ในระบบ กรุณาตรวจสอบอีเมลอีกครั้ง';
const WRONG_PASSWORD = 'รหัสผ่านไม่ถูกต้อง (รหัสผ่านไม่ตรงกับที่ลงทะเบียนไว้) กรุณาลองใหม่อีกครั้ง';
const DUPLICATE_EMAIL = 'อีเมลนี้มีอยู่ในระบบแล้ว';

export function authRouter(deps: AuthDeps): express.Router {
  const router = express.Router();
  const json = express.json({ limit: '100kb' });

  const handle = (fn: (body: Record<string, unknown>, res: express.Response) => Promise<void>): express.RequestHandler =>
    (req, res) => {
      json(req, res, (parseError?: unknown) => {
        if (parseError) { res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง' }); return; }
        const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
        fn(body, res).catch((error: unknown) => {
          if (error instanceof RegistrationError) { res.status(error.status).json({ error: error.message }); return; }
          if (error instanceof Error && error.message === DUPLICATE_EMAIL) { res.status(409).json({ error: DUPLICATE_EMAIL }); return; }
          console.error('Auth request failed:', error);
          if (!res.headersSent) res.status(500).json({ error: GENERIC_ERROR });
        });
      });
    };

  router.post('/api/auth/register', handle(async (b, res) => {
    const user = await deps.registration.register({
      email: String(b.email ?? ''),
      name: String(b.name ?? ''),
      password: String(b.password ?? ''),
      inviteCode: b.inviteCode != null ? String(b.inviteCode) : undefined,
    });
    draftLogin(res,user.id);
    res.json({ userId: user.id });
  }));

  router.post('/api/auth/login', handle(async (b, res) => {
    const email = String(b.email ?? '').trim().toLowerCase();
    const rawPassword = String(b.password ?? '');
    const trimmedPassword = rawPassword.trim();
    if (!email) { res.status(400).json({ error: EMAIL_REQUIRED }); return; }
    if (!trimmedPassword) { res.status(400).json({ error: PASSWORD_REQUIRED }); return; }

    const user = await deps.findUserByEmail(email);
    if (!user) { res.status(401).json({ error: EMAIL_NOT_FOUND }); return; }
    if (user.passwordHash) {
      const ok =
        (await verifyPassword(rawPassword, user.passwordHash)) ||
        (trimmedPassword !== rawPassword && (await verifyPassword(trimmedPassword, user.passwordHash)));
      if (!ok) { res.status(401).json({ error: WRONG_PASSWORD }); return; }
    } else {
      const storedPassword =
        user.password != null && String(user.password).trim() !== ''
          ? String(user.password).trim()
          : '1234';
      if (trimmedPassword !== storedPassword) { res.status(401).json({ error: WRONG_PASSWORD }); return; }
      await deps.updateUserPassword(user.id, await hashPassword(trimmedPassword));
    }
    draftLogin(res,user.id);
    res.json({ userId: user.id });
  }));

  return router;
}
