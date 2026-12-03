// @vitest-environment node
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { GridRange, SheetGrid } from '../googleSheets';
import {
  buildSheetRequests,
  isoToSerial,
  parseTaskGrid,
  rowSnapshot,
  serialToIso,
  type SheetAdd,
  type SheetDelete,
  type SheetUpdate,
} from '../sheetGrid';
import { parseProjectExcel } from '../../src/services/excelProjectImport';
import { applySheetRequests } from './helpers/applySheetRequests';

const SHEET_ID = 7;
const HEADER = ['ประเภท', 'Module', 'Feature', 'Task', 'Owner', 'Status', 'Start', 'End', 'เพิ่มเติม', '', 'แผนงานละเอียด'];
const COL = { project: 0, module: 1, feature: 2, title: 3, owner: 4, status: 5, start: 6, end: 7, note: 8 };

const range = (r0: number, r1: number, c0: number, c1: number): GridRange => ({
  sheetId: SHEET_ID, startRowIndex: r0, endRowIndex: r1, startColumnIndex: c0, endColumnIndex: c1,
});

// Rows are ragged like the Sheets API returns them (trailing empty cells missing).
function fixture(): SheetGrid {
  return {
    spreadsheetId: 'sheet-1',
    sheetId: SHEET_ID,
    title: 'Plan',
    values: [
      HEADER,
      ['Alpha', 'Login', 'Auth', 'Login page', 'Ann', 'Done', 46200, 46210, 'n1', true, 'detail'],
      ['', '', '', 'Logout', 'Bob', 'Doing', 46211, 46215, '', false],
      ['', '', '', 'Reset pw', 'Ann', 'Todo', 244550, 46300],
      ['', 'Report', 'Export', '', 'Cid', 'Review', 46240, 46250],
      ['', '', '', '', '', '', '', '', '', false],
      ['', '', 'Charts', 'Bar chart', 'Dee', 'เสร็จ', 46251, 46260],
      ['Beta', 'Setup', '', 'Install', 'Ann'],
      ['', '', '', 'Configure', 'Bob', 'review', 46300, 46310],
    ],
    merges: [
      range(1, 7, 0, 1), // ประเภท Alpha
      range(1, 4, 1, 2), // Module Login
      range(1, 4, 2, 3), // Feature Auth
      range(7, 9, 1, 2), // Module Setup
    ],
  };
}

const summary = (grid: SheetGrid) =>
  parseTaskGrid(grid).rows.map((r) => `${r.project}/${r.module}/${r.title}`);

/** An update as proposed against fixture(): the snapshot is the fixture row at ref (blank when there is none), with `old` on top. */
function update(ref: string, project: string, module: string, title: string, old: SheetUpdate['old'], changes: SheetUpdate['changes']): SheetUpdate {
  const row = parseTaskGrid(fixture()).rows.find((r) => r.ref === ref && r.title === title);
  const base = row ? rowSnapshot(row) : { feature: '', title, owner: '', status: 'todo', start: '', end: '', note: '' };
  return { kind: 'update', ref, project, module, title, snapshot: { ...base, ...old }, old, changes };
}

function add(project: string, module: string, title: string, extra: Partial<SheetAdd> = {}): SheetAdd {
  return {
    kind: 'add', project, module, feature: '', title, owner: 'Ann', status: 'todo',
    start: '2026-12-01', end: '2026-12-05', note: '', ...extra,
  };
}

const kinds = (requests: object[]) => requests.map((r) => Object.keys(r)[0]);
const cellsWritten = (requests: object[]) =>
  (requests as { updateCells?: { range: GridRange } }[])
    .filter((r) => r.updateCells)
    .map((r) => [r.updateCells!.range.startRowIndex, r.updateCells!.range.startColumnIndex]);

