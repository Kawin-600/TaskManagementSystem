// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { bangkokDate, createDailySheetSync } from '../dailySheetSync';

const workspace = {
  [STORAGE_KEYS.projects]: [
    { id: 'a', sourceSheetUrl: 'https://sheet/one' },
    { id: 'b', sourceSheetUrl: 'https://sheet/one' },
    { id: 'c', sourceSheetUrl: 'https://sheet/two' },
    { id: 'manual' },
  ],
};

describe('createDailySheetSync', () => {
  let dir: string;
  let statePath: string;
  const writeJson = async (path: string, data: () => unknown) => { await writeFile(path, JSON.stringify(data())); };
  beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'daily-sync-')); statePath = join(dir, 'sheet-sync.json'); vi.spyOn(console, 'log').mockImplementation(() => {}); });
  afterEach(async () => { vi.restoreAllMocks(); await rm(dir, { recursive: true, force: true }); });

  it('starts a new day at 00:00 Bangkok time', () => {
    expect(bangkokDate(Date.parse('2026-12-02T16:59:59Z'))).toBe('2026-12-02');
    expect(bangkokDate(Date.parse('2026-12-02T17:00:00Z'))).toBe('2026-12-03');
  });

  it('refreshes every sheet project once per day, grouped by sheet, and remembers the day across restarts', async () => {
    let at = Date.parse('2026-12-02T16:59:00Z');
    const refresh = vi.fn(async () => {});
    const make = () => createDailySheetSync({ loadWorkspace: async () => workspace, refresh, statePath, writeJson, now: () => at });
    const sync = make();
    await sync.tick();
    expect(refresh.mock.calls).toEqual([['https://sheet/one', ['a', 'b']], ['https://sheet/two', ['c']]]);
    await sync.tick();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(JSON.parse(await readFile(statePath, 'utf8'))).toEqual({ lastRun: '2026-12-02' });

    at = Date.parse('2026-12-02T17:00:30Z'); // 00:00:30 on 3 Dec in Bangkok
    await make().tick(); // a restarted server
    expect(refresh).toHaveBeenCalledTimes(4);
    await make().tick();
    expect(refresh).toHaveBeenCalledTimes(4);
  });

  it('keeps going past a sheet that fails and does not retry it every minute', async () => {
    const refresh = vi.fn(async (url: string) => { if (url.endsWith('one')) throw new Error('403'); });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const sync = createDailySheetSync({ loadWorkspace: async () => workspace, refresh, statePath, writeJson, now: () => Date.parse('2026-12-03T05:00:00Z') });
    await sync.tick();
    await sync.tick();
    expect(refresh.mock.calls.map((call) => call[0])).toEqual(['https://sheet/one', 'https://sheet/two']);
    expect(console.log).toHaveBeenCalledWith('Daily sheet sync 2026-12-03: 1 of 2 sheet(s) updated');
    expect(error).not.toHaveBeenCalled();
  });

  it('retries on the next tick when the workspace cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const loadWorkspace = vi.fn().mockRejectedValueOnce(new Error('db down')).mockResolvedValue(workspace);
    const refresh = vi.fn(async () => {});
    const sync = createDailySheetSync({ loadWorkspace, refresh, statePath, writeJson, now: () => Date.parse('2026-12-03T05:00:00Z') });
    await sync.tick();
    expect(error).toHaveBeenCalledWith('Daily sheet sync failed');
    expect(refresh).not.toHaveBeenCalled();
    await sync.tick();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
