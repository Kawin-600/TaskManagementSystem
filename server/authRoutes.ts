import express from 'express';
import type { Collection } from 'mongodb';
import type { User } from '../src/types/models';
import { RegistrationError, type PendingRegistration, type createRegistration } from './registration';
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
const BAD_LOGIN = 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง';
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

  router.post('/api/auth/register/request', handle(async (b, res) => {
    await deps.registration.request({ email: String(b.email ?? ''), name: String(b.name ?? ''), password: String(b.password ?? '') });
    res.status(204).end();
  }));

  router.post('/api/auth/register/verify', handle(async (b, res) => {
    const user = await deps.registration.verify({ email: String(b.email ?? ''), otp: String(b.otp ?? '') });
    res.json({ userId: user.id });
  }));

  router.post('/api/auth/login', handle(async (b, res) => {
    const email = String(b.email ?? '').trim().toLowerCase();
    const password = String(b.password ?? '');
    const user = email ? await deps.findUserByEmail(email) : null;
    if (!user) { res.status(401).json({ error: BAD_LOGIN }); return; }
    if (user.passwordHash) {
      if (!(await verifyPassword(password, user.passwordHash))) { res.status(401).json({ error: BAD_LOGIN }); return; }
    } else {
      if (password !== (user.password ?? '1234')) { res.status(401).json({ error: BAD_LOGIN }); return; }
      await deps.updateUserPassword(user.id, await hashPassword(password));
    }
    res.json({ userId: user.id });
  }));

  return router;
}

/** Pending registrations in Mongo, keyed by email, expired by a TTL index on expiresAt. */
export function createPendingStore(collection: Collection<PendingRegistration & { _id: string }>) {
  return {
    async init(): Promise<void> { await collection.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }); },
    async get(email: string): Promise<PendingRegistration | null> {
      const doc = await collection.findOne({ _id: email });
      if (!doc) return null;
      const { _id: _unused, ...rest } = doc;
      return rest;
    },
    async put(p: PendingRegistration): Promise<void> {
      await collection.replaceOne({ _id: p.email }, { ...p } as Omit<PendingRegistration & { _id: string }, '_id'>, { upsert: true });
    },
    async remove(email: string): Promise<void> { await collection.deleteOne({ _id: email }); },
  };
}
