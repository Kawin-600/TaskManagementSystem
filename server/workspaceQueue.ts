import { LocalStorageRepository } from '../src/services/workspaceRepository';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { assignImportedOwners, parseProjectExcel } from '../src/services/excelProjectImport';
import type { ImportProjectInput } from '../src/types/models';

const keys = [STORAGE_KEYS.users, STORAGE_KEYS.projects, STORAGE_KEYS.tasks, STORAGE_KEYS.milestones];

export interface WorkspaceStore {
  load(): Promise<Record<string, unknown>>;
  save(value: Record<string, unknown>): Promise<void>;
}

/**
 * Serializes workspace work. Each job gets a LocalStorageRepository over an isolated
 * in-memory copy of the stored workspace, committed only when the job succeeds and changed it.
 */
export function createWorkspaceQueue(store: WorkspaceStore) {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(work: (repo: LocalStorageRepository) => Promise<T>): Promise<T> => {
    const job = async () => {
      const saved = await store.load();
      const values = new Map(Object.entries(saved).map(([key, value]) => [key, JSON.stringify(value)]));
      // The existing domain repository uses the Storage interface.
      globalThis.localStorage = {
        get length() { return values.size; },
        clear: () => values.clear(),
        getItem: (key) => values.get(key) ?? null,
        key: (index) => Array.from(values.keys())[index] ?? null,
        removeItem: (key) => { values.delete(key); },
        setItem: (key, value) => { values.set(key, String(value)); },
      };
      const result = await work(new LocalStorageRepository());
      const persisted = Object.fromEntries(keys.flatMap((key) => values.has(key) ? [[key, JSON.parse(values.get(key)!)]] : []));
      if (JSON.stringify(persisted) !== JSON.stringify(saved)) await store.save(persisted);
      return result;
    };
    const result = tail.then(job, job);
    tail = result.catch(() => undefined);
    return result;
  };
}

/** Re-imports the given projects from their Google Sheet exactly as the browser's sheet sync does. */
export function createSheetRefresher(deps: { run: ReturnType<typeof createWorkspaceQueue>; download: (sheetUrl: string) => Promise<ArrayBuffer> }) {
  return async (sheetUrl: string, projectIds: string[]): Promise<void> => {
    if (!projectIds.length) return;
    const { projects: parsed } = await parseProjectExcel(await deps.download(sheetUrl));
    await deps.run(async (repo) => {
      const snapshot = await repo.loadAll();
      const bySupervisor = new Map<string, ImportProjectInput[]>();
      for (const target of snapshot.projects) {
        if (!projectIds.includes(target.id) || target.sourceSheetUrl !== sheetUrl) continue;
        const fromSheet = parsed.find((item) => item.name.trim().toLocaleLowerCase() === target.name.trim().toLocaleLowerCase());
        if (!fromSheet) continue;
        const list = bySupervisor.get(target.supervisorId) ?? [];
        list.push({ ...fromSheet, sourceSheetUrl: sheetUrl, tasks: assignImportedOwners(fromSheet.tasks, snapshot.users, target.supervisorId) });
        bySupervisor.set(target.supervisorId, list);
      }
      for (const [supervisorId, projects] of bySupervisor) {
        await repo.importProjects({ projects, supervisorId, sourceName: 'Google Sheets', syncSheets: true });
      }
    });
  };
}

interface JsonResponse {
  readonly headersSent: boolean;
  json(body: unknown): unknown;
  status(code: number): JsonResponse;
}

/**
 * Sends a workspace job's result. A throw while sending the success response is caught too:
 * it is logged and the 500 goes out only when nothing was sent yet.
 */
export function respondWorkspace(work: Promise<unknown>, res: JsonResponse): Promise<void> {
  return work.then((result) => { res.json({ result: result ?? null }); }).catch((error: unknown) => {
    console.error('Workspace request failed:', error);
    if (!res.headersSent) res.status(500).json({ error: error instanceof Error ? error.message : 'Database error' });
  });
}
