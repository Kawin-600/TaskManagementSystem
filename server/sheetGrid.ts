import type { GridRange, SheetGrid } from './googleSheets';
import type { TaskStatus } from '../src/types/models';
import { normalizeStatus } from '../src/services/excelProjectImport';

export type TaskField = 'title' | 'owner' | 'status' | 'start' | 'end' | 'note' | 'feature';
export type SheetTaskRow = {
  row: number; // 0-based grid index
  ref: string; // 'R' + (row + 1), the row number people see in the sheet
  project: string;
  module: string;
  feature: string;
  featureMerged: boolean;
  title: string;
  owner: string;
  status: TaskStatus;
  start: string | null;
  end: string | null;
  note: string;
};
type ColumnKey = 'project' | 'module' | 'feature' | 'title' | 'owner' | 'status' | 'start' | 'end' | 'note';
/** Column index per field, or -1 when the header is missing. */
export type ParsedSheet = { columns: Record<ColumnKey, number>; rows: SheetTaskRow[] };

/** Every task field of a row as text ('' for a blank date), taken when the change was proposed. */
export type RowSnapshot = Record<TaskField, string>;
export type SheetUpdate = {
  kind: 'update'; ref: string; project: string; module: string; title: string;
  /** The whole row at proposal time; the confirm writes only to a row that still matches all of it. */
  snapshot: RowSnapshot;
  old: Partial<Record<TaskField, string>>; changes: Partial<Record<TaskField, string>>;
};
export type SheetAdd = {
  kind: 'add'; project: string; module: string; feature: string; title: string; owner: string;
  status: TaskStatus; start: string; end: string; note: string;
};
/** Removes a task row; like an update it only touches a row that still matches the whole snapshot. */
export type SheetDelete = {
  kind: 'delete'; ref: string; project: string; module: string; title: string; snapshot: RowSnapshot;
};
export type SheetChange = SheetUpdate | SheetAdd | SheetDelete;
export type SkipReason = 'row_changed' | 'feature_merged' | 'project_missing' | 'already_exists' | 'column_missing';

const TASK_FIELDS: TaskField[] = ['feature', 'title', 'owner', 'status', 'start', 'end', 'note'];
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function rowSnapshot(row: SheetTaskRow): RowSnapshot {
  return Object.fromEntries(TASK_FIELDS.map((field) => [field, currentValue(row, field)])) as RowSnapshot;
}

/** True when the rows hold a task with this project, module and title (trimmed, any case). */
type TaskKey = { project: string; module: string; title: string };
export function hasTask(rows: TaskKey[], task: TaskKey): boolean {
  return rows.some((r) => sameText(r.project, task.project) && sameText(r.module, task.module) && sameText(r.title, task.title));
}

const HEADERS: Record<ColumnKey, string> = {
  project: 'ประเภท', module: 'Module', feature: 'Feature', title: 'Task', owner: 'Owner',
  status: 'Status', start: 'Start', end: 'End', note: 'เพิ่มเติม',
};
const STATUS_WORDS: Record<TaskStatus, string> = { todo: 'Todo', in_progress: 'Doing', review: 'Review', completed: 'Done' };
const DAY_MS = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const text = (value: unknown) => (value == null ? '' : String(value).trim());

function isoFromParts(year: number, monthIndex: number, day: number): string {
  // Buddhist-era years (e.g. 2569) are stored as if Gregorian; same rule as parseProjectExcel.
  const fixed = new Date(Date.UTC(year > 2400 ? year - 543 : year, monthIndex, day));
  return fixed.toISOString().slice(0, 10);
}

/** A sheet date cell (serial number, or YYYY-MM-DD text) → YYYY-MM-DD, or null when blank/unreadable. */
export function serialToIso(value: unknown): string | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const date = new Date(EPOCH + Math.floor(value) * DAY_MS);
    return isoFromParts(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  }
  const match = ISO_DATE.exec(text(value));
  return match ? isoFromParts(Number(match[1]), Number(match[2]) - 1, Number(match[3])) : null;
}

export function isoToSerial(iso: string): number {
  const match = ISO_DATE.exec(iso);
  if (!match) throw new Error(`invalid date ${iso}`);
  return Math.round((Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - EPOCH) / DAY_MS);
}

const covers = (merge: GridRange, row: number, col: number) =>
  merge.startRowIndex <= row && row < merge.endRowIndex && merge.startColumnIndex <= col && col < merge.endColumnIndex;

