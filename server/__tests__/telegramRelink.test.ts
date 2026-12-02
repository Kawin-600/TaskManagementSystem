// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { taskNotifications } from '../taskNotifications';

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const WS = '123e4567-e89b-42d3-a456-426614174000';
const ME = 9176079538;
const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
const workspace = {
  [STORAGE_KEYS.users]: [{ id: 'u1', name: 'A', role: 'admin' }],
  [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'One' }],
  [STORAGE_KEYS.tasks]: [{ id: 't1', title: 'mine', projectId: 'p1', assigneeId: 'u1', status: 'todo' }],
};
const ask = (update_id: number, text: string) =>
  ({ update_id, message: { message_id: update_id, chat: group, from: { id: ME, first_name: 'Pertuch' }, text } });

async function setup(linked: boolean) {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-relink-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ [String(group.id)]: { name: 'ทีม', projectIds: ['p1'] } }));
  if (linked) await writeFile(join(storageDir, `${WS}.${Buffer.from('u1').toString('hex')}.json`), JSON.stringify({ chatId: String(ME) }));
  const batches: unknown[][] = [];
  const deepseek: any[] = [];
  const sent: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}'));
    const ok = (result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
    if (url.includes('deepseek')) { deepseek.push(body); return { ok: true, json: async () => ({ choices: [{ message: { content: 'คำตอบ' } }] }) }; }
    const method = url.split('/').pop()!;
    if (method === 'getUpdates') return ok(batches.shift() ?? []);
    if (method === 'getMe') return ok({ username: 'taskbot', first_name: 'TaskBot' });
    if (method === 'sendMessage') { sent.push(body); return ok({}); }
    return ok({});
  }));
  const plugin = taskNotifications({ TELEGRAM_BOT_TOKEN: 't', DEEPSEEK_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const call = async (action: string) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ userId: 'u1', action }))]), {
      url: '/api/task-notifications/telegram', method: 'POST',
      headers: { host: 'localhost:5173', 'x-taskflow-workspace': WS, 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    });
    let text = '';
    await handler(req, { writeHead: () => {}, end: (data?: string) => { text = data ?? ''; } }, vi.fn());
    return text ? JSON.parse(text) : undefined;
  };
  /** Serves one batch of updates and waits until the bot has replied `count` times in total. */
  const serve = async (batch: unknown[], count: number) => {
    batches.push(batch);
    await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(3000); expect(sent).toHaveLength(count); }, { timeout: 8000, interval: 10 });
  };
  return { call, serve, deepseek };
}

const lastTurn = (body: any) => body.messages.at(-1).content as string;
const allText = (body: any) => body.messages.map((message: any) => message.content).join('\n');

it('knows a member right after they link, without the old unlinked turns', async () => {
  const { call, serve, deepseek } = await setup(false);
  await serve([ask(1, 'บอท งานแรกของฉัน')], 1);
  expect(lastTurn(deepseek[0])).not.toContain('TaskFlow: A');

  const { url } = await call('connect');
  const code = new URL(url).searchParams.get('start');
  await serve([{ update_id: 2, message: { message_id: 2, chat: { id: ME, type: 'private' }, from: { id: ME, first_name: 'Pertuch' }, text: `/start ${code}` } }], 1);
  await serve([ask(3, 'บอท งานที่สองของฉัน')], 2);

  expect(lastTurn(deepseek[1])).toContain(`id:${ME} (TaskFlow: A)`);
  expect(allText(deepseek[1])).not.toContain('งานแรกของฉัน');
});

it('forgets a member right after they unlink', async () => {
  const { call, serve, deepseek } = await setup(true);
  await serve([ask(1, 'บอท งานแรกของฉัน')], 1);
  expect(lastTurn(deepseek[0])).toContain('(TaskFlow: A)');

  expect(await call('clear')).toEqual({ configured: false });
  await serve([ask(2, 'บอท งานที่สองของฉัน')], 2);

  expect(lastTurn(deepseek[1])).not.toContain('TaskFlow: A');
  expect(allText(deepseek[1])).not.toContain('งานแรกของฉัน');
});
