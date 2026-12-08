// @vitest-environment node
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { oneDriveImport } from '../oneDriveImport';

async function request(address: string, headers: Record<string, string> = {}) {
  let handler: any;
  (oneDriveImport().configureServer as (server: unknown) => void)({ middlewares: { use: (value: unknown) => { handler = value; } } });
  const req = Object.assign(Readable.from([Buffer.from('{}')]), {
    url: '/api/onedrive-import', method: 'POST',
    headers: { host: 'localhost:3000', origin: 'http://localhost:3000', ...headers },
    socket: { remoteAddress: address },
  });
  let status = 0;
  await handler(req, { writeHead: (value: number) => { status = value; }, end: () => {} }, vi.fn());
  return status;
}

describe('spreadsheet import access', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('accepts local and explicitly enabled Docker bridge requests', async () => {
    expect(await request('127.0.0.1')).toBe(400); // Reached URL validation.
    expect(await request('172.18.0.1')).toBe(403);
    vi.stubEnv('TASKFLOW_DOCKER_LOCAL', '1');
    expect(await request('172.18.0.1')).toBe(400);
  });

  it('rejects remote, cross-site and non-local host requests', async () => {
    vi.stubEnv('TASKFLOW_DOCKER_LOCAL', '1');
    expect(await request('203.0.113.1')).toBe(403);
    expect(await request('172.18.0.1', { origin: 'https://example.com' })).toBe(403);
    expect(await request('172.18.0.1', { 'sec-fetch-site': 'cross-site' })).toBe(403);
    expect(await request('172.18.0.1', { host: 'example.com', origin: 'http://example.com' })).toBe(403);
  });
});
