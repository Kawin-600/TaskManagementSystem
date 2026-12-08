// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LineApi, LineText } from '../lineApi';
import { createLineGroupService } from '../lineGroups';
import type { ChatMessage } from '../groupChat';

const G = `C${'a'.repeat(32)}`;
const U = (n: number) => `U${n.toString(16).padStart(32, '0')}`;
const CONNECTED = 'เชื่อมต่อกลุ่มแล้ว แท็กบอทหรือพิมพ์ "บอท" นำหน้าข้อความเพื่อถาม AI ได้เลย พิมพ์ /members เพื่อดูรายชื่อสมาชิก';
const NOTE = 'บอทรู้จักเฉพาะคนที่เคยพิมพ์ในกลุ่มหรือเข้ากลุ่มหลังบอท';

/** A LineApi made of vi.fn fakes; every reply is recorded in `replies`. */
function fakeApi(overrides: Partial<{ [K in keyof LineApi]: LineApi[K] }> = {}) {
  const replies: { token: string; messages: LineText[] }[] = [];
  let sentId = 0;
  const api = {
    botInfo: vi.fn(async () => ({ displayName: 'TaskBot' })),
    groupSummary: vi.fn(async () => ({ groupName: 'ทีมงาน' })),
    memberCount: vi.fn(async () => 3),
    memberProfile: vi.fn(async (_groupId: string, userId: string) => ({ displayName: `Name-${userId.slice(-2)}` })),
    leaveGroup: vi.fn(async () => 'left' as const),
    reply: vi.fn(async (token: string, messages: LineText[]) => {
      replies.push({ token, messages });
      return messages.map(() => `m${++sentId}`);
    }),
    ...overrides,
  };
  return Object.assign(api, { replies }) as typeof api & LineApi & { replies: typeof replies };
}

const text = (body: string, extra: Record<string, unknown> = {}, userId: string | undefined = U(1)) => ({
  type: 'message', replyToken: `rt-${Math.random()}`, source: { type: 'group', groupId: G, ...(userId ? { userId } : {}) },
  message: { type: 'text', id: '1', text: body, quoteToken: 'q1', ...extra },
});

