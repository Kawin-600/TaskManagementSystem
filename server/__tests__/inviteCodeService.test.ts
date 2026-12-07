import { describe, expect, it } from 'vitest';
import { createEmailService, emailConfigFromEnv } from '../emailService';
import type { InviteCodeRecord, InviteCodeStore, InviteEmailDelivery } from '../inviteCodeStore';
import { createInviteCodeService, generateInviteCode, InviteError } from '../inviteCodeService';
import { createRegistration } from '../registration';
import type { CreateUserInput, User } from '../../src/types/models';

function createMemoryInviteStore(): InviteCodeStore {
  const map = new Map<string, InviteCodeRecord>();
  return {
    async initialize() {},
    async insert(record) {
      if (map.has(record.code)) {
        const err = new Error('duplicate') as Error & { code: number };
        err.code = 11000;
        throw err;
      }
      map.set(record.code, { ...record });
    },
    async findByCode(code) {
      const rec = map.get(code);
      return rec ? { ...rec } : null;
    },
    async listAll() {
      return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },
    async updateEmailDelivery(code: string, delivery: InviteEmailDelivery) {
      const rec = map.get(code);
      if (rec) rec.emailDelivery = { ...delivery };
    },
    async revoke(code: string, revokedAt: string) {
      const rec = map.get(code);
      if (!rec || rec.status !== 'pending') return null;
      rec.status = 'revoked';
      rec.revokedAt = revokedAt;
      return { ...rec };
    },
    async consumeAtomically(code: string, email: string, userId: string, nowIso: string) {
      const rec = map.get(code);
      if (!rec || rec.email !== email || rec.status !== 'pending' || rec.expiresAt <= nowIso) {
        return null;
      }
      rec.status = 'used';
      rec.usedAt = nowIso;
      rec.usedByUserId = userId;
      return { ...rec };
    },
  };
}

describe('inviteCodeService', () => {
  it('generates readable codes matching ID-XXXX-XXXX without ambiguous chars', () => {
    const code = generateInviteCode('ID');
    expect(code).toMatch(/^ID-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
  });

  it('creates, sends, resends, and revokes invite codes', async () => {
    const now = new Date('2026-12-07T10:00:00.000Z');
    const store = createMemoryInviteStore();
    const emailService = createEmailService(emailConfigFromEnv({ EMAIL_MODE: 'mock' }));
    const service = createInviteCodeService({ store, emailService, now: () => now });

    const created = await service.createAndSendInvite({
      email: 'Alice@Example.com',
      role: 'supervisor',
      expiresInHours: 48,
      note: 'Engineering',
    });

    expect(created.invite.email).toBe('alice@example.com');
    expect(created.invite.role).toBe('supervisor');
    expect(created.invite.status).toBe('pending');
    expect(created.invite.emailDelivery.status).toBe('mocked');
    expect(created.invite.emailDelivery.attempts).toBe(1);
    expect(created.preview?.to).toBe('alice@example.com');

    const resent = await service.resendInvite(created.invite.code);
    expect(resent.invite.emailDelivery.attempts).toBe(2);

    const revoked = await service.revokeInvite(created.invite.code);
    expect(revoked.status).toBe('revoked');

    await expect(service.verifyInvite(created.invite.code)).rejects.toThrow(InviteError);
    await expect(service.resendInvite(created.invite.code)).rejects.toThrow(InviteError);
  });

  it('marks expired invites and integrates atomically with registration', async () => {
    let currentTime = new Date('2026-12-07T10:00:00.000Z');
    const store = createMemoryInviteStore();
    const emailService = createEmailService(emailConfigFromEnv({ EMAIL_MODE: 'mock' }));
    const service = createInviteCodeService({ store, emailService, now: () => currentTime });

    const { invite } = await service.createAndSendInvite({
      email: 'bob@example.com',
      role: 'executive',
      expiresInHours: 2,
    });

    const users: User[] = [];
    let seq = 0;
    const registration = createRegistration({
      findUserByEmail: async (email) => users.find((u) => u.email === email) ?? null,
      insertUser: async (input: CreateUserInput) => {
        const user: User = {
          id: input.id ?? `USR-${++seq}`,
          name: input.name,
          email: input.email,
          role: input.role,
          passwordHash: input.passwordHash,
          avatar: 'B',
          color: '#6366f1',
        };
        users.push(user);
        return user;
      },
      nextUserId: async () => `USR-000${++seq}`,
      inviteService: service,
      requireInviteCode: true,
    });

    // Missing invite code fails when required
    await expect(
      registration.register({ email: 'bob@example.com', name: 'Bob', password: 'password123' }),
    ).rejects.toThrow('กรุณากรอกรหัสเชิญ');

    // Wrong email fails
    await expect(
      registration.register({
        email: 'other@example.com',
        name: 'Other',
        password: 'password123',
        inviteCode: invite.code,
      }),
    ).rejects.toThrow('อีเมลไม่ตรงกับรหัสเชิญ');

    // Valid registration succeeds and assigns invite role
    const user = await registration.register({
      email: 'bob@example.com',
      name: 'Bob',
      password: 'password123',
      inviteCode: invite.code,
    });
    expect(user.role).toBe('executive');

    // Reusing the same invite code fails
    await expect(service.verifyInvite(invite.code)).rejects.toThrow('ถูกใช้งานไปแล้ว');

    // Test expiration
    const { invite: expiring } = await service.createAndSendInvite({
      email: 'late@example.com',
      expiresInHours: 1,
    });
    currentTime = new Date('2026-12-07T12:00:00.000Z');
    await expect(service.verifyInvite(expiring.code)).rejects.toThrow('หมดอายุแล้ว');
  });
});
