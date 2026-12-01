// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { taskNotifications } from '../taskNotifications';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const workspace = {
  [STORAGE_KEYS.users]: [{ id: 'u1', name: 'A', role: 'admin' }, { id: 'u2', name: 'B', role: 'staff' }],
  [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }],
  [STORAGE_KEYS.tasks]: [
    { id: 't1', title: 'linked', projectId: 'p1', assigneeId: 'u2', status: 'todo' },
    { id: 't2', title: 'secret', projectId: 'p2', assigneeId: 'u1', status: 'todo' },
  ],
};

/** Starts the plugin with a fake Telegram/DeepSeek backend that serves `batches` from getUpdates. */
function fakeTelegram(batches: unknown[][], extra: Record<string, unknown> = {}) {
  const deepseekBodies: any[] = [];
  const sent: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    const ok = (result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
    if (url.includes('deepseek')) {
      deepseekBodies.push(body);
      return { ok: true, json: async () => ({ choices: [{ message: { content: 'คำตอบ' } }] }) };
    }
    const method = url.split('/').pop()!;
    if (method === 'getUpdates') return ok(batches.shift() ?? []);
    if (method === 'getMe') return ok({ username: 'taskbot', first_name: 'TaskBot' });
    if (method === 'sendMessage') { sent.push(body); return ok({}); }
    if (method in extra) return ok(extra[method]);
    return ok({});
  }));
  return { deepseekBodies, sent };
}

it('remembers group conversation, tells speakers apart and replies with Telegram HTML', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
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
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: String(group.id), DEEPSEEK_API_KEY: 'k' }, { groupAssistant: true, storageDir });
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

it('learns members and answers /members with chat ids', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  const group = { id: -100777, type: 'supergroup', title: 'ทีม' };
  const { sent } = fakeTelegram([[
    { update_id: 10, message: { message_id: 1, chat: group, from: { id: 11, first_name: 'Alice', username: 'alice' }, text: 'สวัสดี' } },
    { update_id: 11, message: { message_id: 2, chat: group, from: { id: 11, first_name: 'Alice' }, new_chat_members: [{ id: 33, first_name: 'Carol' }] } },
    { update_id: 12, chat_member: { chat: group, new_chat_member: { status: 'left', user: { id: 44, first_name: 'Dave' } } } },
    { update_id: 13, message: { message_id: 3, chat: group, from: { id: 22, first_name: 'Bob' }, text: '/members' } },
  ]], { getChatAdministrators: [{ status: 'creator', user: { id: 99, first_name: 'Owner' } }], getChatMemberCount: 5 });
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: String(group.id) }, { groupAssistant: true, storageDir });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });

  const text: string = sent[0].text;
  expect(text).toContain('จากทั้งหมด 5 คน');
  for (const id of [99, 11, 33, 22]) expect(text).toContain(`chat id: ${id}`);
  expect(text).not.toContain('chat id: 44');
  expect(text.indexOf('Owner')).toBeLessThan(text.indexOf('Alice'));
  await vi.waitFor(() => expect(existsSync(join(storageDir, 'group-members.json'))).toBe(true), { timeout: 2000, interval: 10 });
});

it('answers a name call with tasks of linked projects only', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-100123': { name: 'ทีม', projectIds: ['p1'] } }));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const { sent, deepseekBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 5, chat: group, from: { id: 11, first_name: 'Alice' }, text: 'บอท งานค้างมีอะไร' } },
  ]]);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', DEEPSEEK_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });

  const data = deepseekBodies[0].messages[1].content as string;
  expect(data).toContain('linked');
  expect(data).not.toContain('secret');
  expect(data).toContain('"chatId":11');
  expect(deepseekBodies[0].messages[0].content).not.toContain('linked');
  expect(deepseekBodies[0].messages.at(-1).content).toContain('งานค้างมีอะไร');
  expect(sent[0].reply_parameters.message_id).toBe(5);
});

it('ignores name words mid-sentence', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const { sent, deepseekBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 5, chat: group, from: { id: 11, first_name: 'Alice' }, text: 'ขอบคุณบอท' } },
  ]]);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: String(group.id), DEEPSEEK_API_KEY: 'k' }, { groupAssistant: true, storageDir });
  await vi.advanceTimersByTimeAsync(6000);
  expect(deepseekBodies).toHaveLength(0);
  expect(sent).toHaveLength(0);
});

it('moves a migrated group with its project links', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-1': { name: 'G', projectIds: ['p1'] } }));
  const { sent, deepseekBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 1, chat: { id: -1, type: 'group', title: 'G' }, from: { id: 11, first_name: 'Alice' }, migrate_to_chat_id: -1007 } },
    { update_id: 2, message: { message_id: 2, chat: { id: -1007, type: 'supergroup', title: 'G' }, from: { id: 11, first_name: 'Alice' }, text: 'บอท มีงานอะไร' } },
  ]]);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', DEEPSEEK_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });

  expect(deepseekBodies[0].messages[1].content).toContain('linked');
  const saved = JSON.parse(await readFile(join(storageDir, 'ai-groups.json'), 'utf8'));
  expect(Object.keys(saved)).toEqual(['-1007']);
  expect(saved['-1007'].projectIds).toEqual(['p1']);
});

it('maps group members to their linked TaskFlow users and keeps that data out of the system prompt', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  const ws = '123e4567-e89b-42d3-a456-426614174000';
  await writeFile(join(storageDir, `${ws}.${Buffer.from('u1').toString('hex')}.json`), JSON.stringify({ chatId: '9176079538' }));
  await writeFile(join(storageDir, `${ws}.${Buffer.from('u2').toString('hex')}.json`), JSON.stringify({ chatId: '8122652295' }));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-100123': { name: 'ทีม', projectIds: ['p1', 'p2'] } }));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const { sent, deepseekBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 1, chat: group, from: { id: 9176079538, first_name: 'Pertuch', last_name: 'Kogbang' }, text: 'สวัสดี' } },
    { update_id: 2, message: { message_id: 2, chat: group, from: { id: 5, first_name: 'Guest' }, text: 'hi' } },
    { update_id: 3, message: { message_id: 3, chat: group, from: { id: 8122652295, first_name: 'Robin', last_name: 'Bird' }, text: 'บอท งานของ Pertuch มีอะไร' } },
    { update_id: 4, message: { message_id: 4, chat: group, from: { id: 8122652295, first_name: 'Robin', last_name: 'Bird' }, text: '/members' } },
  ]]);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', DEEPSEEK_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(2), { timeout: 2000, interval: 10 });

  const [system, data] = deepseekBodies[0].messages;
  expect(system.role).toBe('system');
  expect(system.content).not.toContain('Pertuch');
  expect(system.content).not.toContain('linked');
  expect(data.role).toBe('user');
  const json = JSON.parse(data.content.slice(data.content.indexOf('{'), data.content.indexOf('\n\n')));
  expect(json.members).toEqual(expect.arrayContaining([
    { name: 'Pertuch Kogbang', chatId: 9176079538, taskflow: 'A' },
    { name: 'Robin Bird', chatId: 8122652295, taskflow: 'B' },
    { name: 'Guest', chatId: 5, taskflow: null },
  ]));
  expect(json.tasks.asker).toBe('B');
  expect(sent[1].text).toContain('Pertuch Kogbang — chat id: 9176079538 — TaskFlow: A');
  expect(sent[1].text).toContain('Guest — chat id: 5 — ยังไม่เชื่อม TaskFlow');
});