async function setup(options: { now?: () => number; api?: ReturnType<typeof fakeApi> } = {}) {
  const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
  const api = options.api ?? fakeApi();
  const service = createLineGroupService({ api, storageDir, lineLinks: async () => new Map(), now: options.now });
  const readJson = async (name: string) => JSON.parse(await readFile(join(storageDir, name), 'utf8'));
  const connect = async () => { await service.handleEvent(text(`/connectgroup ${service.connectCode()}`)); };
  return { storageDir, api, service, readJson, connect };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('LINE group service', () => {
  it('connects a group with a valid code', async () => {
    const { api, readJson, connect } = await setup();
    await connect();
    expect(await readJson('line-groups.json')).toEqual({ [G]: { name: 'ทีมงาน', projectIds: [] } });
    expect(api.replies).toHaveLength(1);
    expect(api.replies[0].messages[0]).toEqual({ type: 'text', text: CONNECTED, quoteToken: 'q1' });
    expect((await readJson('line-group-members.json'))[G].map((m: { id: string }) => m.id)).toEqual([U(1)]);
  });

  it('ignores an expired code', async () => {
    let time = 1_000_000;
    const { api, service, storageDir } = await setup({ now: () => time });
    const code = service.connectCode();
    time += 601_000;
    await service.handleEvent(text(`/connectgroup ${code}`));
    expect(api.reply).not.toHaveBeenCalled();
    expect(existsSync(join(storageDir, 'line-groups.json'))).toBe(false);
  });

  it('uses a code only once', async () => {
    const { api, service } = await setup();
    const code = service.connectCode();
    await service.handleEvent(text(`/connectgroup ${code}`));
    await service.handleEvent(text(`/connectgroup ${code}`));
    expect(api.replies).toHaveLength(1);
  });

  it('stays silent in an unconnected group', async () => {
    const { api, service, storageDir } = await setup();
    await service.handleEvent(text('@TaskBot hi', { mention: { mentionees: [{ index: 0, length: 8, isSelf: true }] } }));
    await service.handleEvent(text('บอท ช่วยสรุปงาน'));
    await service.handleEvent(text('/members'));
    expect(api.reply).not.toHaveBeenCalled();
    expect(api.memberProfile).not.toHaveBeenCalled();
    expect(existsSync(join(storageDir, 'line-group-members.json'))).toBe(false);
  });

  it('records members from messages and joins/leaves', async () => {
    const { api, service, readJson, connect } = await setup();
    await connect();
    await service.handleEvent(text('hello', {}, U(2)));
    await service.handleEvent(text('again', {}, U(2)));
    await service.handleEvent({ type: 'memberJoined', source: { type: 'group', groupId: G }, joined: { members: [{ type: 'user', userId: U(3) }] } });
    expect(vi.mocked(api.memberProfile).mock.calls.map(([, userId]: [string, string]) => userId)).toEqual([U(1), U(2), U(3)]);
    await service.handleEvent({ type: 'memberLeft', source: { type: 'group', groupId: G }, left: { members: [{ type: 'user', userId: U(2) }] } });
    const stored = (await readJson('line-group-members.json'))[G] as { id: string; name: string; status: string }[];
    expect(stored.find((m) => m.id === U(2))).toMatchObject({ name: 'Name-02', status: 'left' });
    await service.handleEvent(text('/members', {}, U(1)));
    const roster = api.replies[1].messages.map((m) => m.text).join('\n');
    expect(roster).toContain('Name-03');
    expect(roster).not.toContain('Name-02');
  });

  it('keeps the unknown name when the profile lookup fails', async () => {
    const api = fakeApi({ memberProfile: vi.fn(async () => { throw new Error('404'); }) });
    const { readJson, connect } = await setup({ api });
    await connect();
    expect((await readJson('line-group-members.json'))[G][0].name).toBe('ไม่ทราบชื่อ');
  });

  it('/members replies with the roster and the note', async () => {
    const { api, service, connect } = await setup();
    await connect();
    await service.handleEvent(text('/members'));
    const reply = api.replies[1].messages.map((m) => m.text).join('\n');
    expect(reply).toContain('จากทั้งหมด 3 คน');
    expect(reply).toContain('Name-01');
    expect(reply.endsWith(`\n\n${NOTE}`)).toBe(true);
    expect(api.memberCount).toHaveBeenCalledTimes(2);
    // Throttled to once per 15 s per group.
    await service.handleEvent(text('/members'));
    expect(api.replies).toHaveLength(2);
  });

  it('/clearai clears the history and other commands are ignored', async () => {
    const { api, service, connect } = await setup();
    await connect();
    await service.handleEvent(text('/clearai'));
    await service.handleEvent(text('/unknown'));
    expect(api.replies.map((r) => r.messages[0].text)).toEqual([CONNECTED, 'ล้างความจำบทสนทนาของ AI ในกลุ่มนี้แล้ว']);
  });

  it('skips redelivered message events', async () => {
    const { api, service, connect } = await setup();
    await connect();
    await service.handleEvent({ ...text('/clearai'), deliveryContext: { isRedelivery: true } });
    expect(api.replies).toHaveLength(1);
  });

  it('leave event disconnects', async () => {
    const { service, readJson, connect } = await setup();
    await connect();
    await service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } });
    expect(await readJson('line-groups.json')).toEqual({});
    expect(await readJson('line-group-members.json')).toEqual({});
    await expect(service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } })).resolves.toBeUndefined();
    expect(service.setProjects(G, ['p1'])).toBeNull();
  });

  it('setProjects keeps valid unique ids and saves them', async () => {
    const { service, readJson, connect } = await setup();
    await connect();
    expect(service.setProjects(G, ['p1', 'p1', 'bad id', 'p2'])).toEqual(['p1', 'p2']);
    // Reconnecting keeps the links; its awaited save is queued after the setProjects save.
    await connect();
    expect((await readJson('line-groups.json'))[G]).toEqual({ name: 'ทีมงาน', projectIds: ['p1', 'p2'] });
    expect(service.setProjects(G, ['p2', 'p1'])).toEqual(['p2', 'p1']);
  });

  it('a member whose profile lookup is pending when the bot leaves is not recorded', async () => {
    const { api, service, readJson, connect } = await setup();
    await connect();
    let release!: (value: { displayName: string }) => void;
    vi.mocked(api.memberProfile).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = service.handleEvent(text('hello', {}, U(2)));
    await vi.waitFor(() => expect(api.memberProfile).toHaveBeenCalledTimes(2));
    await service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } });
    release({ displayName: 'Late' });
    await pending;
    expect(await readJson('line-group-members.json')).not.toHaveProperty(G);
    expect(await readJson('line-groups.json')).toEqual({});
  });

  it('group info that arrives after the bot left is dropped', async () => {
    let time = 1_000_000;
    const { api, service, readJson, connect } = await setup({ now: () => time });
    await connect();
    time += 31 * 60 * 1000;
    let release!: (value: { groupName: string }) => void;
    vi.mocked(api.groupSummary).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    await service.handleEvent(text('hello'));
    await vi.waitFor(() => expect(api.groupSummary).toHaveBeenCalledTimes(2));
    await service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } });
    release({ groupName: 'Renamed' });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(await readJson('line-groups.json')).toEqual({});
  });

  it('a reconnect whose group left during the summary lookup does not reconnect', async () => {
    const { api, service, readJson, connect } = await setup();
    await connect();
    let release!: (value: { groupName: string }) => void;
    vi.mocked(api.groupSummary).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
    await vi.waitFor(() => expect(api.groupSummary).toHaveBeenCalledTimes(2));
    await service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } });
    release({ groupName: 'ทีมงาน' });
    await pending;
    expect(await readJson('line-groups.json')).toEqual({});
    expect(api.replies).toHaveLength(1);
  });

  it('a first connect whose group left during the summary lookup does not connect', async () => {
    const { api, service, storageDir } = await setup();
    let release!: (value: { groupName: string }) => void;
    vi.mocked(api.groupSummary).mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    const pending = service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
    await vi.waitFor(() => expect(api.groupSummary).toHaveBeenCalledTimes(1));
    await service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } });
    release({ groupName: 'ทีมงาน' });
    await pending;
    expect(existsSync(join(storageDir, 'line-groups.json'))).toBe(false);
    expect(api.reply).not.toHaveBeenCalled();
  });

  it('a failed save during connect leaves the group unconnected', async () => {
    const { api, service, storageDir } = await setup();
    await service.handleEvent(text('hello')); // Loads the (missing) groups file first.
    await mkdir(join(storageDir, 'line-groups.json'));
    await expect(service.handleEvent(text(`/connectgroup ${service.connectCode()}`))).rejects.toThrow();
    expect(service.setProjects(G, ['p1'])).toBeNull();
    await service.handleEvent(text('/clearai'));
    expect(api.reply).not.toHaveBeenCalled();
  });

  it('a stale group-info refresh does not hold up the message', async () => {
    let time = 1_000_000;
    const { api, service, connect } = await setup({ now: () => time });
    await connect();
    time += 31 * 60 * 1000;
    vi.mocked(api.groupSummary).mockImplementationOnce(() => new Promise(() => {}));
    await service.handleEvent(text('/clearai'));
    expect(api.replies.map((r) => r.messages[0].text)).toEqual([CONNECTED, 'ล้างความจำบทสนทนาของ AI ในกลุ่มนี้แล้ว']);
  });

  it('isGroupEvent only accepts group sources', async () => {
    const { service } = await setup();
    expect(service.isGroupEvent({ source: { type: 'group' } })).toBe(true);
    expect(service.isGroupEvent({ source: { type: 'room' } })).toBe(false);
    expect(service.isGroupEvent(null)).toBe(false);
  });

  it('restores connected groups from the file for concurrent events', async () => {
    const { storageDir, connect } = await setup();
    await connect();
    const api = fakeApi();
    const again = createLineGroupService({ api, storageDir, lineLinks: async () => new Map() });
    await Promise.all([again.handleEvent(text('/clearai')), again.handleEvent(text('/unknown'))]);
    expect(api.replies.map((r) => r.messages[0].text)).toEqual(['ล้างความจำบทสนทนาของ AI ในกลุ่มนี้แล้ว']);
  });
});

