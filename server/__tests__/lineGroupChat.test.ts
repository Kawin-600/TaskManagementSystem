import { describe, expect, it } from 'vitest';
import {
  LineMemberRegistry, SentMessageLog, isLineGroupId, isLineUserId, lineRoster, lineRosterForPrompt, lineSpeakerLabel, lineTrigger, markdownToLinePlain, splitLineText,
} from '../lineGroupChat';

const G = `C${'a'.repeat(32)}`;
const U = (n: number) => `U${n.toString(16).padStart(32, '0')}`;
const none = () => false;

describe('lineTrigger', () => {
  it('detects a self mention and strips it', () => {
    const r = lineTrigger({ text: '@Bot ช่วยสรุปงาน', mention: { mentionees: [{ index: 0, length: 4, isSelf: true }] } }, ['Bot', 'บอท'], none);
    expect(r).toEqual({ addressed: true, prompt: 'ช่วยสรุปงาน' });
  });
  it('ignores mentions of someone else', () => {
    expect(lineTrigger({ text: '@Bob hi', mention: { mentionees: [{ index: 0, length: 4, isSelf: false }] } }, ['Bot'], none).addressed).toBe(false);
  });
  it('treats quoting a bot message as addressing', () => {
    expect(lineTrigger({ text: 'ok', quotedMessageId: '9' }, ['Bot'], (id) => id === '9').addressed).toBe(true);
  });
  it('detects a name call', () => {
    expect(lineTrigger({ text: 'บอท สรุปงาน' }, ['Bot', 'บอท'], none)).toEqual({ addressed: true, prompt: 'สรุปงาน' });
    expect(lineTrigger({ text: 'ขอบคุณบอท' }, ['Bot', 'บอท'], none).addressed).toBe(false);
  });
});

describe('text helpers', () => {
  it('converts markdown to plain text', () => {
    expect(markdownToLinePlain('## หัวข้อ\n- **a**\n[x](https://e.com)')).toBe('หัวข้อ\n• a\nx (https://e.com)');
  });
  it('splits long text into at most 5 parts ending with an ellipsis', () => {
    const parts = splitLineText('a'.repeat(26000));
    expect(parts).toHaveLength(5);
    expect(parts.every((p) => p.length <= 5000)).toBe(true);
    expect(parts[4].endsWith('…')).toBe(true);
  });
  it('keeps short text whole', () => {
    expect(splitLineText('hi')).toEqual(['hi']);
  });
  it('validates ids', () => {
    expect(isLineGroupId(G)).toBe(true);
    expect(isLineGroupId(U(1))).toBe(false);
    expect(isLineUserId(U(1))).toBe(true);
    expect(isLineUserId('x')).toBe(false);
  });
});

describe('LineMemberRegistry', () => {
  it('reports changes and hides left members', () => {
    const r = new LineMemberRegistry();
    expect(r.record(G, U(1), { name: 'ก' }, 1000)).toBe(true);
    expect(r.record(G, U(1), { name: 'ก' }, 1001)).toBe(false);
    expect(r.has(G, U(1))).toBe(true);
    r.record(G, U(1), { status: 'left' }, 1002);
    expect(r.list(G)).toEqual([]);
  });
  it('evicts the oldest beyond 500', () => {
    const r = new LineMemberRegistry();
    for (let i = 1; i <= 501; i++) r.record(G, U(i), { name: `n${i}` }, i);
    expect(r.has(G, U(1))).toBe(false);
    expect(r.list(G)).toHaveLength(500);
  });
  it('round-trips and skips bad ids', () => {
    const r = new LineMemberRegistry();
    r.record(G, U(1), { name: 'ก' }, 5);
    const copy = new LineMemberRegistry();
    copy.load(JSON.parse(JSON.stringify(r)));
    expect(copy.toJSON()).toEqual(r.toJSON());
    const bad = new LineMemberRegistry();
    const m = { id: U(2), name: 'x', status: 'member', firstSeen: 1, lastSeen: 1 };
    bad.load({ nope: [m], [G]: [m, { ...m, id: 'bad' }] });
    expect(bad.toJSON()).toEqual({ [G]: [m] });
  });
});

describe('SentMessageLog', () => {
  it('keeps the last 200 per group', () => {
    const log = new SentMessageLog();
    for (let i = 1; i <= 201; i++) log.add(G, [String(i)]);
    expect(log.has(G, '1')).toBe(false);
    expect(log.has(G, '201')).toBe(true);
    log.forget(G);
    expect(log.has(G, '201')).toBe(false);
  });
});

describe('lineRoster', () => {
  it('lists members with link state', () => {
    const members = [
      { id: U(1), name: 'ก', status: 'member' as const, firstSeen: 1, lastSeen: 1 },
      { id: U(2), name: 'ข', status: 'member' as const, firstSeen: 1, lastSeen: 1 },
    ];
    const text = lineRoster(members, 7, new Map([[U(1), 'Somchai']]));
    expect(text).toContain('จากทั้งหมด 7 คน');
    expect(text).toContain('1. ก — TaskFlow: Somchai');
    expect(text).toContain('ยังไม่เชื่อม TaskFlow');
  });
});

describe('lineSpeakerLabel', () => {
  it('uses the full user id', () => {
    expect(lineSpeakerLabel('สมชาย', U(1))).toBe(`สมชาย id:${U(1)}`);
  });
  it('adds the TaskFlow suffix', () => {
    expect(lineSpeakerLabel('สมชาย', U(1), 'Somchai')).toBe(`สมชาย id:${U(1)} (TaskFlow: Somchai)`);
  });
  it('falls back to the unknown name and omits a missing or invalid id', () => {
    expect(lineSpeakerLabel(undefined, undefined)).toBe('ไม่ทราบชื่อ');
    expect(lineSpeakerLabel('x', 'bad')).toBe('x');
  });
  it('matches lineUserId in the prompt roster', () => {
    const member = { id: U(3), name: 'ก', status: 'member' as const, firstSeen: 1, lastSeen: 1 };
    const [entry] = lineRosterForPrompt([member], new Map());
    expect(lineSpeakerLabel(member.name, member.id)).toContain(`id:${entry.lineUserId}`);
  });
});
