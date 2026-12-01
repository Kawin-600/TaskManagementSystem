import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLineApi } from '../lineApi';

const stub = (status: number, body: unknown = {}) => {
  const fn = vi.fn(async () => new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
};
afterEach(() => vi.unstubAllGlobals());

describe('createLineApi', () => {
  it('leaveGroup maps 404 to not_found and throws on 500', async () => {
    stub(404);
    expect(await createLineApi('t').leaveGroup('C1')).toBe('not_found');
    stub(500);
    await expect(createLineApi('t').leaveGroup('C1')).rejects.toThrow();
  });
  it('reply returns sent ids and sends the bearer token', async () => {
    const fn = stub(200, { sentMessages: [{ id: 'm1' }] });
    expect(await createLineApi('t').reply('rt', [{ type: 'text', text: 'hi' }])).toEqual(['m1']);
    const [url, init] = fn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.line.me/v2/bot/message/reply');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer t');
  });
  it('reads member count and throws on other errors', async () => {
    stub(200, { count: 7 });
    expect(await createLineApi('t').memberCount('C1')).toBe(7);
    stub(403);
    await expect(createLineApi('t').botInfo()).rejects.toThrow();
  });
});
