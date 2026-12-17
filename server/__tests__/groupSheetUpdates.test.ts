// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJsonWriter } from '../jsonFileQueue';
import { GroupChatLog } from '../groupChatLog';
import { SheetAccessError, type GoogleSheets, type SheetGrid } from '../googleSheets';
import { parseTaskGrid } from '../sheetGrid';
import {
  formatNothing, formatProposal, formatResult, validateProposal, type ProposalItem, type ProposalSheet,
} from '../sheetProposals';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { applySheetRequests } from './helpers/applySheetRequests';
import type { ChatMessage } from '../groupChat';
import { aiConfigFromEnv } from '../aiClient';

const aimian = (key: string) => aiConfigFromEnv({ AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: key });
import {
  createSheetUpdateService, createSummaryAi, TEXT_APOLOGY, TEXT_CANCELLED, TEXT_CONFIRM_NOT_ALLOWED, TEXT_LINK_FIRST,
  TEXT_NO_NEW_MESSAGES, TEXT_NO_SHEET_PROJECTS, TEXT_NOTHING_CONFIRMABLE, TEXT_NOT_CONFIGURED, TEXT_NOTHING_WAITING, TEXT_OUT_OF_RANGE,
  TEXT_SUMMARY_NOT_ALLOWED, TEXT_PROPOSAL_CHANGED, TEXT_STILL_OPEN, REASON_WRITE_FAILED, REASON_WRITE_RETRY, TEXT_RESUMMARY,
  TEXT_CONFIRM_USAGE, TEXT_MORE_HIDDEN, TEXT_AMEND_EMPTY,
  type SheetUpdateDeps, type SheetUpdateRequester,
} from '../groupSheetUpdates';

const KEY = 'line:g1';
const EMAIL = 'taskbot@proj.iam.gserviceaccount.com';
const HEADER = ['ประเภท', 'Module', 'Feature', 'Task', 'Owner', 'Status', 'Start', 'End', 'เพิ่มเติม'];
const url = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;
const START = Date.UTC(2026, 11, 2, 3, 0); // 10:00 Bangkok, 2026-12-02
const TODAY = '2026-12-02';
const MIN = 60_000;

function grids(): Record<string, SheetGrid> {
  return {
    'sheet-a': {
      spreadsheetId: 'sheet-a', sheetId: 1, title: 'Plan', merges: [],
      values: [
        HEADER,
        ['Alpha', 'Login', '', 'Login page', 'Ann', 'Doing', 46200, 46210, ''],
        ['', '', '', 'Logout', 'Bob', 'Todo', 46211, 46215, ''],
        ['Gamma', 'Core', '', 'Secret task', 'Cid', 'Todo', 46200, 46210, ''],
      ],
    },
    'sheet-b': {
      spreadsheetId: 'sheet-b', sheetId: 2, title: 'Plan', merges: [],
      values: [HEADER, ['Beta', 'Setup', '', 'Install', 'Bob', 'Todo', 46300, 46310, '']],
    },
  };
}

const workspace = () => ({
  [STORAGE_KEYS.users]: [
    { id: 'u1', name: 'Ann Admin', role: 'admin', excelAlias: 'Ann' },
    { id: 'u2', name: 'Bob Super', role: 'supervisor', excelAlias: 'Bob' },
    { id: 'u3', name: 'Cid Staff', role: 'staff', excelAlias: 'Cid' },
  ],
  [STORAGE_KEYS.projects]: [
    { id: 'p1', name: 'Alpha', sourceSheetUrl: url('sheet-a') },
    { id: 'p2', name: 'Beta', sourceSheetUrl: url('sheet-b') },
    { id: 'p3', name: 'NoSheet' },
    { id: 'p9', name: 'Gamma', sourceSheetUrl: url('sheet-a') },
  ],
});

const ev = (quote: string) => ({ speaker: 'Bob', quote });
const ITEMS = [
  { kind: 'update', project: 'Alpha', ref: 'R2', status: 'completed', evidence: ev('login เสร็จแล้ว') },
  { kind: 'add', project: 'Alpha', module: 'Login', title: 'Remember me', owner: 'Bob', evidence: ev('เพิ่มงาน remember me ให้ Bob') },
  { kind: 'update', project: 'Beta', ref: 'R2', owner: 'Ann', evidence: ev('Install ให้ Ann ทำ') },
];
const AI_JSON = JSON.stringify({ items: ITEMS });

const supervisor = { platformUserId: 'L-u2', taskflowUserId: 'u2' };
const admin = { platformUserId: 'L-u1', taskflowUserId: 'u1' };
const staff = { platformUserId: 'L-u3', taskflowUserId: 'u3' };
const LINKED = ['p1', 'p2', 'p3'];

/** The sheets the service is expected to hand to the AI: rows of linked projects only. */
function proposalSheets(g: Record<string, SheetGrid>): ProposalSheet[] {
  const linked: Record<string, { id: string; name: string }[]> = {
    'sheet-a': [{ id: 'p1', name: 'Alpha' }], 'sheet-b': [{ id: 'p2', name: 'Beta' }],
  };
  return Object.entries(linked).map(([id, projects]) => ({
    spreadsheetId: id, sheetUrl: url(id), projects,
    rows: parseTaskGrid(g[id]).rows.filter((r) => projects.some((p) => p.name === r.project)),
  }));
}
const expectedItems = (json = AI_JSON) =>
  validateProposal(json, { sheets: proposalSheets(grids()), aliases: ['Ann', 'Bob', 'Cid'], today: TODAY });

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true }))); });