describe('parseTaskGrid', () => {
  it('parseTaskGrid carries project and module down', () => {
    const parsed = parseTaskGrid(fixture());
    expect(parsed.columns).toEqual(COL);
    expect(parsed.rows.map((r) => [r.ref, r.project, r.module, r.title])).toEqual([
      ['R2', 'Alpha', 'Login', 'Login page'],
      ['R3', 'Alpha', 'Login', 'Logout'],
      ['R4', 'Alpha', 'Login', 'Reset pw'],
      ['R5', 'Alpha', 'Report', 'Export'],
      ['R7', 'Alpha', 'Report', 'Bar chart'],
      ['R8', 'Beta', 'Setup', 'Install'],
      ['R9', 'Beta', 'Setup', 'Configure'],
    ]);
    expect(parsed.rows[0]).toEqual({
      row: 1, ref: 'R2', project: 'Alpha', module: 'Login', feature: 'Auth', featureMerged: true, title: 'Login page',
      owner: 'Ann', status: 'completed', start: '2026-06-27', end: '2026-07-07', note: 'n1',
    });
    expect(parsed.rows[5]).toMatchObject({ status: 'todo', start: null, end: null, note: '' });
  });

  it('parseTaskGrid skips rows without title', () => {
    const rows = parseTaskGrid(fixture()).rows;
    expect(rows.find((r) => r.row === 5)).toBeUndefined();
    // Task blank but Feature present (not from a merge) → Feature is the title.
    expect(rows.find((r) => r.row === 4)).toMatchObject({ title: 'Export', feature: 'Export', featureMerged: false });
  });

  it('parseTaskGrid does not use a Feature inherited from a merge as the title', () => {
    const grid = fixture();
    grid.values[2][COL.title] = '';
    const rows = parseTaskGrid(grid).rows;
    expect(rows.find((r) => r.row === 2)).toBeUndefined();
  });

  it('parseTaskGrid marks featureMerged', () => {
    const rows = parseTaskGrid(fixture()).rows;
    expect(rows.filter((r) => r.featureMerged).map((r) => [r.ref, r.feature])).toEqual([
      ['R2', 'Auth'], ['R3', 'Auth'], ['R4', 'Auth'],
    ]);
  });

  it('parseTaskGrid matches parseProjectExcel', async () => {
    const grid = fixture();
    const sheet = XLSX.utils.aoa_to_sheet(grid.values);
    sheet['!merges'] = grid.merges.map((m) => ({
      s: { r: m.startRowIndex, c: m.startColumnIndex },
      e: { r: m.endRowIndex - 1, c: m.endColumnIndex - 1 },
    }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, 'Plan');
    const buffer = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const excel = (await parseProjectExcel(buffer)).projects.flatMap((p) =>
      p.tasks.map((t) => ({ project: p.name, module: t.module, title: t.title, owner: t.ownerName, status: t.status, start: t.startDate, end: t.dueDate })),
    );
    const rows = parseTaskGrid(grid).rows;
    expect(rows.map((r) => ({ project: r.project, module: r.module, title: r.title, owner: r.owner, status: r.status })))
      .toEqual(excel.map(({ project, module, title, owner, status }) => ({ project, module, title, owner, status })));
    rows.forEach((r, i) => {
      if (r.start !== null) expect(r.start).toBe(excel[i].start);
      if (r.end !== null) expect(r.end).toBe(excel[i].end);
    });
    expect(rows.filter((r) => r.start !== null)).toHaveLength(6);
  });
});

describe('serial dates', () => {
  it('converts serials to ISO and back, fixing Buddhist-era years', () => {
    expect(serialToIso(46227)).toBe('2026-07-24');
    const be = serialToIso(244550)!;
    expect(Number(be.slice(0, 4))).toBeLessThan(2400);
    expect(be).toBe('2026-07-20');
    expect(isoToSerial('2026-07-24')).toBe(46227);
    expect(serialToIso('')).toBeNull();
    expect(serialToIso(undefined)).toBeNull();
    expect(serialToIso('soon')).toBeNull();
  });

  it('reads a two-digit Buddhist year that Sheets took as 19xx (typed "25-พ.ย.-69") as that BE year', () => {
    expect(serialToIso(25532)).toBe('2026-11-25'); // the sheet holds 1969-11-25
    expect(serialToIso(25490)).toBe('2026-10-14');
    expect(serialToIso('1969-11-25')).toBe('2026-11-25');
    expect(serialToIso(10959)).toBe('1987-01-01'); // 1930-01-01: the lowest year Sheets gives a two-digit "30"
    expect(serialToIso(10958)).toBe('1929-12-31'); // below that range: left alone
    expect(serialToIso(46351)).toBe('2026-11-25'); // a real 2026 date is unchanged
  });
});

describe('buildSheetRequests updates', () => {
  it('buildSheetRequests writes only changed cells of an update', () => {
    const change = update('R3', 'Alpha', 'Login', 'Logout', { status: 'in_progress', end: '2026-07-12' }, { status: 'completed', end: '2026-07-24' });
    const { requests, applied, skipped } = buildSheetRequests(fixture(), [change]);
    expect(applied).toEqual([change]);
    expect(skipped).toEqual([]);
    expect(requests).toEqual([
      { updateCells: { range: range(2, 3, COL.status, COL.status + 1), rows: [{ values: [{ userEnteredValue: { stringValue: 'Done' } }] }], fields: 'userEnteredValue' } },
      { updateCells: { range: range(2, 3, COL.end, COL.end + 1), rows: [{ values: [{ userEnteredValue: { numberValue: 46227 }, userEnteredFormat: { numberFormat: { type: 'DATE', pattern: 'd-mmm' } } }] }], fields: 'userEnteredValue,userEnteredFormat.numberFormat' } },
    ]);
    const after = parseTaskGrid(applySheetRequests(fixture(), requests)).rows.find((r) => r.ref === 'R3');
    expect(after).toMatchObject({ title: 'Logout', status: 'completed', end: '2026-07-24', start: '2026-07-08' });
  });

  it('buildSheetRequests follows an update whose row shifted to the one row that still matches', () => {
    const shifted = applySheetRequests(fixture(), [
      { insertDimension: { range: { sheetId: SHEET_ID, dimension: 'ROWS', startIndex: 2, endIndex: 3 }, inheritFromBefore: true } },
      { updateCells: { range: range(2, 3, COL.title, COL.title + 1), rows: [{ values: [{ userEnteredValue: { stringValue: 'Inserted' } }] }], fields: 'userEnteredValue' } },
    ]);
    const change = update('R3', 'Alpha', 'Login', 'Logout', { status: 'in_progress' }, { status: 'completed' });
    const { requests, applied, skipped } = buildSheetRequests(shifted, [change]);
    expect(applied).toEqual([change]);
    expect(skipped).toEqual([]);
    expect(cellsWritten(requests)).toEqual([[3, COL.status]]);
    const rows = parseTaskGrid(applySheetRequests(shifted, requests)).rows;
    expect(rows.find((r) => r.title === 'Logout')).toMatchObject({ ref: 'R4', status: 'completed' });
    expect(rows.find((r) => r.title === 'Inserted')?.status).toBe('todo');
  });

  describe('repeated titles', () => {
    // Alpha/Ops repeats "Daily check" / "Weekly" pairs; only the dates tell them apart.
    const ops = (pairs: number[]): SheetGrid => ({
      spreadsheetId: 'sheet-1', sheetId: SHEET_ID, title: 'Plan', merges: [],
      values: [HEADER, ...pairs.flatMap((start, i) => [
        [i === 0 ? 'Alpha' : '', i === 0 ? 'Ops' : '', '', 'Daily check', 'Ann', 'Todo', start, start],
        ['', '', '', 'Weekly', 'Bob', 'Todo', start + 1, start + 1],
      ])],
    });
    const proposed = (grid: SheetGrid, ref: string): SheetUpdate => {
      const row = parseTaskGrid(grid).rows.find((r) => r.ref === ref)!;
      return {
        kind: 'update', ref, project: row.project, module: row.module, title: row.title, snapshot: rowSnapshot(row),
        old: { status: 'todo' }, changes: { status: 'completed' },
      };
    };

    it('writes to the moved row, not the look-alike now at the ref, after a shift by the repeat period', () => {
      const change = proposed(ops([46200, 46202]), 'R4'); // the Daily check starting 46202
      const shifted = ops([46200, 46190, 46202]); // a pair inserted above: R4 is now another Daily check, same title and status
      const { requests, applied, skipped } = buildSheetRequests(shifted, [change]);
      expect(skipped).toEqual([]);
      expect(applied).toEqual([change]);
      expect(cellsWritten(requests)).toEqual([[5, COL.status]]);
      const rows = parseTaskGrid(applySheetRequests(shifted, requests)).rows;
      expect(rows.find((r) => r.ref === 'R4')).toMatchObject({ title: 'Daily check', status: 'todo' });
      expect(rows.find((r) => r.ref === 'R6')).toMatchObject({ title: 'Daily check', start: serialToIso(46202), status: 'completed' });
    });

    it('skips when more than one row matches the snapshot', () => {
      const change = proposed(ops([46200, 46202]), 'R4');
      const shifted = ops([46200, 46190, 46202, 46202]);
      const { requests, applied, skipped } = buildSheetRequests(shifted, [change]);
      expect(requests).toEqual([]);
      expect(applied).toEqual([]);
      expect(skipped).toEqual([{ change, reason: 'row_changed' }]);
    });

    it('compares every field of the snapshot, not only the changed ones', () => {
      const change = proposed(ops([46200, 46202]), 'R4');
      const grid = ops([46200, 46202]);
      grid.values[3][COL.note] = 'edited by hand';
      expect(buildSheetRequests(grid, [change]).skipped).toEqual([{ change, reason: 'row_changed' }]);
    });
  });

  it('buildSheetRequests skips an update whose ref points past the tasks', () => {
    const change = update('R6', 'Alpha', 'Report', 'Export', {}, { owner: 'Bob' });
    expect(buildSheetRequests(fixture(), [change]).skipped).toEqual([{ change, reason: 'row_changed' }]);
  });

  it('buildSheetRequests skips an update whose old value changed', () => {
    const grid = fixture();
    grid.values[2][COL.status] = 'Review';
    const change = update('R3', 'Alpha', 'Login', 'Logout', { status: 'in_progress' }, { status: 'completed' });
    const other = update('R8', 'Beta', 'Setup', 'Install', { owner: 'Ann', start: '' }, { owner: 'Bob', start: '2026-07-24' });
    const { requests, applied, skipped } = buildSheetRequests(grid, [change, other]);
    expect(skipped).toEqual([{ change, reason: 'row_changed' }]);
    expect(applied).toEqual([other]);
    expect(cellsWritten(requests)).toEqual([[7, COL.owner], [7, COL.start]]);
  });

  it('buildSheetRequests skips a feature change on a merged cell', () => {
    const merged = update('R3', 'Alpha', 'Login', 'Logout', { feature: 'Auth' }, { feature: 'Sessions' });
    const plain = update('R7', 'Alpha', 'Report', 'Bar chart', { feature: 'Charts' }, { feature: 'Graphs' });
    const { requests, skipped, applied } = buildSheetRequests(fixture(), [merged, plain]);
    expect(skipped).toEqual([{ change: merged, reason: 'feature_merged' }]);
    expect(applied).toEqual([plain]);
    expect(cellsWritten(requests)).toEqual([[6, COL.feature]]);
  });

  it('never writes ประเภท, Module or the columns after เพิ่มเติม on an update', () => {
    const change = update('R2', 'Alpha', 'Login', 'Login page', {}, { title: 'Sign in', owner: 'Bob', note: '', start: '2026-07-01' });
    const { requests } = buildSheetRequests(fixture(), [change]);
    expect(cellsWritten(requests)).toEqual([[1, COL.title], [1, COL.owner], [1, COL.start], [1, COL.note]]);
    const after = applySheetRequests(fixture(), requests);
    expect(after.values[1]).toEqual(['Alpha', 'Login', 'Auth', 'Sign in', 'Bob', 'Done', 46204, 46210, '', true, 'detail']);
  });
});

describe('buildSheetRequests adds', () => {
  it('gives the dates of an added row a date format, so a new row does not show 46360', () => {
    const { requests } = buildSheetRequests(fixture(), [add('Alpha', 'Login', 'Two factor')]);
    const dateWrites = requests.filter((r: any) => r.updateCells?.rows?.[0]?.values?.[0]?.userEnteredValue?.numberValue !== undefined) as any[];
    expect(dateWrites).toHaveLength(2);
    for (const w of dateWrites) {
      expect(w.updateCells.rows[0].values[0].userEnteredFormat).toEqual({ numberFormat: { type: 'DATE', pattern: 'd-mmm' } });
      expect(w.updateCells.fields).toBe('userEnteredValue,userEnteredFormat.numberFormat');
    }
  });

  it('buildSheetRequests inserts an add after the module\'s last row', () => {
    const change = add('Alpha', 'Login', 'Two factor', { feature: '2FA', owner: 'Bob', status: 'in_progress', note: 'soon' });
    const { requests, applied, skipped } = buildSheetRequests(fixture(), [change]);
    expect(applied).toEqual([change]);
    expect(skipped).toEqual([]);
    expect(kinds(requests).slice(0, 3)).toEqual(['insertDimension', 'unmergeCells', 'mergeCells']);
    expect(requests[0]).toEqual({
      insertDimension: { range: { sheetId: SHEET_ID, dimension: 'ROWS', startIndex: 4, endIndex: 5 }, inheritFromBefore: true },
    });
    // Module Login ended at the insert index → extended. ประเภท Alpha already spans it (Google grows it).
    expect(requests[1]).toEqual({ unmergeCells: { range: range(1, 4, 1, 2) } });
    expect(requests[2]).toEqual({ mergeCells: { range: range(1, 5, 1, 2), mergeType: 'MERGE_ALL' } });
    const written = cellsWritten(requests);
    expect(written.every(([r]) => r === 4)).toBe(true);
    expect(written.map(([, c]) => c)).toEqual([COL.feature, COL.title, COL.owner, COL.status, COL.start, COL.end, COL.note]);

    const after = applySheetRequests(fixture(), requests);
    expect(after.values[4][COL.project] ?? '').toBe('');
    expect(after.values[4][COL.module] ?? '').toBe('');
    expect(after.values[4].slice(COL.feature)).toEqual(['2FA', 'Two factor', 'Bob', 'Doing', isoToSerial('2026-12-01'), isoToSerial('2026-12-05'), 'soon']);
    expect(parseTaskGrid(after).rows.find((r) => r.row === 4)).toMatchObject({
      ref: 'R5', project: 'Alpha', module: 'Login', feature: '2FA', featureMerged: false, title: 'Two factor', owner: 'Bob',
      status: 'in_progress', start: '2026-12-01', end: '2026-12-05', note: 'soon',
    });
    expect(summary(after)).toEqual([
      'Alpha/Login/Login page', 'Alpha/Login/Logout', 'Alpha/Login/Reset pw', 'Alpha/Login/Two factor',
      'Alpha/Report/Export', 'Alpha/Report/Bar chart', 'Beta/Setup/Install', 'Beta/Setup/Configure',
    ]);
  });

  it('extends the ประเภท merge when adding to the project\'s last module', () => {
    const change = add('Alpha', 'Report', 'Pie chart');
    const { requests } = buildSheetRequests(fixture(), [change]);
    expect(requests.slice(0, 3)).toEqual([
      { insertDimension: { range: { sheetId: SHEET_ID, dimension: 'ROWS', startIndex: 7, endIndex: 8 }, inheritFromBefore: true } },
      { unmergeCells: { range: range(1, 7, 0, 1) } },
      { mergeCells: { range: range(1, 8, 0, 1), mergeType: 'MERGE_ALL' } },
    ]);
    const after = applySheetRequests(fixture(), requests);
    expect(summary(after).slice(5)).toEqual(['Alpha/Report/Pie chart', 'Beta/Setup/Install', 'Beta/Setup/Configure']);
  });

  it('buildSheetRequests adds a new module at the project\'s end with Module filled', () => {
    const change = add('Alpha', 'Billing', 'Invoices');
    const { requests } = buildSheetRequests(fixture(), [change]);
    expect(requests[0]).toEqual({
      insertDimension: { range: { sheetId: SHEET_ID, dimension: 'ROWS', startIndex: 7, endIndex: 8 }, inheritFromBefore: true },
    });
    expect(cellsWritten(requests)).toContainEqual([7, COL.module]);
    expect(cellsWritten(requests)).not.toContainEqual([7, COL.project]);
    const after = applySheetRequests(fixture(), requests);
    expect(after.values[7][COL.module]).toBe('Billing');
    expect(summary(after).slice(3)).toEqual([
      'Alpha/Report/Export', 'Alpha/Report/Bar chart', 'Alpha/Billing/Invoices', 'Beta/Setup/Install', 'Beta/Setup/Configure',
    ]);
  });

  it('buildSheetRequests orders inserts bottom-up', () => {
    const changes = [
      add('Alpha', 'Login', 'L1'),
      add('Beta', 'Setup', 'S1'),
      add('Alpha', 'Report', 'R1'),
    ];
    const { requests, applied } = buildSheetRequests(fixture(), changes);
    expect(applied).toEqual(changes);
    const inserts = (requests as { insertDimension?: { range: { startIndex: number } } }[])
      .filter((r) => r.insertDimension).map((r) => r.insertDimension!.range.startIndex);
    expect(inserts).toEqual([9, 7, 4]);
    expect(summary(applySheetRequests(fixture(), requests))).toEqual([
      'Alpha/Login/Login page', 'Alpha/Login/Logout', 'Alpha/Login/Reset pw', 'Alpha/Login/L1',
      'Alpha/Report/Export', 'Alpha/Report/Bar chart', 'Alpha/Report/R1',
      'Beta/Setup/Install', 'Beta/Setup/Configure', 'Beta/Setup/S1',
    ]);
  });

  it('keeps input order for adds at the same position, existing module before new modules', () => {
    const changes = [
      add('Alpha', 'Billing', 'B1'),
      add('Alpha', 'Report', 'R1'),
      add('Alpha', 'Billing', 'B2'),
      add('Alpha', 'Report', 'R2'),
      add('Alpha', 'Audit', 'A1'),
    ];
    const { requests } = buildSheetRequests(fixture(), changes);
    const after = applySheetRequests(fixture(), requests);
    expect(summary(after).slice(3)).toEqual([
      'Alpha/Report/Export', 'Alpha/Report/Bar chart', 'Alpha/Report/R1', 'Alpha/Report/R2',
      'Alpha/Billing/B1', 'Alpha/Billing/B2', 'Alpha/Audit/A1', 'Beta/Setup/Install', 'Beta/Setup/Configure',
    ]);
  });

  it('applies updates at their original rows when adds are inserted above them', () => {
    const changes = [
      add('Alpha', 'Login', 'L1'),
      update('R9', 'Beta', 'Setup', 'Configure', { owner: 'Bob' }, { owner: 'Cid' }),
    ];
    const { requests } = buildSheetRequests(fixture(), changes);
    expect(kinds(requests)[0]).toBe('updateCells');
    const rows = parseTaskGrid(applySheetRequests(fixture(), requests)).rows;
    expect(rows.find((r) => r.title === 'Configure')).toMatchObject({ owner: 'Cid' });
    expect(rows.find((r) => r.title === 'L1')).toMatchObject({ owner: 'Ann' });
  });

  it('buildSheetRequests skips an add for a project not in the sheet', () => {
    const change = add('Gamma', 'Login', 'X');
    const { requests, applied, skipped } = buildSheetRequests(fixture(), [change]);
    expect(requests).toEqual([]);
    expect(applied).toEqual([]);
    expect(skipped).toEqual([{ change, reason: 'project_missing' }]);
  });
});

/** A delete as proposed against fixture(): the snapshot is the fixture row at ref. */
function del(ref: string): SheetDelete {
  const row = parseTaskGrid(fixture()).rows.find((r) => r.ref === ref)!;
  return { kind: 'delete', ref, project: row.project, module: row.module, title: row.title, snapshot: rowSnapshot(row) };
}
const apply = (grid: SheetGrid, changes: Parameters<typeof buildSheetRequests>[1]) => {
  const built = buildSheetRequests(grid, changes);
  return { ...built, after: applySheetRequests(grid, built.requests) };
};

describe('buildSheetRequests deletes', () => {
  it('removes a middle row and leaves the rest of the module as it was', () => {
    const { after, applied } = apply(fixture(), [del('R3')]);
    expect(applied).toHaveLength(1);
    expect(summary(after)).toEqual(['Alpha/Login/Login page', 'Alpha/Login/Reset pw', 'Alpha/Report/Export', 'Alpha/Report/Bar chart', 'Beta/Setup/Install', 'Beta/Setup/Configure']);
  });

  it('keeps ประเภท, Module and a merged Feature when the top row of their merges is deleted', () => {
    const { after } = apply(fixture(), [del('R2')]);
    const rows = parseTaskGrid(after).rows;
    expect(summary(after).slice(0, 2)).toEqual(['Alpha/Login/Logout', 'Alpha/Login/Reset pw']);
    expect(rows.slice(0, 2).map((r) => r.feature)).toEqual(['Auth', 'Auth']);
    expect(after.merges).toContainEqual(range(1, 3, 1, 2)); // Module Login, merged again over the two rows left
    expect(after.merges).toContainEqual(range(1, 6, 0, 1)); // ประเภท Alpha
    expect(summary(after).slice(2)).toEqual(['Alpha/Report/Export', 'Alpha/Report/Bar chart', 'Beta/Setup/Install', 'Beta/Setup/Configure']);
  });

  it('keeps the next project when the first row of a project is deleted', () => {
    const { after } = apply(fixture(), [del('R8')]);
    expect(summary(after).slice(-1)).toEqual(['Beta/Setup/Configure']);
  });

  it('skips a delete whose row was changed since the proposal', () => {
    const grid = fixture();
    grid.values[2][4] = 'Zed';
    const { requests, skipped } = buildSheetRequests(grid, [del('R3')]);
    expect(requests).toEqual([]);
    expect(skipped.map((s) => s.reason)).toEqual(['row_changed']);
  });

  it('moves a task to a new module as a delete plus an add', () => {
    const { after } = apply(fixture(), [del('R4'), add('Alpha', 'Payments', 'Reset pw', { owner: 'Ann' })]);
    expect(summary(after)).toEqual(['Alpha/Login/Login page', 'Alpha/Login/Logout', 'Alpha/Report/Export', 'Alpha/Report/Bar chart', 'Alpha/Payments/Reset pw', 'Beta/Setup/Install', 'Beta/Setup/Configure']);
  });

  it('writes updates and adds at their rows as they are after the deletes', () => {
    const { after } = apply(fixture(), [
      del('R2'),
      update('R9', 'Beta', 'Setup', 'Configure', { status: 'review' }, { status: 'completed' }),
      add('Alpha', 'Login', 'Two factor'),
    ]);
    const rows = parseTaskGrid(after).rows;
    expect(summary(after)).toEqual(['Alpha/Login/Logout', 'Alpha/Login/Reset pw', 'Alpha/Login/Two factor', 'Alpha/Report/Export', 'Alpha/Report/Bar chart', 'Beta/Setup/Install', 'Beta/Setup/Configure']);
    expect(rows.find((r) => r.title === 'Configure')?.status).toBe('completed');
  });

  it('deletes two rows of one run and still carries the module down', () => {
    const { after } = apply(fixture(), [del('R2'), del('R3')]);
    expect(summary(after).slice(0, 1)).toEqual(['Alpha/Login/Reset pw']);
  });
});

describe('buildSheetRequests duplicate adds', () => {
  it('skips an add whose project, module and title already exist (trimmed, any case)', () => {
    const dup = add('Alpha', 'Login', ' LOGOUT ');
    const other = add('Alpha', 'Report', 'Logout'); // same title in another module is a different task
    const { requests, applied, skipped } = buildSheetRequests(fixture(), [dup, other]);
    expect(skipped).toEqual([{ change: dup, reason: 'already_exists' }]);
    expect(applied).toEqual([other]);
    expect(summary(applySheetRequests(fixture(), requests)).filter((t) => t.endsWith('/Logout'))).toEqual(['Alpha/Login/Logout', 'Alpha/Report/Logout']);
  });

  it('treats the same title under another Feature as a different task', () => {
    const other = add('Alpha', 'Login', 'Logout', { feature: 'Billing' });
    const same = add('Alpha', 'Login', 'logout', { feature: ' auth ' });
    const { applied, skipped } = buildSheetRequests(fixture(), [other, same]);
    expect(applied).toEqual([other]);
    expect(skipped).toEqual([{ change: same, reason: 'already_exists' }]);
  });

  it('a row with a blank Feature matches an add of the same title whatever its Feature', () => {
    const grid = fixture(); // Beta/Setup/Configure has no Feature
    const dup = add('Beta', 'Setup', 'configure', { feature: 'Auth' });
    expect(buildSheetRequests(grid, [dup]).skipped).toEqual([{ change: dup, reason: 'already_exists' }]);
    const plain = add('Alpha', 'Billing', 'Invoices');
    const featured = add('Alpha', 'Billing', 'invoices', { feature: 'Cash' });
    expect(buildSheetRequests(grid, [plain, featured]).applied).toEqual([plain]); // same in either order
    expect(buildSheetRequests(grid, [featured, plain]).applied).toEqual([featured]);
  });

  it('still finds a row whose title came from its Feature', () => {
    const dup = add('Alpha', 'Report', 'Export', { feature: 'Export' });
    expect(buildSheetRequests(fixture(), [dup]).skipped).toEqual([{ change: dup, reason: 'already_exists' }]);
  });

  it('a retried confirm of a feature add does not insert it twice', () => {
    const change = add('Alpha', 'Login', 'Logout', { feature: 'Billing' });
    const first = buildSheetRequests(fixture(), [change]);
    expect(first.applied).toEqual([change]);
    const once = applySheetRequests(fixture(), first.requests);
    expect(buildSheetRequests(once, [change]).skipped).toEqual([{ change, reason: 'already_exists' }]);
  });

  it('a retried confirm does not insert the same add twice', () => {
    const change = add('Alpha', 'Login', 'Two factor');
    const once = applySheetRequests(fixture(), buildSheetRequests(fixture(), [change]).requests);
    const again = buildSheetRequests(once, [change]);
    expect(again.requests).toEqual([]);
    expect(again.skipped).toEqual([{ change, reason: 'already_exists' }]);
  });

  it('inserts only the first of two identical adds in one batch', () => {
    const first = add('Alpha', 'Billing', 'Invoices');
    const second = add('Alpha', 'Billing', 'invoices');
    const { requests, applied, skipped } = buildSheetRequests(fixture(), [first, second]);
    expect(applied).toEqual([first]);
    expect(skipped).toEqual([{ change: second, reason: 'already_exists' }]);
    expect(summary(applySheetRequests(fixture(), requests)).filter((t) => t.toLowerCase().includes('invoices'))).toEqual(['Alpha/Billing/Invoices']);
  });
});

describe('buildSheetRequests missing columns', () => {
  // The same sheet without the เพิ่มเติม (note) column header.
  const noNote = (): SheetGrid => {
    const grid = fixture();
    grid.values[0] = HEADER.map((h) => (h === 'เพิ่มเติม' ? '' : h));
    return grid;
  };

  it('does not report an update applied when a changed field has no column', () => {
    const change = update('R3', 'Alpha', 'Login', 'Logout', { owner: 'Bob' }, { owner: 'Ann', note: 'x' });
    const { requests, applied, skipped } = buildSheetRequests(noNote(), [change]);
    expect(requests).toEqual([]);
    expect(applied).toEqual([]);
    expect(skipped).toEqual([{ change, reason: 'column_missing' }]);
  });

  it('skips an add with a value for a missing column, and writes one without', () => {
    const withNote = add('Alpha', 'Login', 'Two factor', { note: 'soon' });
    const plain = add('Alpha', 'Login', 'Captcha');
    const { requests, applied, skipped } = buildSheetRequests(noNote(), [withNote, plain]);
    expect(skipped).toEqual([{ change: withNote, reason: 'column_missing' }]);
    expect(applied).toEqual([plain]);
    expect(summary(applySheetRequests(noNote(), requests))).toContain('Alpha/Login/Captcha');
  });
});

describe('applySheetRequests helper', () => {
  it('shifts merges at/after an insert and grows merges that contain it', () => {
    const grid = applySheetRequests(fixture(), [
      { insertDimension: { range: { sheetId: SHEET_ID, dimension: 'ROWS', startIndex: 2, endIndex: 4 }, inheritFromBefore: true } },
    ]);
    expect(grid.merges).toEqual([range(1, 9, 0, 1), range(1, 6, 1, 2), range(1, 6, 2, 3), range(9, 11, 1, 2)]);
    expect(grid.values[2]).toEqual([]);
    expect(grid.values[4][COL.title]).toBe('Logout');
  });
});
