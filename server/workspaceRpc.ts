import type { LocalStorageRepository } from '../src/services/workspaceRepository';

const SECRETS = ['password', 'passwordHash'] as const;

function stripUser<T>(value: T): T {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const copy = { ...(value as Record<string, unknown>) };
  for (const key of SECRETS) delete copy[key];
  return copy as T;
}

/** Strips password material from a User, a `.user` field and a `.users` array of any RPC result. */
export function sanitizeRpcResult<T>(result: T): T {
  if (!result || typeof result !== 'object' || Array.isArray(result)) return result;
  const r = result as Record<string, unknown>;
  const out: Record<string, unknown> = { ...r };
  if ('password' in r || 'passwordHash' in r) for (const key of SECRETS) delete out[key];
  if (r.user && typeof r.user === 'object') out.user = stripUser(r.user);
  if (Array.isArray(r.users)) out.users = r.users.map(stripUser);
  return out as T;
}

/** Runs one public workspace RPC method and returns its browser-safe result. */
export function runWorkspaceMethod(
  run: <T>(work: (repo: LocalStorageRepository) => Promise<T>) => Promise<T>,
  method: string,
  args: unknown[],
): Promise<unknown> {
  return run(async (repository) => {
    if (method === 'createUser' && args[0] && typeof args[0] === 'object') {
      // Browser must not choose the id or plant a hash; server-side registration calls the repository directly.
      const { id: _id, passwordHash: _hash, ...safe } = args[0] as Record<string, unknown>;
      args = [safe, ...args.slice(1)];
    }
    const operation = (repository as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>)[method];
    return sanitizeRpcResult(await operation.apply(repository, args));
  });
}
