// @vitest-environment node
import { createHmac } from 'node:crypto';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, expect, it, vi } from 'vitest';
import { lineAssistant } from '../lineAssistant';

const G = `C${'a'.repeat(32)}`;
const U1 = `U${'1'.repeat(32)}`;
const U2 = `U${'2'.repeat(32)}`;
const env = { LINE_CHANNEL_SECRET: 'secret', LINE_CHANNEL_ACCESS_TOKEN: 'token', AI_PROVIDER: 'deepseek', AI_API_KEY: 'key' };
const workspace = {
  taskflow_v2_users: [{ id: 'admin', name: 'Admin', role: 'admin' }],
  taskflow_v2_projects: [],
  taskflow_v2_tasks: [],
};

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function setup() {
  const storageDir = await mkdtemp(join(tmpdir(), 'line-webhook-'));
  const plugin = lineAssistant(env, { loadWorkspace: async () => workspace, storageDir });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  return { storageDir, handler };
}

const request = (url: string, body: string, extra: { headers?: Record<string, string>; remoteAddress?: string; method?: string } = {}) =>
  Object.assign(Readable.from([Buffer.from(body)]), {
    url, method: extra.method ?? 'POST', headers: { host: 'localhost:5173', ...extra.headers },
    socket: { remoteAddress: extra.remoteAddress ?? '127.0.0.1' },
  });
const signed = (body: string) => request('/api/line/webhook', body, { headers: { 'x-line-signature': createHmac('sha256', 'secret').update(body).digest('base64') } });
const response = () => ({ writeHead: vi.fn(), end: vi.fn() });

it('mixed webhook body', async () => {
  const { storageDir, handler } = await setup();
  const log: string[] = [];
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    log.push(String(url));
    if (url.includes('deepseek')) return { ok: true, json: async () => ({ choices: [{ message: { content: 'one-to-one answer' } }] }) };
    if (url.includes('/member/')) throw new Error('profile lookup failed');
    if (url.endsWith('/summary')) return { ok: true, json: async () => ({ groupName: 'ทีมงาน' }) };
    if (url.endsWith('/members/count')) return { ok: true, json: async () => ({ count: 2 }) };
    if (url.endsWith('message/reply')) return { ok: true, json: async () => ({ sentMessages: [{ id: `s${log.length}` }] }), body: init.body };
    return { ok: true, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});

  // Get a connect code through the admin endpoint (this also loads the empty groups file).
  const adminRes = response();
  await handler(request('/api/line/groups', JSON.stringify({ action: 'group-connect', userId: 'admin' })), adminRes, vi.fn());
  expect(adminRes.writeHead).toHaveBeenCalledWith(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  const { command } = JSON.parse(adminRes.end.mock.calls[0][0]);
  // A directory in place of the groups file makes the connect event's save fail outside the service's own catches.
  await mkdir(join(storageDir, 'line-groups.json'));

  const body = JSON.stringify({ events: [
    { type: 'message', replyToken: 'rt-group-1', source: { type: 'group', groupId: G, userId: U1 }, message: { type: 'text', id: '1', text: command, quoteToken: 'q1' } },
    { type: 'message', replyToken: 'rt-user', source: { type: 'user', userId: U2 }, message: { type: 'text', id: '2', text: 'งานของฉัน' } },
    { type: 'message', replyToken: 'rt-group-2', source: { type: 'group', groupId: G, userId: U1 }, message: { type: 'text', id: '3', text: '/members', quoteToken: 'q3' } },
  ] });
  const res = response();
  res.writeHead.mockImplementation(() => { log.push('writeHead'); });
  await handler(signed(body), res, vi.fn());

  expect(res.writeHead).toHaveBeenCalledWith(200);
  expect(log[0]).toBe('writeHead');
  const replies = fetchMock.mock.calls.filter(([url]) => String(url).endsWith('message/reply')).map(([, init]) => JSON.parse(String(init!.body)));
  // The failed connect is rolled back, so the later /members in that group stays silent; the 1:1 chat is still answered.
  expect(replies.map((reply) => reply.replyToken)).toEqual(['rt-user']);
  expect(replies[0].messages[0].text).toBe('one-to-one answer');
  expect(console.error).toHaveBeenCalledWith('LINE webhook event failed', expect.any(Error));
});

