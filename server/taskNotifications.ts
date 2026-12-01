import type { Connect, Plugin } from 'vite';
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { taskNotificationMessages, type TaskNotificationEvent } from '../src/domain/taskNotifications';
import { telegramDigestLabels, telegramDigestLimit } from '../src/domain/telegramDigest';
import type { Task, CreateTaskInput } from '../src/types/models';
import { groupLauncher, groupView } from './telegramGroupView';
import { pageItems } from './telegramPagination';

const inlineTitlePrefix = 'ชื่องาน ';

type ProjectOption = { id: string; name: string; assignees: { id: string; name: string }[] };
type CreateService = { options(userId: string): Promise<ProjectOption[]>; create(userId: string, input: CreateTaskInput): Promise<void> };
type Draft = { id: string; chatId: number; telegramId: number; userId: string; expires: number; step: number; week?: number; projectPage?: number; projectId?: string; title?: string; assigneeId?: string; dueDate?: string; ephemeralId?: number; busy?: boolean };
export function taskNotifications(env: Record<string, string>, loadTasks?: () => Promise<Task[]>, taskCreation?: CreateService): Plugin {
  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_CHAT_IDS, LINE_CHANNEL_ACCESS_TOKEN, LINE_LOGIN_CHANNEL_ID, LINE_LOGIN_CHANNEL_SECRET, LINE_LOGIN_CALLBACK_URL } = env;
  const personalChats = new Map<string, string>();
  const storage = resolve('.taskflow-notifications');
  type TelegramAccount = { token: string; chatId: string };
  const pending = new Map<string, { path: string; expires: number }>();
  const drafts = new Map<string, Draft>();
  const groupPath = resolve(storage, 'telegram-group.json');
  const linePending = new Map<string, { path: string; nonce: string; expires: number }>();
  let offset = 0;
  let polling: Promise<void> | undefined;
  let menuReady = false;
  let menuSetup: Promise<void> | undefined;
  async function api(method: string, body: object = {}, timeoutMs = 8000) {
    const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error('Telegram ' + method + ' failed (' + (data.error_code || response.status) + ')');
    return data.result;
  }
  async function registerMenu() {
    if (menuReady || menuSetup) return menuSetup;
    menuSetup = (async () => {
      await api('setMyCommands', {
        scope: { type: 'all_private_chats' }, commands: [
          { command: 'mytasks', description: 'ดูงานค้างของฉัน' },
          { command: 'status', description: 'สรุปสถานะงานของฉัน' },
          { command: 'help', description: 'เปิดเมนูงานส่วนตัว' },
        ]
      });
      await api('setMyCommands', {
        scope: { type: 'all_group_chats' }, commands: [
          { command: 'tasks', description: 'ดูงานค้างรวม' },
          { command: 'status', description: 'สรุปงานรวม' },
          { command: 'newtask', description: 'เพิ่มงานแบบส่วนตัว' },
          { command: 'taskname', description: 'ระบุชื่องานแบบส่วนตัว', is_ephemeral: true },
          { command: 'help', description: 'วิธีใช้บอต' },
        ]
      });
      await api('setChatMenuButton', { menu_button: { type: 'commands' } });
      menuReady = true;
    })().finally(() => { menuSetup = undefined; });
    return menuSetup;
  }
  function dateOffset(days: number) {
    const now = new Date(Date.now() + days * 86400000);
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  }
  function draftView(draft: Draft, options: ProjectOption[]) {
    const action = (text: string, value: string) => ({ text, callback_data: `new:${draft.id}:${value}` });
    const project = options.find(item => item.id === draft.projectId);
    const member = project?.assignees.find(item => item.id === draft.assigneeId);
    const rows: ({ text: string; callback_data: string } | { text: string; switch_inline_query_current_chat: string })[][] = [];
    let text = '';
    if (draft.step === 0) {
      const { items, page, pages } = pageItems(options, draft.projectPage || 0);
      draft.projectPage = page;
      text = [`1/5 เลือกโครงการ · หน้า ${page + 1}/${pages}`, '', ...items.map((item, i) => `${i + 1}. ${item.name.replace(/\s+/g, ' ').trim().slice(0, 80)}`), '', 'กดหมายเลขเพื่อเลือกโครงการ'].join('\n');
      if (items.length) rows.push(items.map((item, i) => action(String(i + 1), `p${projectKey(item.id)}`)));
      const navigation = [...(page > 0 ? [action('‹ ก่อนหน้า', `q${page - 1}`)] : []), ...(page + 1 < pages ? [action('ถัดไป ›', `q${page + 1}`)] : [])];
      if (navigation.length) rows.push(navigation);
    }
    if (draft.step === 1) {
      text = '2/5 ระบุชื่องาน\nกดพิมพ์ชื่องาน แล้วพิมพ์ต่อท้ายคำว่า “ชื่องาน” เมื่อชื่อบนการ์ดถูกต้อง ให้ปิดช่องพิมพ์แล้วกดใช้ชื่อนี้';
      rows.push([{ text: 'พิมพ์ชื่องาน', switch_inline_query_current_chat: inlineTitlePrefix }]);
      if (draft.title) {
        text += '\n\nชื่องาน: ' + draft.title;
        rows.push([action('ใช้ชื่อนี้', 'use' + projectKey(draft.title))]);
      }
    }
    if (draft.step === 2) { text = '3/5 เลือกผู้รับผิดชอบ'; project?.assignees.slice(0, 30).forEach((item, i) => rows.push([action(item.name.slice(0, 50), `a${i}`)])); }
    if (draft.step === 3) { const week = draft.week || 0; text = `4/5 เลือกวันกำหนดส่ง · สัปดาห์ ${week + 1}`; for (let i = week * 7; i < week * 7 + 7; i++) rows.push([action(`${i === 0 ? 'วันนี้ · ' : i === 1 ? 'พรุ่งนี้ · ' : ''}${dateOffset(i)}`, `d${i}`)]); rows.push([...(week ? [action('สัปดาห์ก่อน', `w${week - 1}`)] : []), ...(week < 51 ? [action('สัปดาห์ถัดไป', `w${week + 1}`)] : [])]); }
    if (draft.step === 4) { text = `5/5 ตรวจสอบงาน\n\nโครงการ: ${project?.name || 'ไม่พบ'}\nงาน: ${draft.title}\nผู้รับผิดชอบ: ${member?.name || 'ไม่พบ'}\nกำหนดส่ง: ${draft.dueDate}\nความสำคัญ: ปานกลาง`; rows.push([action('ยืนยันสร้างงาน', 'confirm')]); }
    rows.push([...(draft.step > 0 ? [action('ย้อนกลับ', 'back')] : []), action('ยกเลิก', 'cancel')]);
    return { text, reply_markup: { inline_keyboard: rows } };
  }
  function projectKey(id: string) { return createHash('sha256').update(id).digest('hex').slice(0, 16); }
  async function receiveUpdates() {
    if (polling) return polling;
    polling = (async () => {
      const updates = await api('getUpdates', { offset, timeout: 0, allowed_updates: ['message', 'my_chat_member', 'callback_query', 'inline_query'] });
      for (const update of updates) {
        offset = Math.max(offset, update.update_id + 1);
        const query = update.inline_query;
        if (query) {
          // Empty results keep the title out of the group's message history.
          await api('answerInlineQuery', { inline_query_id: query.id, results: [], cache_time: 0, is_personal: true }).catch(() => {});
          if (!['group', 'supergroup'].includes(query.chat_type) || !query.query.startsWith(inlineTitlePrefix)) continue;
          const active = [...drafts.values()].filter(item => item.telegramId === query.from?.id &&
            item.step === 1 && item.expires > Date.now());
          if (active.length !== 1) continue;
          const [draft] = active;
          if (await personalUserId(String(draft.telegramId)) !== draft.userId) continue;
          const title = query.query.slice(inlineTitlePrefix.length).replace(/\s+/g, ' ').trim();
          if (!title || title === draft.title) continue;
          const next = { ...draft, title: title.length <= 150 ? title : undefined };
          const view = draftView(next, []);
          if (!next.title) view.text += '\nชื่องานยาวเกิน 150 ตัวอักษร';
          try {
            await api('editEphemeralMessageText', { chat_id: draft.chatId, receiver_user_id: draft.telegramId, ephemeral_message_id: draft.ephemeralId, ...view });
            draft.title = next.title;
          } catch { console.warn('Unable to update inline task title'); }
          continue;
        }
        const callback = update.callback_query;
        if (callback) {
          const createMatch = typeof callback.data === 'string' && /^new:(start|[A-Za-z0-9_-]{16}):(open|use[0-9a-f]{16}|next|back|cancel|confirm|p[0-9a-f]{16}|q\d{1,6}|[aw]\d{1,2}|d\d{1,3})$/.exec(callback.data);
          if (createMatch) {
            let errorMessage = '';
            const chat = callback.message?.chat;
            try {
              if (!taskCreation || !['group', 'supergroup'].includes(chat?.type) || !Number.isSafeInteger(chat?.id) || chat.id >= 0 || !Number.isSafeInteger(callback.from?.id)) throw new Error('ไม่สามารถเปิดรายการนี้ได้');
              const linked = JSON.parse(await readFile(groupPath, 'utf8')).chatId === String(chat.id);
              if (!linked) throw new Error('กลุ่มนี้ไม่ได้เชื่อมต่อกับบอต');
              const userId = await personalUserId(String(callback.from.id));
              if (!userId) throw new Error('กรุณาเชื่อมต่อ Telegram ส่วนตัวกับบัญชี TaskFlow ก่อน');
              let draft: Draft;
              if (createMatch[1] === 'start' && createMatch[2] === 'open') {
                for (const [id, item] of drafts) if (item.expires < Date.now() || (item.chatId === chat.id && item.telegramId === callback.from.id)) drafts.delete(id);
                draft = { id: randomBytes(12).toString('base64url'), chatId: chat.id, telegramId: callback.from.id, userId, expires: Date.now() + 600000, step: 0 };
                const options = await taskCreation.options(userId);
                if (!options.length) throw new Error('บัญชีนี้ไม่มีสิทธิ์สร้างงานในโครงการ');
                const sent = await api('sendMessage', { chat_id: chat.id, ephemeral_message_parameters: { callback_query_id: callback.id, replace_callback_query_message: true }, ...draftView(draft, options) });
                if (!Number.isSafeInteger(sent?.ephemeral_message_id) || sent.ephemeral_message_id <= 0) throw new Error('Telegram ไม่รองรับหน้าส่วนตัว');
                draft.ephemeralId = sent.ephemeral_message_id;
                drafts.set(draft.id, draft);
              } else {
                const found = drafts.get(createMatch[1]);
                if (!found || found.expires < Date.now() || found.userId !== userId || found.telegramId !== callback.from.id || found.chatId !== chat.id || found.ephemeralId !== callback.message?.ephemeral_message_id || callback.message?.receiver_user?.id !== callback.from.id || found.busy) throw new Error('รายการหมดอายุ กรุณาเริ่มใหม่');
                draft = found;
                const action = createMatch[2];
                if (action === 'cancel') {
                  drafts.delete(draft.id);
                  await api('deleteEphemeralMessage', { chat_id: chat.id, receiver_user_id: callback.from.id, ephemeral_message_id: draft.ephemeralId });
                } else {
                  const options = await taskCreation.options(userId);
                  if (action === 'back') draft.step = Math.max(0, draft.step - 1);
                  else if (draft.step === 1 && draft.title && (action === 'next' || action === 'use' + projectKey(draft.title))) draft.step = 2;
                  else if (/^q\d{1,6}$/.test(action) && draft.step === 0) draft.projectPage = Number(action.slice(1));
                  else if (/^p[0-9a-f]{16}$/.test(action) && draft.step === 0) { const selected = options.find(item => projectKey(item.id) === action.slice(1)); if (!selected) throw new Error('ไม่พบโครงการหรือสิทธิ์เปลี่ยนแล้ว'); draft.projectId = selected.id; draft.assigneeId = undefined; draft.step = 1; }
                  else if (/^a\d+$/.test(action) && draft.step === 2) { const member = options.find(item => item.id === draft.projectId)?.assignees[Number(action.slice(1))]; if (!member) throw new Error('ไม่พบผู้รับผิดชอบ'); draft.assigneeId = member.id; draft.step = 3; }
                  else if (/^w\d{1,2}$/.test(action) && draft.step === 3 && Number(action.slice(1)) <= 51) draft.week = Number(action.slice(1));
                  else if (/^d\d{1,3}$/.test(action) && draft.step === 3 && Number(action.slice(1)) <= 363) { draft.dueDate = dateOffset(Number(action.slice(1))); draft.step = 4; }
                  else if (action === 'confirm' && draft.step === 4 && draft.title && draft.projectId && draft.assigneeId && draft.dueDate) {
                    draft.busy = true;
                    try { await taskCreation.create(userId, { title: draft.title, projectId: draft.projectId, assigneeId: draft.assigneeId, dueDate: draft.dueDate, startDate: dateOffset(0), priority: 'medium', description: '' }); }
                    catch { draft.busy = false; throw new Error('สร้างงานไม่สำเร็จ ตรวจสอบสิทธิ์แล้วลองใหม่'); }
                    drafts.delete(draft.id);
                    await api('editEphemeralMessageText', { chat_id: chat.id, receiver_user_id: callback.from.id, ephemeral_message_id: draft.ephemeralId, text: 'สร้างงานเรียบร้อยแล้ว' });
                    await api('answerCallbackQuery', { callback_query_id: callback.id }).catch(() => { });
                    continue;
                  } else throw new Error('ขั้นตอนไม่ถูกต้อง กรุณาลองใหม่');
                  await api('editEphemeralMessageText', { chat_id: chat.id, receiver_user_id: callback.from.id, ephemeral_message_id: draft.ephemeralId, ...draftView(draft, options) });
                }
              }
            } catch (error) { errorMessage = error instanceof Error ? error.message : 'เกิดข้อผิดพลาด'; }
            await api('answerCallbackQuery', { callback_query_id: callback.id, ...(errorMessage ? { text: errorMessage.slice(0, 180), show_alert: true } : {}) }).catch(() => { });
            continue;
          }
          const personal = typeof callback.data === 'string' && /^private:(tasks|status):(\d{1,6})$/.exec(callback.data);
          if (personal && callback.message?.chat?.type === 'private' && Number.isSafeInteger(callback.from?.id) && callback.from.id === callback.message.chat.id && Number.isSafeInteger(callback.message.message_id) && loadTasks) {
            try {
              const userId = await personalUserId(String(callback.from.id));
              if (!userId) throw new Error('Account is not linked');
              const tasks = (await loadTasks()).filter(task => task.assigneeId === userId);
              await api('editMessageText', { chat_id: callback.from.id, message_id: callback.message.message_id, ...groupView(tasks, personal[1] as 'tasks' | 'status', Number(personal[2]), 'private') });
              await api('answerCallbackQuery', { callback_query_id: callback.id });
            } catch {
              await api('answerCallbackQuery', { callback_query_id: callback.id, text: 'ไม่สามารถเปิดงานได้ กรุณาตรวจสอบการเชื่อมต่อบัญชี', show_alert: true }).catch(() => { });
            }
            continue;
          }
          const match = typeof callback.data === 'string' && /^group:(tasks|status):(\d{1,6})$/.exec(callback.data);
          const chat = callback.message?.chat;
          let callbackError = '';
          try {
            if (match && (chat?.type === 'group' || chat?.type === 'supergroup') && Number.isSafeInteger(chat.id) && chat.id < 0 && Number.isSafeInteger(callback.from?.id) && callback.from.id > 0 && loadTasks) {
              let linked = false;
              try { linked = JSON.parse(await readFile(groupPath, 'utf8')).chatId === String(chat.id); } catch { /* Group has not been linked. */ }
              if (linked) {
                const view = groupView(await loadTasks(), match[1] as 'tasks' | 'status', Number(match[2]));
                const ephemeralId = callback.message?.ephemeral_message_id;
                if (Number.isSafeInteger(ephemeralId) && ephemeralId > 0) {
                  if (callback.message.receiver_user?.id !== callback.from.id) throw new Error('Invalid ephemeral recipient');
                  await api('editEphemeralMessageText', { chat_id: chat.id, receiver_user_id: callback.from.id, ephemeral_message_id: ephemeralId, ...view });
                } else {
                  await api('sendMessage', { chat_id: chat.id, ephemeral_message_parameters: { callback_query_id: callback.id, replace_callback_query_message: true }, ...view });
                }
              }
            }
          } catch (error) {
            console.warn('Unable to show private Telegram view:', error instanceof Error ? error.message : 'unknown error');
            callbackError = 'เปิดมุมมองส่วนตัวไม่สำเร็จ ลองอัปเดต Telegram และกดใหม่';
          } finally { await api('answerCallbackQuery', { callback_query_id: callback.id, ...(callbackError ? { text: callbackError, show_alert: true } : {}) }).catch(() => { }); }
          continue;
        }
        const membership = update.my_chat_member;
        if ((membership?.chat?.type === 'group' || membership?.chat?.type === 'supergroup') &&
          Number.isSafeInteger(membership.chat.id) && membership.chat.id < 0 &&
          ['member', 'administrator'].includes(membership.new_chat_member?.status) &&
          ['left', 'kicked'].includes(membership.old_chat_member?.status)) {
          await linkFirstGroup(String(membership.chat.id));
        }
        const message = update.message;
        if ((message?.chat?.type === 'group' || message?.chat?.type === 'supergroup') && typeof message.text === 'string') {
          if (/^\/newtask(?:@\w+)?\s*$/i.test(message.text)) {
            await api('sendMessage', { chat_id: message.chat.id, text: 'กดปุ่มเพื่อสร้างงานแบบส่วนตัว', reply_markup: { inline_keyboard: [[{ text: 'เพิ่มงาน', callback_data: 'new:start:open' }]] } }).catch(() => { });
            continue;
          }
          const titleMatch = /^\/taskname(?:@\w+)?\s+([\s\S]+)$/i.exec(message.text);
          if (titleMatch && Number.isSafeInteger(message.ephemeral_message_id) && message.ephemeral_message_id > 0 && Number.isSafeInteger(message.from?.id) && taskCreation) {
            const draft = [...drafts.values()].find(item => item.telegramId === message.from.id && item.chatId === message.chat.id && item.step === 1 && item.expires > Date.now());
            const title = titleMatch[1].replace(/\s+/g, ' ').trim();
            if (draft && title && title.length <= 150 && await personalUserId(String(message.from.id)) === draft.userId) {
              draft.title = title;
              await api('editEphemeralMessageText', { chat_id: draft.chatId, receiver_user_id: draft.telegramId, ephemeral_message_id: draft.ephemeralId, ...draftView(draft, await taskCreation.options(draft.userId)) }).catch(() => { });
              await api('deleteEphemeralMessage', { chat_id: message.chat.id, receiver_user_id: message.from.id, ephemeral_message_id: message.ephemeral_message_id }).catch(() => { });
            }
            continue;
          }
        }
        if (message?.chat?.type === 'private' && Number.isSafeInteger(message.chat.id) && message.chat.id > 0 && message.from?.id === message.chat.id && typeof message.text === 'string' && /^\/(?:start|help|mytasks|tasks|status)(?:@\w+)?\s*$/i.test(message.text)) {
          const userId = await personalUserId(String(message.chat.id));
          if (!userId || !loadTasks) {
            await api('sendMessage', { chat_id: message.chat.id, text: 'กรุณาเชื่อมต่อ Telegram กับบัญชีของคุณที่หน้าตั้งค่าของ TaskFlow ก่อน แล้วส่ง /start อีกครั้ง' }).catch(() => { });
          } else {
            const tasks = (await loadTasks()).filter(task => task.assigneeId === userId);
            const view = /^\/status/i.test(message.text) ? 'status' : 'tasks';
            await api('sendMessage', { chat_id: message.chat.id, ...groupView(tasks, view, 0, 'private') }).catch(() => { });
          }
          continue;
        }
        if ((message?.chat?.type === 'group' || message?.chat?.type === 'supergroup') && Number.isSafeInteger(message.chat.id) && message.chat.id < 0 && typeof message.text === 'string') {
          const command = /^\/(tasks|status)(?:@\w+)?\s*$/i.exec(message.text);
          if (command) {
            const chatId = String(message.chat.id);
            let reply = '';
            let markup: ReturnType<typeof groupView>['reply_markup'] | undefined;
            {
              const linked = await linkFirstGroup(chatId);
              if (!linked) reply = 'บอตเชื่อมต่อกับกลุ่มอื่นอยู่แล้ว';
              else if (!loadTasks) reply = 'ระบบข้อมูลงานยังไม่พร้อม';
              else {
                const view = groupLauncher(command[1].toLowerCase() as 'tasks' | 'status');
                reply = view.text;
                markup = view.reply_markup;
              }
            }
            await api('sendMessage', { chat_id: chatId, text: reply, ...(markup ? { reply_markup: markup } : {}) }).catch(() => console.warn('Unable to reply to Telegram group'));
            continue;
          }
        }
        if ((message?.chat?.type === 'group' || message?.chat?.type === 'supergroup') &&
          Number.isSafeInteger(message.chat.id) && message.chat.id < 0 &&
          typeof message.text === 'string' && /^\/(?:start|help)(?:@\w+)?(?:\s|$)/i.test(message.text)) {
          await api('sendMessage', { chat_id: message.chat.id, text: 'TaskFlow Bot\n/tasks — ดูงานที่ยังไม่เสร็จ\n/status — สรุปสถานะงาน' }).catch(() => console.warn('Unable to reply to Telegram group'));
          continue;
        }
        const match = typeof message?.text === 'string' && /^\/start(?:@\w+)? ([A-Za-z0-9_-]+)$/.exec(message.text);
        const request = match && pending.get(match[1]);
        if (!request || request.expires < Date.now() || message.chat?.type !== 'private' ||
          !Number.isSafeInteger(message.chat.id) || message.chat.id <= 0) continue;
        await mkdir(storage, { recursive: true, mode: 0o700 });
        const temporary = resolve(storage, `${randomUUID()}.tmp`);
        try {
          await writeFile(temporary, JSON.stringify({ chatId: String(message.chat.id) }), { mode: 0o600, flag: 'wx' });
          await rename(temporary, request.path);
        } finally { await rm(temporary, { force: true }); }
        pending.delete(match[1]);
        await api('sendMessage', { chat_id: message.chat.id, text: 'เชื่อมต่อบัญชีแล้ว ส่ง /mytasks เพื่อดูงานของคุณ หรือ /status เพื่อดูสรุป' }).catch(() => { });
      }
      for (const [key, request] of pending) if (request.expires < Date.now()) pending.delete(key);
    })().finally(() => { polling = undefined; });
    return polling;
  }
  async function personalUserId(chatId: string): Promise<string | null> {
    const matches = new Set<string>();
    for (const [userId, id] of personalChats) if (id === chatId) matches.add(userId);
    let files: string[];
    try { files = await readdir(storage); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return matches.size === 1 ? [...matches][0] : null;
      throw error;
    }
    for (const file of files) {
      const match = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.([0-9a-f]{2,128})\.json$/.exec(file);
      if (!match || match[1].length % 2) continue;
      const userId = Buffer.from(match[1], 'hex').toString('utf8');
      if (!/^[a-zA-Z0-9_-]{1,64}$/.test(userId)) continue;
      try { if (JSON.parse(await readFile(resolve(storage, file), 'utf8')).chatId === chatId) matches.add(userId); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }
    return matches.size === 1 ? [...matches][0] : null;
  }
  async function linkFirstGroup(chatId: string): Promise<boolean> {
    await mkdir(storage, { recursive: true, mode: 0o700 });
    try { await writeFile(groupPath, JSON.stringify({ chatId }), { mode: 0o600, flag: 'wx' }); return true; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      return JSON.parse(await readFile(groupPath, 'utf8')).chatId === chatId;
    }
  }
  async function readAccount(path: string): Promise<TelegramAccount | null> {
    try {
      const saved = JSON.parse(await readFile(path, 'utf8'));
      return saved.chatId && (TELEGRAM_BOT_TOKEN || saved.token)
        ? { token: TELEGRAM_BOT_TOKEN || saved.token, chatId: saved.chatId } : null;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
  const sendTelegram = async (account: TelegramAccount, message: string) => {
    const response = await fetch(`https://api.telegram.org/bot${account.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: account.chatId, text: message }),
      signal: AbortSignal.timeout(8000),
    });
    return response.ok && (await response.json()).ok === true ? 'accepted' : 'failed';
  };
  if (TELEGRAM_CHAT_IDS) {
    try {
      const parsed: unknown = JSON.parse(TELEGRAM_CHAT_IDS);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      for (const [userId, chatId] of Object.entries(parsed)) {
        if (!userId || typeof chatId !== 'string' || !/^[1-9]\d{0,15}$/.test(chatId)) throw new Error();
        personalChats.set(userId, chatId);
      }
    } catch {
      personalChats.clear();
      console.warn('Invalid TELEGRAM_CHAT_IDS. Configure a JSON object mapping user IDs to private Telegram chat IDs.');
    }
  }

  const middleware: Connect.NextHandleFunction = async (req, res, next) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const settings = url.pathname === '/api/task-notifications/telegram';
    const lineSettings = url.pathname === '/api/task-notifications/line';
    const lineCallback = url.pathname === '/api/task-notifications/line/callback';
    if (!settings && !lineSettings && !lineCallback && url.pathname !== '/api/task-notifications') return next();

    const reply = (status: number, data?: object) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(data ? JSON.stringify(data) : undefined);
    };
    const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
    const sameOrigin = !req.headers.origin || req.headers.origin === `http://${req.headers.host}`;
    const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? '');
    // LINE redirects the browser from its own site to this callback. The
    // one-time state below validates that navigation; other endpoints retain
    // their same-origin restriction.
    // Docker's published localhost port forwards traffic from its bridge, not
    // from a loopback address. Only enable this for the loopback-bound Compose service.
    const dockerForwarded = env.TASKFLOW_DOCKER_LOCAL === '1' &&
      /^(?:::ffff:)?(?:172\.(?:1[6-9]|2\d|3[01])|192\.168|10)\./.test(req.socket.remoteAddress ?? '');
    if ((!loopback && !dockerForwarded) || !localHost || (!lineCallback && (!sameOrigin || req.headers['sec-fetch-site'] === 'cross-site'))) return reply(403);
    if (lineCallback) {
      if (req.method !== 'GET') return reply(405);
      const state = url.searchParams.get('state') ?? '';
      const request = linePending.get(state);
      linePending.delete(state);
      const code = url.searchParams.get('code');
      if (!request || request.expires < Date.now() || !code || !LINE_LOGIN_CALLBACK_URL) return reply(400);
      try {
        const tokenResponse = await fetch('https://api.line.me/oauth2/v2.1/token', {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: LINE_LOGIN_CALLBACK_URL, client_id: LINE_LOGIN_CHANNEL_ID, client_secret: LINE_LOGIN_CHANNEL_SECRET }), signal: AbortSignal.timeout(8000),
        });
        const tokens = await tokenResponse.json();
        if (!tokenResponse.ok || typeof tokens.id_token !== 'string') throw new Error();
        const verification = await fetch('https://api.line.me/oauth2/v2.1/verify', {
          method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ id_token: tokens.id_token, client_id: LINE_LOGIN_CHANNEL_ID, nonce: request.nonce }), signal: AbortSignal.timeout(8000),
        });
        const identity = await verification.json();
        if (!verification.ok || typeof identity.sub !== 'string' || !/^U[0-9a-f]{32}$/.test(identity.sub)) throw new Error();
        await mkdir(storage, { recursive: true, mode: 0o700 });
        const temporary = resolve(storage, `${randomUUID()}.tmp`);
        try {
          await writeFile(temporary, JSON.stringify({ userId: identity.sub }), { mode: 0o600, flag: 'wx' });
          await rename(temporary, request.path);
        } finally { await rm(temporary, { force: true }); }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end('<p>เชื่อมต่อ LINE แล้ว กรุณากลับไปหน้าตั้งค่า</p>');
      } catch { return reply(502, { error: 'LINE login failed' }); }
    }
    if (req.method !== 'POST') return reply(405);
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return reply(415);
    let payload: {
      events?: unknown; test?: unknown; task?: unknown; assigneeId?: unknown;
      userId?: unknown; action?: unknown; token?: unknown; chatId?: unknown;
      telegramEvents?: unknown; kind?: unknown; items?: unknown; total?: unknown; simulated?: unknown;
    } | null;
    try {
      const chunks: Buffer[] = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 8192) return reply(413);
        chunks.push(chunk);
      }
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return reply(400);
    }
    const test = payload?.test === true;
    const assigneeId = typeof payload?.assigneeId === 'string' ? payload.assigneeId : '';
    const workspace = req.headers['x-taskflow-workspace'];
    const accountId = settings || lineSettings ? payload?.userId : assigneeId;
    const accountPath = typeof workspace === 'string' &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(workspace) &&
      typeof accountId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(accountId)
      ? resolve(storage, `${workspace}.${Buffer.from(accountId).toString('hex')}.json`)
      : undefined;
    const linePath = accountPath?.replace(/\.json$/, '.line.json');
    const readLine = async (): Promise<string | null> => {
      if (!linePath) return null;
      try {
        const saved = JSON.parse(await readFile(linePath, 'utf8'));
        return typeof saved.userId === 'string' && /^U[0-9a-f]{32}$/.test(saved.userId) ? saved.userId : null;
      } catch { return null; }
    };
    if (lineSettings) {
      if (!linePath) return reply(400);
      const ready = Boolean(LINE_LOGIN_CHANNEL_ID && LINE_LOGIN_CHANNEL_SECRET && LINE_LOGIN_CALLBACK_URL && LINE_CHANNEL_ACCESS_TOKEN);
      if (payload?.action === 'status') return reply(200, {
        configured: Boolean(await readLine()), ready,
        pending: [...linePending.values()].some((value) => value.path === linePath && value.expires > Date.now()),
        qrReady: Boolean(LINE_LOGIN_CALLBACK_URL?.startsWith('https://'))
      });
      if (payload?.action === 'connect') {
        if (!ready) return reply(503);
        for (const [key, value] of linePending) if (value.expires < Date.now() || value.path === linePath) linePending.delete(key);
        const state = randomBytes(24).toString('base64url');
        const nonce = randomBytes(24).toString('base64url');
        linePending.set(state, { path: linePath, nonce, expires: Date.now() + 600000 });
        const params = new URLSearchParams({ response_type: 'code', client_id: LINE_LOGIN_CHANNEL_ID, redirect_uri: LINE_LOGIN_CALLBACK_URL, state, nonce, scope: 'openid profile', bot_prompt: 'aggressive' });
        return reply(200, { url: `https://access.line.me/oauth2/v2.1/authorize?${params}` });
      }
      if (payload?.action === 'clear') {
        for (const [key, value] of linePending) if (value.path === linePath) linePending.delete(key);
        await rm(linePath, { force: true });
        return reply(200, { configured: false });
      }
      if (payload?.action === 'test') {
        const id = await readLine();
        if (!id || !LINE_CHANNEL_ACCESS_TOKEN) return reply(409);
        try {
          const response = await fetch('https://api.line.me/v2/bot/message/push', {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LINE_CHANNEL_ACCESS_TOKEN}` },
            body: JSON.stringify({ to: id, messages: [{ type: 'text', text: 'TaskFlow Pro · ข้อความทดสอบการแจ้งเตือน' }] }), signal: AbortSignal.timeout(8000),
          });
          return reply(200, { result: response.ok ? 'accepted' : 'failed' });
        } catch { return reply(200, { result: 'failed' }); }
      }
      return reply(400);
    }
    let account: TelegramAccount | null = null;
    try {
      if (accountPath && !test) account = await readAccount(accountPath);
      if (settings) {
        if (!accountPath) return reply(400);
        if (payload?.action === 'status') {
          if (!loadTasks && TELEGRAM_BOT_TOKEN && pending.size) {
            await receiveUpdates();
            account = await readAccount(accountPath);
          }
          return reply(200, { configured: Boolean(account), botConfigured: Boolean(TELEGRAM_BOT_TOKEN), pending: [...pending.values()].some((item) => item.path === accountPath && item.expires > Date.now()) });
        }
        if (payload?.action === 'connect') {
          if (!TELEGRAM_BOT_TOKEN) return reply(503);
          const bot = await api('getMe');
          if (typeof bot.username !== 'string' || !/^[A-Za-z0-9_]{1,32}$/.test(bot.username)) return reply(502);
          for (const [key, request] of pending) if (request.path === accountPath || request.expires < Date.now()) pending.delete(key);
          const code = randomBytes(24).toString('base64url');
          pending.set(code, { path: accountPath, expires: Date.now() + 600000 });
          return reply(200, { url: `https://t.me/${bot.username}?start=${code}` });
        }
        if (payload?.action === 'test') {
          if (!account) return reply(409);
          try {
            return reply(200, { result: await sendTelegram(account, 'TaskFlow Pro · ข้อความทดสอบการแจ้งเตือน') });
          } catch {
            return reply(200, { result: 'failed' });
          }
        }
        if (payload?.action === 'digest') {
          if (!account) return reply(409);
          const { kind, items, total } = payload;
          if ((kind !== 'pending' && kind !== 'newTasks') || !Array.isArray(items) ||
            items.length > telegramDigestLimit || typeof total !== 'number' ||
            !Number.isSafeInteger(total) || total < items.length) return reply(400);
          const clean = (value: unknown, limit: number) =>
            typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';
          const lines = items.map((item, index) => {
            const title = clean(item?.title, 95) || 'ไม่ระบุชื่องาน';
            const details = [clean(item?.priority, 20), clean(item?.status, 25), clean(item?.dueDate, 25)].filter(Boolean);
            return `${index + 1}. ${title}${details.length ? ` · ${details.join(' · ')}` : ''}`;
          });
          const message = [
            `TaskFlow Pro · ${payload.simulated === true ? 'จำลองรอบ ' : ''}${telegramDigestLabels[kind]}`,
            `ทั้งหมด ${total} งาน`,
            ...lines,
            ...(total > items.length ? [`และอีก ${total - items.length} งานในเว็บ`] : []),
          ].join('\n');
          return reply(200, { result: await sendTelegram(account, message).catch(() => 'failed') });
        }
        if (payload?.action === 'clear') {
          for (const [key, request] of pending) if (request.path === accountPath) pending.delete(key);
          await rm(accountPath, { force: true });
          return reply(200, { configured: false });
        }
        return reply(400);
      }
    } catch {
      if (settings) return reply(500);
    }
    const telegramChatId = test ? TELEGRAM_CHAT_ID : personalChats.get(assigneeId);
    const lineRecipient = !test ? await readLine() : null;
    const sendToLine = !test && LINE_CHANNEL_ACCESS_TOKEN && lineRecipient;
    if (!account && TELEGRAM_BOT_TOKEN && telegramChatId) {
      account = { token: TELEGRAM_BOT_TOKEN, chatId: telegramChatId };
    }
    if (!account && !sendToLine) {
      return reply(204);
    }
    const rawEvents = test ? ['created'] : payload?.events;
    if (!Array.isArray(rawEvents) || !rawEvents.length ||
      rawEvents.some((event) => typeof event !== 'string' || !Object.hasOwn(taskNotificationMessages, event))) {
      return reply(400);
    }

    const events = [...new Set<TaskNotificationEvent>(rawEvents)];
    const requestedTelegramEvents = payload?.telegramEvents;
    const telegramEvents = !test && Array.isArray(requestedTelegramEvents)
      ? events.filter((event) => requestedTelegramEvents.includes(event))
      : events;
    const task = test ? { title: 'สรุปรายงานประจำเดือน', assignee: 'เมย์ (ตัวอย่าง)', dueDate: '25 พ.ย. 2569' } : payload?.task;
    const field = (key: 'title' | 'assignee' | 'priority' | 'dueDate', fallback: string) => {
      const value = task && typeof task === 'object' ? (task as Record<string, unknown>)[key] : undefined;
      return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 180) || fallback : fallback;
    };
    const message = (messageEvents: TaskNotificationEvent[]) => [
      test ? 'TaskFlow Pro · ข้อความทดสอบ' : 'TaskFlow Pro',
      '',
      ...messageEvents.map((event) => `📌 ${taskNotificationMessages[event]}`),
      '',
      `งาน: ${field('title', 'ไม่ระบุ')}`,
      `ผู้รับผิดชอบ: ${field('assignee', 'ยังไม่ได้มอบหมาย')}`,
      `ความสำคัญ: ${field('priority', 'ไม่ระบุ')}`,
      `กำหนดส่ง: ${field('dueDate', 'ไม่ระบุ')}`,
    ].join('\n');
    const send = async (url: string, body: object, token?: string) => {
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(8000),
        });
        return response.ok ? 'accepted' : 'failed';
      } catch {
        return 'failed';
      }
    };

    const [telegram, line] = await Promise.all([
      account && telegramEvents.length
        ? sendTelegram(account, message(telegramEvents)).catch(() => 'failed')
        : 'disabled',
      sendToLine
        ? send('https://api.line.me/v2/bot/message/push', {
          to: lineRecipient,
          messages: [{ type: 'text', text: message(events) }],
        }, LINE_CHANNEL_ACCESS_TOKEN)
        : 'disabled',
    ]);
    return reply(200, { telegram, line });
  };

  return {
    name: 'local-task-notifications',
    config: () => ({ server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.taskflow-notifications/**'] } } }),
    configureServer(server) {
      if (server.config?.server.middlewareMode && !loadTasks) return;
      server.middlewares.use(middleware);
      if (TELEGRAM_BOT_TOKEN) {
        if (loadTasks) {
          void registerMenu().catch(() => console.warn('Unable to register Telegram menu'));
          const menuTimer = setInterval(() => { if (!menuReady) void registerMenu().catch(() => console.warn('Unable to register Telegram menu')); }, 60000);
          menuTimer.unref();
        }
        let stopped = false;
        let timer: ReturnType<typeof setTimeout>;
        async function poll() {
          let delay = loadTasks ? 750 : 3000;
          try {
            await receiveUpdates();
          } catch (error) {
            console.warn('Unable to receive Telegram updates:', error instanceof Error ? error.message : 'unknown error');
            delay = 3000;
          }
          if (!stopped) {
            timer = setTimeout(poll, delay);
            timer.unref();
          }
        }
        void poll();
        server.httpServer?.once('close', () => {
          stopped = true;
          clearTimeout(timer);
        });
      }
    },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}
