import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { STORAGE_KEYS } from '../../config/appConfig';
import { LocalStorageRepository } from '../workspaceRepository';
import { LocalAuthService } from '../authService';

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('LocalAuthService', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  let repo: LocalStorageRepository;
  let auth: LocalAuthService;

  beforeEach(() => {
    localStorage.clear();
    repo = new LocalStorageRepository();
    auth = new LocalAuthService(repo);
  });

  it('login posts to /api/auth/login and stores session', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { userId: 'u1' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = await auth.login('  ADMIN@taskflow.local ', '1234');
    expect(user.id).toBe('u1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ email: 'admin@taskflow.local', password: '1234' });
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.session)!)).toEqual({ userId: 'u1' });
    expect((await auth.getSession())?.id).toBe('u1');
  });

  it('login surfaces server error message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(401, { error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' })));
    await expect(auth.login('admin@taskflow.local', 'wrong')).rejects.toThrow('อีเมลหรือรหัสผ่านไม่ถูกต้อง');
    expect(localStorage.getItem(STORAGE_KEYS.session)).toBeNull();
  });

  it('register posts lowercased email and stores session', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { userId: 'u3' }));
    vi.stubGlobal('fetch', fetchMock);
    const user = await auth.register({ email: ' X@Y.co ', name: 'A', password: 'pw123456' });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/register');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ email: 'x@y.co', name: 'A', password: 'pw123456' });
    expect(user.id).toBe('u3');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.session)!)).toEqual({ userId: 'u3' });
  });

  it('register surfaces server error and stores no session', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(409, { error: 'อีเมลนี้มีอยู่ในระบบแล้ว' })));
    await expect(auth.register({ email: 'a@b.co', name: 'A', password: 'pw123456' })).rejects.toThrow('อีเมลนี้มีอยู่ในระบบแล้ว');
    expect(localStorage.getItem(STORAGE_KEYS.session)).toBeNull();
  });

  it('supports demo quick-login and clears session on logout()', async () => {
    const staff = await auth.loginAsDemoUser('u3');
    expect(staff.id).toBe('u3');
    expect((await auth.getSession())?.id).toBe('u3');

    await auth.logout();
    expect(await auth.getSession()).toBeNull();
  });

  it('returns null without throwing when session JSON in localStorage is corrupted (Review Focus #1)', async () => {
    localStorage.setItem(STORAGE_KEYS.session, '{not-valid-json');
    expect(await auth.getSession()).toBeNull();
  });
});
