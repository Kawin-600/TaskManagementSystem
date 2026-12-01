// Pure helpers for the LINE group chatbot: trigger detection, plain-text conversion, message splitting,
// member registry and roster text. No I/O so they can be unit tested.
import { clean, nameCall } from './groupChat';

const GROUP_ID = /^C[0-9a-f]{32}$/;
const USER_ID = /^U[0-9a-f]{32}$/;
export const isLineGroupId = (id: unknown): id is string => typeof id === 'string' && GROUP_ID.test(id);
export const isLineUserId = (id: unknown): id is string => typeof id === 'string' && USER_ID.test(id);

const UNKNOWN_NAME = 'ไม่ทราบชื่อ';

export function lineTrigger(
  message: { text: string; mention?: { mentionees?: { index: number; length: number; isSelf?: boolean }[] }; quotedMessageId?: string },
  botNames: string[],
  isBotMessage: (id: string) => boolean,
): { addressed: boolean; prompt: string } {
  const selfMentions = (message.mention?.mentionees ?? []).filter((m) => m.isSelf === true);
  let text = message.text;
  // Remove from the end so earlier indexes stay valid.
  for (const m of [...selfMentions].sort((a, b) => b.index - a.index)) {
    text = text.slice(0, m.index) + text.slice(m.index + m.length);
  }
  text = text.trim();
  const called = nameCall(text, botNames);
  const quoted = !!message.quotedMessageId && isBotMessage(message.quotedMessageId);
  return { addressed: selfMentions.length > 0 || quoted || called !== null, prompt: (called ?? text).trim() };
}

export function markdownToLinePlain(markdown: string): string {
  return markdown
    .replace(/^\s*```[^\n]*$/gm, '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-*+]\s+/gm, '$1• ')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1 ($2)')
    .replace(/\*\*|__|~~|`/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function splitLineText(text: string, limit = 5000, maxMessages = 5): string[] {
  const chunks: string[] = [];
  let rest = text.trim();
  while (rest.length > limit && chunks.length < maxMessages) {
    let cut = rest.lastIndexOf('\n\n', limit);
    if (cut < limit / 2) cut = rest.lastIndexOf('\n', limit);
    if (cut < limit / 2) cut = rest.lastIndexOf(' ', limit);
    if (cut < limit / 2) cut = limit;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) {
    if (chunks.length >= maxMessages) {
      // Out of messages: truncate the final part and mark it.
      const last = chunks.length - 1;
      chunks[last] = `${chunks[last].slice(0, limit - 1).trimEnd()}…`;
    } else chunks.push(rest);
  }
  return chunks;
}

export function lineSpeakerLabel(name: string | undefined, userId: string | undefined, taskflowName?: string | null): string {
  const parts = [clean(name, 60) || UNKNOWN_NAME];
  if (isLineUserId(userId)) parts.push(`id:${userId}`);
  if (taskflowName) parts.push(`(TaskFlow: ${clean(taskflowName, 60)})`);
  return parts.join(' ');
}

export type LineMember = { id: string; name: string; status: 'member' | 'left'; firstSeen: number; lastSeen: number };

export class LineMemberRegistry {
  private groups = new Map<string, Map<string, LineMember>>();
  constructor(private readonly maxPerGroup = 500) {}

  record(groupId: string, userId: string, update: { name?: string; status?: 'member' | 'left' }, now = Date.now()): boolean {
    let members = this.groups.get(groupId);
    if (!members) this.groups.set(groupId, members = new Map());
    const previous = members.get(userId);
    const next: LineMember = {
      id: userId,
      name: clean(update.name, 60) || previous?.name || UNKNOWN_NAME,
      status: update.status ?? previous?.status ?? 'member',
      firstSeen: previous?.firstSeen ?? now,
      lastSeen: now,
    };
    const changed = !previous || previous.name !== next.name || previous.status !== next.status
      || now - previous.lastSeen > 60 * 60 * 1000;
    members.set(userId, next);
    if (members.size > this.maxPerGroup) {
      const oldest = [...members.values()].reduce((a, b) => (b.lastSeen < a.lastSeen ? b : a));
      members.delete(oldest.id);
    }
    return changed;
  }

  has(groupId: string, userId: string) { return this.groups.get(groupId)?.has(userId) ?? false; }

  list(groupId: string): LineMember[] {
    return [...(this.groups.get(groupId)?.values() ?? [])]
      .filter((member) => member.status !== 'left')
      .sort((a, b) => a.name.localeCompare(b.name, 'th'));
  }

  forget(groupId: string) { this.groups.delete(groupId); }

  toJSON(): Record<string, LineMember[]> {
    return Object.fromEntries([...this.groups].map(([groupId, members]) => [groupId, [...members.values()]]));
  }

  load(data: unknown) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    for (const [groupId, members] of Object.entries(data)) {
      if (!isLineGroupId(groupId) || !Array.isArray(members)) continue;
      const map = new Map<string, LineMember>();
      for (const item of members) {
        if (!item || !isLineUserId(item.id) || !['member', 'left'].includes(item.status)) continue;
        map.set(item.id, {
          id: item.id, name: clean(item.name, 60) || UNKNOWN_NAME, status: item.status,
          firstSeen: Number(item.firstSeen) || 0, lastSeen: Number(item.lastSeen) || 0,
        });
      }
      if (map.size) this.groups.set(groupId, map);
    }
  }
}

export function lineRoster(members: LineMember[], total: number | null | undefined, taskflowNames: Map<string, string>): string {
  const header = `สมาชิกที่บอทรู้จัก ${members.length} คน${typeof total === 'number' ? ` จากทั้งหมด ${total} คน` : ''}`;
  const lines = members.map((member, i) => {
    const linked = taskflowNames.get(member.id);
    return `${i + 1}. ${member.name} — ${linked ? `TaskFlow: ${linked}` : 'ยังไม่เชื่อม TaskFlow'}`;
  });
  return [header, ...lines].join('\n');
}

export function lineRosterForPrompt(members: LineMember[], taskflowNames: Map<string, string>, limit = 100) {
  return members
    .map((member) => ({ member, taskflow: taskflowNames.get(member.id) ?? null }))
    .sort((a, b) => Number(!!b.taskflow) - Number(!!a.taskflow) || b.member.lastSeen - a.member.lastSeen)
    .slice(0, limit)
    .map(({ member, taskflow }) => ({ name: member.name, lineUserId: member.id, taskflow }));
}

/** Ids of messages the bot sent per group (last 200), so a quote of one counts as addressing the bot. */
export class SentMessageLog {
  private groups = new Map<string, string[]>();
  constructor(private readonly max = 200) {}
  add(groupId: string, ids: string[]) {
    const list = [...(this.groups.get(groupId) ?? []), ...ids];
    this.groups.set(groupId, list.slice(-this.max));
  }
  has(groupId: string, id: string) { return this.groups.get(groupId)?.includes(id) ?? false; }
  forget(groupId: string) { this.groups.delete(groupId); }
}
