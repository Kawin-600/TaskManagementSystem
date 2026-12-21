// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { taskNotifications } from '../taskNotifications';

afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const workspace = {
  [STORAGE_KEYS.users]: [{ id: 'u1', name: 'A', role: 'admin' }, { id: 'u2', name: 'B', role: 'staff' }],
  [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }],
  [STORAGE_KEYS.tasks]: [
    { id: 't1', title: 'linked', projectId: 'p1', assigneeId: 'u2', status: 'todo' },
    { id: 't2', title: 'secret', projectId: 'p2', assigneeId: 'u1', status: 'todo' },
  ],
};

/** Starts the plugin with a fake Telegram/Aimian backend that serves `batches` from getUpdates. */
function fakeTelegram(batches: unknown[][], extra: Record<string, unknown> = {}) {
  const aimianBodies: any[] = [];
  const sent: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    const ok = (result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
    if (url.includes('/run')) {
      aimianBodies.push(body);
      return { ok: true, json: async () => ({ status:'completed', content: 'คำตอบ' }) };
    }
    const method = url.split('/').pop()!;
    if (method === 'getUpdates') return ok(batches.shift() ?? []);
    if (method === 'getMe') return ok({ username: 'taskbot', first_name: 'TaskBot' });
    if (method === 'sendMessage') { sent.push(body); return ok({}); }
    if (method in extra) return ok(extra[method]);
    return ok({});
  }));
  return { aimianBodies, sent };
}

it('remembers group conversation, tells speakers apart and replies with Telegram HTML', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const batches = [[
    { update_id: 1, message: { message_id: 1, chat: group, from: { id: 11, first_name: 'Alice', username: 'alice' }, text: 'พรุ่งนี้ประชุม 10 โมงนะ' } },
    { update_id: 2, message: { message_id: 2, chat: group, from: { id: 22, first_name: 'Bob' }, text: '@taskbot ใครนัดประชุม' } },
  ]];
  const aimianBodies: any[] = [];
  const sent: any[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    const ok = (result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
    if (url.includes('/run')) {
      aimianBodies.push(body);
      return { ok: true, json: async () => ({ status:'completed', content: '[Bot]: **Alice** เป็นคนนัดครับ' }) };
    }
    if (url.endsWith('/getUpdates')) return ok(batches.shift() ?? []);
    if (url.endsWith('/getMe')) return ok({ username: 'taskbot' });
    if (url.endsWith('/sendMessage')) { sent.push(body); return ok({}); }
    return ok({});
  }));
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: String(group.id), AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });

  expect(aimianBodies).toHaveLength(1);
  const messages = aimianBodies[0].messages;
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
  const { sent, aimianBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 5, chat: group, from: { id: 11, first_name: 'Alice' }, text: 'บอท งานค้างมีอะไร' } },
  ]]);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });

  const data = aimianBodies[0].messages[1].content as string;
  expect(data).toContain('linked');
  expect(data).not.toContain('secret');
  expect(data).toContain('"chatId":11');
  expect(aimianBodies[0].messages[0].content).not.toContain('linked');
  expect(aimianBodies[0].messages.at(-1).content).toContain('งานค้างมีอะไร');
  expect(sent[0].reply_parameters.message_id).toBe(5);
});

it('ignores name words mid-sentence', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const { sent, aimianBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 5, chat: group, from: { id: 11, first_name: 'Alice' }, text: 'ขอบคุณบอท' } },
  ]]);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: String(group.id), AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir });
  await vi.advanceTimersByTimeAsync(6000);
  expect(aimianBodies).toHaveLength(0);
  expect(sent).toHaveLength(0);
});

