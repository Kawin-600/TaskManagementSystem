import { describe, expect, it } from 'vitest';
import type { IncomingMessage } from 'node:http';
import { isLocalRequest } from '../localRequest';

const req = (remoteAddress: string, headers: Record<string, string> = {}) =>
  ({ socket: { remoteAddress }, headers: { host: 'localhost:3000', ...headers } }) as unknown as IncomingMessage;

describe('isLocalRequest', () => {
  it('accepts loopback same-origin', () => {
    expect(isLocalRequest(req('127.0.0.1'), {})).toBe(true);
  });
  it('rejects a public address', () => {
    expect(isLocalRequest(req('8.8.8.8'), {})).toBe(false);
  });
  it('rejects cross-site unless allowed', () => {
    const r = req('127.0.0.1', { 'sec-fetch-site': 'cross-site' });
    expect(isLocalRequest(r, {})).toBe(false);
    expect(isLocalRequest(r, {}, { allowCrossSite: true })).toBe(true);
  });
  it('accepts docker bridge only with TASKFLOW_DOCKER_LOCAL', () => {
    expect(isLocalRequest(req('172.18.0.1'), {})).toBe(false);
    expect(isLocalRequest(req('172.18.0.1'), { TASKFLOW_DOCKER_LOCAL: '1' })).toBe(true);
  });
});
