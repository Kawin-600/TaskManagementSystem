// @vitest-environment node
import { getDefaultAutoSelectFamily, setDefaultAutoSelectFamily } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { preferIpv4 } from '../network';

afterEach(() => { setDefaultAutoSelectFamily(true); });

it('turns off IPv4/IPv6 racing, whose 250 ms switch made every new Telegram connection time out', () => {
  setDefaultAutoSelectFamily(true);
  preferIpv4();
  expect(getDefaultAutoSelectFamily()).toBe(false);
});
