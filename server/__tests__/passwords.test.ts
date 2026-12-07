// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword } from '../passwords';

describe('passwords', () => {
  it('hash round-trips and rejects wrong password', async () => {
    const stored = await hashPassword('secret-pass');
    expect(stored).toMatch(/^scrypt\$[0-9a-f]+\$[0-9a-f]+$/);
    expect(await verifyPassword('secret-pass', stored)).toBe(true);
    expect(await verifyPassword('wrong-pass', stored)).toBe(false);
    expect(await verifyPassword('x', 'garbage')).toBe(false);
  });
});
