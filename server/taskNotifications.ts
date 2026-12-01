import type { Connect, Plugin } from 'vite';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { taskNotificationMessages, type TaskNotificationEvent } from '../src/domain/taskNotifications';
import { telegramDigestLabels, telegramDigestLimit } from '../src/domain/telegramDigest';
import type { Task } from '../src/types/models';

export function taskNotifications(env: Record<string, string>, loadTasks?: () => Promise<Task[]>): Plugin {
  const { TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_CHAT_IDS, LINE_CHANNEL_ACCESS_TOKEN, LINE_LOGIN_CHANNEL_ID, LINE_LOGIN_CHANNEL_SECRET, LINE_LOGIN_CALLBACK_URL } = env;
  const personalChats = new Map<string, string>();
  const storage = resolve('.taskflow-notifications');
  type TelegramAccount = { token: string; chatId: string };
  const pending = new Map<string, { path: string; expires: number }>();
  const groupPath = resolve(storage, 'telegram-group.json');
  const linePending = new Map<string, { path: string; nonce: string; expires: number }>();
  let offset = 0;
  let polling: Promise<void> | undefined;
  async function api(method: string, body: object = {}) {
    const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error('Telegram API failed');
    return data.result;
  }
  async function receiveUpdates() {
    if (polling) return polling;
    polling = (async () => {
      const updates = await api('getUpdates', { offset, timeout: 0, allowed_updates: ['message', 'my_chat_member'] });
      for (const update of updates) {
        offset = Math.max(offset, update.update_id + 1);
        const membership = update.my_chat_member;
        if ((membership?.chat?.type === 'group' || membership?.chat?.type === 'supergroup') &&
            Number.isSafeInteger(membership.chat.id) && membership.chat.id < 0 &&
            ['member', 'administrator'].includes(membership.new_chat_member?.status) &&
            ['left', 'kicked'].includes(membership.old_chat_member?.status)) {
          await linkFirstGroup(String(membership.chat.id));
        }
        const message = update.message;
        if ((message?.chat?.type === 'group' || message?.chat?.type === 'supergroup') && Number.isSafeInteger(message.chat.id) && message.chat.id < 0 && typeof message.text === 'string') {
          const command = /^\/(tasks|status)(?:@\w+)?\s*$/i.exec(message.text);
          if (command) {
            const chatId = String(message.chat.id);
            let reply = '';
            {
              const linked = await linkFirstGroup(chatId);
              if (!linked) reply = 'บอตเชื่อมต่อกับกลุ่มอื่นอยู่แล้ว';
              else if (!loadTasks) reply = 'ระบบข้อมูลงานยังไม่พร้อม';
              else {
                const tasks = await loadTasks();
                if (command[1].toLowerCase() === 'status') {
                  const count = (status: Task['status']) => tasks.filter(task => task.status === status).length;
                  reply = `📊 สรุปงานทั้งหมด ${tasks.length} งาน\n\n📋 รอดำเนินการ  ${count('todo')}\n🔄 กำลังทำ  ${count('in_progress')}\n🔍 รอตรวจ  ${count('review')}\n✅ เสร็จแล้ว  ${count('completed')}`;
                } else {
                  const open = tasks.filter(task => task.status !== 'completed');
                  const statuses: Record<Task['status'], string> = { todo: 'รอดำเนินการ', in_progress: 'กำลังทำ', review: 'รอตรวจ', completed: 'เสร็จแล้ว' };
                  const priorities: Record<Task['priority'], string> = { low: 'ต่ำ', medium: 'ปานกลาง', high: 'สูง', urgent: 'เร่งด่วน' };
                  const cards = open.slice(0, 15).map((task, i) => [
                    `📌 ${i + 1}. ${String(task.title).replace(/\s+/g, ' ').slice(0, 100)}`,
                    `   สถานะ: ${statuses[task.status] || 'ไม่ระบุ'}`,
                    `   ความสำคัญ: ${priorities[task.priority] || 'ไม่ระบุ'}`,
                    `   กำหนดส่ง: ${task.dueDate || 'ไม่ระบุ'}`,
                  ].join('\n'));
                  reply = [`📋 งานที่ยังไม่เสร็จ ${open.length} งาน`, ...(cards.length ? cards : ['🎉 ไม่มีงานค้าง']), ...(open.length > 15 ? ['ดูรายการทั้งหมดในเว็บ'] : [])].join('\n\n');
                }
              }
            }
            await api('sendMessage', { chat_id: chatId, text: reply }).catch(() => console.warn('Unable to reply to Telegram group'));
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
      }
      for (const [key, request] of pending) if (request.expires < Date.now()) pending.delete(key);
    })().finally(() => { polling = undefined; });
    return polling;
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
      if (payload?.action === 'status') return reply(200, { configured: Boolean(await readLine()), ready,
        pending: [...linePending.values()].some((value) => value.path === linePath && value.expires > Date.now()),
        qrReady: Boolean(LINE_LOGIN_CALLBACK_URL?.startsWith('https://')) });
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
          if (TELEGRAM_BOT_TOKEN && pending.size) {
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
      server.middlewares.use(middleware);
      if (TELEGRAM_BOT_TOKEN) {
        const timer = setInterval(() => { void receiveUpdates().catch(() => console.warn('Unable to receive Telegram updates')); }, 3000);
        timer.unref();
      }
    },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}
