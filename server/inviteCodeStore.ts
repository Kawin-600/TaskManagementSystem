import type { Collection, Db } from 'mongodb';
import type { UserRole } from '../src/types/models';
import type { EmailProviderMode } from './emailService';

export type StoredInviteStatus = 'pending' | 'used' | 'revoked';
export type EffectiveInviteStatus = StoredInviteStatus | 'expired';

export interface EmailDeliveryInfo {
  status: 'sent' | 'mocked' | 'failed';
  provider: EmailProviderMode;
  sentAt?: string;
  lastError?: string;
  attempts: number;
}

export interface InviteCodeRecord {
  code: string;
  email: string;
  role: UserRole;
  note?: string;
  status: StoredInviteStatus;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
  usedByUserId?: string;
  revokedAt?: string;
  emailDelivery: EmailDeliveryInfo;
}

export interface InviteCodeStore {
  initialize(): Promise<void>;
  insert(record: InviteCodeRecord): Promise<void>;
  findByCode(code: string): Promise<InviteCodeRecord | null>;
  findActiveByEmail(email: string, nowIso: string): Promise<InviteCodeRecord | null>;
  list(limit?: number): Promise<InviteCodeRecord[]>;
  updateDelivery(code: string, delivery: EmailDeliveryInfo): Promise<InviteCodeRecord | null>;
  revoke(code: string, revokedAt: string): Promise<InviteCodeRecord | null>;
  deleteByCode(code: string): Promise<boolean>;
  deleteExpiredBefore(cutoffIso: string): Promise<number>;
  consumeAtomically(
    code: string,
    email: string,
    userId: string,
    nowIso: string,
  ): Promise<InviteCodeRecord | null>;
}

export class MongoInviteCodeStore implements InviteCodeStore {
  private readonly collection: Collection<InviteCodeRecord>;

  constructor(db: Db) {
    this.collection = db.collection<InviteCodeRecord>('invite_codes');
  }

  async initialize(): Promise<void> {
    await this.collection.createIndex({ code: 1 }, { unique: true });
    await this.collection.createIndex({ email: 1 });
    await this.collection.createIndex({ createdAt: -1 });
  }

  async insert(record: InviteCodeRecord): Promise<void> {
    await this.collection.insertOne({ ...record });
  }

  async findByCode(code: string): Promise<InviteCodeRecord | null> {
    const doc = await this.collection.findOne({ code }, { projection: { _id: 0 } });
    return doc ?? null;
  }

  async findActiveByEmail(email: string, nowIso: string): Promise<InviteCodeRecord | null> {
    const doc = await this.collection.findOne(
      {
        email: email.toLowerCase(),
        status: 'pending',
        expiresAt: { $gt: nowIso },
      },
      { projection: { _id: 0 } },
    );
    return doc ?? null;
  }

  async list(limit = 200): Promise<InviteCodeRecord[]> {
    return this.collection
      .find({}, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
  }

  async updateDelivery(code: string, delivery: EmailDeliveryInfo): Promise<InviteCodeRecord | null> {
    const doc = await this.collection.findOneAndUpdate(
      { code },
      { $set: { emailDelivery: delivery } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return doc ?? null;
  }

  async revoke(code: string, revokedAt: string): Promise<InviteCodeRecord | null> {
    const doc = await this.collection.findOneAndUpdate(
      { code, status: 'pending' },
      { $set: { status: 'revoked', revokedAt } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return doc ?? null;
  }

  async deleteByCode(code: string): Promise<boolean> {
    const res = await this.collection.deleteOne({ code });
    return res.deletedCount > 0;
  }

  async deleteExpiredBefore(cutoffIso: string): Promise<number> {
    const res = await this.collection.deleteMany({
      expiresAt: { $lte: cutoffIso },
    });
    return res.deletedCount;
  }

  async consumeAtomically(
    code: string,
    email: string,
    userId: string,
    nowIso: string,
  ): Promise<InviteCodeRecord | null> {
    const doc = await this.collection.findOneAndUpdate(
      {
        code,
        email: email.toLowerCase(),
        status: 'pending',
        expiresAt: { $gt: nowIso },
      },
      {
        $set: {
          status: 'used',
          usedAt: nowIso,
          usedByUserId: userId,
        },
      },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return doc ?? null;
  }
}
