import type { GridRange, SheetGrid } from '../../googleSheets';

/**
 * Test-only: applies Sheets API batchUpdate requests to a SheetGrid in memory,
 * mirroring Google's semantics for the request kinds the bot sends.
 * - insertDimension (ROWS): inserts empty rows; a merge that starts at/after the
 *   index shifts down, a merge with start < index < end grows. inheritFromBefore
 *   only affects formatting and is ignored.
 * - updateCells: writes userEnteredValue (string/number/bool) cell by cell; a
 *   value without userEnteredValue clears the cell.
 * - mergeCells: adds the merge and keeps only the top-left value (throws on overlap).
 * - unmergeCells: removes merges inside the range (throws on a partial overlap).
 */
export function applySheetRequests(grid: SheetGrid, requests: object[]): SheetGrid {
  const values = grid.values.map((row) => [...row]);
  let merges = grid.merges.map((m) => ({ ...m }));

  const checkSheet = (range: { sheetId?: number }) => {
    if (range.sheetId !== undefined && range.sheetId !== grid.sheetId) {
      throw new Error(`request targets sheet ${range.sheetId}, grid is ${grid.sheetId}`);
    }
  };
  const setCell = (r: number, c: number, value: unknown) => {
    while (values.length <= r) values.push([]);
    values[r][c] = value;
  };
  const overlaps = (a: GridRange, b: GridRange) =>
    a.startRowIndex < b.endRowIndex && b.startRowIndex < a.endRowIndex &&
    a.startColumnIndex < b.endColumnIndex && b.startColumnIndex < a.endColumnIndex;
  const contains = (outer: GridRange, inner: GridRange) =>
    outer.startRowIndex <= inner.startRowIndex && inner.endRowIndex <= outer.endRowIndex &&
    outer.startColumnIndex <= inner.startColumnIndex && inner.endColumnIndex <= outer.endColumnIndex;

  for (const request of requests as Record<string, any>[]) {
    const [kind] = Object.keys(request);
    const body = request[kind];
    if (kind === 'insertDimension') {
      const { range } = body;
      checkSheet(range);
      if (range.dimension !== 'ROWS') throw new Error('only ROWS inserts are supported');
      const { startIndex: at, endIndex } = range as { startIndex: number; endIndex: number };
      const count = endIndex - at;
      while (values.length < at) values.push([]);
      values.splice(at, 0, ...Array.from({ length: count }, () => [] as unknown[]));
      merges = merges.map((m) => {
        if (m.startRowIndex >= at) return { ...m, startRowIndex: m.startRowIndex + count, endRowIndex: m.endRowIndex + count };
        if (m.startRowIndex < at && at < m.endRowIndex) return { ...m, endRowIndex: m.endRowIndex + count };
        return m;
      });
    } else if (kind === 'deleteDimension') {
      // Rows are removed; a merge below moves up, a merge that loses rows shrinks (and goes once empty).
      // A merge whose top row is deleted loses its value: checked on a real sheet, even a value written
      // into the next (covered) row beforehand is gone, so this clears the column for the rest of the merge.
      const { range } = body;
      checkSheet(range);
      if (range.dimension !== 'ROWS') throw new Error('only ROWS deletes are supported');
      const { startIndex: at, endIndex } = range as { startIndex: number; endIndex: number };
      const count = endIndex - at;
      for (const m of merges.filter((m) => m.startRowIndex >= at && m.startRowIndex < endIndex && m.endRowIndex > endIndex)) {
        for (let r = endIndex; r < m.endRowIndex; r += 1) {
          for (let c = m.startColumnIndex; c < m.endColumnIndex; c += 1) if (values[r]?.[c] !== undefined) values[r][c] = '';
        }
      }
      values.splice(at, count);
      merges = merges.map((m) => {
        const start = m.startRowIndex >= endIndex ? m.startRowIndex - count : Math.min(m.startRowIndex, at);
        const end = m.endRowIndex >= endIndex ? m.endRowIndex - count : Math.min(m.endRowIndex, at);
        return { ...m, startRowIndex: start, endRowIndex: end };
      }).filter((m) => m.endRowIndex > m.startRowIndex);
    } else if (kind === 'updateCells') {
      const { range, rows, fields } = body;
      checkSheet(range);
      if (fields !== 'userEnteredValue,userEnteredFormat' && fields !== 'userEnteredValue' && fields !== 'userEnteredValue,userEnteredFormat.numberFormat') throw new Error(`unexpected fields ${fields}`);
      (rows as { values?: { userEnteredValue?: Record<string, unknown> }[] }[]).forEach((row, i) => {
        (row.values ?? []).forEach((cell, j) => {
          const v = cell.userEnteredValue;
          const value = v ? (v.stringValue ?? v.numberValue ?? v.boolValue ?? '') : '';
          setCell(range.startRowIndex + i, range.startColumnIndex + j, value);
        });
      });
    } else if (kind === 'setDataValidation') {
      checkSheet(body.range);
    } else if (kind === 'mergeCells') {
      const range = body.range as GridRange;
      checkSheet(range);
      if (merges.some((m) => overlaps(m, range))) throw new Error('mergeCells overlaps an existing merge');
      for (let r = range.startRowIndex; r < range.endRowIndex; r += 1) {
        for (let c = range.startColumnIndex; c < range.endColumnIndex; c += 1) {
          if ((r !== range.startRowIndex || c !== range.startColumnIndex) && values[r]?.[c] !== undefined) values[r][c] = '';
        }
      }
      merges.push({ ...range });
    } else if (kind === 'unmergeCells') {
      const range = body.range as GridRange;
      checkSheet(range);
      if (merges.some((m) => overlaps(m, range) && !contains(range, m))) throw new Error('unmergeCells partially covers a merge');
      merges = merges.filter((m) => !contains(range, m));
    } else {
      throw new Error(`unsupported request ${kind}`);
    }
  }
  return { ...grid, values, merges };
}
