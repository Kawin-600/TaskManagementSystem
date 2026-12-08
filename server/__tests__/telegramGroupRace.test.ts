// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { taskNotifications } from '../taskNotifications';

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const workspace = {
  [STORAGE_KEYS.users]: [{ id: 'u1', name: 'Admin', role: 'admin' }],
  [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'One' }],
  [STORAGE_KEYS.tasks]: [{ id: 't1', title: 'linked', projectId: 'p1', status: 'todo' }],
};

it('drops an answer that was being written while the group project links changed', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-race-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-1': { name: 'G', projectIds: ['p1'] } }));
  const group = { id: -1, type: 'supergroup', title: 'G' };
  const batches: unknown[][] = [[{ update_id: 1, message: { message_id: 1, chat: group, from: { id: 11, first_name: 'A' }, text: 'บอท งานมีอะไร' } }]];
  const deepseekBodies: any[] = [];
  const sent: any[] = [];
  let releaseFirst!: () => void;
  const firstAnswer = new Promise<void>((resolve) => { releaseFirst = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    const ok = (result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
    if (url.includes('deepseek')) {
      deepseekBodies.push(body);
      if (deepseekBodies.length === 1) await firstAnswer;
      return { ok: true, json: async () => ({ choices: [{ message: { content: deepseekBodies.length === 1 ? 'OLD-ANSWER linked' : 'ใหม่' } }] }) };
    }
    const method = url.split('/').pop()!;
    if (method === 'getUpdates') return ok(batches.shift() ?? []);
    if (method === 'getMe') return ok({ username: 'taskbot', first_name: 'TaskBot' });
    if (method === 'sendMessage') { sent.push(body); return ok({}); }
    return ok({});
  }));
  const plugin = taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AI_PROVIDER: 'deepseek', AI_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });

  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(deepseekBodies).toHaveLength(1), { timeout: 2000, interval: 10 });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ userId: 'u1', action: 'group-projects', groupId: '-1', projectIds: [] }))]), {
    url: '/api/task-notifications/telegram', method: 'POST',
    headers: { host: 'localhost:5173', 'x-taskflow-workspace': '123e4567-e89b-42d3-a456-426614174000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  let status = 0;
  await handler(req, { writeHead: (code: number) => { status = code; }, end: vi.fn() }, vi.fn());
  expect(status).toBe(200);

  releaseFirst();
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  expect(sent[0].text).not.toContain('OLD-ANSWER');

  batches.push([{ update_id: 2, message: { message_id: 2, chat: group, from: { id: 11, first_name: 'A' }, text: 'บอท แล้วตอนนี้ล่ะ' } }]);
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(3000); expect(deepseekBodies).toHaveLength(2); }, { timeout: 8000, interval: 10 });
  expect(JSON.stringify(deepseekBodies[1].messages)).not.toContain('OLD-ANSWER');
  expect(JSON.stringify(deepseekBodies[1].messages)).not.toContain('linked');
});