async function setup(over: Partial<SheetUpdateDeps> & { aiReply?: string | Error; failRead?: Record<string, Error> } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'sheetupd-'));
  dirs.push(dir);
  const clock = { t: START };
  const log = new GroupChatLog(join(dir, 'log.json'), createJsonWriter(dir), () => clock.t);
  await log.load();
  const state = grids();
  const ws = workspace(); // what loadWorkspace returns; tests may change it
  const sheets: GoogleSheets = {
    clientEmail: EMAIL,
    readTaskSheet: vi.fn(async (id: string) => {
      if (over.failRead?.[id]) throw over.failRead[id];
      return structuredClone(state[id]);
    }),
    batchUpdate: vi.fn(async (id: string, requests: object[]) => { state[id] = applySheetRequests(state[id], requests); }),
  };
  const ai = vi.fn(async (_messages: ChatMessage[], _tools?: unknown[]) => {
    const reply = over.aiReply ?? AI_JSON;
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const refresh = vi.fn(async () => {});
  const sleep = vi.fn(async () => {});
  const deps: SheetUpdateDeps = {
    sheets, ai, loadWorkspace: async () => structuredClone(ws), refresh, log, now: () => clock.t, sleep, ...over,
  };
  const service = createSheetUpdateService(deps);
  for (const [speaker, text] of [['Bob', 'login เสร็จแล้ว'], ['Bob', 'เพิ่มงาน remember me ให้ Bob'], ['Ann', 'Install ให้ Ann ทำ']]) {
    await service.record(KEY, { speaker, text });
  }
  const summarize = (requester: SheetUpdateRequester = supervisor, projectIds = LINKED) =>
    service.summarize({ key: KEY, groupName: 'Team', projectIds, requester });
  const confirm = (text: string, requester: SheetUpdateRequester = supervisor, projectIds = LINKED) =>
    service.confirm({ key: KEY, projectIds, requester, text });
  return { service, log, clock, state, ws, sheets, ai, refresh, sleep, summarize, confirm };
}

const seqs = (log: GroupChatLog) => log.window(KEY).entries.map((e) => e.seq);

describe('summarize', () => {
  it('gives the AI read-only tools over the linked sheets', async () => {
    const t = await setup();
    await t.summarize();
    const tools = t.ai.mock.calls[0][1] as { name: string; run(a: object): any }[];
    expect(tools.map((tool) => tool.name)).toEqual(['search_tasks', 'get_task', 'check_proposal']);
    const found = tools[0].run({ query: 'login' });
    expect(found.total).toBeGreaterThan(0);
    expect(found.tasks[0]).toHaveProperty('ref');
  });

  it('refuses staff and unlinked requesters', async () => {
    const t = await setup();
    expect(await t.summarize(staff)).toBe(TEXT_SUMMARY_NOT_ALLOWED);
    expect(await t.summarize({ platformUserId: 'L-x', taskflowUserId: null })).toBe(TEXT_LINK_FIRST);
    expect(t.ai).not.toHaveBeenCalled();
    expect(await t.service.canSummarize('u3')).toBe(false);
    expect(await t.service.canSummarize(null)).toBe(false);
    expect(await t.service.canSummarize('u1')).toBe(true);
    expect(await t.service.canSummarize('u2')).toBe(true);
  });

  it('lists linked projects without a sheet', async () => {
    const t = await setup({ aiReply: '{"items":[]}' });
    expect(await t.summarize()).toContain('NoSheet');
    const none = await t.summarize(supervisor, ['p3']);
    expect(none).toContain(TEXT_NO_SHEET_PROJECTS);
    expect(none).toContain('NoSheet');
    expect(t.ai).toHaveBeenCalledTimes(1);
  });

  it('proposes from the log window and keeps the checkpoint', async () => {
    const t = await setup({ aiReply: JSON.stringify({ items: [...ITEMS, { kind: 'update', project: 'Gamma', ref: 'R4', status: 'completed', evidence: ev('x') }] }) });
    const reply = await t.summarize();
    const messages = t.ai.mock.calls[0][0];
    const user = messages.filter((m) => m.role === 'user').map((m) => m.content).join('\n');
    for (const text of ['login เสร็จแล้ว', 'เพิ่มงาน remember me ให้ Bob', 'Install ให้ Ann ทำ', 'Login page', 'Install']) expect(user).toContain(text);
    expect(user).not.toContain('Secret task'); // other projects in a shared sheet stay out of reach
    const { items, hidden, unchanged, unsure } = expectedItems(JSON.stringify({ items: [...ITEMS, { kind: 'update', project: 'Gamma', ref: 'R4', status: 'completed', evidence: ev('x') }] }));
    expect(unchanged).toEqual([{ about: 'โปรเจคที่ไม่พบในชีตที่บอทอ่านได้', reason: 'ไม่พบโปรเจคนี้ในชีตที่บอทอ่านได้', evidence: ev('x') }]);
    expect(reply).toBe(formatProposal({ items, hidden, coveredUntil: 3, remaining: 0, dropped: false, noSheet: ['NoSheet'], unchanged, unsure }));
    expect(reply).not.toContain('Gamma');
    expect(seqs(t.log)).toEqual([1, 2, 3]);
  });

  it('nothing to change says why', async () => {
    const t = await setup({ aiReply: JSON.stringify({
      items: [{ kind: 'update', project: 'Alpha', ref: 'R2', status: 'in_progress', evidence: ev('login เสร็จแล้ว') }],
      skipped: [{ about: 'Install', reason: 'ไม่แน่ใจ', evidence: ev('Install ให้ Ann ทำ') }],
    }) });
    const reply = await t.summarize();
    expect(reply.startsWith('ไม่พบรายการที่ต้องแก้ในชีตจากแชทที่ผ่านมา')).toBe(true);
    expect(reply).toContain('ไม่ต้องแก้:\n- Alpha / Login: Login page\n  สถานะเป็น "in_progress" อยู่แล้ว');
    expect(reply).toContain('บอทไม่แน่ใจ (ไม่ได้เสนอ):\n- Install\n  ไม่แน่ใจ');
    expect(seqs(t.log)).toEqual([]);
  });
  it('nothing to change moves the checkpoint', async () => {
    const t = await setup({ aiReply: '{"items":[]}' });
    expect(await t.summarize()).toBe(formatNothing({ coveredUntil: 3, remaining: 0, noSheet: ['NoSheet'] }));
    expect(seqs(t.log)).toEqual([]);
  });

  it('AI failure or timeout keeps the log', async () => {
    for (const aiReply of [new Error('timeout'), 'not json']) {
      const t = await setup({ aiReply });
      expect(await t.summarize()).toBe(TEXT_APOLOGY);
      expect(seqs(t.log)).toEqual([1, 2, 3]);
      expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
    }
  });

  it('replies when there is nothing new to read', async () => {
    const t = await setup();
    await t.log.trimThrough(KEY, 3);
    expect(await t.summarize()).toBe(TEXT_NO_NEW_MESSAGES);
    expect(t.ai).not.toHaveBeenCalled();
  });

  it('not configured', async () => {
    expect(await (await setup({ sheets: null })).summarize()).toBe(TEXT_NOT_CONFIGURED);
    expect(await (await setup({ ai: undefined })).summarize()).toBe(TEXT_NOT_CONFIGURED);
  });
});

describe('confirm', () => {
  it('confirm all applies, refreshes and trims', async () => {
    const t = await setup();
    await t.summarize();
    await t.service.record(KEY, { speaker: 'Ann', text: 'later message' });
    const reply = await t.confirm('  ยืนยัน ');
    const rowsA = parseTaskGrid(t.state['sheet-a']).rows;
    expect(rowsA.find((r) => r.title === 'Login page')?.status).toBe('completed');
    expect(rowsA.find((r) => r.title === 'Remember me')).toMatchObject({ module: 'Login', owner: 'Bob', start: TODAY });
    expect(parseTaskGrid(t.state['sheet-b']).rows[0].owner).toBe('Ann');
    expect(t.sleep).toHaveBeenCalledWith(2000);
    expect(t.refresh).toHaveBeenCalledTimes(2);
    expect(t.refresh).toHaveBeenCalledWith(url('sheet-a'), ['p1']);
    expect(t.refresh).toHaveBeenCalledWith(url('sheet-b'), ['p2']);
    expect(seqs(t.log)).toEqual([4]);
    const { items } = expectedItems();
    expect(reply).toBe(formatResult({ applied: items, skipped: [], refreshed: true }));
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
  });

  it('reports each written spreadsheet so cached reads are dropped', async () => {
    const onSheetWritten = vi.fn();
    const t = await setup({ onSheetWritten });
    await t.summarize();
    await t.confirm('ยืนยัน');
    expect(onSheetWritten.mock.calls.map(([id]) => id).sort()).toEqual(['sheet-a', 'sheet-b']);
  });

  it('reports nothing when a confirm writes nothing', async () => {
    const onSheetWritten = vi.fn();
    const t = await setup({ onSheetWritten });
    await t.summarize();
    await t.confirm('ยกเลิก');
    expect(onSheetWritten).not.toHaveBeenCalled();
  });

  it('confirm some applies only those numbers', async () => {
    const t = await setup();
    await t.summarize();
    const reply = await t.confirm('ยืนยัน 1,3');
    const rowsA = parseTaskGrid(t.state['sheet-a']).rows;
    expect(rowsA.find((r) => r.title === 'Login page')?.status).toBe('completed');
    expect(rowsA.find((r) => r.title === 'Remember me')).toBeUndefined();
    expect(parseTaskGrid(t.state['sheet-b']).rows[0].owner).toBe('Ann');
    const { items } = expectedItems();
    expect(reply).toBe(formatResult({ applied: [items[0], items[2]], skipped: [], refreshed: true }));
    expect(seqs(t.log)).toEqual([]);
  });

  it('accepts a polite confirm with Thai digits separated by spaces', async () => {
    const t = await setup();
    await t.summarize();
    const { items } = expectedItems();
    expect(await t.confirm('ยืนยัน ๑ ๓ ครับ')).toBe(formatResult({ applied: [items[0], items[2]], skipped: [], refreshed: true }));
  });

  it('rejects out-of-range numbers and keeps the proposal', async () => {
    const t = await setup();
    await t.summarize();
    expect(await t.confirm('ยืนยัน 2,7')).toBe(TEXT_OUT_OF_RANGE);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
    expect(await t.confirm('ยืนยัน 2')).toContain('Remember me');
  });

  it('cancel keeps the log', async () => {
    const t = await setup();
    await t.summarize();
    expect(await t.confirm('ยกเลิก')).toBe(TEXT_CANCELLED);
    expect(seqs(t.log)).toEqual([1, 2, 3]);
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  });

  it('ignores a confirm from a staff member', async () => {
    const t = await setup();
    await t.summarize();
    expect(await t.confirm('ยืนยัน', staff)).toBe(TEXT_CONFIRM_NOT_ALLOWED);
    expect(await t.confirm('ยกเลิก', { platformUserId: 'L-x', taskflowUserId: null })).toBe(TEXT_CONFIRM_NOT_ALLOWED);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
    expect(seqs(t.log)).toEqual([1, 2, 3]);
    expect(await t.confirm('ยืนยัน 1')).toContain('Login page');
  });

  it('admin can confirm another supervisor\'s proposal', async () => {
    const t = await setup();
    await t.summarize();
    expect(await t.confirm('ยืนยัน', admin)).toBe(formatResult({ applied: expectedItems().items, skipped: [], refreshed: true }));
  });

  it('confirm after expiry writes nothing', async () => {
    const t = await setup();
    await t.summarize();
    t.clock.t += 30 * MIN + 1;
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
    expect(seqs(t.log)).toEqual([1, 2, 3]);
  });

  it('a new summary replaces the open proposal', async () => {
    const t = await setup();
    await t.summarize();
    t.ai.mockResolvedValueOnce(JSON.stringify({ items: [ITEMS[2]] }));
    await t.summarize();
    const reply = await t.confirm('ยืนยัน');
    expect(reply).toBe(formatResult({ applied: expectedItems(JSON.stringify({ items: [ITEMS[2]] })).items, skipped: [], refreshed: true }));
    expect(parseTaskGrid(t.state['sheet-a']).rows.find((r) => r.title === 'Login page')?.status).toBe('in_progress');
  });

  it('a re-summary that finds nothing while a proposal is open keeps the chat', async () => {
    const t = await setup();
    await t.summarize();
    t.ai.mockResolvedValueOnce('{"items":[]}');
    await t.summarize();
    expect(seqs(t.log)).toEqual([1, 2, 3]);
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
  });

  it('"แก้ข้อ ..." redraws the open proposal with the change and the chat behind it', async () => {
    const t = await setup();
    await t.summarize();
    const shown = await t.summarize();
    const amended = [ITEMS[0], { ...ITEMS[1], owner: 'Ann' }, ITEMS[2]];
    t.ai.mockResolvedValueOnce(JSON.stringify({ items: amended }));
    const reply = await t.service.confirm({ key: KEY, projectIds: LINKED, requester: supervisor, text: 'แก้ข้อ 2 เป็น Ann รับผิดชอบ', speaker: 'Sup' });
    expect(reply).toBe(formatProposal({ ...expectedItems(JSON.stringify({ items: amended })), coveredUntil: 3, remaining: 0, dropped: false, noSheet: ['NoSheet'] }));
    const data = JSON.parse(t.ai.mock.calls.at(-1)![0].find((m) => m.role === 'user')!.content.replace(/^[^{]*/, ''));
    expect(data.correction).toEqual({ previousProposal: shown.replace(/\s+/g, ' ').trim(), speaker: 'Sup', request: 'แก้ข้อ 2 เป็น Ann รับผิดชอบ' });
    expect(data.chat).toContain('เพิ่มงาน remember me ให้ Bob');
    expect(seqs(t.log)).toEqual([1, 2, 3]);
    expect(await t.confirm('ยืนยัน 2')).toBe(formatResult({ applied: [expectedItems(JSON.stringify({ items: amended })).items[1]], skipped: [], refreshed: true }));
    expect(parseTaskGrid(t.state['sheet-a']).rows.find((r) => r.title === 'Remember me')?.owner).toBe('Ann');
  });

  it('a correction is refused for staff and keeps the proposal when it leaves nothing', async () => {
    const t = await setup();
    await t.summarize();
    expect(await t.confirm('แก้ข้อ 1 เป็น todo', staff)).toBe(TEXT_CONFIRM_NOT_ALLOWED);
    t.ai.mockResolvedValueOnce('{"items":[]}');
    expect(await t.confirm('แก้ ตัดออกหมดเลย')).toBe(TEXT_AMEND_EMPTY);
    expect(await t.confirm('ยืนยัน 1')).toBe(formatResult({ applied: [expectedItems().items[0]], skipped: [], refreshed: true }));
  });

  it('"แก้..." with no open proposal is ordinary chat', async () => {
    const t = await setup();
    expect(await t.confirm('แก้บั๊กหน้า login เสร็จแล้ว')).toBeNull();
  });

  it('skips items whose project was unlinked since the proposal', async () => {
    const t = await setup();
    await t.summarize();
    const reply = await t.confirm('ยืนยัน', supervisor, ['p1']);
    const { items } = expectedItems();
    expect(reply).toBe(formatResult({ applied: [items[0], items[1]], skipped: [{ item: items[2], reason: 'project_unlinked' }], refreshed: true }));
    expect(parseTaskGrid(t.state['sheet-b']).rows[0].owner).toBe('Bob');
    expect(t.refresh).toHaveBeenCalledTimes(1);
  });

  it('reports an unshared sheet with the service-account email', async () => {
    const t = await setup();
    await t.summarize();
    vi.mocked(t.sheets.readTaskSheet).mockImplementation(async (id) => {
      if (id === 'sheet-b') throw new SheetAccessError(403, 'sheet-b');
      return structuredClone(t.state[id]);
    });
    const reply = await t.confirm('ยืนยัน');
    const { items } = expectedItems();
    expect(reply).toBe(formatResult({
      applied: [items[0], items[1]], skipped: [{ item: items[2], reason: 'no_access', email: EMAIL }], refreshed: true,
    }));
    expect(reply).toContain(EMAIL);
    expect(reply).not.toContain('private_key');
    expect(parseTaskGrid(t.state['sheet-a']).rows.find((r) => r.title === 'Login page')?.status).toBe('completed');
    expect(t.refresh).toHaveBeenCalledWith(url('sheet-a'), ['p1']);
    expect(t.refresh).toHaveBeenCalledTimes(1);
  });

  it('writes an update to its row after a row was inserted above it', async () => {
    const t = await setup();
    await t.summarize();
    t.state['sheet-a'].values.splice(1, 0, ['Alpha', 'Login', '', 'Inserted', 'Ann', 'Doing']);
    t.state['sheet-a'].values[2][0] = '';
    const reply = await t.confirm('ยืนยัน 1');
    expect(reply).toBe(formatResult({ applied: [expectedItems().items[0]], skipped: [], refreshed: true }));
    const rows = parseTaskGrid(t.state['sheet-a']).rows;
    expect(rows.find((r) => r.title === 'Login page')).toMatchObject({ ref: 'R3', status: 'completed' });
    expect(rows.find((r) => r.title === 'Inserted')?.status).toBe('in_progress');
  });

  it('skips a row that changed in the sheet since the proposal', async () => {
    const t = await setup();
    await t.summarize();
    t.state['sheet-a'].values[1][4] = 'Cid'; // someone changed Login page's owner by hand
    const reply = await t.confirm('ยืนยัน 1');
    expect(reply).toBe(`${formatResult({ applied: [], skipped: [{ item: expectedItems().items[0], reason: 'row_changed' }], refreshed: true })}\n\n${TEXT_RESUMMARY}`);
    expect(t.refresh).not.toHaveBeenCalled();
    expect(seqs(t.log)).toEqual([1, 2, 3]);
  });

  it('a confirm retried after a write that timed out but landed does not add the task twice', async () => {
    const t = await setup();
    await t.summarize();
    const write = vi.mocked(t.sheets.batchUpdate).getMockImplementation()!;
    vi.mocked(t.sheets.batchUpdate).mockImplementationOnce(async (id, requests) => {
      await write(id, requests);
      throw new Error('timeout');
    });
    expect(await t.confirm('ยืนยัน 2')).toBe(TEXT_APOLOGY);
    const reply = await t.confirm('ยืนยัน 2');
    expect(reply).toBe(`${formatResult({ applied: [], skipped: [{ item: expectedItems().items[1], reason: 'already_exists' }], refreshed: true })}\n\n${TEXT_RESUMMARY}`);
    expect(parseTaskGrid(t.state['sheet-a']).rows.filter((r) => r.title === 'Remember me')).toHaveLength(1);
  });

  it('nothing applied with a write failure: the texts agree that confirming again is the way to retry', async () => {
    const t = await setup();
    await t.summarize();
    t.state['sheet-a'].values[1][4] = 'Cid'; // item 1 is now row_changed
    vi.mocked(t.sheets.batchUpdate).mockImplementation(async () => { throw new Error('HTTP 500'); });
    const reply = await t.confirm('ยืนยัน 1,3');
    const { items } = expectedItems();
    expect(reply).toBe(`${formatResult({
      applied: [], skipped: [{ item: items[0], reason: 'row_changed' }, { item: items[2], reason: REASON_WRITE_RETRY }], refreshed: true,
    })}\n\n${TEXT_STILL_OPEN}`);
    expect(reply).not.toContain(REASON_WRITE_FAILED);
    expect(seqs(t.log)).toEqual([1, 2, 3]);
  });

  it('checks that each add is in the sheet after writing and reports one that is not', async () => {
    const t = await setup();
    await t.summarize();
    const write = vi.mocked(t.sheets.batchUpdate).getMockImplementation()!;
    vi.mocked(t.sheets.batchUpdate).mockImplementation(async (id, requests) => {
      await write(id, requests);
      // Something else in the sheet moved the new row under another module.
      const values = t.state[id].values;
      const index = values.findIndex((v) => v[3] === 'Remember me');
      if (index > 0) values.push(['Delta', 'Misc', '', ...values.splice(index, 1)[0].slice(3)]);
    });
    const reply = await t.confirm('ยืนยัน');
    const { items } = expectedItems();
    expect(reply).toBe(formatResult({ applied: [items[0], items[2]], skipped: [{ item: items[1], reason: 'verify_failed' }], refreshed: true }));
    expect(reply).toContain('เพิ่มแล้วแต่ตรวจไม่พบในตำแหน่งที่ควร กรุณาตรวจชีต');
    // The write happened, so the proposal is closed and the log trimmed; nothing is undone.
    expect(seqs(t.log)).toEqual([]);
    expect(t.refresh).toHaveBeenCalledWith(url('sheet-a'), ['p1']);
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
  });

  it('keeps the adds applied when the check read fails', async () => {
    const t = await setup();
    await t.summarize();
    const read = vi.mocked(t.sheets.readTaskSheet).getMockImplementation()!;
    let reads = 0;
    vi.mocked(t.sheets.readTaskSheet).mockImplementation(async (id) => {
      if (id === 'sheet-a' && ++reads === 2) throw new Error('HTTP 503');
      return read(id);
    });
    expect(await t.confirm('ยืนยัน 2')).toBe(formatResult({ applied: [expectedItems().items[1]], skipped: [], refreshed: true }));
  });

  it('does not trim the log when some items were not shown, so /plan again can show them', async () => {
    const adds = Array.from({ length: 21 }, (_, i) => ({ kind: 'add', project: 'Alpha', module: 'Login', title: `T${i}`, owner: 'Bob', evidence: ev(`T${i}`) }));
    const t = await setup({ aiReply: JSON.stringify({ items: adds }) });
    const proposal = await t.summarize();
    expect(proposal).toContain('ยืนยันชุดนี้แล้วสั่ง /plan อีกครั้งเพื่อดูที่เหลือ');
    const reply = await t.confirm('ยืนยัน');
    expect(reply).toContain('เขียนลงชีตแล้ว 20 รายการ');
    expect(reply).toContain(TEXT_MORE_HIDDEN);
    expect(seqs(t.log)).toEqual([1, 2, 3]);
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
    // The next summary proposes only what is still missing: written adds are already in the sheet.
    const again = await t.summarize();
    expect(again).toContain('1. [เพิ่ม] Alpha / Login: T20');
    expect(again).not.toContain('. [เพิ่ม] Alpha / Login: T19'); // written: no longer proposed
    expect(again).toContain('และอีก 10 รายการ'); // the 20 written adds are only listed up to 10
  });

  it('refuses a confirm from a requester who is no longer a supervisor or admin, but lets them cancel', async () => {
    const t = await setup();
    await t.summarize();
    (t.ws[STORAGE_KEYS.users] as { id: string; role: string }[])[1].role = 'staff';
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_CONFIRM_NOT_ALLOWED);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
    expect(await t.confirm('ยกเลิก')).toBe(TEXT_CANCELLED);
  });

  it('refuses a non-requester who is no longer an admin', async () => {
    const t = await setup();
    await t.summarize();
    (t.ws[STORAGE_KEYS.users] as { id: string; role: string }[])[0].role = 'supervisor';
    expect(await t.confirm('ยืนยัน', admin)).toBe(TEXT_CONFIRM_NOT_ALLOWED);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  });

  it('skips items whose project now points at another sheet or was deleted', async () => {
    const t = await setup();
    await t.summarize();
    const projects = t.ws[STORAGE_KEYS.projects] as { id: string; sourceSheetUrl?: string }[];
    projects.find((p) => p.id === 'p2')!.sourceSheetUrl = url('sheet-z');
    const reply = await t.confirm('ยืนยัน 1,3');
    const { items } = expectedItems();
    expect(reply).toBe(formatResult({ applied: [items[0]], skipped: [{ item: items[2], reason: 'sheet_changed' }], refreshed: true }));
    expect(parseTaskGrid(t.state['sheet-b']).rows[0].owner).toBe('Bob');

    const u = await setup();
    await u.summarize();
    u.ws[STORAGE_KEYS.projects] = u.ws[STORAGE_KEYS.projects].filter((p) => p.id !== 'p2');
    expect(await u.confirm('ยืนยัน 3')).toBe(`${formatResult({ applied: [], skipped: [{ item: items[2], reason: 'project_unlinked' }], refreshed: true })}\n\n${TEXT_RESUMMARY}`);
  });

  it('answers a malformed confirm with the usage while a proposal is open', async () => {
    const t = await setup();
    expect(await t.confirm('ยืนยันนะ')).toBeNull(); // nothing open: normal Q&A
    await t.summarize();
    expect(await t.confirm('ยืนยันนะ')).toBe(TEXT_CONFIRM_USAGE);
    expect(await t.confirm('ยกเลิกอันที่ 2')).toBe(TEXT_CONFIRM_USAGE);
    expect(await t.confirm('งานไหนยืนยันแล้ว')).toBeNull();
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  });

  it('all sheets unshared: nothing written keeps the log and the proposal', async () => {
    const t = await setup();
    await t.summarize();
    vi.mocked(t.sheets.readTaskSheet).mockImplementation(async (id) => { throw new SheetAccessError(403, id); });
    const reply = await t.confirm('ยืนยัน');
    const { items } = expectedItems();
    expect(reply).toBe(`${formatResult({
      applied: [], skipped: items.map((item) => ({ item, reason: 'no_access', email: EMAIL })), refreshed: true,
    })}\n\n${TEXT_STILL_OPEN}`);
    expect(seqs(t.log)).toEqual([1, 2, 3]);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
    // The sheet gets shared; confirming again now writes.
    vi.mocked(t.sheets.readTaskSheet).mockImplementation(async (id) => structuredClone(t.state[id]));
    expect(await t.confirm('ยืนยัน')).toBe(formatResult({ applied: items, skipped: [], refreshed: true }));
    expect(seqs(t.log)).toEqual([]);
  });

  it('a write failure after another sheet applied trims and tells people to fix it in the sheet', async () => {
    const t = await setup();
    await t.summarize();
    const write = vi.mocked(t.sheets.batchUpdate).getMockImplementation()!;
    vi.mocked(t.sheets.batchUpdate).mockImplementation(async (id, requests) => {
      if (id === 'sheet-b') throw new Error('HTTP 500');
      return write(id, requests);
    });
    const reply = await t.confirm('ยืนยัน');
    const { items } = expectedItems();
    expect(reply).toBe(formatResult({
      applied: [items[0], items[1]], skipped: [{ item: items[2], reason: REASON_WRITE_FAILED }], refreshed: true,
    }));
    expect(reply).toContain('เขียนชีตไม่สำเร็จ กรุณาแก้ในชีตเอง');
    expect(seqs(t.log)).toEqual([]);
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
  });

  it('a confirm queued behind a re-summary does not apply the new proposal', async () => {
    const t = await setup();
    await t.summarize();
    let release!: (json: string) => void;
    t.ai.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));
    const resummary = t.summarize();
    await vi.waitFor(() => expect(t.ai).toHaveBeenCalledTimes(2));
    const confirming = t.confirm('ยืนยัน 1');
    release(JSON.stringify({ items: [ITEMS[2]] }));
    await resummary;
    expect(await confirming).toBe(TEXT_PROPOSAL_CHANGED);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
    // The new proposal is still open for a confirm made after it was posted.
    expect(await t.confirm('ยืนยัน 1')).toContain('Install');
  });

  it('a confirm sent before any proposal does not apply one that appears meanwhile', async () => {
    const t = await setup();
    let release!: (json: string) => void;
    t.ai.mockImplementationOnce(() => new Promise<string>((resolve) => { release = resolve; }));
    const summary = t.summarize();
    await vi.waitFor(() => expect(t.ai).toHaveBeenCalledTimes(1));
    const confirming = t.confirm('ยืนยัน');
    release(AI_JSON);
    await summary;
    expect(await confirming).toBe(TEXT_PROPOSAL_CHANGED);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  });

  it('two groups confirming on one spreadsheet never write a stale row', async () => {
    const t = await setup();
    const KEY2 = 'telegram:g2';
    await t.service.record(KEY2, { speaker: 'Bob', text: 'Secret task เสร็จแล้ว' });
    await t.summarize(); // group 1: Alpha (adds a row above Gamma's rows)
    t.ai.mockResolvedValueOnce(JSON.stringify({ items: [{ kind: 'update', project: 'Gamma', ref: 'R4', status: 'completed', evidence: ev('Secret task เสร็จแล้ว') }] }));
    expect(await t.service.summarize({ key: KEY2, groupName: 'G2', projectIds: ['p9'], requester: supervisor })).toContain('Secret task');
    // Reads snapshot the sheet, then yield, so without a per-spreadsheet lock both groups build from the same old grid.
    vi.mocked(t.sheets.readTaskSheet).mockImplementation(async (id) => {
      const grid = structuredClone(t.state[id]);
      await new Promise((resolve) => setTimeout(resolve, 10));
      return grid;
    });
    const [, second] = await Promise.all([
      t.confirm('ยืนยัน 2'),
      t.service.confirm({ key: KEY2, projectIds: ['p9'], requester: supervisor, text: 'ยืนยัน' }),
    ]);
    const rows = parseTaskGrid(t.state['sheet-a']).rows;
    // Group 1's insert moved Secret task from R4 to R5: group 2 reads the sheet after that write and follows
    // the task to R5, instead of writing R4 (now Remember me) from a stale read.
    expect(rows.find((r) => r.title === 'Remember me')?.status).toBe('todo');
    expect(rows.find((r) => r.title === 'Secret task')).toMatchObject({ ref: 'R5', status: 'completed' });
    expect(second).toContain('เขียนลงชีตแล้ว 1 รายการ');
  });

  it('refresh failure still reports success', async () => {
    const t = await setup();
    await t.summarize();
    t.refresh.mockRejectedValue(new Error('export not ready'));
    const reply = await t.confirm('ยืนยัน 1');
    expect(reply).toBe(formatResult({ applied: [expectedItems().items[0]], skipped: [], refreshed: false }));
    expect(t.refresh).toHaveBeenCalledTimes(2); // retried once
    expect(seqs(t.log)).toEqual([]);
  });

  it('retries a refresh once and reports refreshed when the retry works', async () => {
    const t = await setup();
    await t.summarize();
    t.refresh.mockRejectedValueOnce(new Error('export not ready'));
    expect(await t.confirm('ยืนยัน 1')).toBe(formatResult({ applied: [expectedItems().items[0]], skipped: [], refreshed: true }));
    expect(t.refresh).toHaveBeenCalledTimes(2);
  });

  it('applies only once when ยืนยัน arrives twice', async () => {
    const t = await setup();
    await t.summarize();
    const [first, second] = await Promise.all([t.confirm('ยืนยัน'), t.confirm('ยืนยัน')]);
    expect(first).toBe(formatResult({ applied: expectedItems().items, skipped: [], refreshed: true }));
    expect(second).toBe(TEXT_NOTHING_WAITING);
    expect(t.sheets.batchUpdate).toHaveBeenCalledTimes(2); // once per sheet
  });

  it('confirm returns null for non-confirm text or no open proposal', async () => {
    const t = await setup();
    expect(await t.confirm('สวัสดี')).toBeNull();
    expect(await t.confirm('ยืนยันนะ')).toBeNull();
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
    expect(await t.confirm('ยกเลิก')).toBe(TEXT_NOTHING_WAITING);
    await t.summarize();
    expect(await t.confirm('hello')).toBeNull();
  });

  it('forget drops the log and the open proposal', async () => {
    const t = await setup();
    await t.summarize();
    await t.service.forget(KEY);
    expect(seqs(t.log)).toEqual([]);
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_WAITING);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  });

  it('a forget during apply does not trim the restarted log', async () => {
    const t = await setup();
    await t.summarize();
    t.refresh.mockImplementationOnce(async () => {
      await t.service.forget(KEY);
      await t.service.record(KEY, { speaker: 'Ann', text: 'after reset' });
    });
    await t.confirm('ยืนยัน 1');
    expect(t.log.window(KEY).entries.map((e) => e.text)).toEqual(['after reset']);
  });

  it('a proposal with only flagged items cannot be confirmed', async () => {
    const t = await setup({ aiReply: JSON.stringify({ items: [{ ...ITEMS[2], owner: 'Zed' }] }) });
    expect(await t.summarize()).toContain('Zed');
    expect(await t.confirm('ยืนยัน')).toBe(TEXT_NOTHING_CONFIRMABLE);
    expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
    expect(await t.confirm('ยกเลิก')).toBe(TEXT_CANCELLED);
  });
});

