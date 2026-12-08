import { describe, expect, it } from 'vitest';
import { createEmailService } from '../emailService';
import {
  createInviteCodeService,
  generateInviteCode,
  InviteError,
} from '../inviteCodeService';
import type { EmailDeliveryInfo, InviteCodeRecord, InviteCodeStore } from '../inviteCodeStore';

function createMemoryInviteStore(): InviteCodeStore {
  const map = new Map<string, InviteCodeRecord>();
  return {
    async initialize() {},
    async insert(record) {
      if (map.has(record.code)) throw new Error('duplicate');
      map.set(record.code, structuredClone(record));
    },
    async findByCode(code) {
      const rec = map.get(code);
      return rec ? structuredClone(rec) : null;
    },
    async findActiveByEmail(email, nowIso) {
      for (const rec of map.values()) {
        if (rec.email === email.toLowerCase() && rec.status === 'pending' && rec.expiresAt > nowIso) {
          return structuredClone(rec);
        }
      }
      return null;
    },
    async list(limit = 200) {
      return [...map.values()]
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map((r) => structuredClone(r));
    },
    async updateDelivery(code, delivery: EmailDeliveryInfo) {
      const rec = map.get(code);
      if (!rec) return null;
      rec.emailDelivery = structuredClone(delivery);
      return structuredClone(rec);
    },
    async revoke(code, revokedAt) {
      const rec = map.get(code);
      if (!rec || rec.status !== 'pending') return null;
      rec.status = 'revoked';
      rec.revokedAt = revokedAt;
      return structuredClone(rec);
    },
    async deleteByCode(code) {
      return map.delete(code);
    },
    async deleteExpiredBefore(cutoffIso) {
      let count = 0;
      for (const [key, rec] of map.entries()) {
        if (rec.expiresAt <= cutoffIso) {
          map.delete(key);
          count++;
        }
      }
      return count;
    },
    async consumeAtomically(code, email, userId, nowIso) {
      const rec = map.get(code);
      if (!rec) return null;
      if (rec.email !== email.toLowerCase()) return null;
      if (rec.status !== 'pending') return null;
      if (rec.expiresAt <= nowIso) return null;
      rec.status = 'used';
      rec.usedAt = nowIso;
      rec.usedByUserId = userId;
      return structuredClone(rec);
    },
  };
}

describe('inviteCodeService', () => {
  it('generates codes matching ID-XXXX-XXXX with unambiguous characters', () => {
    const code = generateInviteCode('ID');
    expect(code).toMatch(/^ID-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/);
  });

  it('creates, sends, verifies, and consumes an invite code once', async () => {
    let now = new Date('2026-12-07T10:00:00.000Z');
    const store = createMemoryInviteStore();
    const emailService = createEmailService({
      mode: 'mock',
      from: 'TaskFlow <no-reply@taskflow.local>',
      appBaseUrl: 'http://localhost:3000',
    });
    const service = createInviteCodeService({ store, emailService, now: () => now });

    const { invite, emailError } = await service.createAndSendInvite({
      email: 'Alice@Example.com',
      role: 'supervisor',
      expiresInHours: 24,
      note: 'Onboarding',
      createdBy: 'USR-0001',
    });

    expect(emailError).toBeUndefined();
    expect(invite.email).toBe('alice@example.com');
    expect(invite.role).toBe('supervisor');
    expect(invite.status).toBe('pending');
    expect(invite.emailDelivery.status).toBe('mocked');
    expect(invite.emailDelivery.attempts).toBe(1);

    const verifyOk = await service.verifyInvite(invite.code, 'alice@example.com');
    expect(verifyOk.valid).toBe(true);
    expect(verifyOk.role).toBe('supervisor');

    const verifyWrongEmail = await service.verifyInvite(invite.code, 'other@example.com');
    expect(verifyWrongEmail.valid).toBe(false);

    const consumed = await service.consumeInvite(invite.code, 'alice@example.com', 'USR-0002');
    expect(consumed.status).toBe('used');
    expect(consumed.usedByUserId).toBe('USR-0002');

    // Second consume must fail
    await expect(service.consumeInvite(invite.code, 'alice@example.com', 'USR-0003')).rejects.toBeInstanceOf(
      InviteError,
    );
  });

  it('supports resend and revoke, and detects expired invites', async () => {
    let now = new Date('2026-12-07T10:00:00.000Z');
    const store = createMemoryInviteStore();
    const emailService = createEmailService({
      mode: 'mock',
      from: 'TaskFlow <no-reply@taskflow.local>',
      appBaseUrl: 'http://localhost:3000',
    });
    const service = createInviteCodeService({ store, emailService, now: () => now });

    const { invite: inv1 } = await service.createAndSendInvite({
      email: 'user1@example.com',
      expiresInHours: 2,
    });
    const resent = await service.resendInvite(inv1.code);
    expect(resent.invite.emailDelivery.attempts).toBe(2);

    const revoked = await service.revokeInvite(inv1.code);
    expect(revoked.status).toBe('revoked');

    const { invite: inv2 } = await service.createAndSendInvite({
      email: 'user2@example.com',
      expiresInHours: 1,
    });
    // Advance clock past expiration
    now = new Date('2026-12-07T12:00:00.000Z');
    const verified = await service.verifyInvite(inv2.code);
    expect(verified.valid).toBe(false);
    expect(verified.reason).toContain('หมดอายุ');
  });
});