describe('LINE group answers', () => {
  const APOLOGY = 'ขออภัย ขณะนี้ตอบคำถามไม่ได้ กรุณาตรวจสอบการตั้งค่า AI แล้วลองอีกครั้ง';
  const CHANGED = 'การตั้งค่าโครงการของกลุ่มนี้เพิ่งเปลี่ยน กรุณาถามใหม่อีกครั้ง';
  const workspace = {
    taskflow_v2_users: [{ id: 'u1', name: 'A' }, { id: 'u2', name: 'B' }],
    taskflow_v2_projects: [{ id: 'p1', name: 'Alpha' }, { id: 'p2', name: 'Beta' }],
    taskflow_v2_tasks: [
      { id: 't1', projectId: 'p1', title: 'LinkedTaskTitle', assigneeId: 'u1', status: 'todo' },
      { id: 't2', projectId: 'p2', title: 'OtherTaskTitle', assigneeId: 'u1', status: 'todo' },
    ],
  };
  const mention = { mention: { mentionees: [{ index: 0, length: 8, isSelf: true }] } };

  async function answerSetup(ai: (messages: ChatMessage[]) => Promise<string>, links = new Map<string, string>()) {
    const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
    const api = fakeApi();
    const service = createLineGroupService({ api, storageDir, ai, lineLinks: async () => links, loadWorkspace: async () => workspace });
    await service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
    service.setProjects(G, ['p1']);
    api.replies.length = 0;
    return { api, service };
  }
  const aiFake = (answer = 'ok') => vi.fn(async (_messages: ChatMessage[]) => answer);
  const dataOf = (ai: ReturnType<typeof aiFake>, call = 0) => ai.mock.calls[call][0][1].content;

  it('answers a mention with linked-project tasks only', async () => {
    const ai = aiFake('**ok**');
    const { api, service } = await answerSetup(ai);
    await service.handleEvent(text('@TaskBot งานมีอะไรบ้าง', mention));
    expect(dataOf(ai)).toContain('LinkedTaskTitle');
    expect(dataOf(ai)).not.toContain('OtherTaskTitle');
    expect(api.replies).toHaveLength(1);
    expect(api.replies[0].messages[0]).toMatchObject({ text: 'ok', quoteToken: 'q1' });
    expect(api.replies[0].messages[0].text).not.toContain('*');
  });

  it("quoting the bot's message triggers", async () => {
    const ai = aiFake();
    const { api, service } = await answerSetup(ai);
    await service.handleEvent(text('@TaskBot hi', mention));
    await service.handleEvent(text('ต่อเลย', { quotedMessageId: 'm1' }));
    expect(ai).toHaveBeenCalledTimes(2);
    expect(api.replies).toHaveLength(2);
  });

  it('ordinary message is context only', async () => {
    const ai = aiFake();
    const { api, service } = await answerSetup(ai);
    await service.handleEvent(text('คุยกันเฉยๆ'));
    expect(ai).not.toHaveBeenCalled();
    expect(api.replies).toHaveLength(0);
    await service.handleEvent(text('บอท สรุปหน่อย'));
    const joined = ai.mock.calls[0][0].map((m) => m.content).join(' ');
    expect(joined).toContain('คุยกันเฉยๆ');
  });

  describe('live sheet rows', () => {
    const sheetUrl = 'https://docs.google.com/spreadsheets/d/sheetA/edit';
    const sheetWorkspace = { ...workspace, taskflow_v2_projects: [{ id: 'p1', name: 'Alpha', sourceSheetUrl: sheetUrl }, { id: 'p2', name: 'Beta' }] };
    const sheetRow = { row: 1, ref: 'R2', project: 'Alpha', module: 'ModA', feature: '', featureMerged: false, title: 'SheetRowTitle', owner: 'Ann', status: 'todo' as const, start: null, end: null, note: '' };
    async function sheetSetup(ai: ReturnType<typeof aiFake>, readSheetRows: (url: string) => Promise<typeof sheetRow[]>) {
      const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
      const api = fakeApi();
      const service = createLineGroupService({ api, storageDir, ai, lineLinks: async () => new Map(), loadWorkspace: async () => sheetWorkspace, readSheetRows });
      await service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
      service.setProjects(G, ['p1']);
      return service;
    }

    it('answers from the sheet when readSheetRows is given', async () => {
      const ai = aiFake();
      const read = vi.fn(async () => [sheetRow]);
      const service = await sheetSetup(ai, read);
      await service.handleEvent(text('บอท งานอยู่ module ไหน'));
      expect(read).toHaveBeenCalledWith(sheetUrl);
      expect(dataOf(ai)).toContain('SheetRowTitle');
      expect(dataOf(ai)).toContain('ModA');
      expect(dataOf(ai)).not.toContain('LinkedTaskTitle');
    });

    it('gives the AI read-only task tools over the linked projects', async () => {
      const ai = aiFake();
      const service = await sheetSetup(ai, async () => [sheetRow]);
      await service.handleEvent(text('บอท หางาน'));
      const tools = (ai.mock.calls[0] as unknown[])[1] as { name: string; run(a: object): any }[];
      expect(tools.map((t) => t.name)).toEqual(['search_tasks', 'get_task']);
      expect(tools[1].run({ project: 'Alpha', ref: 'R2' })).toMatchObject({ title: 'SheetRowTitle' });
      expect(dataOf(ai)).toContain('"ref":"R2"');
    });

    it('falls back to the database when the sheet read fails', async () => {
      const ai = aiFake();
      const service = await sheetSetup(ai, async () => { throw new Error('google down'); });
      await service.handleEvent(text('บอท งานมีอะไร'));
      expect(dataOf(ai)).toContain('LinkedTaskTitle');
    });
  });

  it('asker linked to TaskFlow', async () => {
    const ai = aiFake();
    const { service } = await answerSetup(ai, new Map([[U(1), 'u2']]));
    await service.handleEvent(text('บอท งานของฉัน'));
    expect(dataOf(ai)).toContain('"asker":"B"');
  });

  it('apology on AI failure, with the error logged', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('boom');
    const { api, service } = await answerSetup(vi.fn(async () => { throw failure; }));
    await service.handleEvent(text('บอท hi'));
    expect(api.replies.map((r) => r.messages[0].text)).toEqual([APOLOGY]);
    expect(error).toHaveBeenCalledWith('LINE group answer failed', failure);
  });

  it('answers without TaskFlow data when the workspace lookup fails, and logs it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failure = new Error('db down');
    const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
    const api = fakeApi();
    const service = createLineGroupService({ api, storageDir, ai: aiFake(), lineLinks: async () => new Map(), loadWorkspace: async () => { throw failure; } });
    await service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
    await service.handleEvent(text('บอท hi'));
    expect(api.replies.map((r) => r.messages[0].text)).toEqual([CONNECTED, 'ok']);
    expect(error).toHaveBeenCalledWith('Loading TaskFlow data for a LINE group failed', failure);
  });

  it('retries a failed bot name lookup at most every 5 minutes', async () => {
    let time = 1_000_000;
    const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
    const api = fakeApi({ botInfo: vi.fn(async () => { throw new Error('down'); }) });
    const service = createLineGroupService({ api, storageDir, ai: aiFake(), lineLinks: async () => new Map(), now: () => time });
    await service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
    await service.handleEvent(text('hello'));
    await service.handleEvent(text('again'));
    expect(api.botInfo).toHaveBeenCalledTimes(1);
    time += 5 * 60 * 1000;
    await service.handleEvent(text('later'));
    expect(api.botInfo).toHaveBeenCalledTimes(2);
  });

  it('links changed mid-answer', async () => {
    let release!: (value: string) => void;
    const ai = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));
    const { api, service } = await answerSetup(ai);
    const pending = service.handleEvent(text('บอท hi'));
    await vi.waitFor(() => expect(ai).toHaveBeenCalled());
    service.setProjects(G, []);
    release('stale');
    await pending;
    expect(api.replies.map((r) => r.messages[0].text)).toEqual([CHANGED]);
  });

  it('sends nothing when the group is removed mid-answer', async () => {
    let release!: (value: string) => void;
    const ai = vi.fn(() => new Promise<string>((resolve) => { release = resolve; }));
    const { api, service } = await answerSetup(ai);
    const pending = service.handleEvent(text('บอท hi'));
    await vi.waitFor(() => expect(ai).toHaveBeenCalled());
    await service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } });
    release('late');
    await pending;
    expect(api.replies).toHaveLength(0);
  });

  it('no source.userId', async () => {
    const ai = aiFake();
    const { api, service } = await answerSetup(ai);
    const event = text('บอท hi');
    delete (event.source as { userId?: string }).userId;
    await service.handleEvent(event);
    expect(api.replies).toHaveLength(1);
    expect(ai.mock.calls[0][0].map((m) => m.content).join(' ')).toContain('ไม่ทราบชื่อ');
  });

  it('a bare mention or bare bot name gets no AI call and no reply', async () => {
    const ai = aiFake();
    const { api, service } = await answerSetup(ai);
    await service.handleEvent(text('@TaskBot', { mention: { mentionees: [{ index: 0, length: 8, isSelf: true }] } }));
    await service.handleEvent(text('บอท'));
    expect(ai).not.toHaveBeenCalled();
    expect(api.replies).toHaveLength(0);
  });

  it('the history turn holds the stripped prompt, not the mention text', async () => {
    const ai = aiFake();
    const { service } = await answerSetup(ai);
    await service.handleEvent(text('@TaskBot สรุปงาน', mention));
    const joined = ai.mock.calls[0][0].map((m) => m.content).join(' ');
    expect(joined).toContain(']: สรุปงาน');
    expect(joined).not.toContain('@TaskBot');
  });
});

