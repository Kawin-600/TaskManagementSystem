// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { taskNotifications } from '../taskNotifications';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('remembers group conversation, tells speakers apart and replies with Telegram HTML', async () => {
  vi.useFakeTimers();
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const batches = [[
    { update_id: 1, message: { message_id: 1, chat: group, from: { id: 11, first_name: 'Alice', username: 'alice' }, text: 'พรุ่งนี้ประชุม 10 โมงนะ' } },
    { update_id: 2, message: { message_id: 2, chat: group, from: { id: 22, first_name: 'Bob' }, text: '@taskbot ใครนัดประชุม' } },
  ]];
  const deepseekBodies: any[] = [];
  const sent: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    const ok = (result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
    if (url.includes('deepseek')) {
      deepseekBodies.push(body);
      return { ok: true, json: async () => ({ choices: [{ message: { content: '[Bot]: **Alice** เป็นคนนัดครับ' } }] }) };
    }
    if (url.endsWith('/getUpdates')) return ok(batches.shift() ?? []);
    if (url.endsWith('/getMe')) return ok({ username: 'taskbot' });
    if (url.endsWith('/sendMessage')) { sent.push(body); return ok({}); }
    return ok({});
  }));
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: String(group.id), DEEPSEEK_API_KEY: 'k' }, { groupAssistant: true });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });

  expect(deepseekBodies).toHaveLength(1);
  const messages = deepseekBodies[0].messages;
  expect(messages[0].role).toBe('system');
  expect(messages[1].role).toBe('user');
  expect(messages[1].content).toContain('[Alice @alice id:11]: พรุ่งนี้ประชุม 10 โมงนะ');
  expect(messages[1].content).toContain('[Bob id:22]: ใครนัดประชุม');
  expect(messages[1].content).not.toContain('@taskbot');
  expect(sent[0]).toMatchObject({ chat_id: group.id, parse_mode: 'HTML', text: '<b>Alice</b> เป็นคนนัดครับ' });
  expect(sent[0].reply_parameters.message_id).toBe(2);
});
