// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { groupToolTasks, proposalCheckTool, taskTools } from '../groupTools';
import type { SheetTaskRow } from '../sheetGrid';

const row = (ref: string, title: string, extra: Partial<SheetTaskRow> = {}): SheetTaskRow => ({
  row: 1, ref, project: 'Sheet', module: 'Ops', feature: 'Report', featureMerged: false, title, owner: 'กวีน', status: 'in_progress', start: '2026-11-01', end: null, note: 'ด่วน', ...extra,
});
const snapshot = {
  [STORAGE_KEYS.users]: [{ id: 'u1', name: 'Ann' }],
  [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'Sheet', sourceSheetUrl: 'https://docs.google.com/spreadsheets/d/x/edit' }, { id: 'p2', name: 'Manual' }, { id: 'p3', name: 'Secret' }],
  [STORAGE_KEYS.tasks]: [
    { id: 'a', title: 'old db row', projectId: 'p1', assigneeId: 'u1', status: 'todo' },
    { id: 'b', title: 'Write manual', projectId: 'p2', assigneeId: 'u1', status: 'todo', description: 'chapter 1', module: 'Docs' },
    { id: 'c', title: 'secret task', projectId: 'p3', assigneeId: 'u1', status: 'todo' },
  ],
};
const sheetRows = new Map([['p1', [row('R57', 'การบันทึก task ค้นหาการหารายงาน'), row('R58', 'ออกแบบจอ LED', { owner: 'นิค', status: 'todo', module: 'Stage' })]]]);
const tools = taskTools(groupToolTasks(snapshot, ['p1', 'p2'], sheetRows));
const run = (name: string, args: Record<string, unknown>) => tools.find((t) => t.name === name)!.run(args) as any;

describe('groupToolTasks', () => {
  it('uses sheet rows for sheet projects, database tasks for others, and only linked projects', () => {
    const titles = groupToolTasks(snapshot, ['p1', 'p2'], sheetRows).map((t) => t.title);
    expect(titles.sort()).toEqual(['Write manual', 'การบันทึก task ค้นหาการหารายงาน', 'ออกแบบจอ LED'].sort());
    expect(groupToolTasks(snapshot, ['p2']).find((t) => t.title === 'Write manual')).toMatchObject({ project: 'Manual', owner: 'Ann', module: 'Docs', note: 'chapter 1' });
  });
});

describe('search_tasks', () => {
  it('matches query over title, module, feature and note, case-insensitive', () => {
    expect(run('search_tasks', { query: 'stage' }).tasks.map((t: any) => t.ref)).toEqual(['R58']);
    expect(run('search_tasks', { query: 'ด่วน' }).total).toBe(2);
    expect(run('search_tasks', { query: 'CHAPTER' }).tasks[0].title).toBe('Write manual');
  });
  it('filters by owner, status and module', () => {
    expect(run('search_tasks', { owner: 'นิค' }).tasks.map((t: any) => t.ref)).toEqual(['R58']);
    expect(run('search_tasks', { status: 'in_progress' }).tasks.map((t: any) => t.ref)).toEqual(['R57']);
    expect(run('search_tasks', { module: 'ops' }).tasks.map((t: any) => t.ref)).toEqual(['R57']);
  });
  it('never returns tasks of an unlinked project', () => {
    expect(JSON.stringify(run('search_tasks', {}))).not.toContain('secret task');
    expect(JSON.stringify(run('search_tasks', {}))).not.toContain('old db row');
  });
  it('returns at most 30 tasks with the total', () => {
    const many = taskTools(Array.from({ length: 40 }, (_, i) => ({ project: 'P', title: `t${i}` })));
    const result = many[0].run({}) as any;
    expect(result.tasks).toHaveLength(30);
    expect(result.total).toBe(40);
  });
});

describe('get_task', () => {
  it('returns one sheet row with its note', () => {
    expect(run('get_task', { project: 'sheet', ref: 'r57' })).toMatchObject({ ref: 'R57', note: 'ด่วน', module: 'Ops', feature: 'Report' });
  });
  it('throws for an unknown row so the AI gets an error', () => {
    expect(() => run('get_task', { project: 'Sheet', ref: 'R999' })).toThrow();
  });
});

describe('check_proposal', () => {
  const sheet = { spreadsheetId: 's', sheetUrl: 'u', projects: [{ id: 'p1', name: 'Sheet' }], rows: [row('R57', 'งาน A')] };
  const check = proposalCheckTool({ sheets: [sheet], aliases: ['กวีน'], today: '2026-12-03' });
  const evidence = { speaker: 'Ann', quote: 'x' };
  it('gives one result per item: ok, already_set (kept) or fix with the reason', () => {
    const result = check.run({ items: [
      { kind: 'update', project: 'Sheet', ref: 'R57', status: 'in_progress', evidence },
      { kind: 'update', project: 'Sheet', ref: 'R99', status: 'completed', evidence },
      { kind: 'update', project: 'Sheet', ref: 'R57', status: 'completed', evidence },
      { kind: 'update', project: 'Sheet', ref: 'R57', owner: 'ใครไม่รู้', evidence },
      'junk',
    ] }) as any;
    expect(result.results.map((r: any) => [r.index, r.status])).toEqual([[0, 'already_set'], [1, 'fix'], [2, 'ok'], [3, 'fix'], [4, 'fix']]);
    expect(result.results[1].reason).toContain('ไม่พบแถว R99');
    expect(result.results[3].reason).toBeTruthy();
    expect(result.results[2]).toMatchObject({ about: expect.stringContaining('งาน A') });
  });
});
