import type { Collection, Db } from 'mongodb';

export type ChatPlatform = 'telegram' | 'line' | 'facebook';
export type BotGroupPlatform = 'telegram' | 'line';

export interface ChatLinkRecord {
  platform: ChatPlatform;
  workspace: string;
  userId: string;
  externalId: string;
  username?: string;
  displayName?: string;
  meta?: Record<string, unknown>;
  updatedAt: string;
}

export interface BotGroupRecord {
  platform: BotGroupPlatform;
  groupId: string;
  title?: string;
  projectIds: string[];
  meta?: Record<string, unknown>;
  updatedAt: string;
}

export interface BotGroupMemberRecord {
  platform: BotGroupPlatform;
  groupId: string;
  memberId: string;
  username?: string;
  displayName?: string;
  meta?: Record<string, unknown>;
  updatedAt: string;
}

export class MongoChatStore {
  private readonly chatLinks: Collection<ChatLinkRecord>;
  private readonly botGroups: Collection<BotGroupRecord>;
  private readonly botGroupMembers: Collection<BotGroupMemberRecord>;

  constructor(db: Db) {
    this.chatLinks = db.collection<ChatLinkRecord>('chat_links');
    this.botGroups = db.collection<BotGroupRecord>('bot_groups');
    this.botGroupMembers = db.collection<BotGroupMemberRecord>('bot_group_members');
  }

  async initialize(): Promise<void> {
    await Promise.all([
      this.chatLinks.createIndex({ platform: 1, workspace: 1, userId: 1 }, { unique: true }),
      this.chatLinks.createIndex({ platform: 1, externalId: 1 }),
      this.botGroups.createIndex({ platform: 1, groupId: 1 }, { unique: true }),
      this.botGroupMembers.createIndex({ platform: 1, groupId: 1, memberId: 1 }, { unique: true }),
    ]);
  }

  async upsertChatLink(record: Omit<ChatLinkRecord, 'updatedAt'> & { updatedAt?: string }): Promise<void> {
    const updatedAt = record.updatedAt ?? new Date().toISOString();
    await this.chatLinks.updateOne(
      { platform: record.platform, workspace: record.workspace, userId: record.userId },
      { $set: { ...record, updatedAt } },
      { upsert: true },
    );
  }

  async insertChatLinkIfMissing(record: Omit<ChatLinkRecord, 'updatedAt'> & { updatedAt?: string }): Promise<void> {
    const updatedAt = record.updatedAt ?? new Date().toISOString();
    await this.chatLinks.updateOne(
      { platform: record.platform, workspace: record.workspace, userId: record.userId },
      { $setOnInsert: { ...record, updatedAt } },
      { upsert: true },
    );
  }

  async getChatLink(platform: ChatPlatform, workspace: string, userId: string): Promise<ChatLinkRecord | null> {
    return this.chatLinks.findOne({ platform, workspace, userId }, { projection: { _id: 0 } });
  }

  async deleteChatLink(platform: ChatPlatform, workspace: string, userId: string): Promise<boolean> {
    const res = await this.chatLinks.deleteOne({ platform, workspace, userId });
    return res.deletedCount > 0;
  }

  async listChatLinks(platform?: ChatPlatform): Promise<ChatLinkRecord[]> {
    const filter = platform ? { platform } : {};
    return this.chatLinks.find(filter, { projection: { _id: 0 } }).toArray();
  }

  async findChatLinksByExternalId(platform: ChatPlatform, externalId: string): Promise<ChatLinkRecord[]> {
    return this.chatLinks.find({ platform, externalId }, { projection: { _id: 0 } }).toArray();
  }

  async upsertBotGroup(record: Omit<BotGroupRecord, 'updatedAt'> & { updatedAt?: string }): Promise<void> {
    const updatedAt = record.updatedAt ?? new Date().toISOString();
    await this.botGroups.updateOne(
      { platform: record.platform, groupId: record.groupId },
      { $set: { ...record, updatedAt } },
      { upsert: true },
    );
  }

  async insertBotGroupIfMissing(record: Omit<BotGroupRecord, 'updatedAt'> & { updatedAt?: string }): Promise<void> {
    const updatedAt = record.updatedAt ?? new Date().toISOString();
    await this.botGroups.updateOne(
      { platform: record.platform, groupId: record.groupId },
      { $setOnInsert: { ...record, updatedAt } },
      { upsert: true },
    );
  }

  async getBotGroup(platform: BotGroupPlatform, groupId: string): Promise<BotGroupRecord | null> {
    return this.botGroups.findOne({ platform, groupId }, { projection: { _id: 0 } });
  }

  async listBotGroups(platform: BotGroupPlatform): Promise<BotGroupRecord[]> {
    return this.botGroups.find({ platform }, { projection: { _id: 0 } }).toArray();
  }

  async deleteBotGroup(platform: BotGroupPlatform, groupId: string): Promise<boolean> {
    const res = await this.botGroups.deleteOne({ platform, groupId });
    return res.deletedCount > 0;
  }

  async upsertBotGroupMember(record: Omit<BotGroupMemberRecord, 'updatedAt'> & { updatedAt?: string }): Promise<void> {
    const updatedAt = record.updatedAt ?? new Date().toISOString();
    await this.botGroupMembers.updateOne(
      { platform: record.platform, groupId: record.groupId, memberId: record.memberId },
      { $set: { ...record, updatedAt } },
      { upsert: true },
    );
  }

  async insertBotGroupMemberIfMissing(
    record: Omit<BotGroupMemberRecord, 'updatedAt'> & { updatedAt?: string },
  ): Promise<void> {
    const updatedAt = record.updatedAt ?? new Date().toISOString();
    await this.botGroupMembers.updateOne(
      { platform: record.platform, groupId: record.groupId, memberId: record.memberId },
      { $setOnInsert: { ...record, updatedAt } },
      { upsert: true },
    );
  }

  async listBotGroupMembers(platform: BotGroupPlatform, groupId?: string): Promise<BotGroupMemberRecord[]> {
    const filter = groupId ? { platform, groupId } : { platform };
    return this.botGroupMembers.find(filter, { projection: { _id: 0 } }).toArray();
  }

  async deleteBotGroupMember(platform: BotGroupPlatform, groupId: string, memberId: string): Promise<boolean> {
    const res = await this.botGroupMembers.deleteOne({ platform, groupId, memberId });
    return res.deletedCount > 0;
  }
}
