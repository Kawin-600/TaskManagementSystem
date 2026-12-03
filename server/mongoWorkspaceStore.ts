import { randomUUID } from 'node:crypto';
import type { Db, Document } from 'mongodb';
import { STORAGE_KEYS } from '../src/config/appConfig';

const collections = {
  [STORAGE_KEYS.users]: 'users',
  [STORAGE_KEYS.projects]: 'projects',
  [STORAGE_KEYS.tasks]: 'tasks',
  [STORAGE_KEYS.milestones]: 'milestones',
} as const;

type WorkspaceValues = Record<string, unknown>;
type WorkspaceDocument = Document & { generation: string; id: string };

export class MongoWorkspaceStore {
  constructor(private readonly db: Db) {}

  async initialize(): Promise<void> {
    for (const name of Object.values(collections)) {
      await this.db.collection<WorkspaceDocument>(name).createIndex({ generation: 1, id: 1 }, { unique: true });
    }
  }

  /** The id of the saved generation; it changes on every save. null before the first save. */
  async version(): Promise<string | null> {
    const current = await this.db.collection('workspace_meta').findOne({ _id: 'current' } as never);
    return typeof current?.generation === 'string' ? current.generation : null;
  }

  async load(): Promise<WorkspaceValues> {
    const current = await this.db.collection('workspace_meta').findOne({ _id: 'current' } as never);
    if (!current) {
      const legacy = await this.db.collection('workspace').findOne({ _id: 'default' } as never);
      if (!legacy) return {};
      const values = legacy.values as WorkspaceValues;
      this.validate(values);
      await this.save(values);
      return values;
    }
    if (typeof current.generation !== 'string') throw new Error('Invalid workspace metadata');
    const entries = await Promise.all(Object.entries(collections).map(async ([key, name]) => {
      const docs = await this.db.collection<WorkspaceDocument>(name).find({ generation: current.generation }).toArray();
      return [key, docs.map(({ _id, generation, ...record }) => record)] as const;
    }));
    return Object.fromEntries(entries);
  }

  async save(values: WorkspaceValues): Promise<void> {
    this.validate(values);
    const generation = randomUUID();
    // A generation is published only after every collection has been written.
    // The single-document pointer keeps cross-collection updates consistent on
    // standalone MongoDB, where multi-document transactions are unavailable.
    for (const [key, name] of Object.entries(collections)) {
      const records = values[key] as Array<Record<string, unknown>>;
      if (records.length) await this.db.collection<WorkspaceDocument>(name).insertMany(records.map(record => ({ ...record, generation } as WorkspaceDocument)));
    }
    await this.db.collection('workspace_meta').updateOne(
      { _id: 'current' } as never,
      { $set: { generation } },
      { upsert: true },
    );
    // A cleanup failure must not report the already-committed operation as failed.
    try {
      for (const name of Object.values(collections)) {
        await this.db.collection(name).deleteMany({ generation: { $ne: generation } });
      }
    } catch (error) {
      console.error('Unable to clean old workspace generations:', error);
    }
  }

  private validate(values: WorkspaceValues): void {
    for (const key of Object.keys(collections)) {
      const records = values[key];
      if (!Array.isArray(records) || !records.every(record => record && typeof record === 'object' && typeof record.id === 'string' && !('_id' in record) && !('generation' in record))) {
        throw new Error(`Invalid workspace data: ${key}`);
      }
    }
  }
}
