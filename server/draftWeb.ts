import express from 'express';
import { randomBytes } from 'node:crypto';
import type { TaskStatus } from '../src/types/models';

export type WebRow = {
  id: string;
  title: string;
  module: string;
  feature: string;
  owner?: string;
  date: string;
  due: string;
  start: string;
  status: TaskStatus;
  note: string;
  detail: string;
  removed: boolean;
};
export type WebDraft = { baseline: string; rows: WebRow[]; originalName: string; uid: string };
export type Principal = { uid: string; id?: string; linked?: () => Promise<boolean> };
type Session = Principal & { expires: number };
const sessions = new Map<string, Session>();
const tickets = new Map<string, Session>();
function issue(store: Map<string, Session>, actor: Principal, minutes: number) {
  const key = randomBytes(32).toString('hex');
  store.set(key, { ...actor, expires: Date.now() + minutes * 60000 });
  return key;
}
setInterval(() => {
  for (const store of [sessions, tickets])
    for (const [key, s] of store) if (s.expires <= Date.now()) store.delete(key);
}, 60000).unref();

export function draftLink(origin: string, actor: Principal) {
  return new URL('/drafts#' + issue(tickets, actor, 15), origin).href;
}
export function checklistUser(req:express.Request){
  const key=/\btfDraft=([a-f0-9]{64})/.exec(req.headers.cookie||'')?.[1];
  const session=key && sessions.get(key);
  return session && !session.id && !session.linked && session.expires>Date.now() ? session.uid : undefined;
}
export function draftLogin(res: express.Response, uid: string) {
  res.cookie('tfDraft', issue(sessions, { uid }, 480), {
    httpOnly: true,
    sameSite: 'strict',
    path: '/api/draft-editor',
    maxAge: 28800000,
    secure: res.req.secure,
  });
}
export function draftRouter(execute?: (actor: Principal, body: Record<string, unknown>) => Promise<unknown>) {
  const router = express.Router();
  router.post('/api/draft-editor', express.json({ limit: '1mb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!req.is('application/json') || req.get('x-taskflow') !== 'draft' || !req.body) return res.sendStatus(400);
    const cookie = /\btfDraft=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
    const key = req.get('authorization')?.replace(/^Bearer /, '') || cookie || '';
    const { ticket, op } = req.body;
    if (op === 'logout') {
      sessions.delete(key);
      res.clearCookie('tfDraft', { path: '/api/draft-editor' });
      return res.json({ ok: true });
    }
    if (op === 'exchange') {
      const record = tickets.get(ticket);
      tickets.delete(ticket);
      if (!record || record.expires <= Date.now()) return res.sendStatus(401);
      return res.json({ key: issue(sessions, record, 90), id: record.id });
    }
    const session = sessions.get(key);
    if (!session || session.expires <= Date.now()) return res.sendStatus(401);
    if (!execute) return res.status(503).json({ error: 'ยังไม่ได้เชื่อม Google Sheets' });
    try {
      if (session.linked && !(await session.linked())) return res.sendStatus(403);
      const result = await execute(session, req.body);
      return res.json(result);
    } catch (e) {
      if (e instanceof DraftError) return res.status(409).json({ error: e.message });
      return res.status(500).json({ error: 'ตรวจสอบผลไม่สำเร็จ กรุณาเปิดรายการใหม่ก่อนลองอีกครั้ง' });
    }
  });
  return router;
}
export class DraftError extends Error {}
export function webRows(raw: unknown, ids: Set<string>, members: Set<string>): WebRow[] {
  if (!Array.isArray(raw) || raw.length > 500) throw new DraftError('รองรับไม่เกิน 500 งานต่อร่าง');
  const seen = new Set<string>();
  return raw.map((r) => {
    if (
      !r ||
      typeof r !== 'object' ||
      typeof r.id !== 'string' ||
      (!ids.has(r.id) && !/^new-[a-f0-9-]{36}$/.test(r.id)) ||
      seen.has(r.id)
    )
      throw new DraftError('รหัสงานไม่ถูกต้องหรือซ้ำ');
    seen.add(r.id);
    const field = (k: string, n = 120) => {
      const value = r[k] ?? '';
      if (
        typeof value !== 'string' ||
        value.length > n ||
        (/^[=+@-]/.test(value.trim()) && k !== 'note' && k !== 'detail')
      )
        throw new DraftError('ตรวจสอบข้อความหรือความยาวช่อง ' + k);
      return value.trim();
    };
    const date = field('date'),
      start = field('start'),
      due = field('due'),
      owner = field('owner');
    for (const day of [start, date])
      if (
        day &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(day) ||
          !Number.isFinite(Date.parse(day)) ||
          new Date(day).toISOString().slice(0, 10) !== day)
      )
        throw new DraftError('วันที่ไม่ถูกต้อง');
    if (
      due &&
      (!date || due.slice(0, 11) !== date + 'T' || !/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(due))
    )
      throw new DraftError('ตรวจสอบวันและเวลาแจ้งเตือน');
    if (owner && !members.has(owner) && !r.removed) throw new DraftError('ผู้รับงานต้องเชื่อมบัญชีและอยู่ในกลุ่ม');
    if (!['todo', 'in_progress', 'review', 'completed'].includes(r.status)) throw new DraftError('สถานะไม่ถูกต้อง');
    return {
      id: r.id,
      title: field('title'),
      module: field('module'),
      feature: field('feature'),
      owner: owner || undefined,
      date,
      start,
      due,
      status: r.status,
      note: field('note', 1500),
      detail: field('detail', 3000),
      removed: r.removed === true,
    };
  });
}
