// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { taskNotifications } from '../taskNotifications';

afterEach(() => { vi.unstubAllGlobals(); });

const workspace = {
  [STORAGE_KEYS.users]: [
    { id: 'u1', name: 'Admin', role: 'admin' }, { id: 'u2', name: 'Sup', role: 'supervisor' }, { id: 'u3', name: 'Exec', role: 'executive' },
  ],
  [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }],
  [STORAGE_KEYS.tasks]: [],
};

async function setup(withWorkspace = true, sheetUpdates?: any) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, result: { username: 'taskbot' } }) })));
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-api-'));
  const groupFile = join(storageDir, 'ai-groups.json');
  await writeFile(groupFile, JSON.stringify({ '-1': { name: 'ทีม', projectIds: ['p1'] } }));
  const plugin = taskNotifications({ TELEGRAM_BOT_TOKEN: 't' }, { groupAssistant: true, storageDir, sheetUpdates, ...(withWorkspace ? { loadWorkspace: async () => workspace } : {}) });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const call = async (body: Record<string, unknown>) => {
    const raw = JSON.stringify(body);
    const req = Object.assign(Readable.from([Buffer.from(raw)]), {
      url: '/api/task-notifications/telegram', method: 'POST',
      headers: { host: 'localhost:5173', 'x-taskflow-workspace': '123e4567-e89b-42d3-a456-426614174000', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    });
    let status = 0; let text = '';
    const res = { writeHead: (code: number) => { status = code; }, end: (data?: string) => { text = data ?? ''; } };
    await handler(req, res, vi.fn());
    return { status, body: text ? JSON.parse(text) : undefined };
  };
  return { call, groupFile };
}

it('rejects non-admins for every group action', async () => {
  const { call, groupFile } = await setup();
  const before = await readFile(groupFile, 'utf8');
  for (const userId of ['u2', 'u3', 'nobody']) {
    for (const action of ['group-status', 'group-connect', 'group-remove', 'group-projects']) {
      const result = await call({ userId, action, groupId: '-1', projectIds: ['p2'] });
      expect([userId, action, result.status]).toEqual([userId, action, 403]);
    }
  }
  expect(await readFile(groupFile, 'utf8')).toBe(before);
});

it('is unavailable without the workspace', async () => {
  const { call } = await setup(false);
  expect(await call({ userId: 'u1', action: 'group-status' })).toEqual({ status: 503, body: { error: 'group_service_unavailable' } });
});

it('links projects and reports them with members and project choices', async () => {
  const { call, groupFile } = await setup();
  expect(await call({ userId: 'u1', action: 'group-projects', groupId: '-1', projectIds: ['p2', 'missing', 'p2'] })).toEqual({ status: 200, body: { projectIds: ['p2'] } });
  const status = await call({ userId: 'u1', action: 'group-status' });
  expect(status.status).toBe(200);
  expect(status.body.groups[0]).toMatchObject({ id: '-1', name: 'ทีม', managedByEnv: false, projectIds: ['p2'], memberCount: null, members: [] });
  expect(status.body.projects).toEqual([{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }]);
  expect(JSON.parse(await readFile(groupFile, 'utf8'))['-1'].projectIds).toEqual(['p2']);
});

it('rejects project links for an unknown group', async () => {
  const { call } = await setup();
  expect((await call({ userId: 'u1', action: 'group-projects', groupId: '-5', projectIds: ['p1'] })).status).toBe(400);
  expect((await call({ userId: 'u1', action: 'group-projects', groupId: '-1', projectIds: 'p1' })).status).toBe(400);
});

it('removing a group forgets its links', async () => {
  const { call, groupFile } = await setup();
  expect(await call({ userId: 'u1', action: 'group-remove', groupId: '-1' })).toEqual({ status: 200, body: { removed: true } });
  expect(JSON.parse(await readFile(groupFile, 'utf8'))).toEqual({});
});

it('does not keep an env group connected after it is removed from the environment', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, result: {} }) })));
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-api-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-9': { name: 'Env', projectIds: ['p1'], fromEnv: true } }));
  const plugin = taskNotifications({ TELEGRAM_BOT_TOKEN: 't' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ userId: 'u1', action: 'group-status' }))]), {
    url: '/api/task-notifications/telegram', method: 'POST',
    headers: { host: 'localhost:5173', 'x-taskflow-workspace': '123e4567-e89b-42d3-a456-426614174000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  let text = '';
  await handler(req, { writeHead: vi.fn(), end: (data?: string) => { text = data ?? ''; } }, vi.fn());
  expect(JSON.parse(text).groups).toEqual([]);
});