describe('summarize with an unshared sheet', () => {
  it('names the service-account email and still proposes for the readable sheet', async () => {
    const t = await setup({ failRead: { 'sheet-b': new SheetAccessError(404, 'sheet-b') } });
    const reply = await t.summarize();
    expect(reply).toContain(EMAIL);
    expect(reply).toContain('Beta');
    expect(reply).toContain('Login page');
    expect(reply).not.toContain('private_key');
  });
});

describe('createSummaryAi', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is undefined without a key', () => {
    expect(createSummaryAi(null)).toBeUndefined();
  });

  it('calls Aimian in JSON mode and returns the content', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status:'completed', content: '{"items":[]}' })));
    vi.stubGlobal('fetch', fetchMock);
    const ai = createSummaryAi(aimian('k-123'))!;
    const messages = [{ role: 'system' as const, content: 'json please' }];
    expect(await ai(messages)).toBe('{"items":[]}');
    const [target, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe('http://127.0.0.1:4000/v1/assistants/bot/run');
    expect((init.headers as Record<string, string>)['X-Aimian-Api-Key']).toBe('k-123');
    expect(JSON.parse(String(init.body))).toMatchObject({
      messages: [{ role: 'system', content: expect.stringMatching(/^json please\n.*ห้ามใช้อักษรจีน/s) }], jsonMode: true, temperature: 0.2, maxTokens: 4000,
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('leaves model selection to Aimian', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status:'completed', content: '{"items":[]}' })));
    vi.stubGlobal('fetch', fetchMock);
    await createSummaryAi(aiConfigFromEnv({ AIMIAN_ASSISTANT_ID: 'bot', AIMIAN_API_KEY: 'o-1' }))!([{ role: 'user', content: 'q' }]);
    const [target, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(target).toBe('http://127.0.0.1:4000/v1/assistants/bot/run');
    expect(JSON.parse(String(init.body))).not.toHaveProperty('model');
  });

  it('throws on an error status or empty content', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 500 })));
    await expect(createSummaryAi(aimian('k'))!([])).rejects.toThrow();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ choices: [] }))));
    await expect(createSummaryAi(aimian('k'))!([])).rejects.toThrow();
  });
});

