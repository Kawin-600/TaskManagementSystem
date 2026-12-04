// @vitest-environment node
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiAssistant } from '../aiAssistant';
import { aiConfigFromEnv } from '../aiClient';

function setup(key?: string, options: { dockerLocal?: boolean; address?: string; host?: string; site?: string } = {}) {
  let handler: any;
  const plugin = aiAssistant(key ? aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: key }) : null, { dockerLocal: options.dockerLocal });
  const configure = plugin.configureServer as (server: unknown) => void;
  configure({ middlewares: { use: (value: unknown) => { handler = value; } } });
  return async (body: unknown) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      url: '/api/task-assistant', method: 'POST', headers: { 'content-type': 'application/json', host: options.host ?? 'localhost:3000', 'sec-fetch-site': options.site },
      socket: { remoteAddress: options.address ?? '127.0.0.1' },
    });
    let status = 0;
    let result: any;
    const res = { writeHead: (value: number) => { status = value; }, end: (value: string) => { result = JSON.parse(value); } };
    await handler(req, res, vi.fn());
    return { status, result };
  };
}

describe('AI assistant endpoint', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a system instruction and conversation to DeepSeek without exposing the key in its response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ model: 'deepseek-flash', choices: [{ message: { content: ' ตอบแล้ว ' } }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = await setup('test-key')({ prompt: 'งานวันนี้', history: [{ role: 'user', text: 'สวัสดี' }, { role: 'model', text: 'สวัสดีครับ' }] });
    expect(response).toEqual({ status: 200, result: { text: 'ตอบแล้ว', model: 'DeepSeek · deepseek-flash' } });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer test-key');
    expect(JSON.parse(options.body)).toMatchObject({ model: 'deepseek-flash', thinking: { type: 'disabled' }, max_tokens: 2048, messages: [
      { role: 'system' }, { role: 'user', content: 'สวัสดี' }, { role: 'assistant', content: 'สวัสดีครับ' }, { role: 'user', content: 'งานวันนี้' },
    ] });
  });

  it('returns a fallback error when the key is missing or the provider fails', async () => {
    expect((await setup()({ prompt: 'งาน' })).result.error).toBe('missing_key');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    expect(await setup('bad-key')({ prompt: 'งาน' })).toEqual({ status: 502, result: { error: 'ai_unavailable' } });
  });

  it('answers through another configured provider and names it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'ok' } }] }) });
    vi.stubGlobal('fetch', fetchMock);
    let handler: any;
    const plugin = aiAssistant(aiConfigFromEnv({ AI_PROVIDER: 'openai', AI_API_KEY: 'o-key' }));
    (plugin.configureServer as (server: unknown) => void)({ middlewares: { use: (value: unknown) => { handler = value; } } });
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ prompt: 'q' }))]), {
      url: '/api/task-assistant', method: 'POST', headers: { 'content-type': 'application/json', host: 'localhost:3000' }, socket: { remoteAddress: '127.0.0.1' },
    });
    let result: any;
    await handler(req, { writeHead: () => {}, end: (value: string) => { result = JSON.parse(value); } }, vi.fn());
    expect(result).toEqual({ text: 'ok', model: 'OpenAI · gpt-4.1-mini' });
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.openai.com/v1/chat/completions');
    expect(JSON.stringify(result)).not.toContain('o-key');
  });

  it('accepts local Docker requests while rejecting remote hosts and cross-site requests', async () => {
    const request = { prompt: 'งาน' };
    expect((await setup(undefined, { dockerLocal: true, address: '172.18.0.1' })(request)).status).toBe(503);
    expect((await setup(undefined, { address: '172.18.0.1' })(request)).status).toBe(403);
    expect((await setup(undefined, { dockerLocal: true, address: '172.18.0.1', host: 'example.com' })(request)).status).toBe(403);
    expect((await setup(undefined, { dockerLocal: true, address: '172.18.0.1', site: 'cross-site' })(request)).status).toBe(403);
  });
});
