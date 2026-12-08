import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authRouter, sanitizeUsers } from '../authRoutes';
import { hashPassword } from '../passwords';
import type { User } from '../../src/types/models';

const mk = (o: Partial<User>): User => ({ id: 'USR-1', name: 'A', email: 'a@x.com', role: 'staff', avatar: 'A', color: '#000', ...o });
let server: ReturnType<ReturnType<typeof express>['listen']> | undefined;
afterEach(() => { server?.close(); server = undefined; });

async function setup(over: { users?: User[] } = {}) {
  const users = over.users ?? [];
  const updateUserPassword = vi.fn(async () => {});
  const app = express();
  app.use(authRouter({ findUserByEmail: async (e) => users.find((u) => u.email === e) ?? null, updateUserPassword }));
  server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { post, updateUserPassword };
}

describe('auth routes', () => {
  it('login with hash', async () => {
    const { post, updateUserPassword } = await setup({ users: [mk({ passwordHash: await hashPassword('secret-pass') })] });
    const ok = await post('/api/auth/login', { email: 'A@x.com', password: 'secret-pass' });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ userId: 'USR-1' });
    expect((await post('/api/auth/login', { email: 'a@x.com', password: 'nope' })).status).toBe(401);
    expect(updateUserPassword).not.toHaveBeenCalled();
  });
  it('legacy user without password logs in with 1234 and is upgraded', async () => {
    const { post, updateUserPassword } = await setup({ users: [mk({})] });
    const r = await post('/api/auth/login', { email: 'a@x.com', password: '1234' });
    expect(r.status).toBe(200);
    expect(updateUserPassword).toHaveBeenCalledWith('USR-1', expect.stringMatching(/^scrypt\$/));
  });
  it('wrong password and unknown email are 401 with the combined Thai message', async () => {
    const { post } = await setup({ users: [mk({ password: 'abc' })] });
    const r = await post('/api/auth/login', { email: 'a@x.com', password: 'zzz' });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง' });
    const missing = await post('/api/auth/login', { email: 'q@x.com', password: 'abc' });
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง' });
  });
});

describe('sanitizeUsers', () => {
  it('drops password and passwordHash', () => {
    const [u] = sanitizeUsers([mk({ password: 'p', passwordHash: 'h' })]);
    expect(u).not.toHaveProperty('password');
    expect(u).not.toHaveProperty('passwordHash');
    expect(u.email).toBe('a@x.com');
  });
});
