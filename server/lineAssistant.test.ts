// @vitest-environment node
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
import { beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { lineAssistant } from './lineAssistant';

vi.mock('node:fs/promises', () => ({
  readdir: vi.fn(async () => ['12345678-1234-1234-1234-123456789abc.7531.line.json']),
  readFile: vi.fn(async () => JSON.stringify({ userId: `U${'a'.repeat(32)}` })),
}));

beforeEach(() => vi.restoreAllMocks());

it('passes only tasks visible to the linked LINE user to the AI', async () => {
  const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('deepseek')) {
      const request = JSON.parse(String(init.body));
      expect(request.messages[1].content).toContain('visible task');
      expect(request.messages[1].content).not.toContain('private task');
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
    }
    return { ok: true };
  });
  vi.stubGlobal('fetch', fetchMock);
  const plugin = lineAssistant({ LINE_CHANNEL_SECRET: 'secret', LINE_CHANNEL_ACCESS_TOKEN: 'token', AI_PROVIDER: 'deepseek', AI_API_KEY: 'key' }, {
    loadWorkspace: async () => ({
      [STORAGE_KEYS.users]: [{ id: 'u1', name: 'User', role: 'staff' }],
      [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'Project', memberIds: ['u1'] }, { id: 'p2', name: 'Other', memberIds: [] }],
      [STORAGE_KEYS.tasks]: [{ id: 't1', title: 'visible task', projectId: 'p1', assigneeId: 'u1', status: 'todo' }, { id: 't2', title: 'private task', projectId: 'p2', assigneeId: 'u1', status: 'todo' }],
    }),
  });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const body = JSON.stringify({ events: [{ type: 'message', message: { type: 'text', text: 'งานของฉัน' }, source: { type: 'user', userId: `U${'a'.repeat(32)}` }, replyToken: 'reply' }] });
  const req = Object.assign(Readable.from([Buffer.from(body)]), { url: '/api/line/webhook', method: 'POST', headers: { 'x-line-signature': createHmac('sha256', 'secret').update(body).digest('base64') } });
  const res = { writeHead: vi.fn(), end: vi.fn() };
  await handler(req, res, vi.fn());
  expect(res.writeHead).toHaveBeenCalledWith(200);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  vi.unstubAllGlobals();
});

it('answers a 1:1 LINE chat through the configured provider', async () => {
  const urls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url.includes('/chat/completions')) {
      urls.push(url);
      expect(JSON.parse(String(init.body))).not.toHaveProperty('thinking');
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) };
    }
    return { ok: true };
  }));
  const plugin = lineAssistant({ LINE_CHANNEL_SECRET: 'secret', LINE_CHANNEL_ACCESS_TOKEN: 'token', AI_PROVIDER: 'groq', AI_API_KEY: 'g' }, {
    loadWorkspace: async () => ({ [STORAGE_KEYS.users]: [{ id: 'u1', name: 'User', role: 'staff' }], [STORAGE_KEYS.projects]: [], [STORAGE_KEYS.tasks]: [] }),
  });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  const body = JSON.stringify({ events: [{ type: 'message', message: { type: 'text', text: 'hi' }, source: { type: 'user', userId: `U${'a'.repeat(32)}` }, replyToken: 'reply' }] });
  const req = Object.assign(Readable.from([Buffer.from(body)]), { url: '/api/line/webhook', method: 'POST', headers: { 'x-line-signature': createHmac('sha256', 'secret').update(body).digest('base64') } });
  await handler(req, { writeHead: vi.fn(), end: vi.fn() }, vi.fn());
  expect(urls).toEqual(['https://api.groq.com/openai/v1/chat/completions']);
  vi.unstubAllGlobals();
});