it('moves a migrated group with its project links', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-1': { name: 'G', projectIds: ['p1'] } }));
  const { sent, aimianBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 1, chat: { id: -1, type: 'group', title: 'G' }, from: { id: 11, first_name: 'Alice' }, migrate_to_chat_id: -1007 } },
    { update_id: 2, message: { message_id: 2, chat: { id: -1007, type: 'supergroup', title: 'G' }, from: { id: 11, first_name: 'Alice' }, text: 'บอท มีงานอะไร' } },
  ]]);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });

  expect(aimianBodies[0].messages[1].content).toContain('linked');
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
  const { sent, aimianBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 1, chat: group, from: { id: 9176079538, first_name: 'Pertuch', last_name: 'Kogbang' }, text: 'สวัสดี' } },
    { update_id: 2, message: { message_id: 2, chat: group, from: { id: 5, first_name: 'Guest' }, text: 'hi' } },
    { update_id: 3, message: { message_id: 3, chat: group, from: { id: 8122652295, first_name: 'Robin', last_name: 'Bird' }, text: 'บอท งานของ Pertuch มีอะไร' } },
    { update_id: 4, message: { message_id: 4, chat: group, from: { id: 8122652295, first_name: 'Robin', last_name: 'Bird' }, text: '/members' } },
  ]]);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(2), { timeout: 2000, interval: 10 });

  const [system, data] = aimianBodies[0].messages;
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

it('/members is plain text, ignores other bots, is rate limited and reflects demotions and restricted leavers', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  await writeFile(join(storageDir, 'group-members.json'), JSON.stringify({ '-100777': [{ id: 1, name: 'Former', status: 'admin', firstSeen: 0, lastSeen: 0 }] }));
  const group = { id: -100777, type: 'supergroup', title: 'ทีม' };
  const batches: unknown[][] = [[
    { update_id: 1, message: { message_id: 1, chat: group, from: { id: 11, first_name: 'A*b*', last_name: '_c_' }, text: 'hi' } },
    { update_id: 2, chat_member: { chat: group, new_chat_member: { status: 'restricted', is_member: false, user: { id: 44, first_name: 'Restricted' } } } },
    { update_id: 3, message: { message_id: 3, chat: group, from: { id: 22, first_name: 'Bob' }, text: '/members@otherbot' } },
    { update_id: 4, message: { message_id: 4, chat: group, from: { id: 22, first_name: 'Bob' }, text: '/members@taskbot' } },
    { update_id: 5, message: { message_id: 5, chat: group, from: { id: 22, first_name: 'Bob' }, text: '/members' } },
  ]];
  const { sent } = fakeTelegram(batches, { getChatAdministrators: [], getChatMemberCount: 3 });
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', TELEGRAM_AI_GROUP_IDS: String(group.id) }, { groupAssistant: true, storageDir });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  await vi.advanceTimersByTimeAsync(3000);
  expect(sent).toHaveLength(1);
  expect(sent[0].parse_mode).toBeUndefined();
  expect(sent[0].reply_parameters.message_id).toBe(4);
  expect(sent[0].text).toContain('A*b* _c_ — chat id: 11');
  expect(sent[0].text).toContain('Former — chat id: 1');
  expect(sent[0].text).not.toContain('(แอดมิน)');
  expect(sent[0].text).not.toContain('Restricted');

  await vi.advanceTimersByTimeAsync(30000);
  batches.push([{ update_id: 6, message: { message_id: 6, chat: group, from: { id: 22, first_name: 'Bob' }, text: '/members' } }]);
  await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(3000); expect(sent).toHaveLength(2); }, { timeout: 8000, interval: 10 });
});

it('keeps handling updates when saving a migrated group fails', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  const groupFile = join(storageDir, 'ai-groups.json');
  await writeFile(groupFile, JSON.stringify({ '-1': { name: 'G', projectIds: ['p1'] } }));
  const batches: unknown[][] = [[{ update_id: 1, message: { message_id: 1, chat: { id: -1, type: 'group', title: 'G' }, from: { id: 11, first_name: 'A' }, text: 'hi' } }]];
  const { sent } = fakeTelegram(batches);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(3000); expect(batches).toHaveLength(0); }, { timeout: 4000, interval: 10 });
  await vi.advanceTimersByTimeAsync(3000);
  // Make every later write of the group file fail.
  await rm(groupFile);
  await mkdir(join(groupFile, 'blocker'), { recursive: true });
  batches.push([
    { update_id: 2, message: { message_id: 2, chat: { id: -1, type: 'group', title: 'G' }, from: { id: 11, first_name: 'A' }, migrate_to_chat_id: -1007 } },
    { update_id: 3, message: { message_id: 3, chat: { id: -1007, type: 'supergroup', title: 'G' }, from: { id: 11, first_name: 'A' }, text: 'บอท มีงานอะไร' } },
  ]);
  await vi.waitFor(async () => { await vi.advanceTimersByTimeAsync(3000); expect(sent).toHaveLength(1); }, { timeout: 8000, interval: 10 });
  expect(sent[0].reply_parameters.message_id).toBe(3);
});

