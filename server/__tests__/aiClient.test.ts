// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiConfigFromEnv, askAi, chatComplete } from '../aiClient';
import type { ToolDef } from '../aiToolLoop';

const echo: ToolDef = { name: 'echo', description: 'echo', parameters: { type: 'object' }, run: () => 'x' };

describe('aiConfigFromEnv', () => {
  it('uses the preset URL, model and label for a provider', () => {
    expect(aiConfigFromEnv({ AI_PROVIDER: 'openai', AI_API_KEY: 'k1' })).toMatchObject({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k1', label: 'OpenAI' });
    expect(aiConfigFromEnv({ AI_PROVIDER: 'gemini', AI_API_KEY: 'k' })!.baseUrl).toBe('https://generativelanguage.googleapis.com/v1beta/openai');
    expect(aiConfigFromEnv({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'k' })!.baseUrl).toBe('https://api.anthropic.com/v1');
    expect(aiConfigFromEnv({ AI_PROVIDER: ' DeepSeek ', AI_API_KEY: 'k' })).toMatchObject({ provider: 'deepseek', model: 'deepseek-flash' });
  });
  it('keeps an existing DEEPSEEK_API_KEY setup working', () => {
    expect(aiConfigFromEnv({ DEEPSEEK_API_KEY: 'dk' })).toMatchObject({
      provider: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: 'dk', extraBody: { thinking: { type: 'disabled' } },
    });
  });
  it('lets AI_MODEL and AI_BASE_URL override the preset', () => {
    expect(aiConfigFromEnv({ AI_PROVIDER: 'openai', AI_API_KEY: 'k', AI_MODEL: 'gpt-x', AI_BASE_URL: 'https://proxy/v1/' })).toMatchObject({ model: 'gpt-x', baseUrl: 'https://proxy/v1' });
  });
  it('gives null with a warning for an unknown provider, a missing key or an incomplete custom', () => {
    const warn = vi.fn();
    expect(aiConfigFromEnv({ AI_PROVIDER: 'nope', AI_API_KEY: 'k' }, warn)).toBeNull();
    expect(aiConfigFromEnv({ AI_PROVIDER: 'openai' }, warn)).toBeNull();
    expect(aiConfigFromEnv({ AI_PROVIDER: 'custom', AI_API_KEY: 'k', AI_MODEL: 'm' }, warn)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls.join(' ')).not.toContain('k1');
    expect(aiConfigFromEnv({})).toBeNull();
  });
  it('needs no key for ollama', () => {
    expect(aiConfigFromEnv({ AI_PROVIDER: 'ollama' })).toMatchObject({ provider: 'ollama', apiKey: '' });
  });
});

describe('chatComplete', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  function stub(responses: Array<{ status: number; body?: object }>) {
    const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
      const r = responses.shift() ?? { status: 200, body: { choices: [{ message: { role: 'assistant', content: 'ok' } }] } };
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
    }));
    return calls;
  }

  it('sends DeepSeek its thinking field and other providers nothing extra', async () => {
    const calls = stub([]);
    await chatComplete(aiConfigFromEnv({ DEEPSEEK_API_KEY: 'dk' })!, { temperature: 0.2, max_tokens: 10 })([{ role: 'user', content: 'q' }], undefined, 1000);
    await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'openai', AI_API_KEY: 'ok' })!, { temperature: 0.2, max_tokens: 10, json: true })([{ role: 'user', content: 'q' }], [echo], 1000);
    expect(calls[0].url).toBe('https://api.deepseek.com/chat/completions');
    expect(calls[0].body).toMatchObject({ model: 'deepseek-flash', thinking: { type: 'disabled' }, temperature: 0.2, max_tokens: 10 });
    expect(calls[0].headers.Authorization).toBe('Bearer dk');
    expect(calls[1].url).toBe('https://api.openai.com/v1/chat/completions');
    expect(calls[1].body).not.toHaveProperty('thinking');
    expect(calls[1].body).toMatchObject({ response_format: { type: 'json_object' } });
    expect(calls[1].body.tools[0].function.name).toBe('echo');
  });

  it('sends no Authorization header without a key (ollama)', async () => {
    const calls = stub([]);
    await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'ollama' })!, { temperature: 0, max_tokens: 5 })([{ role: 'user', content: 'q' }], undefined, 1000);
    expect(calls[0].headers).not.toHaveProperty('Authorization');
  });

  it('retries once without tools and JSON mode when the provider rejects them with 400', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const calls = stub([{ status: 400, body: { error: { message: 'tools not supported' } } }]);
    const reply = await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'groq', AI_API_KEY: 'g' })!, { temperature: 0, max_tokens: 5, json: true })([{ role: 'user', content: 'q' }], [echo], 1000);
    expect(reply.content).toBe('ok');
    expect(calls).toHaveLength(2);
    expect(calls[1].body).not.toHaveProperty('tools');
    expect(calls[1].body).not.toHaveProperty('response_format');
    warn.mockRestore();
  });

  it('throws on other errors without putting the key in the message', async () => {
    stub([{ status: 401, body: { error: { message: 'bad key secret-123' } } }]);
    const run = chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'openai', AI_API_KEY: 'secret-123' })!, { temperature: 0, max_tokens: 5 })([{ role: 'user', content: 'q' }], undefined, 1000);
    await expect(run).rejects.toThrow(/401/);
    await expect(run).rejects.not.toThrow(/secret-123/);
  });

  it('askAi returns the trimmed text', async () => {
    stub([{ status: 200, body: { choices: [{ message: { role: 'assistant', content: '  hi  ' } }] } }]);
    expect(await askAi(aiConfigFromEnv({ DEEPSEEK_API_KEY: 'd' })!, [{ role: 'user', content: 'q' }], { max_tokens: 5, timeoutMs: 1000 })).toBe('hi');
  });
});