describe('createSummaryAi', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('asks for the JSON answer when the tool rounds end', async () => {
    const bodies: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      const message = bodies.length <= 20
        ? { role: 'assistant', content: '', tool_calls: [{ id: 'c', type: 'function', function: { name: 't', arguments: '{}' } }] }
        : { role: 'assistant', content: '{"items":[],"skipped":[]}' };
      return new Response(JSON.stringify({ status: 'completed', content: message.tool_calls ? JSON.stringify({read:'t',args:{}}) : message.content }));
    }));
    const ai = createSummaryAi(aimian('k'))!;
    const tool = { name: 't', description: 't', parameters: { type: 'object' }, run: () => 'r' };
    expect(await ai([{ role: 'user', content: 'q' }], [tool])).toBe('{"items":[],"skipped":[]}');
    expect(bodies.at(-1).messages.at(-1).content).toContain('ตอบเป็น JSON ตามรูปแบบในกฎข้อ 10');
    expect(bodies.at(-1).jsonMode).toBe(true);
  });
});

it('validates joint analysis and reuses a waiting proposal until a permitted confirmation', async () => {
  const t = await setup();
  const analyze = vi.fn(async () => AI_JSON);
  const ctx = {key:KEY,groupName:'Team',projectIds:LINKED,requester:supervisor,reuse:true,analyze};
  expect(await t.service.summarize({...ctx,requester:staff})).toBe(TEXT_SUMMARY_NOT_ALLOWED);
  expect(analyze).not.toHaveBeenCalled();
  const result = await t.service.summarize(ctx);
  expect(await t.service.summarize(ctx)).toBe(result);
  expect(analyze).toHaveBeenCalledTimes(1);
  expect(t.ai).not.toHaveBeenCalled();
  expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  expect(await t.confirm('ยืนยัน',staff)).toBe(TEXT_CONFIRM_NOT_ALLOWED);
  expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  await t.confirm('ยืนยัน');
  expect(t.sheets.batchUpdate).toHaveBeenCalled();
});

