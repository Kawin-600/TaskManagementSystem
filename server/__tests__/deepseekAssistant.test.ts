// @vitest-environment node
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deepseekAssistant } from '../deepseekAssistant';

function setup(key?: string) {
  let handler: any;
  const plugin = deepseekAssistant(key);
  const configure = plugin.configureServer as (server: unknown) => void;
  configure({ middlewares: { use: (value: unknown) => { handler = value; } } });
  return async (body: unknown) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      url: '/api/task-assistant', method: 'POST', headers: { 'content-type': 'application/json' },
      socket: { remoteAddress: '127.0.0.1' },
    });
    let status = 0;
    let result: any;
    const res = { writeHead: (value: number) => { status = value; }, end: (value: string) => { result = JSON.parse(value); } };
    await handler(req, res, vi.fn());
    return { status, result };
  };
}

describe('DeepSeek assistant endpoint', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends a system instruction and conversation to DeepSeek without exposing the key in its response', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ model: 'deepseek-flash', choices: [{ message: { content: ' ตอบแล้ว ' } }] }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = await setup('test-key')({ prompt: 'งานวันนี้', history: [{ role: 'user', text: 'สวัสดี' }, { role: 'model', text: 'สวัสดีครับ' }] });
    expect(response).toEqual({ status: 200, result: { text: 'ตอบแล้ว', model: 'deepseek-flash' } });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.deepseek.com/chat/completions');
    expect(options.headers.Authorization).toBe('Bearer test-key');
    expect(JSON.parse(options.body)).toMatchObject({ model: 'deepseek-flash', messages: [
      { role: 'system' }, { role: 'user', content: 'สวัสดี' }, { role: 'assistant', content: 'สวัสดีครับ' }, { role: 'user', content: 'งานวันนี้' },
    ] });
  });

  it('returns a fallback error when the key is missing or the provider fails', async () => {
    expect((await setup()({ prompt: 'งาน' })).result.error).toBe('missing_key');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }));
    expect(await setup('bad-key')({ prompt: 'งาน' })).toEqual({ status: 502, result: { error: 'deepseek_error', status: 401 } });
  });
});
