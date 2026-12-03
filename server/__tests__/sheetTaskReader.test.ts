import { describe, expect, it, vi } from 'vitest';
import { createSheetTaskReader, loadSheetRows } from '../sheetTaskReader';
import type { SheetGrid } from '../googleSheets';
import type { SheetTaskRow } from '../sheetGrid';

const URL_A = 'https://docs.google.com/spreadsheets/d/sheetA/edit';
const grid = (title: string): SheetGrid => ({
  spreadsheetId: 'sheetA', sheetId: 0, title: 'Tasks', merges: [],
  values: [['ประเภท', 'Module', 'Feature', 'Task', 'Owner', 'Status', 'Start', 'End'], ['Alpha', 'M', '', title, 'Ann', 'Todo', '', '']],
});
const row = (project: string, title: string): SheetTaskRow => ({
  row: 1, ref: 'R2', project, module: 'M', feature: '', featureMerged: false, title, owner: '', status: 'todo', start: null, end: null, note: '',
});

describe('createSheetTaskReader', () => {
  it('caches for 30 s and shares an in-flight read', async () => {
    let time = 0;
    const readTaskSheet = vi.fn(async () => grid('T1'));
    const reader = createSheetTaskReader({ sheets: { readTaskSheet }, now: () => time });
    const [a, b] = await Promise.all([reader.rows(URL_A), reader.rows(URL_A)]);
    expect(readTaskSheet).toHaveBeenCalledTimes(1);
    expect(a.map((r) => r.title)).toEqual(['T1']);
    expect(b).toBe(a);
    time = 29_000;
    await reader.rows(URL_A);
    expect(readTaskSheet).toHaveBeenCalledTimes(1);
    time = 31_000;
    await reader.rows(URL_A);
    expect(readTaskSheet).toHaveBeenCalledTimes(2);
    expect(readTaskSheet).toHaveBeenCalledWith('sheetA');
  });

  it('does not cache a failure', async () => {
    const readTaskSheet = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(grid('T1'));
    const reader = createSheetTaskReader({ sheets: { readTaskSheet } });
    await expect(reader.rows(URL_A)).rejects.toThrow('down');
    expect((await reader.rows(URL_A)).map((r) => r.title)).toEqual(['T1']);
  });

  it('a read in flight when forget runs is not reused afterwards', async () => {
    let resolve!: (g: SheetGrid) => void;
    const readTaskSheet = vi.fn().mockImplementationOnce(() => new Promise<SheetGrid>((r) => { resolve = r; })).mockResolvedValue(grid('T2'));
    const reader = createSheetTaskReader({ sheets: { readTaskSheet } });
    const first = reader.rows(URL_A);
    reader.forget('sheetA');
    resolve(grid('T1'));
    await first;
    expect((await reader.rows(URL_A)).map((r) => r.title)).toEqual(['T2']);
  });

  it('forget drops the cache', async () => {
    const readTaskSheet = vi.fn(async () => grid('T1'));
    const reader = createSheetTaskReader({ sheets: { readTaskSheet } });
    await reader.rows(URL_A);
    reader.forget('sheetA');
    await reader.rows(URL_A);
    expect(readTaskSheet).toHaveBeenCalledTimes(2);
  });

  it('rejects a link with no spreadsheet id', async () => {
    const reader = createSheetTaskReader({ sheets: { readTaskSheet: vi.fn() } });
    await expect(reader.rows('https://example.com/x')).rejects.toThrow();
  });
});

describe('loadSheetRows', () => {
  const snapshot = {
    taskflow_v2_projects: [
      { id: 'p1', name: 'Alpha', sourceSheetUrl: URL_A },
      { id: 'p2', name: ' Beta ', sourceSheetUrl: URL_A },
      { id: 'p3', name: 'Gamma' },
      { id: 'p4', name: 'Delta', sourceSheetUrl: URL_A },
      { id: 'p5', name: 'Empty', sourceSheetUrl: URL_A },
    ],
  };

  it('maps linked projects to their rows, one read per sheet', async () => {
    const read = vi.fn(async () => [row('alpha', 'A1'), row('BETA', 'B1'), row('Delta', 'D1')]);
    const map = await loadSheetRows(snapshot, ['p1', 'p2', 'p3', 'p5'], read);
    expect(read).toHaveBeenCalledTimes(1);
    expect([...map.keys()].sort()).toEqual(['p1', 'p2']);
    expect(map.get('p1')!.map((r) => r.title)).toEqual(['A1']);
    expect(map.get('p2')!.map((r) => r.title)).toEqual(['B1']);
  });

  it('leaves out a project with no matching rows, so a renamed project keeps its database tasks', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const map = await loadSheetRows(snapshot, ['p5'], async () => [row('alpha', 'A1')]);
    expect(map.has('p5')).toBe(false);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('gives up on a slow sheet after the time budget', async () => {
    vi.useFakeTimers();
    try {
      const pending = loadSheetRows(snapshot, ['p1'], () => new Promise(() => {}), 4000);
      await vi.advanceTimersByTimeAsync(4000);
      expect((await pending).size).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('leaves out a project whose sheet read fails', async () => {
    const read = vi.fn(async () => { throw new Error('down'); });
    const map = await loadSheetRows(snapshot, ['p1', 'p3'], read);
    expect(map.size).toBe(0);
  });
});