it('queues private batches per project and writes only the selected rows after review',async()=>{
  const enqueue=vi.fn(async (_b:any)=>true),bind=vi.fn(),notify=vi.fn();
  const t=await setup({approvals:{enqueue,bind,notify,prepareWith:vi.fn()} as unknown as SheetUpdateDeps['approvals']});
  expect(await t.summarize(admin)).toBe(TEXT_NO_NEW_MESSAGES);
  expect(enqueue).toHaveBeenCalledTimes(2);
  expect(notify).toHaveBeenCalledTimes(1);
  await t.confirm('ยืนยัน',admin);
  expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  const batch=enqueue.mock.calls.map(([b])=>b).find(b=>b.project==='Alpha');
  const result=await bind.mock.calls[0][0]({...batch,_id:'test',created:t.clock.t},[batch.items[0]],t.ws);
  expect(result.written).toEqual([batch.items[0].n]);
  expect(t.sheets.batchUpdate).toHaveBeenCalledTimes(1);
  expect(t.refresh).toHaveBeenCalledTimes(1);
});

it('automatically proposes from unread group messages without a user or group reply',async()=>{
  const enqueue=vi.fn(),notify=vi.fn(),prepareWith=vi.fn();
  const t=await setup({approvals:{enqueue,bind:vi.fn(),notify,prepareWith} as unknown as SheetUpdateDeps['approvals']});
  const [keys,prepare]=prepareWith.mock.calls[0];
  expect(keys()).toEqual([KEY]);
  await prepare(KEY,'Team',LINKED);
  expect(enqueue).toHaveBeenCalledTimes(2);
  expect(keys()).toEqual([]);
  expect(notify).not.toHaveBeenCalled();
  expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  await t.summarize(admin);
  expect(t.ai).toHaveBeenCalledTimes(1);
  expect(notify).toHaveBeenCalledTimes(1);
});

