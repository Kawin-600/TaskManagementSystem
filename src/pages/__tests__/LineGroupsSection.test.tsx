import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LocalStorageRepository } from '../../services/workspaceRepository';
import { LocalAuthService } from '../../services/authService';
import { ToastProvider } from '../../state/ToastContext';
import { AuthProvider } from '../../state/AuthContext';
import { WorkspaceProvider } from '../../state/WorkspaceContext';
import { LineGroupsSection } from '../admin/LineGroupsSection';

async function mountWithUser(userId: string) {
  localStorage.clear();
  const repo = new LocalStorageRepository(() => '2026-12-01');
  const auth = new LocalAuthService(repo);
  await auth.loginAsDemoUser(userId);
  return render(
    <MemoryRouter>
      <ToastProvider>
        <AuthProvider authService={auth}>
          <WorkspaceProvider repository={repo}><LineGroupsSection /></WorkspaceProvider>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

const lineUser = (n: number) => `U${String(n).repeat(32)}`;
const groupStatus = {
  count: 1,
  groups: [{
    id: `C${'a'.repeat(32)}`, name: 'ทีมไลน์', projectIds: ['p1'], memberCount: 3,
    members: [{ id: lineUser(1), name: 'Alice', status: 'member', taskflowName: 'นพดล ใจดี' }, { id: lineUser(2), name: 'Bob', status: 'member', taskflowName: null }],
  }],
  projects: [{ id: 'p1', name: 'One' }, { id: 'p2', name: 'Two' }],
  botConfigured: true, aiConfigured: true,
};

let requests: any[] = [];
const respond = (status: number, data: unknown) => ({ ok: status < 400, status, json: async () => data });
function stubFetch(handler: (body: any) => ReturnType<typeof respond> | undefined = () => undefined) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    requests.push({ url, ...body });
    return handler(body) ?? respond(200, groupStatus);
  }));
}
beforeEach(() => { requests = []; });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('LineGroupsSection', () => {
  it('lists a LINE group with members, LINE ids and project checkboxes', async () => {
    stubFetch();
    await mountWithUser('u1');
    expect(await screen.findByText('ทีมไลน์')).toBeInTheDocument();
    expect(requests).toContainEqual(expect.objectContaining({ url: '/api/line/groups', action: 'group-status' }));
    expect(screen.getByRole('checkbox', { name: 'One' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Two' })).not.toBeChecked();
    expect(screen.getByText(lineUser(1))).toBeInTheDocument();
    expect(screen.getByText(lineUser(2))).toBeInTheDocument();
    expect(screen.getByText('TaskFlow: นพดล ใจดี')).toBeInTheDocument();
    expect(screen.getByText(/จาก 3/)).toBeInTheDocument();
    expect(screen.getByText(/LINE ไม่อนุญาตให้บอทดึงรายชื่อสมาชิกทั้งหมด/)).toBeInTheDocument();
  });

  it('connect shows /connectgroup code', async () => {
    stubFetch((body) => (body.action === 'group-connect' ? respond(200, { command: '/connectgroup abc123' }) : undefined));
    const user = userEvent.setup();
    await mountWithUser('u1');
    await user.click(await screen.findByRole('button', { name: 'สร้างคำสั่งเชื่อมกลุ่ม LINE' }));
    expect(await screen.findByText('/connectgroup abc123')).toBeInTheDocument();
  });

  it('remove asks with the leave warning and shows line_leave_failed text on 502', async () => {
    stubFetch((body) => (body.action === 'group-remove' ? respond(502, { error: 'line_leave_failed' }) : undefined));
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const user = userEvent.setup();
    await mountWithUser('u1');
    await user.click(await screen.findByRole('button', { name: 'ยกเลิกการเชื่อมต่อกลุ่ม' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('บอทจะออกจากกลุ่ม LINE นี้'));
    expect(requests.some((body) => body.action === 'group-remove')).toBe(false);
    await user.click(screen.getByRole('button', { name: 'ยกเลิกการเชื่อมต่อกลุ่ม' }));
    expect(await screen.findByText('บอทออกจากกลุ่ม LINE ไม่สำเร็จ กรุณาลองใหม่')).toBeInTheDocument();
  });

  it('shows remove_save_failed text and keeps the Remove button for a retry', async () => {
    stubFetch((body) => (body.action === 'group-remove' ? respond(500, { error: 'remove_save_failed' }) : undefined));
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const user = userEvent.setup();
    await mountWithUser('u1');
    await user.click(await screen.findByRole('button', { name: 'ยกเลิกการเชื่อมต่อกลุ่ม' }));
    expect(await screen.findByText('บอทออกจากกลุ่ม LINE แล้ว แต่บันทึกการยกเลิกไม่สำเร็จ กรุณาลองกดยกเลิกอีกครั้ง')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ยกเลิกการเชื่อมต่อกลุ่ม' })).toBeEnabled();
  });

  it('saves project links and reports save_failed', async () => {
    stubFetch((body) => (body.action === 'group-projects' ? respond(500, { error: 'save_failed' }) : undefined));
    const user = userEvent.setup();
    await mountWithUser('u1');
    await user.click(await screen.findByRole('checkbox', { name: 'Two' }));
    await waitFor(() => expect(requests).toContainEqual(expect.objectContaining({ action: 'group-projects', projectIds: ['p1', 'p2'] })));
    expect(await screen.findByText('บันทึกโครงการไม่สำเร็จ กรุณาลองใหม่')).toBeInTheDocument();
  });

  it('non-admin sees เฉพาะผู้ดูแลระบบเท่านั้น', async () => {
    stubFetch(() => respond(403, {}));
    await mountWithUser('u2');
    expect(await screen.findByText('เฉพาะผู้ดูแลระบบเท่านั้น')).toBeInTheDocument();
  });
});
