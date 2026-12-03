import { STORAGE_KEYS } from '../src/config/appConfig';
import { spreadsheetIdFromUrl, type GoogleSheets } from './googleSheets';
import { parseTaskGrid, type SheetTaskRow } from './sheetGrid';

export type SheetTaskReader = { rows(sheetUrl: string): Promise<SheetTaskRow[]>; forget(spreadsheetId: string): void };

/** Reads a sheet's task rows for group answers, caching each spreadsheet for `ttlMs`. Concurrent reads share one request; failures are not kept. */
export function createSheetTaskReader(deps: { sheets: Pick<GoogleSheets, 'readTaskSheet'>; ttlMs?: number; now?: () => number }): SheetTaskReader {
  const ttlMs = deps.ttlMs ?? 30_000;
  const now = deps.now ?? Date.now;
  const cache = new Map<string, { at: number; rows: Promise<SheetTaskRow[]> }>();
  return {
    rows(sheetUrl) {
      const id = spreadsheetIdFromUrl(sheetUrl);
      if (!id) return Promise.reject(new Error('Not a Google Sheets link'));
      const hit = cache.get(id);
      if (hit && now() - hit.at < ttlMs) return hit.rows;
      const entry = { at: now(), rows: deps.sheets.readTaskSheet(id).then((grid) => parseTaskGrid(grid).rows) };
      cache.set(id, entry);
      entry.rows.catch(() => { if (cache.get(id) === entry) cache.delete(id); });
      return entry.rows;
    },
    forget(spreadsheetId) {
      cache.delete(spreadsheetId);
    },
  };
}

const key = (text: string) => text.trim().toLocaleLowerCase();

/** projectId → rows, for the linked projects that have a sheet URL and whose read succeeded. Each distinct URL is read once. */
export async function loadSheetRows(
  snapshot: Record<string, unknown>,
  projectIds: string[],
  read: (sheetUrl: string) => Promise<SheetTaskRow[]>,
): Promise<Map<string, SheetTaskRow[]>> {
  const all = Array.isArray(snapshot[STORAGE_KEYS.projects]) ? snapshot[STORAGE_KEYS.projects] as { id?: unknown; name?: unknown; sourceSheetUrl?: unknown }[] : [];
  const linked = all.filter((p) => typeof p.id === 'string' && projectIds.includes(p.id) && typeof p.sourceSheetUrl === 'string' && p.sourceSheetUrl);
  const urls = [...new Set(linked.map((p) => p.sourceSheetUrl as string))];
  const results = new Map(await Promise.all(urls.map(async (url) => [url, await read(url).catch(() => null)] as const)));
  const out = new Map<string, SheetTaskRow[]>();
  for (const project of linked) {
    const rows = results.get(project.sourceSheetUrl as string);
    if (rows) out.set(project.id as string, rows.filter((r) => key(r.project) === key(String(project.name ?? ''))));
  }
  return out;
}
