// Minimal LINE Messaging API client for group chatbots. Groups only use the reply API (never push).
export type LineText = { type: 'text'; text: string; quoteToken?: string };

export interface LineApi {
  botInfo(): Promise<{ displayName: string }>;
  groupSummary(groupId: string): Promise<{ groupName: string }>;
  memberCount(groupId: string): Promise<number>;
  memberProfile(groupId: string, userId: string): Promise<{ displayName: string }>;
  leaveGroup(groupId: string): Promise<'left' | 'not_found'>;
  reply(replyToken: string, messages: LineText[]): Promise<string[]>;
}

const BASE = 'https://api.line.me/v2/bot/';

export function createLineApi(token: string): LineApi {
  const call = (path: string, init: { method?: string; body?: unknown } = {}) =>
    fetch(BASE + path, {
      method: init.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      signal: AbortSignal.timeout(8000),
    });
  const json = async (path: string, init?: { method?: string; body?: unknown }) => {
    const response = await call(path, init);
    if (!response.ok) throw new Error(`LINE API ${path.split('?')[0]} failed: ${response.status}`);
    return (await response.json().catch(() => ({}))) as Record<string, unknown>;
  };
  const enc = encodeURIComponent;

  return {
    async botInfo() {
      const data = await json('info');
      return { displayName: String(data.displayName ?? '') };
    },
    async groupSummary(groupId) {
      const data = await json(`group/${enc(groupId)}/summary`);
      return { groupName: String(data.groupName ?? '') };
    },
    async memberCount(groupId) {
      const data = await json(`group/${enc(groupId)}/members/count`);
      return Number(data.count);
    },
    async memberProfile(groupId, userId) {
      const data = await json(`group/${enc(groupId)}/member/${enc(userId)}`);
      return { displayName: String(data.displayName ?? '') };
    },
    async leaveGroup(groupId) {
      const response = await call(`group/${enc(groupId)}/leave`, { method: 'POST' });
      if (response.ok) return 'left';
      if (response.status === 400 || response.status === 404) return 'not_found';
      throw new Error(`LINE API group leave failed: ${response.status}`);
    },
    async reply(replyToken, messages) {
      const data = await json('message/reply', { method: 'POST', body: { replyToken, messages } });
      const sent = Array.isArray(data.sentMessages) ? data.sentMessages : [];
      return sent.map((item) => String((item as { id?: unknown })?.id ?? '')).filter(Boolean);
    },
  };
}
