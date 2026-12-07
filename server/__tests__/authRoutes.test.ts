import express from 'express';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authRouter, sanitizeUsers } from '../authRoutes';
import { RegistrationError } from '../registration';
import { hashPassword } from '../passwords';
import type { User } from '../../src/types/models';

const mk = (o: Partial<User>): User => ({ id: 'USR-1', name: 'A', email: 'a@x.com', role: 'staff', avatar: 'A', color: '#000', ...o });
let server: ReturnType<ReturnType<typeof express>['listen']> | undefined;
afterEach(() => { server?.close(); server = undefined; });

async function setup(over: { users?: User[]; registration?: object } = {}) {
  const users = over.users ?? [];
  const updateUserPassword = vi.fn(async () => {});
  const registration = { register: vi.fn(async () => mk({ id: 'USR-9', passwordHash: 'h' })), ...over.registration };
  const app = express();
  app.use(authRouter({ registration: registration as never, findUserByEmail: async (e) => users.find((u) => u.email === e) ?? null, updateUserPassword }));
  server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = (path: string, body: unknown) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { post, updateUserPassword, registration };
}

describe('auth routes', () => {
  it('register returns only userId', async () => {
    const { post, registration } = await setup();
    const r = await post('/api/auth/register', { email: 'a@x.com', name: 'A', password: 'password1' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ userId: 'USR-9' });
    expect(registration.register).toHaveBeenCalledWith({ email: 'a@x.com', name: 'A', password: 'password1' });
  });
  it('RegistrationError maps to its status and message', async () => {
    const { post } = await setup({ registration: { register: async () => { throw new RegistrationError(400, 'ข้อมูลไม่ถูกต้อง'); } } });
    const r = await post('/api/auth/register', {});
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ error: 'ข้อมูลไม่ถูกต้อง' });
  });
  it('duplicate email from repository maps to 409; unknown errors are 500 and generic', async () => {
    const dup = await setup({ registration: { register: async () => { throw new Error('อีเมลนี้มีอยู่ในระบบแล้ว'); } } });
    expect((await dup.post('/api/auth/register', {})).status).toBe(409);
    server?.close();
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = await setup({ registration: { register: async () => { throw new Error('mongo secret'); } } });
    const r = await bad.post('/api/auth/register', {});
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain('mongo');
    errSpy.mockRestore();
  });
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
  it('wrong password and unknown email are 401 with specific Thai messages', async () => {
    const { post } = await setup({ users: [mk({ password: 'abc' })] });
    const r = await post('/api/auth/login', { email: 'a@x.com', password: 'zzz' });
    expect(r.status).toBe(401);
    expect(await r.json()).toEqual({ error: 'รหัสผ่านไม่ถูกต้อง (รหัสผ่านไม่ตรงกับที่ลงทะเบียนไว้) กรุณาลองใหม่อีกครั้ง' });
    const missing = await post('/api/auth/login', { email: 'q@x.com', password: 'abc' });
    expect(missing.status).toBe(401);
    expect(await missing.json()).toEqual({ error: 'ไม่พบอีเมลนี้ในระบบ กรุณาตรวจสอบอีเมลอีกครั้ง' });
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
