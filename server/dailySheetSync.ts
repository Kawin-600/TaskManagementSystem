import { readFile } from 'node:fs/promises';
import { STORAGE_KEYS } from '../src/config/appConfig';

type ProjectRecord = { id?: unknown; sourceSheetUrl?: unknown };

/** The calendar date in Bangkok, e.g. "2026-12-03"; a new day starts at 00:00 Bangkok time. */
export function bangkokDate(at: number) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(at));
}

/**
 * Refreshes every project imported from a Google Sheet once per Bangkok day, from 00:00.
 * The last run date is kept on disk, so a restart does not repeat the day's sync and a server
 * that was down at midnight catches up as soon as it is back.
 */
export function createDailySheetSync(deps: {
  loadWorkspace: () => Promise<Record<string, unknown>>;
  refresh: (sheetUrl: string, projectIds: string[]) => Promise<void>;
  statePath: string;
  writeJson: (path: string, data: () => unknown) => Promise<void>;
  now?: () => number;
}) {
  const now = deps.now ?? Date.now;
  let lastRun: string | null | undefined;
  let running: Promise<void> | undefined;

  async function readLastRun() {
    try {
      const saved: unknown = JSON.parse(await readFile(deps.statePath, 'utf8'));
      const value = (saved as { lastRun?: unknown } | null)?.lastRun;
      return typeof value === 'string' ? value : null;
    } catch { return null; }
  }

  async function run(today: string) {
    const snapshot = await deps.loadWorkspace();
    const projects = Array.isArray(snapshot[STORAGE_KEYS.projects]) ? snapshot[STORAGE_KEYS.projects] as ProjectRecord[] : [];
    const byUrl = new Map<string, string[]>();
    for (const project of projects) {
      if (typeof project.id !== 'string' || typeof project.sourceSheetUrl !== 'string' || !project.sourceSheetUrl) continue;
      byUrl.set(project.sourceSheetUrl, [...(byUrl.get(project.sourceSheetUrl) ?? []), project.id]);
    }
    let failed = 0;
    for (const [url, ids] of byUrl) {
      try { await deps.refresh(url, ids); } catch { failed += 1; }
    }
    lastRun = today;
    await deps.writeJson(deps.statePath, () => ({ lastRun: today }));
    console.log(`Daily sheet sync ${today}: ${byUrl.size - failed} of ${byUrl.size} sheet(s) updated`);
  }

  /** Runs the day's sync if it has not run yet today; safe to call every minute. */
  function tick(): Promise<void> {
    if (running) return running;
    running = (async () => {
      if (lastRun === undefined) lastRun = await readLastRun();
      const today = bangkokDate(now());
      if (lastRun === today) return;
      await run(today);
    })().catch(() => console.error('Daily sheet sync failed')).finally(() => { running = undefined; });
    return running;
  }

  return { tick };
}
