import { describe, it, expect, beforeEach, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { LocalStorageRepository } from '../../services/workspaceRepository';
import { LocalAuthService } from '../../services/authService';
import { STORAGE_KEYS } from '../../config/appConfig';
import { ToastProvider } from '../ToastContext';
import { AuthProvider, useAuth } from '../AuthContext';
import { WorkspaceProvider, useWorkspace } from '../WorkspaceContext';

function Harness() {
  const { tasks, isLoading, moveTaskStatus } = useWorkspace();
  const { loginAsDemoUser } = useAuth();
  const [dialog, setDialog] = useState(false);
  return (
    <div>
      <div data-testid="loading">{String(isLoading)}</div>
      <div data-testid="t101">{tasks.find((t) => t.id === 't101')?.title ?? ''}</div>
      <button type="button" onClick={() => setDialog((d) => !d)}>toggle-dialog</button>
      {dialog && <div role="dialog">open</div>}
      <input aria-label="field" />
      <button type="button" onClick={() => loginAsDemoUser('u1')}>login-admin</button>
      <button type="button" onClick={() => void moveTaskStatus('t101', 'in_progress')}>act</button>
    </div>
  );
}

/** Renames t101 in the stored data, the way a change saved by someone else would. */
function renameStored(title: string) {
  const tasks = JSON.parse(localStorage.getItem(STORAGE_KEYS.tasks)!) as { id: string; title: string }[];
  localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(tasks.map((t) => (t.id === 't101' ? { ...t, title } : t))));
}

const focus = () => act(async () => { window.dispatchEvent(new Event('focus')); });

describe('WorkspaceProvider follows the server data version', () => {
  let version: string | null | undefined;
  let fetchVersion: ReturnType<typeof vi.fn>;
  let repo: LocalStorageRepository;

  beforeEach(() => {
    localStorage.clear();
    version = 'v1';
    fetchVersion = vi.fn(async () => version);
    repo = new LocalStorageRepository(() => '2026-11-20');
  });

  async function mount() {
    const auth = new LocalAuthService(repo);
    render(
      <ToastProvider>
        <AuthProvider authService={auth}>
          <WorkspaceProvider repository={repo} fetchVersion={fetchVersion}>
            <Harness />
          </WorkspaceProvider>
        </AuthProvider>
      </ToastProvider>,
    );
    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    await act(async () => { screen.getByText('login-admin').click(); }); // tasks are shown to a signed-in user
    await waitFor(() => expect(screen.getByTestId('t101').textContent).not.toBe(''));
    return screen.getByTestId('t101').textContent!;
  }

  it('reloads when the version changes', async () => {
    const before = await mount();
    renameStored('Changed by the bot');
    version = 'v2';
    await focus();
    await waitFor(() => expect(screen.getByTestId('t101')).toHaveTextContent('Changed by the bot'));
    expect(before).not.toBe('Changed by the bot');
  });

  it('does not reload when the version is the same', async () => {
    await mount();
    const loadAll = vi.spyOn(repo, 'loadAll');
    await focus();
    await focus();
    expect(fetchVersion).toHaveBeenCalledTimes(3);
    expect(loadAll).not.toHaveBeenCalled();
  });

  it('waits while a dialog is open', async () => {
    const before = await mount();
    act(() => screen.getByText('toggle-dialog').click());
    renameStored('Later');
    version = 'v2';
    await focus();
    expect(screen.getByTestId('t101')).toHaveTextContent(before);
    act(() => screen.getByText('toggle-dialog').click());
    await focus();
    await waitFor(() => expect(screen.getByTestId('t101')).toHaveTextContent('Later'));
  });

  it('waits while a field is focused', async () => {
    const before = await mount();
    const field = screen.getByLabelText('field');
    act(() => field.focus());
    renameStored('Later');
    version = 'v2';
    await focus();
    expect(screen.getByTestId('t101')).toHaveTextContent(before);
    act(() => field.blur());
    await focus();
    await waitFor(() => expect(screen.getByTestId('t101')).toHaveTextContent('Later'));
  });

  it("takes the new version on the user's own reload, so the next check does not reload again", async () => {
    await mount();
    const loadAll = vi.spyOn(repo, 'loadAll');
    version = 'v3';
    await act(async () => { screen.getByText('act').click(); });
    await waitFor(() => expect(loadAll).toHaveBeenCalledTimes(1));
    await focus();
    expect(loadAll).toHaveBeenCalledTimes(1);
  });

  it('a failed load does not record the version, so the next check loads again', async () => {
    const before = await mount();
    renameStored('Saved meanwhile');
    version = 'v2';
    const loadAll = vi.spyOn(repo, 'loadAll').mockRejectedValueOnce(new Error('network'));
    await act(async () => { screen.getByText('act').click(); }); // own action: version read ok, then loadAll fails
    await waitFor(() => expect(loadAll).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('t101')).toHaveTextContent(before);
    await focus(); // same version v2, but the screen never showed it
    await waitFor(() => expect(screen.getByTestId('t101')).toHaveTextContent('Saved meanwhile'));
  });

  it('a failed first version read does not turn polling off', async () => {
    fetchVersion.mockRejectedValueOnce(new Error('500'));
    await mount();
    renameStored('Changed by the bot');
    version = 'v2';
    await focus();
    await waitFor(() => expect(screen.getByTestId('t101')).toHaveTextContent('Changed by the bot'));
  });

  it('stops polling when the endpoint is missing', async () => {
    version = undefined;
    await mount();
    await focus();
    await focus();
    expect(fetchVersion).toHaveBeenCalledTimes(1); // only the first load: no checks once the endpoint is known missing
  });
});
