import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

/**
 * Returns an atomic JSON writer (temporary file + rename) that runs writes to the same path one at a
 * time. The data is read from `getData` when the write actually runs, so the last write always stores
 * the latest in-memory state, even when an earlier write started first.
 */
export function createJsonWriter(directory: string) {
  const queues = new Map<string, Promise<void>>();
  return (path: string, getData: () => unknown | Promise<unknown>) => {
    const run = async () => {
      const data = await getData();
      await mkdir(directory, { recursive: true, mode: 0o700 });
      const temporary = resolve(directory, `${randomUUID()}.tmp`);
      try {
        await writeFile(temporary, JSON.stringify(data), { mode: 0o600, flag: 'wx' });
        await rename(temporary, path);
      } finally { await rm(temporary, { force: true }); }
    };
    const next = (queues.get(path) ?? Promise.resolve()).catch(() => {}).then(run);
    queues.set(path, next);
    return next;
  };
}
