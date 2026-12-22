import { describe, expect, it } from 'vitest';
import { createWorkspaceQueue } from '../workspaceQueue';
import { runWorkspaceMethod } from '../workspaceRpc';
import { hashPassword } from '../passwords';
import { createSeedData } from '../../src/services/seedData';

async function setup() {
  const seed = createSeedData() as unknown as { users: Array<Record<string, unknown>> } & Record<string, unknown>;
  seed.users = seed.users.map((u) => ({ ...u, password: 'plain' }));
  const state: Record<string, unknown> = JSON.parse(JSON.stringify(seed));
  const run = createWorkspaceQueue({ load: async () => JSON.parse(JSON.stringify(state)), save: async (v) => { Object.assign(state, v); } });
  return { run, users: seed.users as Array<{ id: string; role: string }> };
}
const leaks = (v: unknown) => /"password(Hash)?"/.test(JSON.stringify(v));

it('creates an empty project and ignores copy and archive options introduced during the UI redesign', async () => {
  const { run } = await setup();
  const before = await run((repo) => repo.loadAll());
  const source = before.projects.find((p) => before.tasks.some((t) => t.projectId === p.id))!;
  const { description, color, supervisorId, memberIds } = source;
  const input = { name: 'New project', description, color, supervisorId, memberIds };
  const created = await runWorkspaceMethod(run, 'createProject', [{ ...input, copyFrom: source.id }]) as { id: string };
  expect(created).toEqual({ ...input, id: expect.any(String) });
  expect(created.id).not.toBe(source.id);
  const updated = await runWorkspaceMethod(run, 'updateProject', [created.id, { name: 'Updated', archived: true }]);
  expect(updated).toEqual({ ...created, name: 'Updated' });
  const after = await run((repo) => repo.loadAll());
  expect(after.projects.find((p) => p.id === created.id)).toEqual(updated);
  expect(after.tasks).toEqual(before.tasks);
  expect(after.milestones).toEqual(before.milestones);
});

describe('workspace RPC strips secrets', () => {
  it('loadAll', async () => {
    const { run } = await setup();
    expect(leaks(await runWorkspaceMethod(run, 'loadAll', []))).toBe(false);
  });
  it('createUser (plain and hashed)', async () => {
    const { run } = await setup();
    const a = await runWorkspaceMethod(run, 'createUser', [{ name: 'N', email: 'n@x.com', role: 'staff', password: 'pw' }]);
    expect(leaks(a)).toBe(false);
    expect(a).toMatchObject({ email: 'n@x.com' });
    const b = await runWorkspaceMethod(run, 'createUser', [{ name: 'M', email: 'm@x.com', role: 'staff', passwordHash: await hashPassword('x') }]);
    expect(leaks(b)).toBe(false);
  });
  it('createUser over RPC ignores a browser-supplied id and passwordHash', async () => {
    const { run } = await setup();
    const created = (await runWorkspaceMethod(run, 'createUser', [
      { id: 'u1', passwordHash: 'planted', name: 'Evil', email: 'evil@x.com', role: 'staff', password: 'pw12345678' },
    ])) as { id: string };
    expect(created.id).not.toBe('u1');
    const stored = await run(async (repo) => (await repo.loadAll()).users.find((u) => u.email === 'evil@x.com'));
    expect(stored).toBeTruthy();
    expect(JSON.stringify(stored)).not.toContain('planted');
  });
  it('updateUserRole', async () => {
    const { run, users } = await setup();
    const admin = users.find((u) => u.role === 'admin') ?? users[0];
    const target = users.find((u) => u.id !== admin.id)!;
    const r = await runWorkspaceMethod(run, 'updateUserRole', [target.id, 'supervisor', admin.id]);
    expect(r).toHaveProperty('user');
    expect(leaks(r)).toBe(false);
  });
});