function fakeSheetUpdates(overrides: Record<string, unknown> = {}) {
  return {
    record: vi.fn(async () => {}), forget: vi.fn(async () => {}), canSummarize: vi.fn(async () => true),
    summarize: vi.fn(async () => 'ข้อเสนอ *ไม่ใช่* markdown'), confirm: vi.fn(async () => null), ...overrides,
  };
}

async function sheetGroup(texts: { id?: number; text: string; from?: number }[], overrides: Record<string, unknown> = {}) {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-100123': { name: 'ทีม', projectIds: ['p1'] } }));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const telegram = fakeTelegram([texts.map((item, index) => ({
    update_id: index + 1, message: { message_id: item.id ?? index + 1, chat: group, from: { id: item.from ?? 11, first_name: 'Alice' }, text: item.text },
  }))]);
  const sheetUpdates = fakeSheetUpdates(overrides);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace, sheetUpdates: sheetUpdates as never });
  await vi.advanceTimersByTimeAsync(3000);
  return { ...telegram, sheetUpdates, storageDir };
}

it('/plan and /plan@taskbot call summarize and reply as plain text; /plan@otherbot is ignored', async () => {
  const { sent, sheetUpdates, aimianBodies } = await sheetGroup([
    { id: 5, text: '/plan' }, { id: 6, text: '/plan@taskbot' }, { id: 7, text: '/plan@otherbot' }, { id: 8, text: '/summary' },
  ]);
  await vi.waitFor(() => expect(sent).toHaveLength(2), { timeout: 2000, interval: 10 });
  expect(sheetUpdates.summarize).toHaveBeenCalledTimes(2);
  expect(sheetUpdates.summarize).toHaveBeenCalledWith({
    key: 'telegram:-100123', groupName: 'ทีม', projectIds: ['p1'], requester: { platformUserId: '11', taskflowUserId: null },
  });
  expect(sent[0]).toMatchObject({ chat_id: -100123, text: 'ข้อเสนอ *ไม่ใช่* markdown', reply_parameters: { message_id: 5 } });
  expect(sent[0]).not.toHaveProperty('parse_mode');
  expect(sent[1].reply_parameters.message_id).toBe(6);
  expect(sheetUpdates.record).not.toHaveBeenCalled();
  expect(aimianBodies).toHaveLength(0);
});

it('records ordinary group text as telegram:<chatId>, but not commands', async () => {
  const { sent, sheetUpdates } = await sheetGroup([{ text: 'พรุ่งนี้ส่งงาน' }, { text: '/clearai' }]);
  await vi.waitFor(() => expect(sent.length).toBeGreaterThan(0), { timeout: 2000, interval: 10 });
  expect(sheetUpdates.record).toHaveBeenCalledTimes(1);
  expect(sheetUpdates.record).toHaveBeenCalledWith('telegram:-100123', { speaker: expect.stringContaining('Alice'), text: 'พรุ่งนี้ส่งงาน' });
});

it('an addressed "ยืนยัน" goes to confirm first, is sent as plain text and is not recorded', async () => {
  const { sent, sheetUpdates, aimianBodies } = await sheetGroup([{ id: 9, text: 'บอท ยืนยัน 1,3' }], { confirm: vi.fn(async () => 'อัปเดตแล้ว') });
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  expect(sheetUpdates.confirm).toHaveBeenCalledWith({ key: 'telegram:-100123', projectIds: ['p1'], requester: { platformUserId: '11', taskflowUserId: null }, text: 'ยืนยัน 1,3', speaker: 'Alice id:11' });
  expect(sent[0]).toMatchObject({ text: 'อัปเดตแล้ว', reply_parameters: { message_id: 9 } });
  expect(sent[0]).not.toHaveProperty('parse_mode');
  expect(sheetUpdates.summarize).not.toHaveBeenCalled();
  expect(sheetUpdates.record).not.toHaveBeenCalled();
  expect(aimianBodies).toHaveLength(0);
});

