// @vitest-environment node
import * as XLSX from 'xlsx';
import { describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { createSheetRefresher, createWorkspaceQueue, respondWorkspace } from '../workspaceQueue';

function fakeStore(initial: Record<string, unknown> = {}) {
  let data = initial;
  return {
    load: vi.fn(async () => structuredClone(data)),
    save: vi.fn(async (value: Record<string, unknown>) => { data = value; }),
    get data() { return data; },
  };
}

describe('createWorkspaceQueue', () => {
  it('runs work one at a time and saves only on change', async () => {
    const store = fakeStore();
    const run = createWorkspaceQueue(store);
    const order: string[] = [];
    const first = run(async (repo) => {
      order.push('a-start');
      await new Promise((resolve) => setTimeout(resolve, 20));
      await repo.createUser({ name: 'A', email: 'a@x.com', role: 'staff' } as never);
      order.push('a-end');
    });
    const second = run(async (repo) => { order.push('b'); return (await repo.loadAll()).users.length; });
    await first;
    expect(await second).toBeGreaterThan(0);
    expect(order).toEqual(['a-start', 'a-end', 'b']);
    expect(store.save).toHaveBeenCalledTimes(1);
    await run(async (repo) => { await repo.loadAll(); });
    expect(store.save).toHaveBeenCalledTimes(1);
  });

  it('rejects a failing run without blocking the next one', async () => {
    const run = createWorkspaceQueue(fakeStore());
    const failed = run(async () => { throw new Error('boom'); });
    const next = run(async () => 'ok');
    await expect(failed).rejects.toThrow('boom');
    await expect(next).resolves.toBe('ok');
  });
});

function xlsx() {
  const sheet = XLSX.utils.aoa_to_sheet([
    ['ประเภท', 'Module', 'Feature', 'Task', 'Owner', 'Status'],
    ['A', 'M', 'F', 'new task A', 'nest', ''],
    ['B', 'M', 'F', 'new task B', '', ''],
    ['C', 'M', 'F', 'new task C', '', ''],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Tasks');
  return XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('createSheetRefresher', () => {
  const url = 'https://docs.google.com/spreadsheets/d/abc/edit';
  const user = (id: string, role: string, excelAlias?: string) => ({ id, name: id, email: `${id}@x.com`, role, avatar: '', color: 'indigo', excelAlias });
  const project = (id: string, name: string, supervisorId: string) => ({ id, name, description: '', color: 'indigo', supervisorId, memberIds: [supervisorId], sourceSheetUrl: url });
  const task = (id: string, projectId: string) => ({ id, projectId, title: `old ${id}`, status: 'todo', assigneeId: 's1', collaboratorIds: [], startDate: '2026-01-01', dueDate: '2026-01-02', feature: '', description: '', comments: [], milestoneId: 'm', priority: 'medium', createdAt: '2026-01-01' });

  it('re-imports only the given projects, per supervisor', async () => {
    const store = fakeStore({
      [STORAGE_KEYS.users]: [user('s1', 'supervisor', 'nest'), user('s2', 'supervisor')],
      [STORAGE_KEYS.projects]: [project('pA', 'A', 's1'), project('pB', 'B', 's1'), project('pC', 'C', 's2')],
      [STORAGE_KEYS.tasks]: [task('tA', 'pA'), task('tB', 'pB'), task('tC', 'pC')],
      [STORAGE_KEYS.milestones]: [],
    });
    const run = createWorkspaceQueue(store);
    const imports: any[] = [];
    const spyRun: typeof run = (work) => run((repo) => {
      const original = repo.importProjects.bind(repo);
      repo.importProjects = (input) => { imports.push(input); return original(input); };
      return work(repo);
    });
    const download = vi.fn(async () => xlsx());
    await createSheetRefresher({ run: spyRun, download })(url, ['pA', 'pC']);

    expect(download).toHaveBeenCalledWith(url);
    expect(imports).toHaveLength(2);
    expect(imports.map((i) => [i.supervisorId, i.projects.map((p: any) => p.name)])).toEqual([['s1', ['A']], ['s2', ['C']]]);
    for (const input of imports) {
      expect(input).toMatchObject({ syncSheets: true, sourceName: 'Google Sheets' });
      expect(input.projects[0].sourceSheetUrl).toBe(url);
    }
    expect(imports[0].projects[0].tasks[0]).toMatchObject({ assigneeId: 's1' });
    const tasks = (store.data[STORAGE_KEYS.tasks] as any[]).map((t) => [t.projectId, t.title]);
    expect(tasks).toContainEqual(['pA', 'new task A']);
    expect(tasks).toContainEqual(['pC', 'new task C']);
    expect(tasks).toContainEqual(['pB', 'old tB']);
    expect(tasks).not.toContainEqual(['pA', 'old tA']);
  });
});

describe('respondWorkspace', () => {
  function fakeRes(jsonImpl: (body: unknown) => unknown) {
    const res = { headersSent: false, json: vi.fn(jsonImpl), status: vi.fn(() => res) };
    return res;
  }

  it('sends the result', async () => {
    const res = fakeRes(() => undefined);
    await respondWorkspace(Promise.resolve(undefined), res);
    expect(res.json).toHaveBeenCalledWith({ result: null });
    expect(res.status).not.toHaveBeenCalled();
  });

  it('logs a throw while sending the success response and sends the 500 when nothing went out', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = fakeRes((body) => { if ((body as { result?: unknown }).result !== undefined) throw new Error('circular'); });
    await respondWorkspace(Promise.resolve({ a: 1 }), res);
    expect(error).toHaveBeenCalledWith('Workspace request failed:', expect.any(Error));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenLastCalledWith({ error: 'circular' });
    error.mockRestore();
  });

  it('does not send a second response when headers already went out', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = fakeRes(() => { res.headersSent = true; throw new Error('late'); });
    await respondWorkspace(Promise.resolve(1), res);
    expect(error).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('sends the 500 when the job fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = fakeRes(() => undefined);
    await respondWorkspace(Promise.reject(new Error('db down')), res);
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'db down' });
    error.mockRestore();
  });
});
