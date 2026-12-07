// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createRegistration, RegistrationError, type PendingRegistration } from '../registration';
import type { User } from '../../src/types/models';

function setup(makeOtp: () => string = () => '123456') {
  let now = new Date('2026-12-07T10:00:00Z');
  const users: User[] = [];
  const store = new Map<string, PendingRegistration>();
  const sent: Array<{ email: string; otp: string }> = [];
  let seq = 0;
  const reg = createRegistration({
    findUserByEmail: async (e) => users.find((u) => u.email === e) ?? null,
    insertUser: async (input) => {
      const u = { id: input.id!, name: input.name, email: input.email.trim().toLowerCase(), role: input.role,
        passwordHash: input.passwordHash, avatar: 'X', color: '#000' } as User;
      users.push(u);
      return u;
    },
    nextUserId: async () => `USR-${String(++seq).padStart(4, '0')}`,
    pending: {
      get: async (e) => store.get(e) ?? null,
      put: async (p) => void store.set(p.email, p),
      remove: async (e) => void store.delete(e),
    },
    sendOtp: async (email, otp) => void sent.push({ email, otp }),
    now: () => now,
    makeOtp,
  });
  return { reg, users, store, sent, advance: (ms: number) => (now = new Date(now.getTime() + ms)) };
}
const input = { email: ' Som@Example.com ', name: 'Som', password: 'password1' };

describe('registration sendOtp failure', () => {
  it('does not lock out resend when sendOtp fails', async () => {
    let fail = true;
    const store = new Map<string, PendingRegistration>();
    const reg = createRegistration({
      findUserByEmail: async () => null,
      insertUser: async () => { throw new Error('unused'); },
      nextUserId: async () => 'x',
      pending: { get: async (e) => store.get(e) ?? null, put: async (p) => void store.set(p.email, p), remove: async (e) => void store.delete(e) },
      sendOtp: async () => { if (fail) { fail = false; throw new Error('smtp down'); } },
      now: () => new Date('2026-12-07T10:00:00Z'),
    });
    await expect(reg.request(input)).rejects.toThrow('smtp down');
    expect(store.size).toBe(0);
    await expect(reg.request(input)).resolves.toBeUndefined();
  });
});

describe('registration', () => {
  it('request sends otp and stores hashed otp', async () => {
    const s = setup();
    await s.reg.request(input);
    expect(s.sent).toEqual([{ email: 'som@example.com', otp: '123456' }]);
    expect(s.store.get('som@example.com')!.otpHash).not.toBe('123456');
  });

  it('rejects duplicate email ignoring case', async () => {
    const s = setup();
    await s.reg.request(input);
    await s.reg.verify({ email: 'som@example.com', otp: '123456' });
    await expect(s.reg.request({ ...input, email: 'SOM@example.com' })).rejects.toMatchObject({
      status: 409, message: 'อีเมลนี้มีอยู่ในระบบแล้ว',
    });
  });

  it('rejects password shorter than 8', async () => {
    const s = setup();
    await expect(s.reg.request({ ...input, password: 'short' })).rejects.toMatchObject({
      status: 400, message: 'ข้อมูลไม่ถูกต้อง',
    });
    await expect(s.reg.request({ ...input, email: 'bad' })).rejects.toBeInstanceOf(RegistrationError);
  });

  it('throttles resend within 60s', async () => {
    const s = setup();
    await s.reg.request(input);
    s.advance(30_000);
    await expect(s.reg.request(input)).rejects.toMatchObject({ status: 429, message: 'กรุณารอสักครู่ก่อนขอรหัสใหม่' });
    s.advance(31_000);
    await s.reg.request(input);
    expect(s.sent).toHaveLength(2);
  });

  it('new request invalidates old otp', async () => {
    const codes = ['111111', '222222'];
    const s = setup(() => codes.shift()!);
    await s.reg.request(input);
    s.advance(61_000);
    await s.reg.request(input);
    expect(s.store.get('som@example.com')!.attempts).toBe(0);
    await expect(s.reg.verify({ email: 'som@example.com', otp: '111111' })).rejects.toMatchObject({ status: 400 });
    const user = await s.reg.verify({ email: 'som@example.com', otp: '222222' });
    expect(user.id).toBe('USR-0001');
  });

  it('verify creates staff user with USR id and passwordHash', async () => {
    const s = setup();
    await s.reg.request(input);
    const user = await s.reg.verify({ email: 'Som@Example.com', otp: '123456' });
    expect(user.id).toBe('USR-0001');
    expect(user.role).toBe('staff');
    expect(user.email).toBe('som@example.com');
    expect(user.passwordHash).toMatch(/^scrypt\$/);
    expect((user as User).password).toBeUndefined();
    expect(s.store.size).toBe(0);
  });

  it('expired otp after 10 minutes', async () => {
    const s = setup();
    await s.reg.request(input);
    s.advance(10 * 60_000 + 1);
    await expect(s.reg.verify({ email: 'som@example.com', otp: '123456' })).rejects.toMatchObject({
      status: 410, message: 'รหัส OTP หมดอายุ กรุณาขอรหัสใหม่',
    });
  });

  it('fifth wrong attempt locks', async () => {
    const s = setup();
    await s.reg.request(input);
    for (let i = 0; i < 4; i++) {
      await expect(s.reg.verify({ email: 'som@example.com', otp: '000000' })).rejects.toMatchObject({
        status: 400, message: 'รหัส OTP ไม่ถูกต้อง',
      });
    }
    await expect(s.reg.verify({ email: 'som@example.com', otp: '000000' })).rejects.toMatchObject({
      status: 429, message: 'ใส่รหัสผิดเกินจำนวนครั้ง กรุณาขอรหัสใหม่',
    });
    expect(s.store.size).toBe(0);
  });

  it('parallel wrong verifies respect attempt cap', async () => {
    const s = setup();
    await s.reg.request(input);
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => s.reg.verify({ email: 'som@example.com', otp: '000000' })),
    );
    const statuses = results.map((r) => (r.status === 'rejected' ? (r.reason as RegistrationError).status : 200));
    expect(statuses.filter((x) => x === 400).length).toBeLessThanOrEqual(5);
    expect(statuses).toContain(429);
    expect(statuses).not.toContain(200);
  });

  it('parallel correct verifies create one user', async () => {
    const s = setup();
    await s.reg.request(input);
    const results = await Promise.allSettled([
      s.reg.verify({ email: 'som@example.com', otp: '123456' }),
      s.reg.verify({ email: 'som@example.com', otp: '123456' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(s.users).toHaveLength(1);
  });
});
