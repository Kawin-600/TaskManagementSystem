import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { MongoChatStore } from './mongoChatStore';

const TELEGRAM_LINK_FILE = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.([a-f0-9]+)\.json$/;
const LINE_LINK_FILE = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.([a-f0-9]+)\.line\.json$/;
const FACEBOOK_LINK_FILE = /^([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\.([a-f0-9]+)\.facebook\.json$/;

async function readJsonSafe(filePath: string): Promise<unknown | null> {
  try {
    const raw = await readFile(filePath, 'utf8');
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function decodeHexUserId(hex: string): string {
  return Buffer.from(hex, 'hex').toString('utf8');
}

export interface MigrationSummary {
  chatLinks: number;
  botGroups: number;
  botGroupMembers: number;
}

export async function migrateJsonChatStoresToMongo(
  storageDir: string,
  chatStore: MongoChatStore,
): Promise<MigrationSummary> {
  const summary: MigrationSummary = { chatLinks: 0, botGroups: 0, botGroupMembers: 0 };

  let files: string[] = [];
  try {
    files = await readdir(storageDir);
  } catch {
    return summary;
  }

  for (const file of files) {
    const tgMatch = TELEGRAM_LINK_FILE.exec(file);
    if (tgMatch) {
      const [, workspace, hexUserId] = tgMatch;
      const data = (await readJsonSafe(resolve(storageDir, file))) as Record<string, unknown> | null;
      const chatId = data?.chatId ?? data?.id;
      if (data && chatId != null) {
        await chatStore.insertChatLinkIfMissing({
          platform: 'telegram',
          workspace,
          userId: decodeHexUserId(hexUserId),
          externalId: String(chatId),
          username: typeof data.username === 'string' ? data.username : undefined,
          displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
          meta: data,
        });
        summary.chatLinks += 1;
      }
      continue;
    }

    const lineMatch = LINE_LINK_FILE.exec(file);
    if (lineMatch) {
      const [, workspace, hexUserId] = lineMatch;
      const data = (await readJsonSafe(resolve(storageDir, file))) as Record<string, unknown> | null;
      const lineUserId = data?.lineUserId ?? data?.userId ?? data?.id;
      if (data && lineUserId != null) {
        await chatStore.insertChatLinkIfMissing({
          platform: 'line',
          workspace,
          userId: decodeHexUserId(hexUserId),
          externalId: String(lineUserId),
          displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
          meta: data,
        });
        summary.chatLinks += 1;
      }
      continue;
    }

    const fbMatch = FACEBOOK_LINK_FILE.exec(file);
    if (fbMatch) {
      const [, workspace, hexUserId] = fbMatch;
      const data = (await readJsonSafe(resolve(storageDir, file))) as Record<string, unknown> | null;
      const psid = data?.psid ?? data?.id;
      if (data && psid != null) {
        await chatStore.insertChatLinkIfMissing({
          platform: 'facebook',
          workspace,
          userId: decodeHexUserId(hexUserId),
          externalId: String(psid),
          displayName: typeof data.displayName === 'string' ? data.displayName : undefined,
          meta: data,
        });
        summary.chatLinks += 1;
      }
    }
  }

  const tgGroups = (await readJsonSafe(resolve(storageDir, 'ai-groups.json'))) as Record<string, unknown> | null;
  if (tgGroups && typeof tgGroups === 'object') {
    const groupsObj = (tgGroups.groups && typeof tgGroups.groups === 'object' ? tgGroups.groups : tgGroups) as Record<
      string,
      Record<string, unknown>
    >;
    for (const [groupId, group] of Object.entries(groupsObj)) {
      if (!group || typeof group !== 'object') continue;
      await chatStore.insertBotGroupIfMissing({
        platform: 'telegram',
        groupId: String(group.chatId ?? groupId),
        title: typeof group.title === 'string' ? group.title : undefined,
        projectIds: Array.isArray(group.projectIds) ? group.projectIds.map(String) : [],
        meta: group,
      });
      summary.botGroups += 1;
    }
  }

  const lineGroups = (await readJsonSafe(resolve(storageDir, 'line-groups.json'))) as Record<string, unknown> | null;
  if (lineGroups && typeof lineGroups === 'object') {
    const groupsObj = (
      lineGroups.groups && typeof lineGroups.groups === 'object' ? lineGroups.groups : lineGroups
    ) as Record<string, Record<string, unknown>>;
    for (const [groupId, group] of Object.entries(groupsObj)) {
      if (!group || typeof group !== 'object') continue;
      await chatStore.insertBotGroupIfMissing({
        platform: 'line',
        groupId: String(group.groupId ?? groupId),
        title: typeof group.title === 'string' ? group.title : undefined,
        projectIds: Array.isArray(group.projectIds) ? group.projectIds.map(String) : [],
        meta: group,
      });
      summary.botGroups += 1;
    }
  }

  const tgMembers = (await readJsonSafe(resolve(storageDir, 'group-members.json'))) as Record<string, unknown> | null;
  if (tgMembers && typeof tgMembers === 'object') {
    for (const [groupId, members] of Object.entries(tgMembers)) {
      if (!members || typeof members !== 'object') continue;
      for (const [memberId, member] of Object.entries(members as Record<string, Record<string, unknown>>)) {
        if (!member || typeof member !== 'object') continue;
        await chatStore.insertBotGroupMemberIfMissing({
          platform: 'telegram',
          groupId,
          memberId: String(member.userId ?? member.id ?? memberId),
          username: typeof member.username === 'string' ? member.username : undefined,
          displayName: typeof member.displayName === 'string' ? member.displayName : undefined,
          meta: member,
        });
        summary.botGroupMembers += 1;
      }
    }
  }

  const lineMembers = (await readJsonSafe(resolve(storageDir, 'line-group-members.json'))) as Record<
    string,
    unknown
  > | null;
  if (lineMembers && typeof lineMembers === 'object') {
    for (const [groupId, members] of Object.entries(lineMembers)) {
      if (!members || typeof members !== 'object') continue;
      for (const [memberId, member] of Object.entries(members as Record<string, Record<string, unknown>>)) {
        if (!member || typeof member !== 'object') continue;
        await chatStore.insertBotGroupMemberIfMissing({
          platform: 'line',
          groupId,
          memberId: String(member.userId ?? member.id ?? memberId),
          displayName: typeof member.displayName === 'string' ? member.displayName : undefined,
          meta: member,
        });
        summary.botGroupMembers += 1;
      }
    }
  }

  return summary;
}