/** Reads the task rows with the same rules as parseProjectExcel (carry-down, merged Feature, title fallback). */
export function parseTaskGrid(grid: SheetGrid): ParsedSheet {
  const header = (grid.values[0] ?? []).map(text);
  const columns = Object.fromEntries(
    (Object.keys(HEADERS) as ColumnKey[]).map((key) => [key, header.indexOf(HEADERS[key])]),
  ) as Record<ColumnKey, number>;
  const cell = (row: number, col: number) => (col < 0 ? '' : grid.values[row]?.[col]);

  // Feature is filled only from real merges (never from an unrelated row above).
  const featureMerges = grid.merges.filter((m) => m.startRowIndex > 0 && columns.feature >= 0 && covers(m, m.startRowIndex, columns.feature));
  const mergedFeature = (row: number) => featureMerges.find((m) => covers(m, row, columns.feature));

  const rows: SheetTaskRow[] = [];
  let project = '';
  let module = '';
  for (let row = 1; row < grid.values.length; row += 1) {
    const nextProject = text(cell(row, columns.project));
    const nextModule = text(cell(row, columns.module));
    if (nextProject) {
      project = nextProject;
      module = '';
    }
    if (nextModule) module = nextModule;

    const merge = mergedFeature(row);
    let feature = text(cell(row, columns.feature));
    let inherited = false;
    if (!feature && merge) {
      feature = text(cell(merge.startRowIndex, merge.startColumnIndex));
      inherited = true;
    }
    const title = text(cell(row, columns.title)) || (inherited ? '' : feature);
    if (!project || !module || !title) continue;

    rows.push({
      row,
      ref: `R${row + 1}`,
      project,
      module,
      feature,
      featureMerged: Boolean(merge),
      title,
      owner: text(cell(row, columns.owner)),
      status: normalizeStatus(cell(row, columns.status)),
      start: serialToIso(cell(row, columns.start)),
      end: serialToIso(cell(row, columns.end)),
      note: text(cell(row, columns.note)),
    });
  }
  return { columns, rows };
}

function currentValue(row: SheetTaskRow, field: TaskField): string {
  if (field === 'start' || field === 'end') return row[field] ?? '';
  return row[field];
}

function cellData(field: TaskField, value: string): object {
  if (value === '') return {}; // no userEnteredValue + fields 'userEnteredValue' clears the cell
  if (field === 'status') {
    const word = STATUS_WORDS[value as TaskStatus];
    if (!word) throw new Error(`invalid status ${value}`);
    return { userEnteredValue: { stringValue: word } };
  }
  if (field === 'start' || field === 'end') return { userEnteredValue: { numberValue: isoToSerial(value) } };
  return { userEnteredValue: { stringValue: value } };
}

/**
 * Builds batchUpdate requests for confirmed changes against the sheet as it is now.
 * Deletes go first (bottom-up), then updates at their rows as they are after the deletes; adds are
 * then inserted bottom-up so earlier inserts never move a later target. Anything that no longer matches is skipped.
 */