it('an addressed "สรุป" from a supervisor summarizes without recording', async () => {
  const { sent, sheetUpdates, aimianBodies } = await sheetGroup([{ id: 4, text: 'บอท สรุปงานให้หน่อย' }]);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  expect(sheetUpdates.summarize).toHaveBeenCalledTimes(1);
  expect(sheetUpdates.record).not.toHaveBeenCalled();
  expect(aimianBodies).toHaveLength(0);
});

it('an addressed "สรุป" from a non-supervisor stays Q&A and the exchange is recorded', async () => {
  const { sent, sheetUpdates, aimianBodies } = await sheetGroup([{ text: 'บอท สรุปงานให้หน่อย' }], { canSummarize: vi.fn(async () => false) });
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  expect(sheetUpdates.summarize).not.toHaveBeenCalled();
  expect(aimianBodies).toHaveLength(1);
  expect(sheetUpdates.record).toHaveBeenCalledWith('telegram:-100123', expect.objectContaining({ text: 'สรุปงานให้หน่อย' }));
  expect(sheetUpdates.record).toHaveBeenCalledWith('telegram:-100123', { speaker: 'TaskFlow Bot', text: 'คำตอบ', bot: true });
});

it('a failing summary apologises with a fixed log line', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const failing = await sheetGroup([{ text: '/plan' }], { summarize: vi.fn(async () => { throw new Error('secret-token'); }) });
  await vi.waitFor(() => expect(failing.sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  expect(failing.sent[0].text).toContain('ขออภัย');
  expect(error).toHaveBeenCalledWith('Telegram group summary failed');
  expect(JSON.stringify(error.mock.calls)).not.toContain('secret-token');
  error.mockRestore();
});

it('a failing record does not stop the answer', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const broken = await sheetGroup([{ text: 'บอท งานค้างมีอะไร' }], { record: vi.fn(async () => { throw new Error('disk'); }) });
  await vi.waitFor(() => expect(broken.sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  expect(broken.sent[0].text).toContain('คำตอบ');
  expect(error).toHaveBeenCalledWith('Recording Telegram group chat failed');
  error.mockRestore();
});

it('without sheetUpdates /plan is ignored as before', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-100123': { name: 'ทีม', projectIds: ['p1'] } }));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const batches = [[{ update_id: 1, message: { message_id: 1, chat: group, from: { id: 11, first_name: 'A' }, text: '/plan' } }]];
  const { sent } = fakeTelegram(batches);
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace });
  await vi.advanceTimersByTimeAsync(3000);
  expect(batches).toHaveLength(0);
  expect(sent).toHaveLength(0);
});

it('migration forgets the old key, even when forget fails', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-1': { name: 'G', projectIds: ['p1'] } }));
  const { sent } = fakeTelegram([[
    { update_id: 1, message: { message_id: 1, chat: { id: -1, type: 'group', title: 'G' }, from: { id: 11, first_name: 'Alice' }, migrate_to_chat_id: -1007 } },
    { update_id: 2, message: { message_id: 2, chat: { id: -1007, type: 'supergroup', title: 'G' }, from: { id: 11, first_name: 'Alice' }, text: 'บอท มีงานอะไร' } },
  ]]);
  const sheetUpdates = fakeSheetUpdates({ forget: vi.fn(async () => { throw new Error('disk'); }) });
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace, sheetUpdates: sheetUpdates as never });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  expect(sheetUpdates.forget).toHaveBeenCalledWith('telegram:-1');
  expect(error).toHaveBeenCalledWith('Forgetting the Telegram group chat log failed');
  error.mockRestore();
});

