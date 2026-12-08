import { setDefaultResultOrder } from 'node:dns';
import { setDefaultAutoSelectFamily } from 'node:net';

/**
 * Connect over IPv4 first and do not race IPv6. Node races the two with a 250 ms switch; from this server the IPv4
 * connection to api.telegram.org takes longer than that and IPv6 is unreachable in Docker, so every new connection
 * timed out (ETIMEDOUT after ~260 ms) and group messages were dropped.
 */
export function preferIpv4() {
  setDefaultAutoSelectFamily(false);
  setDefaultResultOrder('ipv4first');
}
