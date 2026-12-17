// @vitest-environment node
import { it, expect, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';
import { draftLink, draftRouter } from '../draftWeb';

it('limits a ticket to one exchange in 15 minutes, checks the link and expires the session after 90 minutes', async () => {
  let linked = true;
  const now = Date.now();
  const clock = vi.spyOn(Date, 'now').mockReturnValue(now);
  const app = express();
  app.use(draftRouter(async (p) => ({ uid: p.uid, id: p.id })));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw Error('port');
    const endpoint = 'http://127.0.0.1:' + address.port + '/api/draft-editor';
    const post = (body: object, key = '') =>
      fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-taskflow': 'draft', authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
      });
    const make = () =>
      new URL(
        draftLink('https://test.invalid', { uid: 'lead', id: 'draft1', linked: async () => linked }),
      ).hash.slice(1);
    const exchange = { op: 'exchange', ticket: make() };
    const unused = make();
    expect((await post({ op: 'list', uid: 'lead' })).status).toBe(401);
    const { key } = await (await post(exchange)).json();
    expect((await post(exchange)).status).toBe(401);
    clock.mockReturnValue(now + 16 * 60000);
    expect((await post({ op: 'exchange', ticket: unused })).status).toBe(401);
    expect(await (await post({ op: 'load' }, key)).json()).toEqual({ uid: 'lead', id: 'draft1' });
    linked = false;
    expect((await post({ op: 'load' }, key)).status).toBe(403);
    linked = true;
    clock.mockReturnValue(now + 91 * 60000);
    expect((await post({ op: 'load' }, key)).status).toBe(401);
  } finally {
    clock.mockRestore();
    server.close();
  }
});