export function buildSheetRequests(grid: SheetGrid, changes: SheetChange[]): {
  requests: object[];
  applied: SheetChange[];
  skipped: { change: SheetChange; reason: SkipReason }[];
} {
  const { columns, rows } = parseTaskGrid(grid);
  const byRow = new Map(rows.map((r) => [r.row, r]));
  const { sheetId } = grid;
  const requests: object[] = [];
  const skippedBy = new Map<SheetChange, SkipReason>();

  const writeCell = (row: number, col: number, data: object) => {
    requests.push({
      updateCells: {
        range: { sheetId, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: col, endColumnIndex: col + 1 },
        rows: [{ values: [data] }],
        fields: 'userEnteredValue',
      },
    });
  };
  const writeFields = (row: number, values: Partial<Record<TaskField, string>>) => {
    const fields = (Object.keys(values) as TaskField[])
      .filter((field) => values[field] !== undefined && columns[field] >= 0)
      .sort((a, b) => columns[a] - columns[b]);
    for (const field of fields) writeCell(row, columns[field], cellData(field, values[field]!));
  };
  const missingColumn = (values: Partial<Record<TaskField, string>>) =>
    (Object.keys(values) as TaskField[]).some((field) => values[field] !== undefined && columns[field] < 0);
  /** The row an update was proposed for: still at its ref, or else the only row of its project/module that matches the whole snapshot. */
  const matches = (row: SheetTaskRow, change: SheetUpdate | SheetDelete) =>
    row.project === change.project && row.module === change.module && TASK_FIELDS.every((field) => currentValue(row, field) === change.snapshot[field]);
  const targetOf = (change: SheetUpdate | SheetDelete) => {
    const match = /^R(\d+)$/.exec(change.ref);
    const atRef = match ? byRow.get(Number(match[1]) - 1) : undefined;
    if (atRef && matches(atRef, change)) return atRef;
    const moved = rows.filter((r) => matches(r, change));
    return moved.length === 1 ? moved[0] : undefined;
  };

  // Deletes run first, bottom-up, so every later request uses row numbers as they are after the deletes.
  const deleted = new Set<number>();
  for (const change of changes) {
    if (change.kind !== 'delete') continue;
    const row = targetOf(change);
    if (!row || deleted.has(row.row)) skippedBy.set(change, 'row_changed');
    else deleted.add(row.row);
  }
  let merges = grid.merges.map((m) => ({ ...m }));
  const cellText = (row: number, col: number) => (col < 0 ? '' : text(grid.values[row]?.[col]));
  /** A row's index once the deleted rows are gone. */
  const shift = (row: number) => row - [...deleted].filter((d) => d < row).length;
  const remerge: GridRange[] = [];
  for (const row of [...deleted].sort((a, b) => b - a)) {
    // Handle each run of deleted rows once, from its top row.
    if (deleted.has(row - 1)) continue;
    let end = row;
    while (deleted.has(end + 1)) end += 1;
    const next = end + 1;
    const written = new Set<number>();
    // A merge whose top row is deleted would lose its value (Google Sheets drops it, even if the
    // next row was written first): unmerge it, put the value on the next row, and merge again after the delete.
    for (const m of merges.filter((m) => m.startRowIndex >= row && m.startRowIndex <= end && m.endRowIndex > next)) {
      requests.push({ unmergeCells: { range: { ...m, sheetId } } });
      const value = cellText(m.startRowIndex, m.startColumnIndex);
      if (value) writeCell(next, m.startColumnIndex, { userEnteredValue: { stringValue: value } });
      written.add(m.startColumnIndex);
      remerge.push({ ...m, startRowIndex: next });
    }
    merges = merges.filter((m) => !(m.startRowIndex >= row && m.startRowIndex <= end && m.endRowIndex > next));
    if (next >= grid.values.length) continue;
    // Unmerged ประเภท/Module cells carry down: the next row that stays keeps its project and module.
    const carry = (col: number, allowed: boolean) => {
      if (col < 0 || !allowed || written.has(col) || cellText(next, col)) return;
      for (let r = end; r >= row; r -= 1) {
        const value = cellText(r, col);
        if (value) { writeCell(next, col, { userEnteredValue: { stringValue: value } }); return; }
      }
    };
    carry(columns.project, true);
    carry(columns.module, !cellText(next, columns.project));
  }
  for (const row of [...deleted].sort((a, b) => b - a)) {
    requests.push({ deleteDimension: { range: { sheetId, dimension: 'ROWS', startIndex: row, endIndex: row + 1 } } });
    // Sheets shrinks a merge that loses a row and moves the ones below up.
    merges = merges
      .map((m) => (m.startRowIndex > row ? { ...m, startRowIndex: m.startRowIndex - 1, endRowIndex: m.endRowIndex - 1 }
        : row < m.endRowIndex ? { ...m, endRowIndex: m.endRowIndex - 1 } : m))
      .filter((m) => m.endRowIndex > m.startRowIndex);
  }
  for (const m of remerge) {
    const range = { ...m, startRowIndex: shift(m.startRowIndex), endRowIndex: shift(m.endRowIndex) };
    if (range.endRowIndex - range.startRowIndex < 2 && range.endColumnIndex - range.startColumnIndex < 2) continue;
    requests.push({ mergeCells: { range: { ...range, sheetId }, mergeType: 'MERGE_ALL' } });
    merges.push(range);
  }
  const liveRows = rows.filter((r) => !deleted.has(r.row));

  /**
   * New rows next to each other in one module with the same Feature get one merged Feature cell,
   * joined to the task rows just above (one merged cell, or unmerged rows) in the same module with the same Feature.
   */
  const mergeFeatures = (placed: { row: number; add: SheetAdd }[], index: number) => {
    if (columns.feature < 0) return;
    const col = columns.feature;
    const at = (row: number) => liveRows.find((r) => shift(r.row) === row);
    for (let i = 0; i < placed.length;) {
      const first = placed[i].add;
      let j = i;
      while (j + 1 < placed.length && placed[j + 1].add.module === first.module && first.feature && sameText(placed[j + 1].add.feature, first.feature)) j += 1;
      let start = placed[i].row;
      const end = placed[j].row + 1;
      for (let above = at(start - 1); first.feature && i === 0 && above && above.module === first.module && sameText(above.feature, first.feature); above = at(start - 1)) {
        const merge = merges.find((m) => covers(m, start - 1, col));
        if (!merge) { start -= 1; continue; }
        if (merge.startColumnIndex === col && merge.endColumnIndex === col + 1 && merge.endRowIndex === start) {
          requests.push({ unmergeCells: { range: { ...merge, sheetId } } });
          merges = merges.filter((m) => m !== merge);
          start = merge.startRowIndex;
        }
        break;
      }
      if (first.feature && end - start > 1) {
        const range = { sheetId, startRowIndex: start, endRowIndex: end, startColumnIndex: col, endColumnIndex: col + 1 };
        requests.push({ mergeCells: { range, mergeType: 'MERGE_ALL' } });
        merges.push(range);
      }
      i = j + 1;
    }
  };

  // Slots for adds, keyed by insert index (after the deletes).
  const slots = new Map<number, { existing: SheetAdd[]; newModules: Map<string, SheetAdd[]> }>();
  const added: SheetAdd[] = [];

  for (const change of changes) {
    if (change.kind === 'delete') continue;
    if (change.kind === 'update') {
      const row = targetOf(change);
      if (!row || deleted.has(row.row)) skippedBy.set(change, 'row_changed');
      else if (missingColumn(change.changes)) skippedBy.set(change, 'column_missing');
      else if (change.changes.feature !== undefined && row.featureMerged) skippedBy.set(change, 'feature_merged');
      else writeFields(shift(row.row), change.changes);
      continue;
    }
    const projectRows = liveRows.filter((r) => r.project === change.project);
    if (projectRows.length === 0) {
      skippedBy.set(change, 'project_missing');
      continue;
    }
    // A retried confirm (or someone adding it by hand meanwhile) must not insert the task twice.
    if (hasTask(liveRows, change) || hasTask(added, change)) {
      skippedBy.set(change, 'already_exists');
      continue;
    }
    if (columns.title < 0 || columns.module < 0 || missingColumn({
      feature: change.feature || undefined, owner: change.owner || undefined, status: change.status === 'todo' ? undefined : change.status,
      start: change.start || undefined, end: change.end || undefined, note: change.note || undefined,
    })) {
      skippedBy.set(change, 'column_missing');
      continue;
    }
    added.push(change);
    const moduleRows = projectRows.filter((r) => r.module === change.module);
    const anchor = moduleRows.length ? moduleRows : projectRows;
    const index = shift(anchor[anchor.length - 1].row) + 1;
    const slot = slots.get(index) ?? { existing: [], newModules: new Map<string, SheetAdd[]>() };
    slots.set(index, slot);
    if (moduleRows.length) slot.existing.push(change);
    else slot.newModules.set(change.module, [...(slot.newModules.get(change.module) ?? []), change]);
  }

  for (const index of [...slots.keys()].sort((a, b) => b - a)) {
    const { existing, newModules } = slots.get(index)!;
    const fresh = [...newModules.values()];
    const count = existing.length + fresh.reduce((n, list) => n + list.length, 0);

    requests.push({
      insertDimension: { range: { sheetId, dimension: 'ROWS', startIndex: index, endIndex: index + count }, inheritFromBefore: true },
    });
    // Track merges the way Sheets moves them on insert.
    merges = merges.map((m) => {
      if (m.startRowIndex >= index) return { ...m, startRowIndex: m.startRowIndex + count, endRowIndex: m.endRowIndex + count };
      if (index < m.endRowIndex) return { ...m, endRowIndex: m.endRowIndex + count };
      return m;
    });
    // The new rows sit just below merges that end at the insert index: stretch the
    // project merge over all new rows and the module merge over the existing-module rows.
    merges = merges.map((m) => {
      if (m.endRowIndex !== index) return m;
      const grow = covers(m, m.startRowIndex, columns.project) ? count : covers(m, m.startRowIndex, columns.module) ? existing.length : 0;
      if (grow === 0) return m;
      const extended = { ...m, endRowIndex: m.endRowIndex + grow };
      requests.push({ unmergeCells: { range: { ...m, sheetId } } }, { mergeCells: { range: { ...extended, sheetId }, mergeType: 'MERGE_ALL' } });
      return extended;
    });

    // Existing-module rows first (blank Module carries down), then each new module with its name on its first row.
    let row = index;
    const placed: { row: number; add: SheetAdd }[] = [];
    const fill = (add: SheetAdd, module?: string) => {
      placed.push({ row, add });
      if (module) writeCell(row, columns.module, { userEnteredValue: { stringValue: module } });
      writeFields(row, {
        feature: add.feature || undefined, title: add.title, owner: add.owner || undefined, status: add.status,
        start: add.start || undefined, end: add.end || undefined, note: add.note || undefined,
      });
      row += 1;
    };
    existing.forEach((add) => fill(add));
    fresh.forEach((list) => list.forEach((add, i) => fill(add, i === 0 ? add.module : undefined)));
    mergeFeatures(placed, index);
  }

  return {
    requests,
    applied: changes.filter((c) => !skippedBy.has(c)),
    skipped: changes.filter((c) => skippedBy.has(c)).map((change) => ({ change, reason: skippedBy.get(change)! })),
  };
}
