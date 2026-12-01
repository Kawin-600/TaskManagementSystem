import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LocalStorageRepository } from '../../services/workspaceRepository';
import { LocalAuthService } from '../../services/authService';
import { ToastProvider } from '../../state/ToastContext';
import { AuthProvider } from '../../state/AuthContext';
import { WorkspaceProvider } from '../../state/WorkspaceContext';
import { AdminTelegramPage } from '../AdminTelegramPage';
import { TelegramSettingsPage } from '../TelegramSettingsPage';

async function mountWithUser(userId: string, ui: JSX.Element) {
  localStorage.clear();
  const repo = new LocalStorageRepository(() => '2026-12-01');
  const auth = new LocalAuthService(repo);
  await auth.loginAsDemoUser(userId);
  return render(
    <MemoryRouter>
      <ToastProvider>
        <AuthProvider authService={auth}>
          <WorkspaceProvider repository={repo}>{ui}</WorkspaceProvider>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const groupStatus = {
  count: 1,
  groups: [{
    id: '-1', name: 'ทีม', managedByEnv: false, projectIds: ['p1'], memberCount: 5,
    members: [{ id: 11, name: 'Alice', username: 'alice', status: 'admin', taskflowName: 'นพดล ใจดี' }, { id: 22, name: 'Bob', status: 'member', taskflowName: null }],
  }],
  projects: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }],
  botConfigured: true, aiConfigured: true, groupReady: true,
};

const lineEmpty = { count: 0, groups: [], projects: [], botConfigured: true, aiConfigured: true };

let requests: any[] = [];
beforeEach(() => {
  requests = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (String(url).includes('/api/line/groups')) return { ok: true, status: 200, json: async () => lineEmpty };
    const body = JSON.parse(String(init.body ?? '{}'));
    requests.push(body);
    const json = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
    if (body.action === 'group-status') return json(groupStatus);
    if (body.action === 'group-projects') return json({ projectIds: body.projectIds });
    return json({ configured: false, botConfigured: true });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('AdminTelegramPage', () => {
  it('shows groups, linked projects and member chat ids', async () => {
    await mountWithUser('u1', <AdminTelegramPage />);
    expect(await screen.findByText('ทีม')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'One' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Two' })).not.toBeChecked();
    expect(screen.getByText('11')).toBeInTheDocument();
    expect(screen.getByText('22')).toBeInTheDocument();
    expect(screen.getByText(/จาก 5/)).toBeInTheDocument();
    expect(screen.getByText(/Privacy Mode/)).toBeInTheDocument();
  });

  it('saves project links on change', async () => {
    const user = userEvent.setup();
    await mountWithUser('u1', <AdminTelegramPage />);
    await user.click(await screen.findByRole('checkbox', { name: 'Two' }));
    await waitFor(() => expect(requests).toContainEqual(expect.objectContaining({ action: 'group-projects', groupId: '-1', projectIds: ['p1', 'p2'] })));
    expect(await screen.findByText('บันทึกโครงการที่เชื่อมกับกลุ่มแล้ว')).toBeInTheDocument();
  });
});

it('shows the LINE section', async () => {
  await mountWithUser('u1', <AdminTelegramPage />);
  expect(await screen.findByRole('heading', { name: 'กลุ่ม LINE' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'สร้างคำสั่งเชื่อมกลุ่ม LINE' })).toBeInTheDocument();
});

it('personal Telegram page no longer shows group settings', async () => {
  await mountWithUser('u1', <TelegramSettingsPage />);
  expect(await screen.findByText('ตั้งค่าบัญชีและการแจ้งเตือน')).toBeInTheDocument();
  expect(screen.queryByText('ถาม AI ในกลุ่ม Telegram')).not.toBeInTheDocument();
  expect(requests.some((body) => body.action === 'group-status')).toBe(false);
});

it('locks project checkboxes while saving and ignores a stale status poll', async () => {
  let releaseSave!: () => void;
  const saveDone = new Promise<void>((resolve) => { releaseSave = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (String(url).includes('/api/line/groups')) return { ok: true, status: 200, json: async () => lineEmpty };
    const body = JSON.parse(String(init.body ?? '{}'));
    requests.push(body);
    const json = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
    if (body.action === 'group-status') return json(groupStatus);
    if (body.action === 'group-projects') { await saveDone; return json({ projectIds: body.projectIds }); }
    return json({});
  }));
  const user = userEvent.setup();
  await mountWithUser('u1', <AdminTelegramPage pollIntervalMs={300} />);
  await user.click(await screen.findByRole('checkbox', { name: 'Two' }));
  expect(screen.getByRole('checkbox', { name: 'One' })).toBeDisabled();
  expect(screen.getByRole('checkbox', { name: 'Two' })).toBeChecked();
  const polls = requests.filter((body) => body.action === 'group-status').length;
  await waitFor(() => expect(requests.filter((body) => body.action === 'group-status').length).toBeGreaterThan(polls), { timeout: 5000 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.getByRole('checkbox', { name: 'Two' })).toBeChecked();
  releaseSave();
  await waitFor(() => expect(screen.getByRole('checkbox', { name: 'One' })).not.toBeDisabled());
  expect(screen.getByRole('checkbox', { name: 'Two' })).toBeChecked();
}, 10000);

it('shows which TaskFlow user each member is linked to', async () => {
  await mountWithUser('u1', <AdminTelegramPage />);
  expect(await screen.findByText('TaskFlow: นพดล ใจดี')).toBeInTheDocument();
  expect(screen.getByText('ยังไม่เชื่อม TaskFlow')).toBeInTheDocument();
});

it('polls every 15 s, and every 3 s while a connect command is waiting to be used', async () => {
  const spy = vi.spyOn(window, 'setInterval');
  const user = userEvent.setup();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (String(url).includes('/api/line/groups')) return { ok: true, status: 200, json: async () => lineEmpty };
    const body = JSON.parse(String(init.body ?? '{}'));
    const json = (data: unknown) => ({ ok: true, status: 200, json: async () => data });
    if (body.action === 'group-connect') return json({ command: '/connectgroup@taskbot abc' });
    return json(groupStatus);
  }));
  await mountWithUser('u1', <AdminTelegramPage />);
  await screen.findByText('ทีม');
  expect(spy.mock.calls.map((call) => call[1])).toContain(15000);
  expect(spy.mock.calls.map((call) => call[1])).not.toContain(3000);
  await user.click(screen.getByRole('button', { name: 'สร้างคำสั่งเชื่อมกลุ่ม' }));
  await screen.findByText('/connectgroup@taskbot abc');
  await waitFor(() => expect(spy.mock.calls.map((call) => call[1])).toContain(3000));
  spy.mockRestore();
});

it('asks before removing a group and shows why removal failed', async () => {
  const user = userEvent.setup();
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (String(url).includes('/api/line/groups')) return { ok: true, status: 200, json: async () => lineEmpty };
    const body = JSON.parse(String(init.body ?? '{}'));
    requests.push(body);
    if (body.action === 'group-remove') return { ok: false, status: 403, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => groupStatus };
  }));
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  await mountWithUser('u1', <AdminTelegramPage />);
  await user.click(await screen.findByRole('button', { name: 'ยกเลิกการเชื่อมต่อกลุ่ม' }));
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(requests.some((body) => body.action === 'group-remove')).toBe(false);
  await user.click(screen.getByRole('button', { name: 'ยกเลิกการเชื่อมต่อกลุ่ม' }));
  expect(await screen.findByText('เฉพาะผู้ดูแลระบบเท่านั้น')).toBeInTheDocument();
  confirm.mockRestore();
});