it('does not log a message that was still being handled when the group was removed', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-100123': { name: 'ทีม', projectIds: ['p1'] } }));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const { aimianBodies } = fakeTelegram([[
    { update_id: 1, message: { message_id: 1, chat: group, from: { id: 11, first_name: 'Alice' }, text: 'บอท งานมีอะไรบ้าง' } },
  ]]);
  const sheetUpdates = fakeSheetUpdates({ confirm: vi.fn(async () => { await gate; return null; }) });
  const plugin = taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => workspace, sheetUpdates: sheetUpdates as never });
  let handler: any;
  (plugin.configureServer as Function)({ middlewares: { use: (middleware: any) => { handler = middleware; } } });
  await vi.advanceTimersByTimeAsync(3000);
  await vi.waitFor(() => expect(sheetUpdates.confirm).toHaveBeenCalled(), { timeout: 2000, interval: 10 });

  const raw = JSON.stringify({ userId: 'u1', action: 'group-remove', groupId: '-100123' });
  const req = Object.assign(Readable.from([Buffer.from(raw)]), {
    url: '/api/task-notifications/telegram', method: 'POST',
    headers: { host: 'localhost:5173', 'x-taskflow-workspace': '123e4567-e89b-42d3-a456-426614174000', 'content-type': 'application/json' },
    socket: { remoteAddress: '127.0.0.1' },
  });
  let status = 0;
  await handler(req, { writeHead: (code: number) => { status = code; }, end: () => {} }, vi.fn());
  expect(status).toBe(200);
  expect(sheetUpdates.forget).toHaveBeenCalledWith('telegram:-100123');

  release();
  await vi.advanceTimersByTimeAsync(3000);
  expect(sheetUpdates.record).not.toHaveBeenCalled();
  expect(aimianBodies).toHaveLength(0);
});

describe('live sheet rows', () => {
  const sheetUrl = 'https://docs.google.com/spreadsheets/d/sheetA/edit';
  const sheetWorkspace = { ...workspace, [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'One', sourceSheetUrl: sheetUrl }, { id: 'p2', name: 'Two' }] };
  const sheetRow = { row: 1, ref: 'R2', project: 'One', module: 'ModA', feature: 'FeatA', featureMerged: false, title: 'SheetRowTitle', owner: 'Ann', status: 'todo' as const, start: null, end: null, note: '' };
  async function ask(readSheetRows: (url: string) => Promise<typeof sheetRow[]>) {
    vi.useFakeTimers();
    const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
    await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-100123': { name: 'ทีม', projectIds: ['p1'] } }));
    const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
    const { sent, aimianBodies } = fakeTelegram([[
      { update_id: 1, message: { message_id: 5, chat: group, from: { id: 11, first_name: 'Alice' }, text: 'บอท งานอยู่ไหน' } },
    ]]);
    taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => sheetWorkspace, readSheetRows });
    await vi.advanceTimersByTimeAsync(3000);
    await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
    return aimianBodies[0].messages[1].content as string;
  }

  it('answers from the sheet when readSheetRows is given', async () => {
    const data = await ask(async () => [sheetRow]);
    expect(data).toContain('SheetRowTitle');
    expect(data).toContain('ModA');
    expect(data).not.toContain('"linked"');
  });

  it('offers the AI read-only task tools', async () => {
    vi.useFakeTimers();
    const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
    await writeFile(join(storageDir, 'ai-groups.json'), JSON.stringify({ '-100123': { name: 'ทีม', projectIds: ['p1'] } }));
    const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
    const { sent, aimianBodies } = fakeTelegram([[
      { update_id: 1, message: { message_id: 5, chat: group, from: { id: 11, first_name: 'Alice' }, text: 'บอท หางาน' } },
    ]]);
    taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k' }, { groupAssistant: true, storageDir, loadWorkspace: async () => sheetWorkspace, readSheetRows: async () => [sheetRow] });
    await vi.advanceTimersByTimeAsync(3000);
    await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
    expect(aimianBodies[0].messages[0].content).toMatch(/search_tasks.*get_task/s);
  });

  it('falls back to the database when the sheet read fails', async () => {
    const data = await ask(async () => { throw new Error('google down'); });
    expect(data).toContain('"linked"');
  });
});

