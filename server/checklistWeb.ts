import express from 'express';
import type { Db } from 'mongodb';
import { randomBytes } from 'node:crypto';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { checklistUser } from './draftWeb';
import type { Checklist, Item } from './checklist';
import { workRows } from './checklistWork';
import type { SheetTaskReader } from './sheetTaskReader';
import type { ApprovalInbox } from './sheetApprovalInbox';

type WebItem = Item & {
  webOrder?: number;
  steps?: { id: string; title: string; done: boolean; occurrence?: string }[];
};

const validTitle = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && value.length <= 160;
const bangkok = (time: number) => new Date(time + 25200000).toISOString().slice(0, 16);

export function checklistRouter(
  db: Db,
  load: () => Promise<Record<string, unknown>>,
  bot: Checklist,
  channel: ApprovalInbox['privateChannel'],
  read?: SheetTaskReader['rows'],
) {
  const router = express.Router();
  const records = db.collection<WebItem>('checklist');
  router.post('/api/draft-editor/checklist', express.json({ limit: '32kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const uid = checklistUser(req);
    if (!uid || req.body?.uid !== uid || req.get('x-taskflow') !== 'checklist') return res.sendStatus(401);
    const state = await load();
    if (!(state[STORAGE_KEYS.users] as { id: string }[]).some((u) => u.id === uid))
      return res.sendStatus(403);
    const { op, id, title, due, repeatDays = 0, stepId, done, ids } = req.body;
    if (op === 'work') {
      const data = await workRows(state, uid, undefined, read);
      if (typeof data === 'string') return res.json({ notice: data, items: [] });
      const alerts = new Map<string, string[]>();
      const pending = await records.find({ owner: uid, done: false, work: { $exists: true } }).toArray();
      for (const item of pending) {
        if (!item.work || !item.due) continue;
        const { project, ref, title, module, feature } = item.work;
        const key = JSON.stringify([project, ref, title, module, feature]);
        alerts.set(key, [...(alerts.get(key) ?? []), item.due]);
      }
      return res.json({
        notice: data.missing ? 'อ่านข้อมูลไม่ครบ ' + data.missing + ' โครงการ' : '',
        items: data.visible.map(
          ({ project, module, feature, title, end, status, row, ref, note, start }) => ({
            reminders: alerts.get(JSON.stringify([project, ref, title, module, feature]))?.sort(),
            id: project + '-' + row,
            ref,
            note,
            start,
            project,
            module,
            feature,
            title,
            due: end || '',
            status,
            done: status === 'completed',
          }),
        ),
      });
    }
    const link = await channel(uid);
    const active = { owner: uid, done: false, work: { $exists: false }, cancelled: { $ne: true } };
    const web = { ...active, fromWeb: true, group: false, sharedId: { $exists: false } };
    if (op === 'add' || op === 'schedule') {
      if (typeof due !== 'string' || ![0, 1, 7].includes(repeatDays) || (!due && repeatDays))
        return res.sendStatus(400);
      const next = Date.parse(due + ':00+07:00');
      if (
        due &&
        (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(due) || !Number.isFinite(next) || bangkok(next) !== due)
      )
        return res.sendStatus(400);
      const route = link ?? { platform: 'line' as const, chat: '' };
      const schedule = {
        ...route,
        scope: link ? link.platform + ':' + link.chat : 'web:' + uid,
        due,
        ...(repeatDays ? { repeatDays } : {}),
        ...(link && due ? { next } : {}),
      };
      if (op === 'add') {
        if (!validTitle(title)) return res.sendStatus(400);
        const createdAt = Date.now();
        await records.insertOne({
          _id: randomBytes(12).toString('hex'),
          ...schedule,
          // A day without a time belongs in today's list but must not trigger a reminder.
          ...(!due ? { plannedDay: bangkok(createdAt).slice(0, 10) } : {}),
          fromWeb: true,
          group: false,
          owner: uid,
          createdAt,
          title: title.trim(),
          done: false,
        });
      } else {
        if (typeof id !== 'string') return res.sendStatus(400);
        const item = await records.findOneAndUpdate(
          { ...web, _id: id },
          {
            $set: { ...schedule, advanceFor: null, remindedAt: 0 },
            $unset: {
              plannedDay: '',
              webOrder: '',
              ...(!repeatDays ? { repeatDays: '' } : {}),
              ...(!link || !due ? { next: '' } : {}),
            },
          },
        );
        if (!item) return res.sendStatus(409);
        bot.invalidate(item.scope);
      }
    } else if (op === 'rename') {
      const { previousTitle } = req.body;
      if (typeof id !== 'string' || !id || typeof previousTitle !== 'string' || !validTitle(title))
        return res.sendStatus(400);
      const item = await records.findOneAndUpdate(
        { _id: id, owner: uid, work: { $exists: false }, cancelled: { $ne: true }, title: previousTitle },
        { $set: { title: title.trim() } },
      );
      if (!item) return res.sendStatus(409);
      bot.invalidate(item.scope);
    } else if (op === 'advance') {
      // Compare the displayed occurrence so a simultaneous bot reminder cannot skip a cycle.
      if (typeof id !== 'string' || typeof due !== 'string' || ![1, 7].includes(repeatDays))
        return res.sendStatus(400);
      const deadline = Date.parse(due + ':00+07:00');
      if (!Number.isFinite(deadline)) return res.sendStatus(400);
      const interval = repeatDays * 86400000;
      const next = deadline + Math.max(1, Math.floor((Date.now() - deadline) / interval) + 1) * interval;
      const item = await records.findOneAndUpdate(
        { ...web, _id: id, repeatDays, due },
        {
          $set: { due: bangkok(next), ...(link ? { next } : {}), advanceFor: null, remindedAt: 0 },
          $unset: { webOrder: '', ...(!link ? { next: '' } : {}) },
        },
      );
      if (!item) return res.sendStatus(409);
      bot.invalidate(item.scope);
    } else if (op === 'stepAdd' && typeof id === 'string') {
      if (!validTitle(title)) return res.sendStatus(400);
      const result = await records.updateOne(
        { ...active, _id: id, 'steps.99': { $exists: false } },
        { $push: { steps: { id: randomBytes(8).toString('hex'), title: title.trim(), done: false } } },
      );
      if (!result.matchedCount) return res.sendStatus(409);
    } else if (
      op === 'stepCheck' &&
      typeof id === 'string' &&
      typeof stepId === 'string' &&
      typeof done === 'boolean'
    ) {
      if (typeof due !== 'string') return res.sendStatus(400);
      const result = await records.updateOne(
        { ...active, _id: id, 'steps.id': stepId },
        { $set: { 'steps.$.done': done, 'steps.$.occurrence': due } },
      );
      if (!result.matchedCount) return res.sendStatus(409);
    } else if (op === 'stepRemove' && typeof id === 'string' && typeof stepId === 'string') {
      const result = await records.updateOne(
        { ...active, _id: id, 'steps.id': stepId },
        { $pull: { steps: { id: stepId } } },
      );
      if (!result.matchedCount) return res.sendStatus(409);
    } else if (op === 'reorder') {
      if (
        !Array.isArray(ids) ||
        !ids.length ||
        ids.length > 1000 ||
        ids.some((v) => typeof v !== 'string') ||
        new Set(ids).size !== ids.length
      )
        return res.sendStatus(400);
      const result = await records.bulkWrite(
        ids.map((_id, webOrder) => ({
          updateOne: { filter: { ...active, _id }, update: { $set: { webOrder } } },
        })),
      );
      if (result.matchedCount !== ids.length) return res.sendStatus(409);
    } else if (op === 'delete') {
      if (
        typeof id !== 'string' || !id || typeof title !== 'string' ||
        typeof due !== 'string' || typeof done !== 'boolean'
      ) return res.sendStatus(400);
      // Match the displayed date, including bot items that only have a planned day.
      const displayedDue = {
        $cond: [{ $ne: [{ $ifNull: ['$due', ''] }, ''] }, '$due', { $ifNull: ['$plannedDay', ''] }],
      };
      // Cancel only this owner's copy, using the same flags as a bot cancellation.
      const item = await records.findOneAndUpdate(
        {
          _id: id,
          owner: uid,
          work: { $exists: false },
          cancelled: { $ne: true },
          title,
          done,
          $expr: { $eq: [displayedDue, { $literal: due }] },
        },
        {
          $set: { done: true, cancelled: true, remindedAt: 0, notifyLead: false },
          $unset: { next: '', advanceFor: '' },
        },
      );
      if (!item) return res.sendStatus(409);
      bot.invalidate(item.scope);
    } else if (op === 'done' && typeof id === 'string') {
      const item = await records.findOneAndUpdate(
        { _id: id, owner: uid, done: false },
        { $set: { done: true, completedAt: Date.now(), remindedAt: 0 } },
      );
      if (!item) return res.sendStatus(409);
      bot.invalidate(item.scope);
    } else if (op !== 'general') return res.sendStatus(400);
    const mine = await records
      .find({ owner: uid, cancelled: { $ne: true } })
      .sort({ createdAt: -1 })
      .toArray();
    res.json({
      channel: link?.platform,
      items: mine
        .filter((i) => !i.work)
        .map((i) => ({
          id: i._id,
          title: i.title,
          due: i.due || i.plannedDay || '',
          done: !!i.done,
          order: i.webOrder,
          repeatDays: i.repeatDays,
          canSchedule: !!i.fromWeb && !i.group && !i.sharedId,
          steps: i.steps?.map(({ title, id, done, occurrence }) => ({
            title,
            id,
            done: done && (!i.repeatDays || occurrence === i.due),
          })),
          source: i.group ? bot.groupName(i.scope) || 'แชตกลุ่ม' : i.fromWeb ? 'TaskFlow' : i.platform,
        })),
    });
  });
  return router;
}
