// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GroupMemberRegistry, memberRoster, memberStatus } from '../telegramGroupChat';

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
