// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createUserIdCounter, formatUserId } from '../userIdCounter';

describe('formatUserId', () => {
  it('pads to four digits', () => {
    expect(formatUserId(1)).toBe('USR-0001');
  });
  it('grows beyond four digits', () => {
    expect(formatUserId(10000)).toBe('USR-10000');
  });
});

describe('createUserIdCounter', () => {
  it('concurrent calls give distinct ids', async () => {
    let seq = 0;
    const db = {
      collection: () => ({
        findOneAndUpdate: async () => { seq += 1; return { seq }; },
      }),
    } as any;
    const next = createUserIdCounter(db);
    const ids = await Promise.all([next(), next(), next(), next(), next()]);
    expect(new Set(ids).size).toBe(5);
    expect(ids).toEqual(['USR-0001', 'USR-0002', 'USR-0003', 'USR-0004', 'USR-0005']);
  });
});
