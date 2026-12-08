import type { IncomingMessage } from 'node:http';

/**
 * Local-only guard for admin endpoints: loopback (or Docker-forwarded) peer,
 * a local Host header, and, unless `allowCrossSite`, same-origin requests.
 */
export function isLocalRequest(
  req: IncomingMessage,
  env: Record<string, string | undefined>,
  options: { allowCrossSite?: boolean } = {},
): boolean {
  const remote = req.socket.remoteAddress ?? '';
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote);
  const sameOrigin = !req.headers.origin || req.headers.origin === `http://${req.headers.host}`;
  const localHost = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(req.headers.host ?? '');
  // Docker's published localhost port forwards traffic from its bridge, not
  // from a loopback address. Only enable this for the loopback-bound Compose service.
  const dockerForwarded = env.TASKFLOW_DOCKER_LOCAL === '1' &&
    /^(?:::ffff:)?(?:172\.(?:1[6-9]|2\d|3[01])|192\.168|10)\./.test(remote);
  if (!loopback && !dockerForwarded) return false;
  if (!localHost) return false;
  if (options.allowCrossSite) return true;
  return sameOrigin && req.headers['sec-fetch-site'] !== 'cross-site';
}
