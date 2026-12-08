import { describe, expect, it } from 'vitest';
import type { Db } from 'mongodb';
import { MongoWorkspaceStore } from '../mongoWorkspaceStore';

function fakeDb(meta: () => unknown): Db {
  return {
    collection: (name: string) => ({
      findOne: async (filter: { _id?: string }) => (name === 'workspace_meta' && filter._id === 'current' ? meta() : null),
    }),
  } as unknown as Db;
}

describe('MongoWorkspaceStore.version', () => {
  it('returns the current generation, or null before the first save', async () => {
    let meta: unknown = { _id: 'current', generation: 'g1' };
    const store = new MongoWorkspaceStore(fakeDb(() => meta));
    expect(await store.version()).toBe('g1');
    meta = null;
    expect(await store.version()).toBeNull();
    meta = { _id: 'current', generation: 42 };
    expect(await store.version()).toBeNull();
  });
});
