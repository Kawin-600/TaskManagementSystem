// @vitest-environment node
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { taskNotifications } from '../taskNotifications';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A linked private chat (Telegram 555 ↔ TaskFlow u1) asking one question; returns the AI calls and the sent texts. */
async function askPrivately(env: Record<string, string>) {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-private-'));
  await writeFile(join(storageDir, `12345678-1234-1234-1234-123456789abc.${Buffer.from('u1').toString('hex')}.json`), JSON.stringify({ chatId: '555' }));
  const batches = [[{ update_id: 1, message: { message_id: 7, chat: { id: 555, type: 'private' }, from: { id: 555, first_name: 'A' }, text: 'งานฉันมีอะไรบ้าง' } }]];
  const aiCalls: { url: string; body: any }[] = [];
  const sent: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    const ok = (result: unknown) => ({ ok: true, status: 200, json: async () => ({ ok: true, result }) });
    if (url.includes('/chat/completions')) {
      aiCalls.push({ url, body });
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'คำตอบส่วนตัว' } }] }) };
    }
    if (url.endsWith('/getUpdates')) return ok(batches.shift() ?? []);
    if (url.endsWith('/getMe')) return ok({ username: 'taskbot' });
    if (url.endsWith('/sendMessage')) { sent.push(body); return ok({}); }
    return ok({});
  }));
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', ...env }, {
    groupAssistant: true, storageDir,
    loadWorkspace: async () => ({
      [STORAGE_KEYS.users]: [{ id: 'u1', name: 'User', role: 'staff' }],
      [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'Project', memberIds: ['u1'] }],
      [STORAGE_KEYS.tasks]: [{ id: 't1', title: 'visible task', projectId: 'p1', assigneeId: 'u1', status: 'todo' }],
    }),
  });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  return { aiCalls, sent };
}

it('answers a private chat through the configured provider', async () => {
  const { aiCalls, sent } = await askPrivately({ AI_PROVIDER: 'openai', AI_API_KEY: 'o-key' });
  expect(aiCalls).toHaveLength(1);
  expect(aiCalls[0].url).toBe('https://api.openai.com/v1/chat/completions');
  expect(aiCalls[0].body.model).toBe('gpt-4.1-mini');
  expect(aiCalls[0].body).not.toHaveProperty('thinking');
  expect(aiCalls[0].body.messages[1].content).toContain('visible task');
  expect(sent[0]).toMatchObject({ chat_id: 555, text: 'คำตอบส่วนตัว' });
});

it('answers through DeepSeek like any other provider', async () => {
  const { aiCalls } = await askPrivately({ AI_PROVIDER: 'deepseek', AI_API_KEY: 'd' });
  expect(aiCalls[0].url).toBe('https://api.deepseek.com/chat/completions');
  expect(aiCalls[0].body).toMatchObject({ model: 'deepseek-flash', thinking: { type: 'disabled' }, max_tokens: 1000 });
});

it('says AI is not set up without naming a provider', async () => {
  const { aiCalls, sent } = await askPrivately({});
  expect(aiCalls).toHaveLength(0);
  expect(sent[0].text).toContain('AI');
  expect(sent[0].text).not.toContain('DeepSeek');
});