/** Connects G through the admin API and a webhook body; `deepseek` answers group (2500-token) and 1:1 AI calls. */
async function connectedGroup(groupAi: () => Promise<string>) {
  const { handler } = await setup();
  const fetchMock = vi.fn(async (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(String(init.body)) : {};
    if (url.includes('deepseek')) {
      const content = body.max_tokens === 2500 ? await groupAi() : 'one-to-one answer';
      return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
    }
    if (url.includes('/member/')) return { ok: true, json: async () => ({ displayName: 'Somchai' }) };
    if (url.endsWith('/summary')) return { ok: true, json: async () => ({ groupName: 'ทีมงาน' }) };
    if (url.endsWith('/members/count')) return { ok: true, json: async () => ({ count: 2 }) };
    if (url.endsWith('/info')) return { ok: true, json: async () => ({ displayName: 'TaskBot' }) };
    if (url.endsWith('message/reply')) return { ok: true, json: async () => ({ sentMessages: body.messages.map((_: unknown, i: number) => ({ id: `${body.replyToken}-${i}` })) }) };
    return { ok: true, json: async () => ({}) };
  });
  vi.stubGlobal('fetch', fetchMock);
  const adminRes = response();
  await handler(request('/api/line/groups', JSON.stringify({ action: 'group-connect', userId: 'admin' })), adminRes, vi.fn());
  const { command } = JSON.parse(adminRes.end.mock.calls[0][0]);
  await handler(signed(JSON.stringify({ events: [
    { type: 'message', replyToken: 'rt-connect', source: { type: 'group', groupId: G, userId: U1 }, message: { type: 'text', id: '0', text: command, quoteToken: 'q0' } },
  ] })), response(), vi.fn());
  const replyTokens = () => fetchMock.mock.calls.filter(([url]) => String(url).endsWith('message/reply')).map(([, init]) => JSON.parse(String(init!.body)).replyToken);
  expect(replyTokens()).toEqual(['rt-connect']);
  return { handler, replyTokens };
}

const groupText = (replyToken: string, text: string) =>
  ({ type: 'message', replyToken, source: { type: 'group', groupId: G, userId: U1 }, message: { type: 'text', id: replyToken, text, quoteToken: `q-${replyToken}` } });

it('a slow group answer does not hold up a 1:1 reply in the same webhook body', async () => {
  let release!: (value: string) => void;
  const groupAi = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));
  const { handler, replyTokens } = await connectedGroup(groupAi);
  const done = handler(signed(JSON.stringify({ events: [
    groupText('rt-group', 'บอท สรุปงาน'),
    { type: 'message', replyToken: 'rt-user', source: { type: 'user', userId: U2 }, message: { type: 'text', id: '2', text: 'งานของฉัน' } },
  ] })), response(), vi.fn());
  await vi.waitFor(() => expect(replyTokens()).toContain('rt-user'));
  expect(groupAi).toHaveBeenCalled();
  expect(replyTokens()).not.toContain('rt-group');
  release('group answer');
  await done;
  expect(replyTokens()).toEqual(['rt-connect', 'rt-user', 'rt-group']);
});

it('keeps the order of events from the same group', async () => {
  let release!: (value: string) => void;
  const groupAi = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));
  const { handler, replyTokens } = await connectedGroup(groupAi);
  const done = handler(signed(JSON.stringify({ events: [groupText('rt-ask', 'บอท สรุปงาน'), groupText('rt-clear', '/clearai')] })), response(), vi.fn());
  await vi.waitFor(() => expect(groupAi).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(replyTokens()).toEqual(['rt-connect']);
  release('group answer');
  await done;
  expect(replyTokens()).toEqual(['rt-connect', 'rt-ask', 'rt-clear']);
});

it('logs the error when a group admin action fails', async () => {
  const failure = new Error('db down');
  const plugin = lineAssistant(env, { loadWorkspace: async () => { throw failure; }, storageDir: await mkdtemp(join(tmpdir(), 'line-webhook-')) });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = response();
  await handler(request('/api/line/groups', JSON.stringify({ action: 'group-status', userId: 'admin' })), res, vi.fn());
  expect(res.writeHead).toHaveBeenCalledWith(500, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  expect(error).toHaveBeenCalledWith('LINE group admin action failed', failure);
});

it('/api/line/groups rejects non-local', async () => {
  const { handler } = await setup();
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  const res = response();
  await handler(request('/api/line/groups', JSON.stringify({ action: 'group-status', userId: 'admin' }), { remoteAddress: '8.8.8.8' }), res, vi.fn());
  expect(res.writeHead).toHaveBeenCalledWith(403, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  expect(fetchMock).not.toHaveBeenCalled();
});

it('/api/line/groups checks the method, size and JSON', async () => {
  const { handler } = await setup();
  const statusOf = async (req: ReturnType<typeof request>) => { const res = response(); await handler(req, res, vi.fn()); return res.writeHead.mock.calls[0][0]; };
  expect(await statusOf(request('/api/line/groups', '', { method: 'GET' }))).toBe(405);
  expect(await statusOf(request('/api/line/groups', 'x'.repeat(64 * 1024 + 1)))).toBe(413);
  expect(await statusOf(request('/api/line/groups', '{bad'))).toBe(400);
  expect(await statusOf(request('/api/line/groups', JSON.stringify({ action: 'group-status', userId: 'nobody' })))).toBe(403);
});
