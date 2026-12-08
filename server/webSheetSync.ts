import { googleSheetsFromEnv, spreadsheetIdFromUrl, type GoogleSheets } from './googleSheets';
import { buildSheetRequests, parseTaskGrid, rowSnapshot, type SheetTaskRow, type SheetUpdate, type TaskField } from './sheetGrid';
import { STORAGE_KEYS } from '../src/config/appConfig';
import type { TaskStatus } from '../src/types/models';

const TASK_RPC_METHODS = new Set(['updateTask', 'submitTask', 'returnTask', 'createTask']);
const TASK_STATUSES = new Set<TaskStatus>(['todo', 'in_progress', 'review', 'completed']);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * The sheet row for a web task: rows whose Task (or, failing that, Module) equals the title.
 * Several matches are narrowed by the project name in the ประเภท column; still several means we cannot tell.
 */
export function findTaskRow(rows: SheetTaskRow[], title: string, projectName: string | undefined): SheetTaskRow | 'ambiguous' | null {
  let candidates = rows.filter((r) => same(r.title, title));
  if (!candidates.length) candidates = rows.filter((r) => same(r.module, title));
  if (candidates.length > 1 && projectName) candidates = candidates.filter((r) => same(r.project, projectName));
  if (candidates.length > 1) return 'ambiguous';
  return candidates[0] ?? null;
}

/** The fields of a web task that differ from its sheet row, as a sheet update; null when nothing differs. */
export function webTaskUpdate(row: SheetTaskRow, task: Record<string, unknown>, ownerName: string | undefined): SheetUpdate | null {
  const wanted: Partial<Record<TaskField, string>> = {};
  if (TASK_STATUSES.has(task.status as TaskStatus)) wanted.status = task.status as TaskStatus;
  if (ownerName?.trim()) wanted.owner = ownerName.trim();
  // A blank date on the web leaves the sheet's date as it is.
  if (typeof task.startDate === 'string' && ISO_DATE.test(task.startDate)) wanted.start = task.startDate.slice(0, 10);
  if (typeof task.dueDate === 'string' && ISO_DATE.test(task.dueDate)) wanted.end = task.dueDate.slice(0, 10);
  const snapshot = rowSnapshot(row);
  const changes: Partial<Record<TaskField, string>> = {};
  const old: Partial<Record<TaskField, string>> = {};
  for (const [field, value] of Object.entries(wanted) as [TaskField, string][]) {
    if (field === 'owner' ? same(snapshot.owner, value) : snapshot[field] === value) continue;
    changes[field] = value;
    old[field] = snapshot[field];
  }
  if (!Object.keys(changes).length) return null;
  return { kind: 'update', ref: row.ref, project: row.project, module: row.module, title: row.title, snapshot, old, changes };
}

/** Returns a callback for workspace RPC results; it resolves when the sheet write (if any) is done and never rejects. */
export function createWebSheetSync(options: {
  googleSheets: GoogleSheets | null;
  loadWorkspace: () => Promise<Record<string, unknown>>;
}): (method: string, result: unknown) => Promise<void> {
  const { googleSheets, loadWorkspace } = options;

  return async (method: string, result: unknown) => {
    if (!googleSheets || !TASK_RPC_METHODS.has(method)) return;
    if (!result || typeof result !== 'object') return;

    const task = ((result as Record<string, unknown>).task ?? result) as Record<string, unknown>;
    const projectId = typeof task.projectId === 'string' ? task.projectId : null;
    const title = typeof task.title === 'string' ? task.title.trim() : null;
    if (!projectId || !title) return;

    try {
      const ws = await loadWorkspace();
      const projects = (ws[STORAGE_KEYS.projects] ?? []) as Array<Record<string, unknown>>;
      const project = projects.find((p) => p.id === projectId);
      const sheetUrl =
        (typeof project?.sourceSheetUrl === 'string' && project.sourceSheetUrl) ||
        (typeof project?.googleSheetUrl === 'string' && project.googleSheetUrl) ||
        (typeof project?.sheetUrl === 'string' && project.sheetUrl) ||
        null;
      if (!sheetUrl) return;

      const spreadsheetId = spreadsheetIdFromUrl(sheetUrl);
      if (!spreadsheetId) return;

      const grid = await googleSheets.readTaskSheet(spreadsheetId);
      const parsed = parseTaskGrid(grid);
      const row = findTaskRow(parsed.rows, title, typeof project?.name === 'string' ? project.name : undefined);
      if (row === 'ambiguous') {
        console.log(`Web-to-Google-Sheet sync: several rows match "${title}"; nothing written`);
        return;
      }
      if (!row) {
        console.log(
          `Web-to-Google-Sheet sync: row not found for "${title}" (total rows: ${parsed.rows.length}, sample: ${parsed.rows
            .slice(0, 3)
            .map((r) => `${r.module}/${r.title}`)
            .join(', ')})`,
        );
        return;
      }

      const users = (ws[STORAGE_KEYS.users] ?? []) as Array<Record<string, unknown>>;
      const assignee = users.find((u) => u.id === task.assigneeId);
      const update = webTaskUpdate(row, task, typeof assignee?.name === 'string' ? assignee.name : undefined);
      const { requests, skipped } = update ? buildSheetRequests(grid, [update]) : { requests: [], skipped: [] };
      if (requests.length > 0) {
        await googleSheets.batchUpdate(spreadsheetId, requests);
        console.log(`Web-to-Google-Sheet sync: updated "${row.title}" (${Object.keys(update!.changes).join(', ')})`);
      } else if (skipped.length) {
        console.log(`Web-to-Google-Sheet sync: skipped "${row.title}" (${skipped[0].reason})`);
      } else {
        console.log(`Web-to-Google-Sheet sync: no cell changes for "${row.title}"`);
      }
    } catch (error) {
      console.warn('Web-to-Google-Sheet sync failed:', error instanceof Error ? error.message : error);
    }
  };
}

export function createWebSheetSyncFromEnv(
  env: Record<string, string | undefined>,
  loadWorkspace: () => Promise<Record<string, unknown>>,
): (method: string, result: unknown) => Promise<void> {
  const googleSheets = googleSheetsFromEnv(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  return createWebSheetSync({ googleSheets, loadWorkspace });
}