describe('chats answer independently', () => {
  /** Aimian fake: a request whose last user turn contains `hangOn` never resolves; others answer after `delayMs(text)`. */
  function fakeWithDelays(batches: unknown[][], delayMs: (text: string) => number | null) {
    const sent: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body ?? '{}'));
      const ok = (result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
      if (url.includes('/run')) {
        const last = String(body.messages.at(-1).content);
        const wait = delayMs(last);
        if (wait === null) return new Promise(() => {});
        await new Promise((r) => setTimeout(r, wait));
        return { ok: true, json: async () => ({ status:'completed', content: `ตอบ ${last.includes('ข้อแรก') ? '1' : last.includes('ข้อสอง') ? '2' : 'B'}` }) };
      }
      const method = url.split('/').pop()!;
      if (method === 'getUpdates') return ok(batches.shift() ?? []);
      if (method === 'getMe') return ok({ username: 'taskbot', first_name: 'TaskBot' });
      if (method === 'sendMessage') { sent.push(body); return ok({}); }
      return ok({});
    }));
    return sent;
  }
  const groupA = { id: -100111, type: 'supergroup', title: 'A' };
  const groupB = { id: -100222, type: 'supergroup', title: 'B' };
  const env = { TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k', TELEGRAM_AI_GROUP_IDS: `${groupA.id},${groupB.id}` };

  it('group B gets its answer while group A is still waiting', async () => {
    vi.useFakeTimers();
    const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
    const sent = fakeWithDelays([[
      { update_id: 1, message: { message_id: 1, chat: groupA, from: { id: 11, first_name: 'Alice' }, text: 'บอท คำถามช้า' } },
      { update_id: 2, message: { message_id: 2, chat: groupB, from: { id: 22, first_name: 'Bob' }, text: 'บอท คำถามเร็ว' } },
    ]], (text) => (text.includes('คำถามช้า') ? null : 0));
    taskNotifications(env, { groupAssistant: true, storageDir });
    await vi.advanceTimersByTimeAsync(3000);
    await vi.waitFor(() => expect(sent.map((m) => m.chat_id)).toContain(groupB.id), { timeout: 2000, interval: 10 });
    expect(sent.map((m) => m.chat_id)).not.toContain(groupA.id);
  });

  it('keeps the order of answers within one group', async () => {
    vi.useFakeTimers();
    const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
    const delay = vi.fn((text: string) => text.includes('ข้อแรก') ? 1000 : 0);
    const sent = fakeWithDelays([[
      { update_id: 1, message: { message_id: 1, chat: groupA, from: { id: 11, first_name: 'Alice' }, text: 'บอท ข้อแรก' } },
      { update_id: 2, message: { message_id: 2, chat: groupA, from: { id: 11, first_name: 'Alice' }, text: 'บอท ข้อสอง' } },
    ]], delay);
    taskNotifications(env, { groupAssistant: true, storageDir });
    await vi.advanceTimersByTimeAsync(5000);
    // The initial filesystem read runs on real time. Start the simulated delay
    // only after the first mock response has actually scheduled its timer.
    await vi.waitFor(() => expect(delay).toHaveBeenCalledWith(expect.stringContaining('ข้อแรก')), { timeout: 2000 });
    await vi.advanceTimersByTimeAsync(1000);
    await vi.waitFor(() => expect(sent).toHaveLength(2), { timeout: 2000, interval: 10 });
    expect(sent.map((m) => m.text)).toEqual(['ตอบ 1', 'ตอบ 2']);
  });
});

it('retries getMe so a slow connection does not drop a group message', async () => {
  vi.useFakeTimers();
  const storageDir = await mkdtemp(join(tmpdir(), 'tg-'));
  const group = { id: -100123, type: 'supergroup', title: 'ทีม' };
  const batches = [[{ update_id: 1, message: { message_id: 5, chat: group, from: { id: 11, first_name: 'Alice' }, text: 'บอท สวัสดี' } }]];
  const sent: any[] = [];
  let getMeCalls = 0;
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    const ok = (result: unknown) => ({ ok: true, json: async () => ({ ok: true, result }) });
    if (url.includes('/run')) return { ok: true, json: async () => ({ status:'completed', content: 'สวัสดีครับ' }) };
    const method = url.split('/').pop()!;
    if (method === 'getMe') { getMeCalls += 1; if (getMeCalls < 3) throw new TypeError('fetch failed'); return ok({ username: 'taskbot', first_name: 'TaskBot' }); }
    if (method === 'getUpdates') return ok(batches.shift() ?? []);
    if (method === 'sendMessage') { sent.push(body); return ok({}); }
    return ok({});
  }));
  taskNotifications({ TELEGRAM_BOT_TOKEN: 't', AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'k', TELEGRAM_AI_GROUP_IDS: String(group.id) }, { groupAssistant: true, storageDir });
  await vi.advanceTimersByTimeAsync(10_000);
  await vi.waitFor(() => expect(sent).toHaveLength(1), { timeout: 2000, interval: 10 });
  expect(sent[0].text).toContain('สวัสดีครับ');
  expect(getMeCalls).toBe(3);
});
