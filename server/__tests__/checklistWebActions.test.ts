// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { once } from 'node:events';
import express from 'express';
import { checklistRouter } from '../checklistWeb';
import { draftLogin } from '../draftWeb';
import { STORAGE_KEYS } from '../../src/config/appConfig';

it('persists private schedules, advances only the displayed occurrence and scopes changes to active personal records', async () => {
  const row = {
    _id: 'a',
    owner: 'u',
    scope: 'telegram:123',
    chat: '123',
    fromWeb: true,
    group: false,
    done: false,
    title: 'Report',
    due: '2099-02-04T08:00',
    repeatDays: 7,
    steps: [{ id: 'b', title: 'Proofread', done: true, occurrence: '2099-01-28T08:00' }],
  };
  const records = {
    insertOne: vi.fn(),
    findOneAndUpdate: vi.fn().mockResolvedValue(row),
    updateOne: vi.fn().mockResolvedValue({ matchedCount: 1 }),
    bulkWrite: vi.fn().mockResolvedValue({ matchedCount: 2 }),
    find: () => ({ sort: () => ({ toArray: async () => [row] }) }),
  };
  const channel = vi.fn().mockResolvedValue({ platform: 'telegram', chat: '123' });
  const bot = { invalidate: vi.fn() };
  const app = express();
  app.get('/login', (_, res) => {
    draftLogin(res, 'u');
    res.end();
  });
  app.use(
    checklistRouter(
      { collection: () => records } as never,
      async () => ({ [STORAGE_KEYS.users]: [{ id: 'u' }] }),
      bot as never,
      channel,
    ),
  );
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw Error();
    const base = 'http://127.0.0.1:' + addr.port;
    const cookie = (await fetch(base + '/login')).headers.get('set-cookie')!.split(';')[0];
    const post = (op: string, fields: object = {}) =>
      fetch(base + '/api/draft-editor/checklist', {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json', 'x-taskflow': 'checklist' },
        body: JSON.stringify({ uid: 'u', id: 'a', op, ...fields }),
      });
    const active = { owner: 'u', done: false, work: { $exists: false }, cancelled: { $ne: true } };
    const due = '2099-01-28T08:00';
    expect((await post('add', { title: 'Report', due, repeatDays: 3 })).status).toBe(400);
    expect((await post('add', { title: 'Report', due: '', repeatDays: 1 })).status).toBe(400);
    expect((await post('schedule', { due: '2099-02-29T08:00' })).status).toBe(400);
    expect((await post('add', { title: 'Report', due, repeatDays: 1, chat: '456' })).ok).toBe(true);
    expect(records.insertOne).toHaveBeenCalledWith(
      expect.objectContaining({
        owner: 'u',
        group: false,
        chat: '123',
        repeatDays: 1,
        next: Date.parse('2099-01-28T01:00Z'),
      }),
    );
    const result = await (await post('advance', { due, repeatDays: 7 })).json();
    expect(result.items[0]).toMatchObject({ steps: [{ id: 'b', title: 'Proofread', done: false }] });
    expect(result.items[0]).not.toHaveProperty('chat');
    expect(records.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        ...active,
        _id: 'a',
        due,
        repeatDays: 7,
        fromWeb: true,
        group: false,
        sharedId: { $exists: false },
      }),
      expect.objectContaining({
        $set: expect.objectContaining({ due: row.due, next: Date.parse('2099-02-04T01:00Z') }),
      }),
    );
    expect(bot.invalidate).toHaveBeenCalledWith('telegram:123');

    expect((await post('stepAdd', { title: ' Proofread ' })).ok).toBe(true);
    expect(records.updateOne).toHaveBeenCalledWith(expect.objectContaining({ ...active, _id: 'a' }), {
      $push: { steps: expect.objectContaining({ title: 'Proofread', done: false }) },
    });
    expect((await post('stepCheck', { stepId: 'b', done: true, due })).ok).toBe(true);
    expect(records.updateOne).toHaveBeenCalledWith(
      { ...active, _id: 'a', 'steps.id': 'b' },
      { $set: { 'steps.$.done': true, 'steps.$.occurrence': due } },
    );
    expect((await post('reorder', { ids: ['a', 'a'] })).status).toBe(400);
    expect((await post('reorder', { ids: ['a', 'c'] })).ok).toBe(true);
    expect(records.bulkWrite).toHaveBeenCalledWith(
      ['a', 'c'].map((_id, webOrder) => ({
        updateOne: { filter: { ...active, _id }, update: { $set: { webOrder } } },
      })),
    );

    channel.mockResolvedValue(undefined);
    expect((await post('schedule', { due })).ok).toBe(true);
    expect(records.findOneAndUpdate).toHaveBeenLastCalledWith(
      expect.objectContaining({ ...active, fromWeb: true, group: false }),
      {
        $set: expect.objectContaining({ due, chat: '', scope: 'web:u' }),
        $unset: expect.objectContaining({ next: '', repeatDays: '' }),
      },
    );

    const removal = { title: row.title, due: row.due, done: false };
    expect((await post('delete', { ...removal, uid: 'v' })).status).toBe(401);
    expect((await post('delete', { ...removal, id: '' })).status).toBe(400);
    records.findOneAndUpdate.mockResolvedValueOnce(null);
    expect((await post('delete', removal)).status).toBe(409);
    for (const done of [false, true]) {
      expect((await post('delete', { ...removal, done })).ok).toBe(true);
      expect(records.findOneAndUpdate).toHaveBeenLastCalledWith(
        expect.objectContaining({ ...active, done, _id: row._id, title: row.title }),
        {
          $set: { done: true, cancelled: true, remindedAt: 0, notifyLead: false },
          $unset: { next: '', advanceFor: '' },
        },
      );
    }
    expect(bot.invalidate).toHaveBeenLastCalledWith(row.scope);
  } finally {
    server.close();
  }
});