describe('LINE group admin', () => {
  const workspace = {
    taskflow_v2_users: [{ id: 'admin', name: 'Admin', role: 'admin' }, { id: 'staff', name: 'Staff', role: 'staff' }, { id: 'u2', name: 'TaskFlow B', role: 'staff' }],
    taskflow_v2_projects: [{ id: 'p1', name: 'Alpha' }, { id: 'p2', name: 'Beta' }, { id: 'bad id!', name: 'Invalid' }],
    taskflow_v2_tasks: [],
  };

  async function adminSetup(api: ReturnType<typeof fakeApi> | null = fakeApi()) {
    const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
    const service = createLineGroupService({
      api, storageDir, loadWorkspace: async () => workspace, lineLinks: async () => new Map([[U(1), 'u2']]),
    });
    const readJson = async (name: string) => JSON.parse(await readFile(join(storageDir, name), 'utf8'));
    if (api) {
      await service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
      await vi.waitFor(async () => expect(await readJson('line-group-members.json')).toHaveProperty(G));
    }
    return { storageDir, api, service, readJson };
  }

  it('non-admin gets 403', async () => {
    const { api, service, readJson } = await adminSetup();
    const before = await readJson('line-groups.json');
    for (const action of ['group-status', 'group-connect', 'group-projects', 'group-remove']) {
      expect(await service.admin({ action, userId: 'staff', groupId: G, projectIds: ['p1'] })).toEqual({ status: 403 });
    }
    expect(api!.leaveGroup).not.toHaveBeenCalled();
    expect(await readJson('line-groups.json')).toEqual(before);
  });

  it('needs loadWorkspace', async () => {
    const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
    const service = createLineGroupService({ api: fakeApi(), storageDir, lineLinks: async () => new Map() });
    expect(await service.admin({ action: 'group-status', userId: 'admin' })).toEqual({ status: 503, body: { error: 'group_service_unavailable' } });
  });

  it('group-status lists groups, members with TaskFlow names and projects', async () => {
    const { service } = await adminSetup();
    service.setProjects(G, ['p1']);
    const result = await service.admin({ action: 'group-status', userId: 'admin' });
    expect(result).toEqual({
      status: 200,
      body: {
        count: 1,
        groups: [{
          id: G, name: 'ทีมงาน', projectIds: ['p1'], memberCount: 3,
          members: [{ id: U(1), name: 'Name-01', status: 'member', taskflowName: 'TaskFlow B' }],
        }],
        projects: [{ id: 'p1', name: 'Alpha' }, { id: 'p2', name: 'Beta' }],
        botConfigured: true, aiConfigured: false,
      },
    });
  });

  it('group-connect returns the command, or 503 without a token', async () => {
    const { service } = await adminSetup();
    const result = await service.admin({ action: 'group-connect', userId: 'admin' });
    expect(result.status).toBe(200);
    expect((result.body as { command: string }).command).toMatch(/^\/connectgroup [A-Za-z0-9_-]{24}$/);
    const { service: noToken } = await adminSetup(null);
    expect(await noToken.admin({ action: 'group-connect', userId: 'admin' })).toEqual({ status: 503, body: { error: 'missing_line_token' } });
  });

  it('group-projects keeps workspace ids and rejects unknown groups', async () => {
    const { service, readJson } = await adminSetup();
    expect(await service.admin({ action: 'group-projects', userId: 'admin', groupId: G, projectIds: ['p2', 'gone', 'p2', 5] }))
      .toEqual({ status: 200, body: { projectIds: ['p2'] } });
    await vi.waitFor(async () => expect((await readJson('line-groups.json'))[G].projectIds).toEqual(['p2']));
    expect(await service.admin({ action: 'group-projects', userId: 'admin', groupId: `C${'b'.repeat(32)}`, projectIds: [] })).toEqual({ status: 400 });
    expect(await service.admin({ action: 'group-projects', userId: 'admin', groupId: G, projectIds: 'p1' })).toEqual({ status: 400 });
  });

  it('group-projects answers 500 save_failed when the groups file cannot be written', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { service, storageDir } = await adminSetup();
    await vi.waitFor(() => expect(existsSync(join(storageDir, 'line-groups.json'))).toBe(true));
    await rm(join(storageDir, 'line-groups.json'), { force: true });
    await mkdir(join(storageDir, 'line-groups.json'));
    expect(await service.admin({ action: 'group-projects', userId: 'admin', groupId: G, projectIds: ['p1'] }))
      .toEqual({ status: 500, body: { error: 'save_failed' } });
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith('Saving LINE groups failed'));
  });

  it('group-projects loads the groups file before the first event', async () => {
    const { storageDir } = await adminSetup();
    const fresh = createLineGroupService({ api: fakeApi(), storageDir, loadWorkspace: async () => workspace, lineLinks: async () => new Map() });
    expect(await fresh.admin({ action: 'group-projects', userId: 'admin', groupId: G, projectIds: ['p1'] }))
      .toEqual({ status: 200, body: { projectIds: ['p1'] } });
  });

  it('group-remove leaves LINE then forgets the group', async () => {
    const { api, service, readJson } = await adminSetup();
    expect(await service.admin({ action: 'group-remove', userId: 'admin', groupId: 'nope' })).toEqual({ status: 400 });
    expect(await service.admin({ action: 'group-remove', userId: 'admin', groupId: G })).toEqual({ status: 200, body: { removed: true } });
    expect(api!.leaveGroup).toHaveBeenCalledWith(G);
    expect(await readJson('line-groups.json')).toEqual({});
    expect(await readJson('line-group-members.json')).not.toHaveProperty(G);
    expect(await service.admin({ action: 'group-remove', userId: 'admin', groupId: G })).toEqual({ status: 400 });
  });

  it('group-remove keeps the group when LINE is unreachable', async () => {
    const leaveGroup = vi.fn(async (): Promise<'left' | 'not_found'> => { throw new Error('network'); });
    const api = fakeApi({ leaveGroup });
    const { service, readJson } = await adminSetup(api);
    expect(await service.admin({ action: 'group-remove', userId: 'admin', groupId: G })).toEqual({ status: 502, body: { error: 'line_leave_failed' } });
    expect(await readJson('line-groups.json')).toHaveProperty(G);
    leaveGroup.mockImplementation(async () => 'left');
    expect(await service.admin({ action: 'group-remove', userId: 'admin', groupId: G })).toEqual({ status: 200, body: { removed: true } });
    await expect(service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } })).resolves.toBeUndefined();
    expect(await readJson('line-groups.json')).toEqual({});
  });

  it('group-remove answers remove_save_failed and keeps the group so Remove can be retried', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { api, service, storageDir, readJson } = await adminSetup();
    await rm(join(storageDir, 'line-groups.json'), { force: true });
    await mkdir(join(storageDir, 'line-groups.json'));
    expect(await service.admin({ action: 'group-remove', userId: 'admin', groupId: G })).toEqual({ status: 500, body: { error: 'remove_save_failed' } });
    expect(api!.leaveGroup).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith('Saving the LINE group removal failed', expect.any(Error));
    const status = await service.admin({ action: 'group-status', userId: 'admin' });
    expect((status.body as { count: number }).count).toBe(1);
    await rm(join(storageDir, 'line-groups.json'), { recursive: true, force: true });
    vi.mocked(api!.leaveGroup).mockImplementation(async () => 'not_found');
    expect(await service.admin({ action: 'group-remove', userId: 'admin', groupId: G })).toEqual({ status: 200, body: { removed: true } });
    expect(await readJson('line-groups.json')).toEqual({});
    expect(await readJson('line-group-members.json')).not.toHaveProperty(G);
  });

  it('group-remove treats not_found as removed', async () => {
    const api = fakeApi({ leaveGroup: vi.fn(async () => 'not_found' as const) });
    const { service, readJson } = await adminSetup(api);
    expect(await service.admin({ action: 'group-remove', userId: 'admin', groupId: G })).toEqual({ status: 200, body: { removed: true } });
    expect(await readJson('line-groups.json')).toEqual({});
  });

  it('group-remove without a token is 503', async () => {
    const { storageDir } = await adminSetup();
    const noToken = createLineGroupService({ api: null, storageDir, loadWorkspace: async () => workspace, lineLinks: async () => new Map() });
    expect(await noToken.admin({ action: 'group-remove', userId: 'admin', groupId: G })).toEqual({ status: 503, body: { error: 'missing_line_token' } });
  });
});