it('private /plan approval inserts only the selected add under its module and prevents replay',async()=>{
  const enqueue=vi.fn(async (_b:any)=>true),bind=vi.fn();
  const t=await setup({approvals:{enqueue,bind,notify:vi.fn(),prepareWith:vi.fn()} as unknown as SheetUpdateDeps['approvals']});
  await t.summarize(admin);
  expect(t.sheets.batchUpdate).not.toHaveBeenCalled();
  const batch=enqueue.mock.calls.map(([b])=>b).find(b=>b.project==='Alpha');
  const add=batch.items.find((item:ProposalItem)=>item.change.kind==='add');
  const write=()=>bind.mock.calls[0][0]({...batch,_id:'private-insert',created:t.clock.t},[add],t.ws);
  expect((await write()).written).toEqual([add.n]);
  const rows=parseTaskGrid(t.state['sheet-a']).rows;
  expect(rows.map(r=>r.title)).toEqual(['Login page','Logout','Remember me','Secret task']);
  expect(rows[2]).toMatchObject({project:'Alpha',module:'Login',owner:'Bob'});
  expect(rows[3].project).toBe('Gamma');
  expect(t.refresh).toHaveBeenCalledTimes(1);
  expect((await write()).written).toEqual([]);
  expect(t.sheets.batchUpdate).toHaveBeenCalledTimes(1);
});
