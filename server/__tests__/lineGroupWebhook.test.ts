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
const env = { LINE_CHANNEL_SECRET: 'secret', LINE_CHANNEL_ACCESS_TOKEN: 'token', DEEPSEEK_API_KEY: 'key' };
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
  expect(replies.map((reply) => reply.replyToken)).toEqual(['rt-user', 'rt-group-2']);
  expect(replies[0].messages[0].text).toBe('one-to-one answer');
  expect(replies[1].messages[0]).toMatchObject({ quoteToken: 'q3' });
  expect(replies[1].messages[0].text).toContain('บอทรู้จักเฉพาะคนที่เคยพิมพ์ในกลุ่มหรือเข้ากลุ่มหลังบอท');
  expect(console.error).toHaveBeenCalled();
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