describe('LINE group sheet updates', () => {
  const workspace = { taskflow_v2_users: [{ id: 'u1', name: 'A' }], taskflow_v2_projects: [{ id: 'p1', name: 'Alpha' }], taskflow_v2_tasks: [] };
  const mention = { mention: { mentionees: [{ index: 0, length: 8, isSelf: true }] } };

  async function sheetSetup(overrides: Partial<Record<string, any>> = {}) {
    const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
    const api = fakeApi();
    const sheetUpdates = {
      record: vi.fn(async () => {}), forget: vi.fn(async () => {}), canSummarize: vi.fn(async () => true),
      summarize: vi.fn(async () => 'PROPOSAL'), confirm: vi.fn(async () => null), ...overrides,
    };
    const ai = vi.fn(async (_m: ChatMessage[]) => 'ANSWER');
    const service = createLineGroupService({
      api, storageDir, ai, sheetUpdates: sheetUpdates as any, loadWorkspace: async () => workspace, lineLinks: async () => new Map([[U(1), 'u1']]),
    });
    await service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
    service.setProjects(G, ['p1']);
    api.replies.length = 0;
    return { api, service, sheetUpdates, ai };
  }

  it('logs ordinary group text with the speaker label, but not commands', async () => {
    const { service, sheetUpdates } = await sheetSetup();
    await service.handleEvent(text('คุยกันเฉยๆ'));
    expect(sheetUpdates.record).toHaveBeenCalledWith(`line:${G}`, { speaker: `Name-01 id:${U(1)}`, text: 'คุยกันเฉยๆ' });
    await service.handleEvent(text('/members'));
    await service.handleEvent(text('/clearai'));
    expect(sheetUpdates.record).toHaveBeenCalledTimes(1);
  });

  it('/summary calls summarize with the linked user and quotes the asker', async () => {
    const { api, service, sheetUpdates } = await sheetSetup();
    await service.handleEvent(text('/summary'));
    expect(sheetUpdates.summarize).toHaveBeenCalledWith({
      key: `line:${G}`, groupName: 'ทีมงาน', projectIds: ['p1'], requester: { platformUserId: U(1), taskflowUserId: 'u1' },
    });
    expect(api.replies).toHaveLength(1);
    expect(api.replies[0].messages).toEqual([{ type: 'text', text: 'PROPOSAL', quoteToken: 'q1' }]);
    expect(sheetUpdates.record).not.toHaveBeenCalled();
  });

  it('/summary is ignored without a sheet update service', async () => {
    const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
    const api = fakeApi();
    const service = createLineGroupService({ api, storageDir, lineLinks: async () => new Map() });
    await service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
    api.replies.length = 0;
    await service.handleEvent(text('/summary'));
    expect(api.replies).toHaveLength(0);
  });

  it('addressed "สรุป" summarises when canSummarize allows, otherwise goes to Q&A', async () => {
    const { api, service, sheetUpdates, ai } = await sheetSetup();
    await service.handleEvent(text('บอท สรุปงานวันนี้'));
    expect(sheetUpdates.canSummarize).toHaveBeenCalledWith('u1');
    expect(sheetUpdates.summarize).toHaveBeenCalledTimes(1);
    expect(ai).not.toHaveBeenCalled();
    expect(api.replies[0].messages[0].text).toBe('PROPOSAL');
    sheetUpdates.canSummarize.mockResolvedValue(false);
    await service.handleEvent(text('บอท สรุปงานวันนี้'));
    expect(sheetUpdates.summarize).toHaveBeenCalledTimes(1);
    expect(ai).toHaveBeenCalledTimes(1);
    expect(api.replies[1].messages[0].text).toBe('ANSWER');
  });

  it('an unaddressed "สรุป" is not a summary request', async () => {
    const { service, sheetUpdates } = await sheetSetup();
    await service.handleEvent(text('สรุปงานหน่อย'));
    expect(sheetUpdates.summarize).not.toHaveBeenCalled();
    expect(sheetUpdates.confirm).not.toHaveBeenCalled();
  });

  it('addressed "ยืนยัน 1" goes to confirm first; null falls through to Q&A', async () => {
    const { api, service, sheetUpdates, ai } = await sheetSetup({ confirm: vi.fn(async () => 'DONE') });
    await service.handleEvent(text('บอท ยืนยัน 1'));
    expect(sheetUpdates.confirm).toHaveBeenCalledWith({
      key: `line:${G}`, projectIds: ['p1'], requester: { platformUserId: U(1), taskflowUserId: 'u1' }, text: 'ยืนยัน 1', speaker: 'Name-01 id:' + U(1) + ' (TaskFlow: A)',
    });
    expect(api.replies[0].messages[0].text).toBe('DONE');
    expect(ai).not.toHaveBeenCalled();
    sheetUpdates.confirm.mockResolvedValue(null);
    await service.handleEvent(text('@TaskBot ยืนยัน', mention));
    expect(ai).toHaveBeenCalledTimes(1);
  });

  it("logs the bot's own Q&A answer with bot: true, and a record failure does not stop it", async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const record = vi.fn(async (_k: string, entry: { bot?: true }) => { if (!entry.bot) throw new Error('disk secret'); });
    const { api, service } = await sheetSetup({ record });
    await service.handleEvent(text('บอท hi'));
    expect(record).toHaveBeenLastCalledWith(`line:${G}`, expect.objectContaining({ text: 'ANSWER', bot: true }));
    expect(api.replies[0].messages[0].text).toBe('ANSWER');
    expect(error).toHaveBeenCalledWith('Recording LINE group chat failed');
  });

  it('does not log a message that was still being handled when the group was removed', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const { service, sheetUpdates, ai } = await sheetSetup({ confirm: vi.fn(async () => { await gate; return null; }) });
    const handling = service.handleEvent(text('บอท งานมีอะไรบ้าง'));
    await vi.waitFor(() => expect(sheetUpdates.confirm).toHaveBeenCalled());
    await service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } });
    expect(sheetUpdates.forget).toHaveBeenCalledWith(`line:${G}`);
    release();
    await handling;
    expect(sheetUpdates.record).not.toHaveBeenCalled();
    expect(ai).not.toHaveBeenCalled();
  });

  it('removing or leaving the group forgets its log, even when forget fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { service, sheetUpdates } = await sheetSetup({ forget: vi.fn(async () => { throw new Error('x'); }) });
    await service.handleEvent({ type: 'leave', source: { type: 'group', groupId: G } });
    expect(sheetUpdates.forget).toHaveBeenCalledWith(`line:${G}`);
    expect(service.setProjects(G, ['p1'])).toBeNull();
    expect(error).toHaveBeenCalled();
  });
});

