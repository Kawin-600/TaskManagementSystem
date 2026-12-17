// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { aiConfigFromEnv, askAi, chatComplete } from '../aiClient';

const env = { AIMIAN_ASSISTANT_ID: 'bot/a', AIMIAN_API_KEY: 'secret' };
const config = aiConfigFromEnv(env)!;
afterEach(() => vi.unstubAllGlobals());

it('requires both credentials and rejects malformed endpoints', () => {
  expect(aiConfigFromEnv({})).toBeNull();
  expect(aiConfigFromEnv({ AIMIAN_API_KEY: 'k' })).toBeNull();
  expect(aiConfigFromEnv({ ...env, AIMIAN_BASE_URL: 'file:///tmp' })).toBeNull();
});

it('never treats pending approval as a successful answer', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'awaiting_approval', content: 'ok' })));
  await expect(askAi(config, [], { max_tokens: 32, timeoutMs: 1000 })).rejects.toThrow();
  expect(fetch).toHaveBeenCalledWith('http://127.0.0.1:4000/v1/assistants/bot%2Fa/run',
    expect.objectContaining({ redirect: 'error', headers: expect.objectContaining({ 'X-Aimian-Api-Key': 'secret' }) }));
});

it('rejects unknown readers and hides upstream error bodies', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({status:'completed',content:'{"read":"write"}'}))
    .mockResolvedValueOnce(new Response('secret', {status:403})));
  const complete = chatComplete(config, { max_tokens: 100 });
  await expect(complete([], [{ name:'search',description:'',parameters:{},run:vi.fn() }], 1000)).rejects.toThrow('Unknown');
  await expect(complete([], undefined, 1000)).rejects.toThrow(/^Aimian HTTP 403$/);
});

it('routes local Aimian to the host only inside Docker', () => {
  const docker = { ...env, TASKFLOW_DOCKER_LOCAL: '1' };
  expect(aiConfigFromEnv(docker)?.baseUrl).toBe('http://host.docker.internal:4000');
  expect(aiConfigFromEnv({ ...docker, AIMIAN_BASE_URL: 'https://ai.example.org/api/' })?.baseUrl).toBe('https://ai.example.org/api');
  expect(config.baseUrl).toBe('http://127.0.0.1:4000');
});
