// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aiConfigFromEnv, askAi, chatComplete } from '../aiClient';
import type { LoopMessage, ToolDef } from '../aiToolLoop';

const echo: ToolDef = { name: 'echo', description: 'echo', parameters: { type: 'object' }, run: () => 'x' };

describe('aiConfigFromEnv', () => {
  it('uses the preset URL, model and label for a provider', () => {
    expect(aiConfigFromEnv({ AI_PROVIDER: 'openai', AI_API_KEY: 'k1' })).toMatchObject({ provider: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: 'k1', label: 'OpenAI' });
    expect(aiConfigFromEnv({ AI_PROVIDER: 'gemini', AI_API_KEY: 'k' })!.baseUrl).toBe('https://generativelanguage.googleapis.com/v1beta/openai');
    expect(aiConfigFromEnv({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'k' })!.baseUrl).toBe('https://api.anthropic.com/v1');
    expect(aiConfigFromEnv({ AI_PROVIDER: ' DeepSeek ', AI_API_KEY: 'k' })).toMatchObject({ provider: 'deepseek', model: 'deepseek-flash' });
  });
  it('does not read DEEPSEEK_API_KEY any more, and says what to set instead', () => {
    const warn = vi.fn();
    expect(aiConfigFromEnv({ DEEPSEEK_API_KEY: 'dk' }, warn)).toBeNull();
    expect(warn.mock.calls.join(' ')).toContain('AI_PROVIDER=deepseek');
    expect(warn.mock.calls.join(' ')).not.toContain('dk');
    expect(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', DEEPSEEK_API_KEY: 'dk' }, vi.fn())).toBeNull();
  });
  it('sets DeepSeek up like any other provider', () => {
    expect(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'dk' })).toMatchObject({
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
  it('does not guess the provider for an AI_API_KEY, so a key is never sent to the wrong company (I4)', () => {
    const warn = vi.fn();
    expect(aiConfigFromEnv({ AI_API_KEY: 'sk-openai' }, warn)).toBeNull();
    expect(warn.mock.calls.join(' ')).toContain('AI_PROVIDER');
  });
  it('warns instead of crashing for provider names like constructor (M5)', () => {
    const warn = vi.fn();
    expect(aiConfigFromEnv({ AI_PROVIDER: 'constructor', AI_API_KEY: 'k' }, warn)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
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
    await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'dk' })!, { temperature: 0.2, max_tokens: 10 })([{ role: 'user', content: 'q' }], undefined, 1000);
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

  it('on 400 drops JSON mode first and keeps the tools, then drops the tools', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const calls = stub([{ status: 400, body: { error: { message: 'json_object unsupported' } } }, { status: 400, body: { error: { message: 'tools unsupported' } } }]);
    const reply = await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'groq', AI_API_KEY: 'g' })!, { temperature: 0, max_tokens: 5, json: true })([{ role: 'user', content: 'q' }], [echo], 1000);
    expect(reply.content).toBe('ok');
    expect(calls).toHaveLength(3);
    expect(calls[1].body).not.toHaveProperty('response_format');
    expect(calls[1].body.tools[0].function.name).toBe('echo');
    expect(calls[2].body).not.toHaveProperty('tools');
    expect(warn.mock.calls.join(' ')).toContain('tools unsupported');
    warn.mockRestore();
  });

  it('a tools-only 400 stops after JSON mode works', async () => {
    const calls = stub([{ status: 400 }]);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'groq', AI_API_KEY: 'g' })!, { temperature: 0, max_tokens: 5, json: true })([{ role: 'user', content: 'q' }], undefined, 1000);
    expect(calls).toHaveLength(2);
    expect(calls[1].body).not.toHaveProperty('response_format');
  });

  it('sends Claude no temperature and no json_object, but keeps tools (C1, I1)', async () => {
    const calls = stub([]);
    await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'a' })!, { temperature: 0.2, max_tokens: 5, json: true })([{ role: 'user', content: 'q' }], [echo], 1000);
    expect(calls).toHaveLength(1);
    expect(calls[0].body).not.toHaveProperty('temperature');
    expect(calls[0].body).not.toHaveProperty('response_format');
    expect(calls[0].body.tools).toHaveLength(1);
  });

  it('flattens earlier tool calls into plain text when no tools are sent (I2)', async () => {
    const calls = stub([]);
    await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'd' })!, { temperature: 0, max_tokens: 5 })([
      { role: 'system', content: 's' }, { role: 'user', content: 'q' },
      { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search_tasks', arguments: '{"query":"x"}' } }] },
      { role: 'tool', tool_call_id: 'c1', content: '{"total":0}' },
      { role: 'user', content: 'ตอบเลย' },
    ], undefined, 1000);
    const sent = calls[0].body.messages;
    expect(sent.some((m: any) => m.role === 'tool' || m.tool_calls)).toBe(false);
    expect(JSON.stringify(sent)).toContain('search_tasks');
    expect(JSON.stringify(sent)).toContain('{\\"total\\":0}');
    expect(sent.at(-1)).toEqual({ role: 'user', content: expect.stringContaining('ตอบเลย') });
  });

  it('keeps tool history as it is while tools are sent', async () => {
    const calls = stub([]);
    const history: LoopMessage[] = [{ role: 'user', content: 'q' }, { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'echo', arguments: '{}' } }] }, { role: 'tool', tool_call_id: 'c1', content: 'x' }];
    await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'd' })!, { temperature: 0, max_tokens: 5 })(history, [echo], 1000);
    expect(calls[0].body.messages).toEqual(history);
  });

  it('throws on other errors without putting the key in the message', async () => {
    stub([{ status: 401, body: { error: { message: 'bad key secret-123' } } }]);
    const run = chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'openai', AI_API_KEY: 'secret-123' })!, { temperature: 0, max_tokens: 5 })([{ role: 'user', content: 'q' }], undefined, 1000);
    await expect(run).rejects.toThrow(/401/);
    await expect(run).rejects.not.toThrow(/secret-123/);
  });

  it('removes Chinese characters and punctuation from answers', async () => {
    stub([{ status: 200, body: { choices: [{ message: { role: 'assistant', content: 'งานนี้已经เสร็จแล้ว，ครับ。 ส่ง：พรุ่งนี้' } }] } }]);
    const reply = await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'd' })!, { temperature: 0, max_tokens: 5 })([{ role: 'user', content: 'q' }], undefined, 1000);
    expect(reply.content).toBe('งานนี้เสร็จแล้ว, ครับ. ส่ง: พรุ่งนี้');
  });

  it('keeps tool calls untouched and leaves answers without Chinese as they are', async () => {
    const call = { id: 'c1', type: 'function' as const, function: { name: 'search_tasks', arguments: '{"query":"ทดสอบ"}' } };
    stub([{ status: 200, body: { choices: [{ message: { role: 'assistant', content: null, tool_calls: [call] } }] } }, { status: 200, body: { choices: [{ message: { role: 'assistant', content: 'ปกติ  มี 2 ช่องว่าง\nบรรทัดใหม่' } }] } }]);
    const complete = chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'd' })!, { temperature: 0, max_tokens: 5 });
    expect((await complete([{ role: 'user', content: 'q' }], [echo], 1000)).tool_calls).toEqual([call]);
    expect((await complete([{ role: 'user', content: 'q' }], undefined, 1000)).content).toBe('ปกติ  มี 2 ช่องว่าง\nบรรทัดใหม่');
  });

  it('tells the AI not to write Chinese in the system message', async () => {
    const calls = stub([]);
    const messages = [{ role: 'system', content: 'กฎ' }, { role: 'user', content: 'q' }];
    await chatComplete(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'd' })!, { temperature: 0, max_tokens: 5 })(messages, undefined, 1000);
    expect(calls[0].body.messages[0].content).toMatch(/^กฎ\n.*ห้ามใช้อักษรจีน/s);
    expect(messages[0].content).toBe('กฎ');
  });

  it('askAi sends no temperature unless asked, as the old 1:1 calls did (M1)', async () => {
    const calls = stub([]);
    await askAi(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'd' })!, [{ role: 'user', content: 'q' }], { max_tokens: 5, timeoutMs: 1000 });
    expect(calls[0].body).not.toHaveProperty('temperature');
  });

  it('askAi returns the trimmed text', async () => {
    stub([{ status: 200, body: { choices: [{ message: { role: 'assistant', content: '  hi  ' } }] } }]);
    expect(await askAi(aiConfigFromEnv({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'd' })!, [{ role: 'user', content: 'q' }], { max_tokens: 5, timeoutMs: 1000 })).toBe('hi');
  });
});