describe('LINE group sheet updates: what the chat log keeps', () => {
  const workspace = { taskflow_v2_users: [{ id: 'u1', name: 'A' }], taskflow_v2_projects: [{ id: 'p1', name: 'Alpha' }], taskflow_v2_tasks: [] };
  async function logSetup(sheetUpdates: Record<string, any>) {
    const storageDir = await mkdtemp(join(tmpdir(), 'line-groups-'));
    const api = fakeApi();
    const service = createLineGroupService({
      api, storageDir, ai: async () => 'ANSWER', sheetUpdates: sheetUpdates as any,
      loadWorkspace: async () => workspace, lineLinks: async () => new Map([[U(1), 'u1']]),
    });
    await service.handleEvent(text(`/connectgroup ${service.connectCode()}`));
    return service;
  }
  const base = () => ({ record: vi.fn(async () => {}), forget: vi.fn(), canSummarize: vi.fn(async () => true), summarize: vi.fn(async () => 'P'), confirm: vi.fn(async () => null) });

  it('does not log an addressed message that confirm handled', async () => {
    const s = { ...base(), confirm: vi.fn(async () => 'DONE') };
    const service = await logSetup(s);
    await service.handleEvent(text('บอท ยืนยัน 1'));
    expect(s.record).not.toHaveBeenCalled();
  });

  it('does not log an addressed summary request', async () => {
    const s = base();
    const service = await logSetup(s);
    await service.handleEvent(text('บอท สรุปงาน'));
    expect(s.summarize).toHaveBeenCalled();
    expect(s.record).not.toHaveBeenCalled();
  });

  it('logs an addressed question that goes to Q&A', async () => {
    const s = base();
    const service = await logSetup(s);
    await service.handleEvent(text('บอท งานมีอะไรบ้าง'));
    expect(s.record).toHaveBeenCalledWith(`line:${G}`, expect.objectContaining({ text: 'งานมีอะไรบ้าง' }));
  });
});
