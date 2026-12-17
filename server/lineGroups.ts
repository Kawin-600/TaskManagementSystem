// Stateful LINE group chatbot service: connected groups, member registry, commands and (Task 5) answers.
// Groups only use the reply API; the webhook hands every group event to `handleEvent`.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { loadSheetRows } from './sheetTaskReader';
import { groupToolTasks, taskTools } from './groupTools';
import type { ToolDef } from './aiToolLoop';
import type { SheetTaskRow } from './sheetGrid';
import { GroupChatHistory, userTurn, buildGroupMessages, buildGroupTaskContext, groupDataMessage, groupSystemPrompt, stripSpeakerPrefix, type ChatMessage } from './groupChat';
import { isValidProjectId, parseGroupFile, serializeGroupFile, type GroupConfig } from './telegramGroupStore';
import { LineMemberRegistry, SentMessageLog, isLineGroupId, isLineUserId, lineRoster, lineRosterForPrompt, lineSpeakerLabel, lineTrigger, markdownToLinePlain, splitLineText } from './lineGroupChat';
import type { LineApi, LineText } from './lineApi';
import { createJsonWriter } from './jsonFileQueue';
import type { SheetUpdateService, SheetUpdateRequester } from './groupSheetUpdates';
import type { MongoChatStore } from './mongoChatStore';

export type LineGroupDeps = {
  checklist?: import('./checklist').Checklist;
  api: LineApi | null;
  storageDir: string;
  loadWorkspace?: () => Promise<Record<string, unknown>>;
  /** `tools`: read-only tools the AI may call before it answers. */
  ai?: (messages: ChatMessage[], tools?: ToolDef[]) => Promise<string>;
  /** LINE user id → TaskFlow user id. */
  lineLinks: () => Promise<Map<string, string>>;
  /** Live task rows of a linked Google Sheet for answers; absent or failing: database tasks are used. */
  readSheetRows?: (sheetUrl: string) => Promise<SheetTaskRow[]>;
  /** Chat-to-Google-Sheet updates (`/plan`, "สรุป" requests, confirm words). Absent: the feature is off. */
  sheetUpdates?: SheetUpdateService;
  chatStore?: MongoChatStore;
  now?: () => number;
};

export type LineGroupService = {
  handleEvent(event: any): Promise<void>;
  admin(payload: any): Promise<{ status: number; body?: object }>;
  isGroupEvent(event: any): boolean;
  connectCode(): string;
  setProjects(groupId: string, projectIds: string[]): string[] | null;
};

const CONNECTED_TEXT = 'เชื่อมต่อกลุ่มแล้ว แท็กบอทหรือพิมพ์ "บอท" นำหน้าข้อความเพื่อถาม AI ได้เลย พิมพ์ /members เพื่อดูรายชื่อสมาชิก';
const CLEAR_TEXT = 'ล้างความจำบทสนทนาของ AI ในกลุ่มนี้แล้ว';
const MEMBERS_NOTE = 'บอทรู้จักเฉพาะคนที่เคยพิมพ์ในกลุ่มหรือเข้ากลุ่มหลังบอท';
const APOLOGY_TEXT = 'ขออภัย ขณะนี้ตอบคำถามไม่ได้ กรุณาตรวจสอบการตั้งค่า AI แล้วลองอีกครั้ง';
const LINKS_CHANGED_TEXT = 'การตั้งค่าโครงการของกลุ่มนี้เพิ่งเปลี่ยน กรุณาถามใหม่อีกครั้ง';
const CODE_TTL_MS = 10 * 60 * 1000;
const INFO_TTL_MS = 30 * 60 * 1000;
const INFO_RETRY_MS = 5 * 60 * 1000;
const MEMBERS_THROTTLE_MS = 15 * 1000;

