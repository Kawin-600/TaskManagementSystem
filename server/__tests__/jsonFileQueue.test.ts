// @vitest-environment node
import { expect, it } from 'vitest';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonWriter } from '../jsonFileQueue';

it('serializes writes per file and snapshots data when each write runs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jq-'));
  const path = join(dir, 'a.json');
  const write = createJsonWriter(dir);
  let state = { v: 1 };
  const seenOnDisk: unknown[] = [];
  const first = write(path, () => state);
  const second = write(path, async () => {
    seenOnDisk.push(JSON.parse(await readFile(path, 'utf8')));
    return state;
  });
  state = { v: 2 };
  await Promise.all([first, second]);
  expect(seenOnDisk).toEqual([{ v: 2 }]);
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ v: 2 });
});

it('keeps the queue going after a failed write', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'jq-'));
  const path = join(dir, 'b.json');
  const write = createJsonWriter(dir);
  await expect(write(path, () => { throw new Error('boom'); })).rejects.toThrow('boom');
  await write(path, () => ({ ok: true }));
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ ok: true });
});
