// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonWriter } from '../jsonFileQueue';
import { GroupChatLog } from '../groupChatLog';

const DAY = 24 * 60 * 60 * 1000;
const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); vi.restoreAllMocks(); });

async function setup(clock = { t: 1_000_000 }) {
  const dir = await mkdtemp(join(tmpdir(), 'chatlog-'));
  dirs.push(dir);
  const path = join(dir, 'log.json');
  const make = () => new GroupChatLog(path, createJsonWriter(dir), () => clock.t);
  const log = make();
  await log.load();
  return { path, log, make, clock };
}
const msg = (n: number) => ({ speaker: 'A', text: `m${n}` });

describe('GroupChatLog', () => {
  it('append assigns increasing seq and persists', async () => {
    const { log, make } = await setup();
    await log.append('line:g1', msg(1));
    await log.append('line:g1', { speaker: 'Bot', text: 'hi', bot: true });
    const fresh = make();
    await fresh.load();
    const { entries } = fresh.window('line:g1');
    expect(entries.map((e) => e.seq)).toEqual([1, 2]);
    expect(entries[1]).toMatchObject({ speaker: 'Bot', text: 'hi', bot: true });
  });

  it('keeps keys separate', async () => {
    const { log } = await setup();
    await log.append('line:a', msg(1));
    await log.append('telegram:b', msg(2));
    expect(log.window('line:a').entries.map((e) => e.text)).toEqual(['m1']);
    expect(log.window('telegram:b').entries.map((e) => e.text)).toEqual(['m2']);
    expect(log.window('line:none')).toEqual({ entries: [], remaining: 0, dropped: false });
  });

  it('window returns the oldest 300 and the remaining count', async () => {
    const { log } = await setup();
    for (let i = 1; i <= 350; i++) await log.append('k', msg(i));
    const w = log.window('k');
    expect(w.entries).toHaveLength(300);
    expect(w.entries[0].seq).toBe(1);
    expect(w.remaining).toBe(50);
    expect(log.window('k', 10).entries).toHaveLength(10);
  });

  it('caps at 2000 entries and reports dropped until trimThrough', async () => {
    // A no-op writer keeps 2001 appends fast; persistence is covered by the other tests.
    const log = new GroupChatLog(join(tmpdir(), 'unused-chatlog.json'), async () => {}, () => 1_000_000);
    for (let i = 1; i <= 2001; i++) await log.append('k', msg(i));
    const w = log.window('k', 5000);
    expect(w.entries).toHaveLength(2000);
    expect(w.entries[0].seq).toBe(2);
    expect(w.dropped).toBe(true);
    await log.trimThrough('k', 10);
    expect(log.window('k').dropped).toBe(false);
  });

  it('drops entries older than 7 days on append and window', async () => {
    const { log, clock } = await setup();
    await log.append('k', msg(1));
    clock.t += 7 * DAY + 1;
    expect(log.window('k')).toEqual({ entries: [], remaining: 0, dropped: true });
    await log.append('k', msg(2));
    clock.t += 3 * DAY;
    await log.append('k', msg(3));
    clock.t += 5 * DAY;
    await log.append('k', msg(4));
    expect(log.window('k').entries.map((e) => e.text)).toEqual(['m3', 'm4']);
  });

  it('trimThrough removes entries up to seq and clears dropped', async () => {
    const { log, make } = await setup();
    for (let i = 1; i <= 5; i++) await log.append('k', msg(i));
    await log.trimThrough('k', 3);
    const fresh = make();
    await fresh.load();
    expect(fresh.window('k').entries.map((e) => e.seq)).toEqual([4, 5]);
    await fresh.append('k', msg(6));
    expect(fresh.window('k').entries.at(-1)?.seq).toBe(6);
  });

  it('forget removes the key from the file', async () => {
    const { log, path } = await setup();
    await log.append('a', msg(1));
    await log.append('b', msg(2));
    await log.forget('a');
    const saved = JSON.parse(await readFile(path, 'utf8'));
    expect(Object.keys(saved)).toEqual(['b']);
    expect(log.window('a').entries).toEqual([]);
  });

  it('caps text at 4000 chars and speaker at 200', async () => {
    const { log } = await setup();
    await log.append('k', { speaker: 's'.repeat(300), text: 't'.repeat(5000) });
    const [e] = log.window('k').entries;
    expect(e.speaker).toHaveLength(200);
    expect(e.text).toHaveLength(4000);
  });

  it('treats a missing file as empty and an invalid file as empty with a warning', async () => {
    const { path, make } = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = make();
    await missing.load();
    expect(warn).not.toHaveBeenCalled();
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path, '{not json');
    const bad = make();
    await bad.load();
    expect(bad.window('k').entries).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
