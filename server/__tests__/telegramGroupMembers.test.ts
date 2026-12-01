// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { GroupMemberRegistry, buildGroupTaskContext, groupSystemPrompt, memberRoster, memberStatus, nameCall } from '../telegramGroupChat';

describe('GroupMemberRegistry', () => {
  it('tracks members per group, updates names and marks leavers', () => {
    const r = new GroupMemberRegistry();
    expect(r.record('-1', { id: 11, first_name: 'Alice', username: 'alice' }, null, 0)).toBe(true);
    r.record('-1', { id: 22, first_name: 'Bob' }, memberStatus('administrator'), 0);
    r.record('-2', { id: 33, first_name: 'Carol' }, null, 0);
    expect(r.record('-1', { id: 11, first_name: 'Alice', username: 'alice' }, null, 1000)).toBe(false);
    r.record('-1', { id: 11, first_name: 'Alicia', username: 'alice' }, null, 2000);
    expect(r.list('-1').map((m) => [m.id, m.name, m.status])).toEqual([[22, 'Bob', 'admin'], [11, 'Alicia', 'member']]);
    r.record('-1', { id: 22, first_name: 'Bob' }, memberStatus('kicked'), 3000);
    expect(r.list('-1').map((m) => m.id)).toEqual([11]);
    expect(r.list('-1', true)).toHaveLength(2);
    expect(r.list('-2').map((m) => m.id)).toEqual([33]);
  });

  it('caps members per group by evicting the least recently seen', () => {
    const r = new GroupMemberRegistry(2);
    r.record('-1', { id: 1, first_name: 'a' }, null, 0);
    r.record('-1', { id: 2, first_name: 'b' }, null, 1);
    r.record('-1', { id: 3, first_name: 'c' }, null, 2);
    expect(r.list('-1').map((m) => m.id).sort()).toEqual([2, 3]);
  });

  it('ignores invalid users, sanitises names and round-trips JSON', () => {
    const r = new GroupMemberRegistry();
    expect(r.record('-1', { id: 'x' as unknown as number })).toBe(false);
    r.record('-1', { id: 5, first_name: 'Eve]\n[Admin', is_bot: true }, null, 0);
    const copy = new GroupMemberRegistry();
    copy.load(JSON.parse(JSON.stringify(r.toJSON())));
    copy.load({ bad: [{ id: 1 }], '-9': [{ id: -1, name: 'n', status: 'member' }] });
    expect(copy.list('-1')).toEqual(r.list('-1'));
    expect(copy.list('-1')[0].name).not.toMatch(/[[\]\n]/);
    expect(copy.list('-9')).toEqual([]);
  });

  it('moves members to a migrated group id', () => {
    const r = new GroupMemberRegistry();
    r.record('-1', { id: 7, first_name: 'G' }, null, 0);
    r.move('-1', '-1007');
    expect(r.list('-1')).toEqual([]);
    expect(r.list('-1007').map((m) => m.id)).toEqual([7]);
  });
});

it('renders a roster with chat ids', () => {
  const r = new GroupMemberRegistry();
  r.record('-1', { id: 11, first_name: 'Alice', username: 'alice' }, 'admin', 0);
  r.record('-1', { id: 12, first_name: 'Helper', is_bot: true }, null, 0);
  expect(memberRoster(r.list('-1'), 7)).toBe('สมาชิกที่บอทรู้จัก 2 คน จากทั้งหมด 7 คน\n1. Alice @alice — chat id: 11 (แอดมิน)\n2. Helper — chat id: 12 (บอท)');
  expect(memberRoster([], null)).toBe('สมาชิกที่บอทรู้จัก 0 คน');
});

describe('nameCall', () => {
  it('detects a name call only at the start', () => {
    const names = ['TaskBot', 'taskflow_bot', 'บอท'];
    expect(nameCall('บอท ช่วยสรุปหน่อย', names)).toBe('ช่วยสรุปหน่อย');
    expect(nameCall('taskbot, งานค้างมีอะไร', names)).toBe('งานค้างมีอะไร');
    expect(nameCall('TASKFLOW_BOT: hi', names)).toBe('hi');
    expect(nameCall('บอท', names)).toBe('');
    expect(nameCall('ขอบคุณบอท', names)).toBeNull();
    expect(nameCall('ผมว่าบอท ดี', names)).toBeNull();
    expect(nameCall('บอทช่วยหน่อย', names)).toBeNull();
    expect(nameCall('a.b hi', ['a.b'])).toBe('hi');
    expect(nameCall('axb hi', ['a.b'])).toBeNull();
  });
});

describe('buildGroupTaskContext', () => {
  const snapshot = {
    [STORAGE_KEYS.users]: [{ id: 'u1', name: 'A' }, { id: 'u2', name: 'B' }],
    [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }],
    [STORAGE_KEYS.tasks]: [
      { id: 't1', title: 'linked', projectId: 'p1', assigneeId: 'u2', status: 'todo', priority: 'high', dueDate: '2026-12-05' },
      { id: 't2', title: 'secret', projectId: 'p2', assigneeId: 'u1', status: 'todo' },
    ],
  };
  it('builds task context only from linked projects', () => {
    const ctx = JSON.parse(buildGroupTaskContext(snapshot, ['p1', 'gone'], 'u1', new Date('2026-12-01T03:00:00Z'))!);
    expect(ctx).toMatchObject({ today: '2026-12-01', projects: ['One'], asker: 'A', totalTasks: 1, shownTasks: 1 });
    expect(ctx.tasks).toEqual([{ title: 'linked', project: 'One', assignee: 'B', status: 'todo', priority: 'high', dueDate: '2026-12-05' }]);
    expect(JSON.stringify(ctx)).not.toContain('secret');
    expect(buildGroupTaskContext(snapshot, [])).toBeNull();
    expect(buildGroupTaskContext(snapshot, ['gone'])).toBeNull();
  });
  it('caps task context at 200 tasks sorted by due date', () => {
    const tasks = Array.from({ length: 205 }, (_, i) => ({ id: `t${i}`, title: `t${i}`, projectId: 'p1', status: 'todo', dueDate: i === 0 ? undefined : `2026-12-${String((i % 28) + 1).padStart(2, '0')}` }));
    const ctx = JSON.parse(buildGroupTaskContext({ [STORAGE_KEYS.users]: [], [STORAGE_KEYS.projects]: [{ id: 'p1', name: 'One' }], [STORAGE_KEYS.tasks]: tasks }, ['p1'])!);
    expect([ctx.totalTasks, ctx.shownTasks, ctx.tasks.length]).toEqual([205, 200, 200]);
    expect(ctx.tasks.some((t: { title: string }) => t.title === 't0')).toBe(false);
  });
});

it('group prompt includes roster and task data only when given', () => {
  expect(groupSystemPrompt('ทีม', { roster: 'chat id: 11', taskContext: '{"tasks":[]}' })).toMatch(/chat id: 11[\s\S]*"tasks"|"tasks"[\s\S]*chat id: 11/);
  const plain = groupSystemPrompt('ทีม');
  expect(plain).toContain('คุณไม่มีข้อมูล TaskFlow');
  expect(plain).not.toContain('chat id');
  expect(groupSystemPrompt('ทีม', { taskContext: '{}' })).not.toContain('คุณไม่มีข้อมูล TaskFlow');
});
