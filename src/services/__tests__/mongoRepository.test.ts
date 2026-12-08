import { afterEach, describe, expect, it, vi } from 'vitest';
import { mongoRepository } from '../mongoRepository';

describe('Mongo workspace API', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('explains how to start the server when an empty response is returned', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 404 })));
    await expect(mongoRepository.loadAll()).rejects.toThrow('npm run dev');
  });

  it('returns a workspace from a JSON response', async () => {
    const workspace = { users: [], projects: [], tasks: [], milestones: [] };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ result: workspace }))));
    await expect(mongoRepository.loadAll()).resolves.toEqual(workspace);
  });
});