export function createLineGroupService(deps: LineGroupDeps): LineGroupService {
  const { api } = deps;
  const now = deps.now ?? Date.now;
  const writeJson = createJsonWriter(deps.storageDir);
  const groupPath = resolve(deps.storageDir, 'line-groups.json');
  const membersPath = resolve(deps.storageDir, 'line-group-members.json');

  /** Connected groups: name and linked TaskFlow project ids. */
  const groups = new Map<string, GroupConfig>();
  deps.checklist?.register('line', async id => { await ensureLoaded(); return groups.has(id); }, async id => (await deps.lineLinks()).get(id) ?? null, id => ({ name: groups.get(id)?.name, projectIds: groups.get(id)?.projectIds ?? [], members: members.list(id) }), async (chat,id)=>{
    const group=groups.get(chat);
    if(!group)throw Error('group removed');
    if(!group.projectIds.includes(id))group.projectIds=[...group.projectIds,id];
    await saveGroups();
  });
  const members = new LineMemberRegistry();
  const history = new GroupChatHistory();
  const sent = new SentMessageLog();
  const pendingCodes = new Map<string, number>();
  const memberCounts = new Map<string, number>();
  const infoFetchedAt = new Map<string, number>();
  const membersShownAt = new Map<string, number>();
  /** Bumped whenever a group's links or identity change; an answer started under an older epoch is dropped. */
  const groupEpochs = new Map<string, number>();

  /** Forgets a group's conversation and invalidates answers that are still being written. */
  function resetGroupConversation(groupId: string) {
    deps.checklist?.forget('line',groupId);
    history.clear(groupId);
    groupEpochs.set(groupId, (groupEpochs.get(groupId) ?? 0) + 1);
  }

  let loading: Promise<void> | undefined;
  /** Loads both files once; concurrent callers share the same promise. A failed load is retried next time. */
  function ensureLoaded() {
    loading ??= (async () => {
      if (deps.chatStore) {
        const savedGroups = await deps.chatStore.listBotGroups('line');
        for (const g of savedGroups) {
          if (!isLineGroupId(g.groupId)) continue;
          groups.set(g.groupId, { name: g.title ?? '', projectIds: g.projectIds ?? [] });
        }
        const savedMembers = await deps.chatStore.listBotGroupMembers('line');
        const membersByGroup: Record<string, unknown[]> = {};
        for (const m of savedMembers) {
          membersByGroup[m.groupId] ??= [];
          membersByGroup[m.groupId].push({ id: m.memberId, name: m.displayName, status: 'member', ...m.meta });
        }
        members.load(membersByGroup);
        return;
      }
      try {
        for (const [id, config] of parseGroupFile(JSON.parse(await readFile(groupPath, 'utf8')), isLineGroupId)) {
          groups.set(id, { name: config.name, projectIds: config.projectIds });
        }
      } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
      try { members.load(JSON.parse(await readFile(membersPath, 'utf8'))); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('Invalid LINE group member file'); }
    })().catch((error) => { loading = undefined; throw error; });
    return loading;
  }
  const saveGroups = () => {
    if (deps.chatStore) {
      const store = deps.chatStore;
      return Promise.all(
        [...groups.entries()].map(([groupId, config]) =>
          store.upsertBotGroup({
            platform: 'line',
            groupId,
            title: config.name,
            projectIds: [...config.projectIds],
          }),
        ),
      ).then(() => undefined);
    }
    return writeJson(groupPath, () => serializeGroupFile(groups, new Set()));
  };
  const saveMembers = () => {
    if (deps.chatStore) {
      const store = deps.chatStore;
      const serialized = members.toJSON();
      const ops: Promise<void>[] = [];
      for (const [groupId, groupMembers] of Object.entries(serialized)) {
        for (const member of groupMembers) {
          ops.push(
            store.upsertBotGroupMember({
              platform: 'line',
              groupId,
              memberId: member.id,
              displayName: member.name,
              meta: member,
            }),
          );
        }
      }
      return Promise.all(ops).then(() => undefined).catch(() => console.error('Saving LINE group members failed'));
    }
    return writeJson(membersPath, () => members.toJSON())
      .catch(() => console.error('Saving LINE group members failed'));
  };

  /** Re-fetches the group name and member count at most every 30 minutes unless forced; a failure retries after 5 minutes. */
  async function refreshGroupInfo(groupId: string, force = false) {
    if (!api || !groups.has(groupId)) return;
    if (!force && now() - (infoFetchedAt.get(groupId) ?? 0) < INFO_TTL_MS) return;
    infoFetchedAt.set(groupId, now());
    const [summary, count] = await Promise.allSettled([api.groupSummary(groupId), api.memberCount(groupId)]);
    if (!groups.has(groupId)) return; // The bot left while LINE answered.
    if (summary.status === 'rejected' || count.status === 'rejected') infoFetchedAt.set(groupId, now() - INFO_TTL_MS + INFO_RETRY_MS);
    if (count.status === 'fulfilled' && Number.isSafeInteger(count.value) && count.value >= 0) memberCounts.set(groupId, count.value);
    const config = groups.get(groupId);
    if (summary.status === 'fulfilled' && config) {
      const name = String(summary.value.groupName ?? '').slice(0, 150);
      if (name && name !== config.name) {
        config.name = name;
        await saveGroups().catch(() => console.error('Saving LINE groups failed'));
      }
    }
  }

  /** Records a member; a user the registry does not know yet gets one profile lookup for the display name. */
  async function recordMember(groupId: string, userId: unknown, status?: 'member' | 'left') {
    if (!isLineUserId(userId)) return false;
    let name: string | undefined;
    if (status !== 'left' && api && !members.has(groupId, userId)) {
      try { name = (await api.memberProfile(groupId, userId)).displayName; } catch { /* Keep the unknown name. */ }
      if (!groups.has(groupId)) return false; // The bot left during the lookup: do not bring the group back.
    }
    return members.record(groupId, userId, { name, ...(status ? { status } : {}) }, now());
  }

  /** Replies with plain text (≤ 5 messages); the first quotes the asker. Reply failures are logged, never pushed. */
  async function reply(groupId: string, replyToken: unknown, text: string, quoteToken?: unknown) {
    if (!api || typeof replyToken !== 'string' || !replyToken) return;
    const messages: LineText[] = splitLineText(text).map((chunk, index) => ({
      type: 'text', text: chunk, ...(index === 0 && typeof quoteToken === 'string' ? { quoteToken } : {}),
    }));
    try { const ids=await api.reply(replyToken,messages); sent.add(groupId,ids); return ids; }
    catch { console.error('LINE group reply failed'); }
  }

  /** LINE user id → TaskFlow user name for the linked users found in the snapshot. */
  function linkedNames(snapshot: Record<string, unknown>, links: Map<string, string>) {
    const users = Array.isArray(snapshot[STORAGE_KEYS.users]) ? snapshot[STORAGE_KEYS.users] as { id?: unknown; name?: unknown }[] : [];
    const names = new Map<string, string>();
    for (const [lineUserId, taskflowUserId] of links) {
      const name = users.find((user) => user.id === taskflowUserId)?.name;
      if (typeof name === 'string' && name) names.set(lineUserId, name);
    }
    return names;
  }

  /** Workspace snapshot (null when unavailable), LINE user id → TaskFlow user id links, and LINE user id → TaskFlow name. */
  async function taskflowData() {
    let snapshot: Record<string, unknown> | null = null;
    let links = new Map<string, string>();
    const names = new Map<string, string>();
    if (!deps.loadWorkspace) return { snapshot, links, names };
    try {
      [links, snapshot] = await Promise.all([deps.lineLinks(), deps.loadWorkspace()]);
      for (const [lineUserId, name] of linkedNames(snapshot, links)) names.set(lineUserId, name);
    } catch (error) { // Answer and show the roster without TaskFlow data.
      console.error('Loading TaskFlow data for a LINE group failed', error);
      snapshot = null; links = new Map(); names.clear();
    }
    return { snapshot, links, names };
  }
  const taskflowNames = async () => (await taskflowData()).names;

  async function connect(event: any, groupId: string, code: string) {
    const expires = pendingCodes.get(code);
    if (!expires || expires <= now()) return;
    pendingCodes.delete(code);
    const epoch = groupEpochs.get(groupId) ?? 0;
    let name = '';
    if (api) {
      try { name = String((await api.groupSummary(groupId)).groupName ?? '').slice(0, 150); } catch { name = ''; }
    }
    if ((groupEpochs.get(groupId) ?? 0) !== epoch) return; // The bot left (or the group changed) during the lookup.
    const previous = groups.get(groupId);
    groups.set(groupId, { name, projectIds: previous?.projectIds ?? [] });
    try { await saveGroups(); } catch (error) {
      // Not saved means not connected: restore the previous state so memory matches the file.
      if (previous) groups.set(groupId, previous); else groups.delete(groupId);
      throw error;
    }
    if (await recordMember(groupId, event.source.userId)) await saveMembers();
    if (api) {
      infoFetchedAt.set(groupId, now());
      try {
        const count = await api.memberCount(groupId);
        if (Number.isSafeInteger(count) && count >= 0) memberCounts.set(groupId, count);
      } catch { infoFetchedAt.set(groupId, now() - INFO_TTL_MS + INFO_RETRY_MS); }
    }
    await reply(groupId, event.replyToken, CONNECTED_TEXT, event.message?.quoteToken);
  }

  /**
   * Removes a group locally after the bot left or was removed. The groups file is saved first (retried once);
   * when it still fails the group is kept so the removal can be retried, and the error is rethrown.
   */
  async function disconnect(groupId: string) {
    const config = groups.get(groupId);
    resetGroupConversation(groupId); // Also cancels a connect that is still looking up the group.
    if (!config) return;
    groups.delete(groupId);
    try { await saveGroups().catch(() => saveGroups()); } catch (error) {
      if (!groups.has(groupId)) groups.set(groupId, config);
      throw error;
    }
    try { await deps.sheetUpdates?.forget(`line:${groupId}`); } catch { console.error('Forgetting the LINE group chat log failed'); }
    members.forget(groupId);
    memberCounts.delete(groupId);
    infoFetchedAt.delete(groupId);
    membersShownAt.delete(groupId);
    sent.forget(groupId);
    await saveMembers();
  }

  async function showMembers(event: any, groupId: string) {
    if (now() - (membersShownAt.get(groupId) ?? 0) < MEMBERS_THROTTLE_MS) return;
    membersShownAt.set(groupId, now());
    await refreshGroupInfo(groupId, true);
    // Plain text: member names are user-chosen data.
    const roster = lineRoster(members.list(groupId), memberCounts.get(groupId), await taskflowNames());
    await reply(groupId, event.replyToken, `${roster}\n\n${MEMBERS_NOTE}`, event.message?.quoteToken);
  }

  let botName = '';
  let botInfoFailedAt: number | undefined;
  /** The bot's display name, cached after the first success; '' until then. A failed lookup is retried after 5 minutes. */
  async function botDisplayName() {
    if (!botName && api && (botInfoFailedAt === undefined || now() - botInfoFailedAt >= INFO_RETRY_MS)) {
      try {
        botName = String((await api.botInfo()).displayName ?? '');
        botInfoFailedAt = undefined;
      } catch { botInfoFailedAt = now(); /* Only "บอท" works until the lookup succeeds. */ }
    }
    return botName;
  }

  /** Asks the sheet service for a proposal and replies with its text. */
  async function summarize(event: any, groupId: string, requester: SheetUpdateRequester) {
    const config = groups.get(groupId);
    const context = {
      key: `line:${groupId}`, groupName: config?.name ?? '', projectIds: [...(config?.projectIds ?? [])], requester,
    };
    const text = await deps.checklist?.summary('line',groupId,context,deps.sheetUpdates!) ??
      await deps.sheetUpdates!.summarize(context);
    if (groups.has(groupId)) {
      const ids=await reply(groupId,event.replyToken,text,event.message?.quoteToken);
      if(ids) deps.checklist?.bindSummary?.(context.key,text,ids,requester.taskflowUserId);
    }
  }

  /** Records the user turn and, when the message addresses the bot, answers it from the group's linked projects. */
  async function answer(event: any, groupId: string) {
    const message = event.message;
    const userId = event.source?.userId;
    const epoch = groupEpochs.get(groupId) ?? 0;
    const { addressed, prompt } = lineTrigger(message, [await botDisplayName(), 'บอท'], (id) => sent.has(groupId, id));
    if (!prompt) return; // Only a mention or the bot's name: nothing to ask.
    // Only an addressed message pays for the workspace lookup; ordinary chatter is stored with the LINE name alone.
    const { snapshot, links, names } = addressed ? await taskflowData() : { snapshot: null, links: new Map<string, string>(), names: new Map<string, string>() };
    const registered = isLineUserId(userId) ? members.list(groupId).find((member) => member.id === userId)?.name : undefined;
    const taskflowId = isLineUserId(userId) ? links.get(userId) : undefined;
    const label = lineSpeakerLabel(registered, userId, isLineUserId(userId) ? names.get(userId) : undefined);
    history.add(groupId, { role: 'user', content: userTurn(label, prompt) }, now());
    const key = `line:${groupId}`;
    const sheetUpdates = deps.sheetUpdates;
    // The persistent chat log feeds the sheet summary; a failure here must not stop the answer.
    // A group removed while this message was handled must not get its log back (forget already ran).
    const recordUser = async () => {
      if (!groups.has(groupId)) return;
      try { await sheetUpdates?.record(key, { speaker: label, text: prompt }); } catch { console.error('Recording LINE group chat failed'); }
    };
    if (!addressed) { await recordUser(); return; }
    const quoteToken = message.quoteToken;
    if (sheetUpdates) {
      const requester = { platformUserId: String(userId ?? ''), taskflowUserId: taskflowId ?? null };
      try {
        const confirmed = await sheetUpdates.confirm({ key, projectIds: [...(groups.get(groupId)?.projectIds ?? [])], requester, text: prompt, speaker: label });
        if (confirmed !== null) { await reply(groupId, event.replyToken, confirmed, quoteToken); return; }
        if (prompt.includes('สรุป') && await sheetUpdates.canSummarize(requester.taskflowUserId)) {
          await summarize(event, groupId, requester);
          return;
        }
      } catch (error) {
        console.error('LINE group sheet update failed');
        if (groups.has(groupId)) await reply(groupId, event.replyToken, APOLOGY_TEXT, quoteToken);
        return;
      }
    }
    if (!groups.has(groupId)) return; // Removed while the confirm check ran.
    await recordUser(); // Only ordinary questions are chat; confirm and summary requests are left out of the log.
    try {
      if (!deps.ai || !api) throw new Error('Missing AI configuration');
      let taskContext: string | null = null;
      let tools: ToolDef[] = [];
      if (snapshot) {
        const projectIds = groups.get(groupId)?.projectIds ?? [];
        const sheetRows = deps.readSheetRows && projectIds.length ? await loadSheetRows(snapshot, projectIds, deps.readSheetRows).catch(() => undefined) : undefined;
        try { if (projectIds.length) taskContext = buildGroupTaskContext(snapshot, projectIds, taskflowId, new Date(), sheetRows); } catch { taskContext = null; }
        if (taskContext) tools = taskTools(groupToolTasks(snapshot, projectIds, sheetRows));
      }
      const known = members.list(groupId);
      const data = groupDataMessage({
        members: lineRosterForPrompt(known, names), membersKnown: known.length, memberCount: memberCounts.get(groupId), taskContext,
      });
      const system = groupSystemPrompt(groups.get(groupId)?.name ?? '', { hasRoster: true, hasTasks: Boolean(taskContext), platform: 'line' });
      const answerText = stripSpeakerPrefix(await deps.ai(buildGroupMessages(system, history.get(groupId), data), tools));
      if (!answerText) throw new Error('Empty AI response');
      if (!groups.has(groupId)) return; // The bot left the group while the answer was written.
      if ((groupEpochs.get(groupId) ?? 0) !== epoch) {
        await reply(groupId, event.replyToken, LINKS_CHANGED_TEXT, quoteToken);
        return;
      }
      history.add(groupId, { role: 'assistant', content: answerText }, now());
      try { await sheetUpdates?.record(key, { speaker: 'TaskFlow Bot', text: answerText, bot: true }); } catch { console.error('Recording LINE group chat failed'); }
      await reply(groupId, event.replyToken, markdownToLinePlain(answerText), quoteToken);
    } catch (error) {
      console.error('LINE group answer failed', error);
      if (groups.has(groupId)) await reply(groupId, event.replyToken, APOLOGY_TEXT, quoteToken);
    }
  }

  async function handleMessage(event: any, groupId: string) {
    const userId = event.source?.userId;
    if (await recordMember(groupId, userId)) await saveMembers();
    // In the background: the LINE lookups must not delay the reply (reply tokens expire).
    void refreshGroupInfo(groupId).catch((error) => console.error('Refreshing LINE group info failed', error));
    const message = event.message;
    if (message?.type !== 'text' || typeof message.text !== 'string') return;
    const text = message.text.trim();
    const combinedPlan = deps.sheetUpdates && text.toLowerCase() === '/plan';
    if (!combinedPlan && !event.deliveryContext?.isRedelivery && deps.checklist && await deps.checklist({
      respond:async text=>(await reply(groupId,event.replyToken,text,message.quoteToken))??false,
      platform: 'line', messageId:message.id, quoted:message.quotedMessageId, sender: userId, group: true, chat: groupId, text, speaker: 'สมาชิก ' + String(userId ?? '').slice(-5),
      link: async () => (await deps.lineLinks()).get(userId) ?? null,
    })) return;
    const command = /^\/(clearai|members|plan)\s*$/i.exec(text);
    if (command?.[1].toLowerCase() === 'clearai') {
      history.clear(groupId);
      await reply(groupId, event.replyToken, CLEAR_TEXT, message.quoteToken);
      return;
    }
    if (command?.[1].toLowerCase() === 'plan') {
      if (!deps.sheetUpdates) return;
      const taskflowUserId = isLineUserId(userId) ? (await taskflowData()).links.get(userId) : undefined;
      try { await summarize(event, groupId, { platformUserId: String(userId ?? ''), taskflowUserId: taskflowUserId ?? null }); } catch (error) {
        console.error('LINE group summary failed');
        await reply(groupId, event.replyToken, APOLOGY_TEXT, message.quoteToken);
      }
      return;
    }
    if (command) return showMembers(event, groupId);
    if (text.startsWith('/')) return;
    await answer(event, groupId);
  }

  function connectCode() {
    for (const [code, expires] of pendingCodes) if (expires <= now()) pendingCodes.delete(code);
    const code = randomBytes(18).toString('base64url');
    pendingCodes.set(code, now() + CODE_TTL_MS);
    return code;
  }

  function setProjects(groupId: string, projectIds: string[]) {
    const config = groups.get(groupId);
    if (!config) return null;
    const next = [...new Set(projectIds.filter(isValidProjectId))];
    const changed = next.length !== config.projectIds.length || next.some((id) => !config.projectIds.includes(id));
    config.projectIds = next;
    if (changed) resetGroupConversation(groupId);
    void saveGroups().catch(() => console.error('Saving LINE groups failed'));
    return [...next];
  }

  return {
    isGroupEvent: (event) => event?.source?.type === 'group',
    connectCode,
    setProjects,

    async admin(payload) {
      // Group management is admin-only. Like the Telegram API, this checks the requested userId against the workspace.
      if (!deps.loadWorkspace) return { status: 503, body: { error: 'group_service_unavailable' } };
      const snapshot = await deps.loadWorkspace();
      const users = snapshot[STORAGE_KEYS.users];
      if (!Array.isArray(users) || !users.some((user) => user?.id === payload?.userId && user.role === 'admin')) return { status: 403 };
      const rawProjects = snapshot[STORAGE_KEYS.projects];
      // Only ids the group file can store, so a saved link never disappears on reload.
      const projects = Array.isArray(rawProjects)
        ? rawProjects.filter((project) => isValidProjectId(project?.id)).map((project) => ({ id: project.id as string, name: String(project.name ?? '') }))
        : [];
      await ensureLoaded(); // setProjects is synchronous and needs the groups file in memory.
      const groupId = payload?.groupId;
      switch (payload?.action) {
        case 'group-status': {
          for (const id of groups.keys()) void refreshGroupInfo(id).catch(() => console.error('Refreshing LINE group info failed'));
          const names = linkedNames(snapshot, await deps.lineLinks().catch(() => new Map<string, string>()));
          return {
            status: 200,
            body: {
              count: groups.size,
              groups: [...groups].map(([id, config]) => ({
                id, name: config.name, projectIds: config.projectIds, memberCount: memberCounts.get(id) ?? null,
                members: members.list(id).map((member) => ({
                  id: member.id, name: member.name, status: member.status, taskflowName: names.get(member.id) ?? null,
                })),
              })),
              projects,
              botConfigured: api !== null, aiConfigured: deps.ai !== undefined,
            },
          };
        }
        case 'group-connect':
          if (!api) return { status: 503, body: { error: 'missing_line_token' } };
          return { status: 200, body: { command: `/connectgroup ${connectCode()}` } };
        case 'group-projects': {
          if (typeof groupId !== 'string' || !groups.has(groupId) || !Array.isArray(payload.projectIds)) return { status: 400 };
          const known = new Set(projects.map((project) => project.id));
          const projectIds = setProjects(groupId, payload.projectIds.filter((id: unknown): id is string => typeof id === 'string' && known.has(id)));
          if (!projectIds) return { status: 400 };
          // Report success only once the file is written; the writer queue makes this reflect the current state.
          try { await saveGroups(); } catch { return { status: 500, body: { error: 'save_failed' } }; }
          return { status: 200, body: { projectIds } };
        }
        case 'group-remove': {
          if (!isLineGroupId(groupId) || !groups.has(groupId)) return { status: 400 };
          if (!api) return { status: 503, body: { error: 'missing_line_token' } };
          // Leave LINE first; when LINE is unreachable the group stays so the admin can retry.
          try { await api.leaveGroup(groupId); } catch { return { status: 502, body: { error: 'line_leave_failed' } }; }
          // The bot has left; if the removal cannot be saved the group stays listed so Remove can be pressed again.
          try { await disconnect(groupId); } catch (error) {
            console.error('Saving the LINE group removal failed', error);
            return { status: 500, body: { error: 'remove_save_failed' } };
          }
          return { status: 200, body: { removed: true } };
        }
        default:
          return { status: 400 };
      }
    },

    async handleEvent(event) {
      if (event?.source?.type !== 'group' || !isLineGroupId(event.source.groupId)) return;
      if (event.type === 'message' && event.deliveryContext?.isRedelivery) return;
      await ensureLoaded();
      const groupId: string = event.source.groupId;
      if (event.type === 'message' && event.message?.type === 'text' && typeof event.message.text === 'string') {
        const match = /^\/connectgroup\s+([A-Za-z0-9_-]+)$/.exec(event.message.text.trim());
        if (match) return connect(event, groupId, match[1]);
      }
      // A leave also reaches groups that are not connected yet, so a connect still in progress is cancelled.
      if (event.type === 'leave') return disconnect(groupId);
      if (!groups.has(groupId)) return;
      switch (event.type) {
        case 'message':
          return handleMessage(event, groupId);
        case 'memberJoined':
        case 'memberLeft': {
          const status = event.type === 'memberJoined' ? 'member' : 'left';
          const list = (event.type === 'memberJoined' ? event.joined?.members : event.left?.members) ?? [];
          let changed = false;
          for (const member of Array.isArray(list) ? list : []) changed = (await recordMember(groupId, member?.userId, status)) || changed;
          if (changed) await saveMembers();
          return;
        }
      }
    },
  };
}
