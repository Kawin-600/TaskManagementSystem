import type { Collection, Db } from 'mongodb';
import type { UserRole } from '../src/types/models';
import type { EmailProviderMode } from './emailService';

export type StoredInviteStatus = 'pending' | 'used' | 'revoked';
export type EffectiveInviteStatus = StoredInviteStatus | 'expired';

export interface InviteEmailDelivery {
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
  emailDelivery: InviteEmailDelivery;
}

export interface InviteCodeView extends Omit<InviteCodeRecord, 'status'> {
  status: EffectiveInviteStatus;
}

export interface InviteCodeStore {
  initialize(): Promise<void>;
  insert(record: InviteCodeRecord): Promise<void>;
  findByCode(code: string): Promise<InviteCodeRecord | null>;
  listAll(limit?: number): Promise<InviteCodeRecord[]>;
  updateEmailDelivery(code: string, delivery: InviteEmailDelivery): Promise<void>;
  revoke(code: string, revokedAt: string): Promise<InviteCodeRecord | null>;
  consumeAtomically(
    code: string,
    email: string,
    userId: string,
    nowIso: string,
  ): Promise<InviteCodeRecord | null>;
}

export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 11000
  );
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

  async listAll(limit = 200): Promise<InviteCodeRecord[]> {
    return this.collection
      .find({}, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray();
  }

  async updateEmailDelivery(code: string, delivery: InviteEmailDelivery): Promise<void> {
    await this.collection.updateOne({ code }, { $set: { emailDelivery: delivery } });
  }

  async revoke(code: string, revokedAt: string): Promise<InviteCodeRecord | null> {
    const doc = await this.collection.findOneAndUpdate(
      { code, status: 'pending' },
      { $set: { status: 'revoked', revokedAt } },
      { returnDocument: 'after', projection: { _id: 0 } },
    );
    return doc ?? null;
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
        email,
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
