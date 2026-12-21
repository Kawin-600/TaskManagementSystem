import type { EmailDeliveryInfo, InviteCodeRecord, InviteCodeStore } from '../../inviteCodeStore';

export function createMemoryInviteStore(): InviteCodeStore {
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
