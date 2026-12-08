// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GoogleSheets, SheetGrid } from '../googleSheets';
import { isoToSerial } from '../sheetGrid';
import { createWebSheetSync } from '../webSheetSync';
import { STORAGE_KEYS } from '../../src/config/appConfig';

const HEADER = ['ประเภท', 'Module', 'Feature', 'Task', 'Owner', 'Status', 'Start', 'End', 'เพิ่มเติม'];
const COL = { owner: 4, status: 5, start: 6, end: 7 };

function grid(): SheetGrid {
  return {
    spreadsheetId: 'sheet-1', sheetId: 7, title: 'Plan', merges: [],
    values: [
      HEADER,
      ['Alpha', 'Admin', '', 'หน้าสรุปการจัดการสิทธิ', 'แอน', 'Todo', 46200, 46210],
      ['', '', '', 'Login page', 'บ๊อบ', 'Doing', 46211, 46215],
      ['Beta', 'Setup', '', 'Install', 'แอน', 'Todo'],
      ['Gamma', 'Setup', '', 'Install', 'ซี', 'Todo'],
      ['Gamma', 'Report', '', 'Export', 'แอน, พี่ต้น', 'Todo'],
    ],
  };
}

const workspace = {
  [STORAGE_KEYS.projects]: [
    { id: 'p1', name: 'Alpha', sourceSheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-1/edit' },
    { id: 'p2', name: 'Gamma', sourceSheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-1/edit' },
    { id: 'p3', name: 'Other', sourceSheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-1/edit' },
  ],
  [STORAGE_KEYS.users]: [
    { id: 'u1', name: 'Ann Smith', excelAlias: 'แอน' },
    { id: 'u2', name: 'Dee Jones', excelAlias: 'ดี' },
    { id: 'u3', name: 'No Alias' },
    { id: 'u4', name: 'Bob Brown', excelAlias: 'บ๊อบ' },
  ],
};

function setup() {
  const batchUpdate = vi.fn(async () => undefined);
  const sheets = { readTaskSheet: vi.fn(async () => grid()), batchUpdate } as unknown as GoogleSheets;
  const sync = createWebSheetSync({ googleSheets: sheets, loadWorkspace: async () => workspace });
  const written = () => (batchUpdate.mock.calls as unknown as [string, any[]][]).flatMap(([, requests]) => requests);
  const cell = (row: number, col: number) => written().find((r) =>
    r.updateCells?.range.startRowIndex === row && r.updateCells.range.startColumnIndex === col)?.updateCells.rows[0].values[0];
  return { sync, batchUpdate, cell };
}

afterEach(() => vi.restoreAllMocks());

describe('web → Google Sheet sync', () => {
  it('writes a status changed on the web to the task row', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, cell } = setup();
    await sync('updateTask', { id: 't1', projectId: 'p1', title: 'หน้าสรุปการจัดการสิทธิ', status: 'completed', assigneeId: 'u1', startDate: '2026-07-31', dueDate: '2026-08-10' });
    expect(cell(1, COL.status)).toEqual({ userEnteredValue: { stringValue: 'Done' } });
    // The owner is already this user's nickname: not rewritten.
    expect(cell(1, COL.owner)).toBeUndefined();
  });

  it('writes the new owner as their sheet nickname, and dates that differ', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, cell } = setup();
    await sync('updateTask', { task: { projectId: 'p1', title: 'Login page', status: 'in_progress', assigneeId: 'u2', startDate: '2026-08-01', dueDate: '2026-08-20' } });
    expect(cell(2, COL.owner)).toEqual({ userEnteredValue: { stringValue: 'ดี' } });
    expect(cell(2, COL.start)?.userEnteredValue).toEqual({ numberValue: isoToSerial('2026-08-01') });
    expect(cell(2, COL.end)?.userEnteredValue).toEqual({ numberValue: isoToSerial('2026-08-20') });
    expect(cell(2, COL.status)).toBeUndefined();
  });

  it('leaves the owner alone when the assignee has no sheet nickname', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, batchUpdate } = setup();
    await sync('updateTask', { projectId: 'p1', title: 'Login page', status: 'in_progress', assigneeId: 'u3' });
    expect(batchUpdate).not.toHaveBeenCalled();
  });

  it('writes collaborators too and keeps names of people without a TaskFlow account', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, cell } = setup();
    await sync('updateTask', { projectId: 'p2', title: 'Export', status: 'todo', assigneeId: 'u2', collaboratorIds: ['u4', 'u3'] });
    expect(cell(5, COL.owner)).toEqual({ userEnteredValue: { stringValue: 'ดี, บ๊อบ, พี่ต้น' } });
  });

  it('does not rewrite a multi-person owner cell that already lists everyone', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, batchUpdate } = setup();
    await sync('updateTask', { projectId: 'p2', title: 'Export', status: 'todo', assigneeId: 'u1' });
    expect(batchUpdate).not.toHaveBeenCalled();
  });

  it('does not call the Sheets API when nothing differs', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, batchUpdate } = setup();
    await sync('updateTask', { projectId: 'p1', title: 'Login page', status: 'in_progress', assigneeId: 'u4', startDate: '', dueDate: undefined });
    expect(batchUpdate).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining('no cell changes'));
  });

  it('uses the project name to choose between rows with the same title', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, cell } = setup();
    await sync('updateTask', { projectId: 'p2', title: 'Install', status: 'completed' });
    expect(cell(4, COL.status)).toEqual({ userEnteredValue: { stringValue: 'Done' } });
    expect(cell(3, COL.status)).toBeUndefined();
  });

  it('writes nothing when the row cannot be told apart', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { sync, batchUpdate } = setup();
    await sync('updateTask', { projectId: 'p3', title: 'Install', status: 'completed' });
    expect(batchUpdate).not.toHaveBeenCalled();
  });
});
