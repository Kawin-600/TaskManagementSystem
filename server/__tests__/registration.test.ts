// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { createRegistration, RegistrationError } from '../registration';
import { verifyPassword } from '../passwords';
import type { User } from '../../src/types/models';

function setup() {
  const users: User[] = [];
  let seq = 0;
  let inserts = 0;
  const reg = createRegistration({
    findUserByEmail: async (e) => users.find((u) => u.email === e) ?? null,
    insertUser: async (input) => {
      inserts += 1;
      const u = { id: input.id!, name: input.name, email: input.email, role: input.role,
        passwordHash: input.passwordHash, avatar: 'X', color: '#000' } as User;
      users.push(u);
      return u;
    },
    nextUserId: async () => `USR-${String(++seq).padStart(4, '0')}`,
  });
  return { reg, users, inserts: () => inserts };
}
const input = { email: ' Som@Example.com ', name: 'Som', password: 'password1' };

describe('registration', () => {
  it('creates a staff user with a USR id and a password hash', async () => {
    const s = setup();
    const user = await s.reg.register(input);
    expect(user).toMatchObject({ id: 'USR-0001', email: 'som@example.com', name: 'Som', role: 'staff' });
    expect(user.password).toBeUndefined();
    expect(await verifyPassword('password1', user.passwordHash!)).toBe(true);
  });

  it('gives sequential ids', async () => {
    const s = setup();
    await s.reg.register(input);
    const second = await s.reg.register({ ...input, email: 'b@example.com' });
    expect(second.id).toBe('USR-0002');
  });

  it('rejects duplicate email ignoring case', async () => {
    const s = setup();
    await s.reg.register(input);
    await expect(s.reg.register({ ...input, email: 'SOM@example.com' })).rejects.toMatchObject({
      status: 409, message: 'อีเมลนี้มีอยู่ในระบบแล้ว',
    });
  });

  it('rejects short password, bad email and empty name', async () => {
    const s = setup();
    await expect(s.reg.register({ ...input, password: 'short' })).rejects.toMatchObject({ status: 400, message: 'ข้อมูลไม่ถูกต้อง' });
    await expect(s.reg.register({ ...input, email: 'bad' })).rejects.toBeInstanceOf(RegistrationError);
    await expect(s.reg.register({ ...input, name: '  ' })).rejects.toBeInstanceOf(RegistrationError);
    expect(s.inserts()).toBe(0);
  });

  it('parallel registrations with one email create one user', async () => {
    const s = setup();
    const results = await Promise.allSettled([s.reg.register(input), s.reg.register(input)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(s.inserts()).toBe(1);
  });
});