it('keeps env group links across restarts while the env still lists it', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, result: {} }) })));
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-api-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-9': { name: 'Env', projectIds: ['p1'], fromEnv: true } }));
  const plugin = taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: '-9' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ userId: 'u1', action: 'group-status' }))]), {
    url: '/api/task-notifications/telegram', method: 'POST',
    headers: { host: 'localhost:5173', 'x-taskflow-workspace': '123e4567-e89b-42d3-a456-426614174000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  let text = '';
  await handler(req, { writeHead: vi.fn(), end: (data?: string) => { text = data ?? ''; } }, vi.fn());
  expect(JSON.parse(text).groups).toMatchObject([{ id: '-9', managedByEnv: true, projectIds: ['p1'] }]);
});

it('backs off after Telegram refuses a group instead of retrying on every status poll', async () => {
  let adminCalls = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url.endsWith('/getChatAdministrators')) { adminCalls += 1; return { ok: false, json: async () => ({ ok: false }) }; }
    return { ok: true, json: async () => ({ ok: true, result: {} }) };
  }));
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-api-'));
  const plugin = taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: '-9' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  for (let i = 0; i < 3; i += 1) {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ userId: 'u1', action: 'group-status' }))]), {
      url: '/api/task-notifications/telegram', method: 'POST',
      headers: { host: 'localhost:5173', 'x-taskflow-workspace': '123e4567-e89b-42d3-a456-426614174000', 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    });
    await handler(req, { writeHead: vi.fn(), end: vi.fn() }, vi.fn());
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  expect(adminCalls).toBe(1);
});

it('only links project ids that also survive a reload', async () => {
  const { call, groupFile } = await setup();
  workspace[STORAGE_KEYS.projects].push({ id: 'bad id!', name: 'Bad' });
  try {
    expect(await call({ userId: 'u1', action: 'group-projects', groupId: '-1', projectIds: ['bad id!', 'p1'] })).toEqual({ status: 200, body: { projectIds: ['p1'] } });
    expect(JSON.parse(await readFile(groupFile, 'utf8'))['-1'].projectIds).toEqual(['p1']);
    expect((await call({ userId: 'u1', action: 'group-status' })).body.projects.map((p: { id: string }) => p.id)).toEqual(['p1', 'p2']);
  } finally { workspace[STORAGE_KEYS.projects].pop(); }
});

it('reports the linked TaskFlow user of each known member', async () => {
  const { call, groupFile } = await setup();
  const dir = groupFile.slice(0, -'ai-groups.json'.length);
  await writeFile(join(dir, `123e4567-e89b-42d3-a456-426614174000.${Buffer.from('u2').toString('hex')}.json`), JSON.stringify({ chatId: '11' }));
  await writeFile(join(dir, 'group-members.json'), JSON.stringify({ '-1': [
    { id: 11, name: 'Alice', status: 'member', firstSeen: 0, lastSeen: 0 }, { id: 12, name: 'Guest', status: 'member', firstSeen: 0, lastSeen: 0 },
  ] }));
  const status = await call({ userId: 'u1', action: 'group-status' });
  expect(status.body.groups[0].members).toEqual([
    { id: 11, name: 'Alice', status: 'member', taskflowName: 'Sup' },
    { id: 12, name: 'Guest', status: 'member', taskflowName: null },
  ]);
});

it('removing a group forgets its chat log key, and a forget failure does not break removal', async () => {
  const forget = vi.fn(async () => { throw new Error('disk'); });
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { call, groupFile } = await setup(true, { record: vi.fn(), forget, canSummarize: vi.fn(), summarize: vi.fn(), confirm: vi.fn() });
  expect(await call({ userId: 'u1', action: 'group-remove', groupId: '-1' })).toEqual({ status: 200, body: { removed: true } });
  expect(forget).toHaveBeenCalledWith('telegram:-1');
  expect(JSON.parse(await readFile(groupFile, 'utf8'))).toEqual({});
  error.mockRestore();
});
