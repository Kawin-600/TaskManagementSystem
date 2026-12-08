import type { Db } from 'mongodb';

export function formatUserId(seq: number): string {
  return `USR-${String(seq).padStart(4, '0')}`;
}

export function createUserIdCounter(db: Db): () => Promise<string> {
  return async () => {
    const doc = await db.collection<{ _id: string; seq: number }>('counters').findOneAndUpdate(
      { _id: 'userId' },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );
    if (!doc) throw new Error('Could not allocate a user id');
    return formatUserId(doc.seq);
  };
}
