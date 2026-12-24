import { describe, it, expect, beforeEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { STORAGE_KEYS } from '../../../config/appConfig';
import { LocalStorageRepository } from '../../../services/workspaceRepository';
import { LocalAuthService } from '../../../services/authService';
import { ToastProvider } from '../../../state/ToastContext';
import { AuthProvider } from '../../../state/AuthContext';
import { WorkspaceProvider } from '../../../state/WorkspaceContext';
import { AppRoutes } from '../../../App';

const KITTIPONG_ID = 'u3';

function LocationTracker() {
  const loc = useLocation();
  return <div data-testid="location-display">{`${loc.pathname}${loc.search}`}</div>;
}

function renderApp(initialEntries: string[], onOpenTaskDetail?: (taskId: string) => void) {
  const repo = new LocalStorageRepository(() => '2026-11-20');
  const auth = new LocalAuthService(repo);
  return {
    repo,
    auth,
    ...render(
      <MemoryRouter initialEntries={initialEntries}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              <LocationTracker />
              <AppRoutes testOnOpenTaskDetail={onOpenTaskDetail} />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    ),
  };
}

describe('Login, Focused Dual-Rail AppShell, and Route Guards', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('opens the selected task in its project and leaves the project open when closed', async () => {
    const repo = new LocalStorageRepository();
    await new LocalAuthService(repo).loginAsDemoUser('u2');
    localStorage.setItem('taskflow.onboarding.u2', JSON.stringify({ welcomeSeen: true }));
    const user = userEvent.setup();
    renderApp(['/my-tasks?filter=todo']);
    await user.click(await screen.findByText('เชื่อมต่อ Line OA Webhook Widget'));
    const location = screen.getByTestId('location-display');
    expect(location.textContent).toBe('/projects/p2?task=t202');
    const panel = await screen.findByRole('dialog', { name: 'เชื่อมต่อ Line OA Webhook Widget' });
    await user.click(within(panel).getByRole('button', { name: 'งานก่อนหน้า' }));
    expect(location.textContent).toBe('/projects/p2?task=t201');
    await user.click(within(panel).getByRole('button', { name: 'ปิดหน้าต่าง' }));
    expect(location.textContent).toBe('/projects/p2');
    expect(panel).not.toBeInTheDocument();
  });

  it('reveals a hidden completed card before opening details without saving layout changes', async () => {
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u2');
    localStorage.setItem('taskflow.onboarding.u2', JSON.stringify({ welcomeSeen: true }));
    const key = 'taskflow.ui.u2.kanban.p1';
    const prefs = JSON.stringify({ grouping: 'rows', density: 'standard', hidden: ['completed'], collapsed: true, wip: 0 });
    localStorage.setItem(key, prefs);
    const rects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList);
    const scroll = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scroll;
    try {
      renderApp(['/projects/p1?task=t101']);
      const card = await screen.findByTestId('kanban-card-t101');
      expect(card.closest('[data-column]')).toHaveAttribute('data-folded', 'false');
      expect(scroll.mock.contexts).toContain(card);
      await waitFor(() => expect(card).toHaveAttribute('data-task-spotlight'));
      expect(screen.queryByRole('dialog')).toBeNull();
      const dialog = await screen.findByRole('dialog', { name: /วิเคราะห์ Requirement/ });
      await userEvent.click(within(dialog).getByRole('button', { name: 'ปิดหน้าต่าง' }));
      expect(card).not.toBeInTheDocument();
      expect(localStorage.getItem(key)).toBe(prefs);
    } finally {
      rects.mockRestore();
      if (original) HTMLElement.prototype.scrollIntoView = original;
      else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    }
  });

  it('keeps previously archived projects visible and limits project management to edit and delete', async () => {
    const repo = new LocalStorageRepository();
    await new LocalAuthService(repo).loginAsDemoUser('u1');
    const { projects } = await repo.loadAll();
    localStorage.setItem(
      STORAGE_KEYS.projects,
      JSON.stringify(projects.map((p) => p.id === 'p1' ? { ...p, archived: true } : p)),
    );
    localStorage.setItem('taskflow.onboarding.u1', JSON.stringify({ welcomeSeen: true }));
    localStorage.setItem('taskflow.ui.u1.project.templates', JSON.stringify(['p1']));
    localStorage.setItem('taskflow.ui.u1.projects.layout', JSON.stringify('พอร์ตโฟลิโอ'));
    const user = userEvent.setup();
    renderApp(['/projects']);
    const edit = await screen.findByRole('button', { name: /แก้ไขโปรเจค .*Mobile Banking/ }, { timeout: 10000 });
    expect(screen.getByRole('button', { name: 'กริด' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'พอร์ตโฟลิโอ' })).toBeNull();
    expect(edit.closest('article')).toBeVisible();
    await user.click(edit);
    const editor = await screen.findByRole('dialog', { name: 'แก้ไขข้อมูลโปรเจค' });
    await user.click(within(editor).getByRole('button', { name: 'ยกเลิก' }));
    await user.click(screen.getByRole('button', { name: /ลบโปรเจค .*Mobile Banking/ }));
    const confirm = await screen.findByRole('dialog', { name: 'ยืนยันการลบโปรเจค' });
    expect(confirm).toHaveTextContent('Mobile Banking');
    await user.click(within(confirm).getByRole('button', { name: 'ยกเลิก' }));
    expect(edit).toBeVisible();
    expect(screen.queryByText(/ทำสำเนา|แม่แบบ|เข้าคลัง|ออกจากคลัง|คลังและโปรเจกต์/)).toBeNull();
    const panel = within(screen.getByRole('complementary', { name: 'รายการโปรเจค' }));
    await user.click(panel.getByRole('button', { name: /ตัวเลือก .*Mobile Banking/ }));
    expect(panel.getByRole('button', { name: 'ปักหมุด' })).toBeVisible();
    expect(panel.queryByText('เก็บเข้าคลัง')).toBeNull();
  });

  it('previews preset and custom project colors and saves only a valid hex value', async () => {
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u1');
    localStorage.setItem('taskflow.onboarding.u1', JSON.stringify({ welcomeSeen: true }));
    const user = userEvent.setup();
    const { repo } = renderApp(['/projects/p1']);
    const edit = await screen.findByRole('button', { name: 'แก้ไขโปรเจค' });
    await user.click(edit);
    const editor = within(await screen.findByRole('dialog', { name: 'แก้ไขข้อมูลโปรเจค' }));
    const picker = editor.getByLabelText('เลือกสีเอง');
    const hex = editor.getByLabelText('รหัสสี HEX');
    await user.click(editor.getByRole('radio', { name: 'เลือกสี #0f766e' }));
    expect(picker).toHaveValue('#0f766e');
    fireEvent.change(picker, { target: { value: '#abcdef' } });
    expect(hex).toHaveValue('#abcdef');
    const save = editor.getByRole('button', { name: 'บันทึกการแก้ไข' });
    await user.clear(hex);
    await user.type(hex, 'xyz');
    await user.click(save);
    expect(hex).toHaveFocus();
    expect(hex).toBeInvalid();
    expect((await repo.loadAll()).projects.find(p => p.id === 'p1')?.color).toBe('#4f46e5');
    await user.clear(hex);
    await user.type(hex, '12Ab34');
    await user.click(save);
    await waitFor(() => expect(save).not.toBeInTheDocument());
    expect((await repo.loadAll()).projects.find(p => p.id === 'p1')?.color).toBe('#12ab34');
    await user.click(edit);
    expect(screen.getByLabelText('เลือกสีเอง')).toHaveValue('#12ab34');
  });

  it('lets executives edit the selected project from the sidebar without leaving the current project', async () => {
    const repo = new LocalStorageRepository();
    await repo.resetSampleData();
    await repo.updateUserRole('u2', 'executive', 'u1');
    await new LocalAuthService(repo).loginAsDemoUser('u2');
    localStorage.setItem('taskflow.onboarding.u2', JSON.stringify({ welcomeSeen: true }));
    const user = userEvent.setup();
    renderApp(['/projects/p1']);
    await user.click(await screen.findByRole('button', { name: 'แก้ไขโปรเจค' }));
    expect(screen.getByLabelText<HTMLInputElement>(/ชื่อโปรเจค/).value).toContain('Mobile Banking');
    await user.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    const panel = within(screen.getByRole('complementary', { name: 'รายการโปรเจค' }));
    await user.click(panel.getByRole('button', { name: /ตัวเลือก .*Chatbot/ }));
    await user.click(panel.getByRole('button', { name: 'แก้ไขโปรเจค' }));
    const name = screen.getByLabelText<HTMLInputElement>(/ชื่อโปรเจค/);
    expect(name.value).toContain('Chatbot');
    await user.clear(name);
    await user.type(name, 'New title');
    await user.click(screen.getByRole('button', { name: 'บันทึกการแก้ไข' }));
    expect(await panel.findByRole('link', { name: /New title/ })).toBeVisible();
    expect(screen.getByTestId('location-display')).toHaveTextContent('/projects/p1');
  });

  it('explains why a supervisor cannot edit a project led by someone else', async () => {
    const repo = new LocalStorageRepository();
    await repo.resetSampleData();
    await repo.updateUserRole('u3', 'supervisor', 'u1');
    await new LocalAuthService(repo).loginAsDemoUser('u3');
    localStorage.setItem('taskflow.onboarding.u3', JSON.stringify({ welcomeSeen: true }));
    const user = userEvent.setup();
    renderApp(['/projects/p1']);
    await user.click(await screen.findByRole('button', { name: 'สิทธิ์แก้ไข' }));
    expect(screen.getByText(/คุณเป็นสมาชิกของโปรเจคนี้/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'แก้ไขโปรเจค' })).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'แก้ไขข้อมูลโปรเจค' })).toBeNull();
  });

  it('groups pinned projects once and never reads or updates recent projects', async () => {
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u1');
    localStorage.setItem('taskflow.onboarding.u1', JSON.stringify({ welcomeSeen: true }));
    const recentKey = 'taskflow.ui.u1.recent';
    localStorage.setItem(recentKey, JSON.stringify(['p3']));
    const user = userEvent.setup();
    renderApp(['/projects/p1']);
    const panel = within(await screen.findByRole('complementary', { name: 'รายการโปรเจค' }));
    expect(await panel.findByRole('link', { name: /Mobile Banking/ })).toHaveAttribute('aria-current', 'page');
    expect(panel.queryByText('เปิดล่าสุด')).toBeNull();
    const options = () => panel.getByRole('button', { name: /ตัวเลือก .*Chatbot/ });
    await user.click(options());
    await user.click(panel.getByRole('button', { name: 'ปักหมุด' }));
    const chatbot = panel.getByRole('link', { name: /Chatbot/ });
    expect(panel.getAllByRole('link')[1]).toBe(chatbot);
    await user.click(chatbot);
    expect(chatbot).toHaveAttribute('aria-current', 'page');
    expect(localStorage.getItem(recentKey)).toBe(JSON.stringify(['p3']));
    await user.click(options());
    await user.click(panel.getByRole('button', { name: 'เลิกปักหมุด' }));
    expect(panel.getAllByRole('link')[1]).toHaveAccessibleName(/Mobile Banking/);
  });

  it('redirects unauthenticated visits to /login, supports demo quick-login and logout', async () => {
    const user = userEvent.setup();
    renderApp(['/']);

    await waitFor(() => expect(screen.getByTestId('location-display')).toHaveTextContent('/login'));
    expect(screen.getByLabelText(/อีเมล/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Admin/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /หัวหน้างาน/i })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /เจ้าหน้าที่/ })).toHaveLength(2);
    expect(screen.getByRole('button', { name: /บัญชีตัวอย่าง.*ผู้บริหาร/ })).toBeVisible();

    await user.click(screen.getByRole('button', { name: /Admin/i }));
    await waitFor(() => expect(screen.getByTestId('location-display')).toHaveTextContent('/'));
    expect(screen.getByRole('navigation', { name: /เมนูหลัก/i })).toBeInTheDocument();

    // Open account popover and log out
    await user.click(screen.getByRole('button', { name: /บัญชีผู้ใช้/i }));
    await user.click(screen.getByRole('button', { name: /ออกจากระบบ/i }));
    await waitFor(() => expect(screen.getByTestId('location-display')).toHaveTextContent('/login'));
  });

  it('shows every demo account and signs in as the selected staff member', async () => {
    const repo = new LocalStorageRepository();
    await repo.resetSampleData();
    await new LocalAuthService(repo).loginAsDemoUser('demo-executive');
    await new LocalAuthService(repo).logout();
    const { users } = await repo.loadAll();
    const user = userEvent.setup();
    renderApp(['/login']);
    const demo = within(await screen.findByRole('region', { name: 'ทดลองเข้าใช้งานด่วน' }));
    await waitFor(() => expect(demo.getAllByRole('button')).toHaveLength(users.length));
    for (const account of users) expect(demo.getByText(account.name)).toBeVisible();
    expect(demo.queryByText('บัญชีตัวอย่าง')).toBeNull();
    await user.click(demo.getByRole('button', { name: /สมชาย สายลุย/ }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.session)!)).toEqual({ userId: 'u4' }));
  });

  it('retries a failed session without redirecting the signed-in user to login', async () => {
    const repo = new LocalStorageRepository();
    const auth = new LocalAuthService(repo);
    await auth.loginAsDemoUser('u1');
    vi.spyOn(auth, 'getSession').mockRejectedValueOnce(new Error('offline'));
    render(<MemoryRouter><ToastProvider><AuthProvider authService={auth}>
      <WorkspaceProvider repository={repo}><AppRoutes /></WorkspaceProvider>
    </AuthProvider></ToastProvider></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'ลองอีกครั้ง' }));
    expect(await screen.findByTestId('kpi-tasks')).toBeInTheDocument();
  });

  it('keeps the shell mounted while reviewing drafts and returning to the dashboard', async () => {
    const user = userEvent.setup();
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u2');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ drafts: [], jobs: [], sheets: [] }))));
    try {
      renderApp(['/']);
      const nav = await screen.findByRole('navigation', { name: 'เมนูหลัก' });
      const link = within(nav).getByRole('link', { name: 'โครงการรอตรวจ' });
      await user.click(link);
      expect(await screen.findByText('ยังไม่มีโครงการรอตรวจ')).toBeVisible();
      const switcher = within(screen.getByRole('group', { name: 'เลือกรายการรอตรวจ' }));
      expect(switcher.getAllByRole('button')).toHaveLength(4);
      await user.click(switcher.getByRole('button', { name: 'งานรอผู้รับผิดชอบ' }));
      expect(await screen.findByText('ไม่มีงานรอผู้รับผิดชอบ')).toBeVisible();
      await user.click(switcher.getByRole('button', { name: 'ชีตรออนุมัติ' }));
      expect(await screen.findByText('ไม่มีชีตรออนุมัติ')).toBeVisible();
      await user.click(switcher.getByRole('button', { name: 'ร่างโครงการ' }));
      expect(await screen.findByText('ยังไม่มีโครงการรอตรวจ')).toBeVisible();
      expect(link).toHaveAttribute('aria-current', 'page');
      expect(screen.getAllByRole('main')).toHaveLength(1);
      expect(screen.queryByText('กลับหน้าหลัก')).not.toBeInTheDocument();
      await user.click(within(nav).getByRole('link', { name: 'แดชบอร์ด' }));
      expect(await screen.findByTestId('kpi-tasks')).toBeVisible();
      expect(nav).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('opens a scoped task queue and moves to the next submission after approval', async () => {
    const user=userEvent.setup();
    localStorage.setItem('taskflow.onboarding.u1',JSON.stringify({welcomeSeen:true}));
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u1');
    renderApp(['/drafts?queue=tasks']);
    const list=await screen.findByRole('list',{name:'คิวงานที่ส่งตรวจ'});
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    await user.click(screen.getByRole('button',{name:'อนุมัติงาน'}));
    await waitFor(()=>expect(within(list).getAllByRole('listitem')).toHaveLength(1));
    expect(screen.getByRole('button',{name:'อนุมัติงาน'})).toBeVisible();
  });

  it('redirects staff away from the review queue', async () => {
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u3');
    renderApp(['/drafts']);
    expect(await screen.findByTestId('kpi-tasks')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'โครงการรอตรวจ' })).toBeNull();
  });

  it('offers retry when workspace loading fails and restores the dashboard', async () => {
    const repo = new LocalStorageRepository();
    const auth = new LocalAuthService(new LocalStorageRepository());
    await auth.loginAsDemoUser('u1');
    vi.spyOn(repo, 'loadAll').mockRejectedValueOnce(new Error('offline'));
    render(<MemoryRouter><ToastProvider><AuthProvider authService={auth}>
      <WorkspaceProvider repository={repo}><AppRoutes /></WorkspaceProvider>
    </AuthProvider></ToastProvider></MemoryRouter>);
    await userEvent.click(await screen.findByRole('button', { name: 'ลองอีกครั้ง' }));
    expect(await screen.findByTestId('kpi-tasks')).toBeInTheDocument();
  });

  it('shows Contextual Sub-Panel only on /projects and /admin and allows collapsing/expanding', async () => {
    const user = userEvent.setup();
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const auth = new LocalAuthService(repo);
    await auth.loginAsDemoUser('u1');

    render(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              <AppRoutes />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole('navigation', { name: /เมนูหลัก/i })).toBeInTheDocument());
    expect(screen.queryByTestId('contextual-subpanel')).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'โปรเจค' }));
    expect(await screen.findByTestId('contextual-subpanel')).toBeInTheDocument();
    expect(screen.getByText('โปรเจคของฉัน')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /ซ่อนแผง/i }));
    expect(screen.queryByTestId('contextual-subpanel')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /แสดงแผงย่อย/i }));
    expect(await screen.findByTestId('contextual-subpanel')).toBeInTheDocument();
  });

  it('keeps search in the topbar only and toggles via blank space or branding', async () => {
    const user = userEvent.setup();
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u1');
    renderApp(['/']);
    const rail = await screen.findByRole('complementary', { name: 'แถบนำทางหลัก' });
    const menu = within(rail);
    expect(menu.queryByRole('button', { name: 'ค้นหา' })).toBeNull();
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    await user.click(menu.getByRole('button', { name: 'TaskFlow Pro' }));
    expect(rail).toHaveAttribute('data-compact', 'true');
    expect(menu.queryByRole('button', { name: 'ค้นหา' })).toBeNull();
    expect(menu.queryByRole('separator')).toBeNull();
    await user.click(rail.querySelector('.rail-scroll')!);
    expect(rail).toHaveAttribute('data-compact', 'false');
    await user.click(menu.getByRole('button', { name: 'บัญชีผู้ใช้' }));
    expect(rail).toHaveAttribute('data-compact', 'false');
    await user.click(rail);
    expect(rail).toHaveAttribute('data-compact', 'true');
    await user.click(menu.getByRole('button', { name: 'ขยายเมนูหลัก' }));
    expect(rail).toHaveAttribute('data-compact', 'false');
  });

  it('starts at the narrowest expanded width, respects limits and retains the size when toggled', async () => {
    const user = userEvent.setup();
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u1');
    renderApp(['/']);
    const grip = await screen.findByRole('separator', { name: 'ปรับความกว้างเมนูหลัก' });
    const min = Number(grip.getAttribute('aria-valuemin'));
    const max = Number(grip.getAttribute('aria-valuemax'));
    expect(grip).toHaveAttribute('aria-valuenow', String(min));
    grip.focus();
    await user.keyboard('{ArrowLeft}');
    expect(grip).toHaveAttribute('aria-valuenow', String(min));
    await user.keyboard('{ArrowRight}');
    expect(Number(grip.getAttribute('aria-valuenow'))).toBeGreaterThan(min);
    await user.keyboard('{End}{ArrowRight}');
    expect(grip).toHaveAttribute('aria-valuenow', String(max));
    await user.click(screen.getByRole('button', { name: 'ย่อเมนูหลัก' }));
    await user.click(screen.getByRole('button', { name: 'ขยายเมนูหลัก' }));
    const reopened = screen.getByRole('separator', { name: 'ปรับความกว้างเมนูหลัก' });
    expect(reopened).toHaveAttribute('aria-valuenow', String(max));
    reopened.focus();
    await user.keyboard('{Home}');
    expect(reopened).toHaveAttribute('aria-valuenow', String(min));
  });

  it('offers keyboard navigation and notifications without a topbar assistant', async () => {
    const user = userEvent.setup();
    localStorage.setItem('taskflow.onboarding.u1', JSON.stringify({welcomeSeen:true}));
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u1');
    renderApp(['/']);
    await screen.findByTestId('kpi-tasks');
    expect(within(screen.getByRole('banner')).queryByRole('button', {name:/ผู้ช่วย|Aimian/})).toBeNull();
    await user.keyboard('{Control>}k{/Control}');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('button',{name:'งานของฉัน'})).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('searchbox')).toHaveFocus();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', {name:'การแจ้งเตือน'}));
    expect(screen.getByText('อ่านทั้งหมด')).toBeVisible();
  });

  it('answers locally using visible tasks, opens a result and never requests the AI endpoint', async () => {
    const user = userEvent.setup();
    await new LocalAuthService(new LocalStorageRepository()).loginAsDemoUser('u2');
    localStorage.setItem('taskflow.onboarding.u2', JSON.stringify({welcomeSeen:true}));
    const open = vi.fn();
    renderApp(['/'], open);
    const launcher = await screen.findByRole('button', {name:'ผู้ช่วยงาน'});
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
    try {
      await user.click(launcher);
      const input = screen.getByRole('textbox', {name:'คำถามเกี่ยวกับงาน'});
      expect(input).toHaveFocus();
      await user.type(input, 'งานรอตรวจของทีม{Enter}');
      const chat = screen.getByRole('log', {name:'บทสนทนา'});
      expect(chat).toHaveTextContent('งานรอตรวจ (ทีมที่คุณเข้าถึงได้) 1 งาน');
      expect(chat).not.toHaveTextContent(/Aimian|เชื่อมต่อไม่ได้/);
      expect(fetchSpy.mock.calls.some(([url]) => String(url).includes('/api/task-assistant'))).toBe(false);
      await user.click(within(chat).getByRole('button',{name:/Payment Gateway/}));
      expect(open).toHaveBeenCalledWith('t104');
      expect(launcher).toHaveAttribute('aria-expanded','false');
    } finally { fetchSpy.mockRestore(); }
  });

  it('keeps the main menu preference across navigation and reloads independently of the project panel', async () => {
    const user = userEvent.setup();
    const repo = new LocalStorageRepository(() => '2026-11-20');
    await new LocalAuthService(repo).loginAsDemoUser('u1');
    const { unmount } = renderApp(['/']);
    const toggle = await screen.findByRole('button', { name: 'ย่อเมนูหลัก' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('link', { name: 'โปรเจค' }));
    expect(screen.getByRole('link', { name: 'โปรเจค' })).toHaveAttribute('aria-current', 'page');
    const panel = screen.getByRole('complementary', { name: 'รายการโปรเจค' });
    expect(panel).toBeVisible();
    expect(screen.getByRole('complementary', { name: 'แถบนำทางหลัก' })).not.toContainElement(panel);
    expect(within(panel).getByRole('link',{name:/โปรเจคทั้งหมด/})).toHaveAttribute('href','/projects');
    expect(within(panel).getByRole('link',{name:/Mobile Banking/})).toHaveAttribute('href','/projects/p1');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    unmount();

    renderApp(['/']);
    const expand = await screen.findByRole('button', { name: 'ขยายเมนูหลัก' });
    await user.click(expand);
    await user.click(screen.getByRole('link', { name: 'โปรเจค' }));
    expect(expand).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('contextual-subpanel')).toBeInTheDocument();
  });

  it('blocks Staff from /admin routes and hides Admin rail button (Review Focus #2)', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const auth = new LocalAuthService(repo);
    await auth.loginAsDemoUser('u3');

    render(
      <MemoryRouter initialEntries={['/admin/users']}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              <LocationTracker />
              <AppRoutes />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/ไม่มีสิทธิ์เข้าถึงหน้านี้/i)).toBeInTheDocument());
    expect(screen.queryByRole('link', { name: /จัดการระบบ/i })).not.toBeInTheDocument();
  });

  it('hides non-member projects from Sub-Panel & Quick Search and blocks direct /projects/p3 access for Supervisor u2 (Review Focus #2)', async () => {
    const user = userEvent.setup();
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const auth = new LocalAuthService(repo);
    await auth.loginAsDemoUser('u2');

    render(
      <MemoryRouter initialEntries={['/projects/p3']}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              <LocationTracker />
              <AppRoutes />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId('location-display')).toHaveTextContent('/projects'));
    expect(screen.queryByText(/ออกแบบวิจัยการตลาดประจำปี 2027/)).not.toBeInTheDocument();

    // Quick search must not expose Project 3 or its tasks
    const toggleSearch = screen.getByRole('button', { name: 'ค้นหางานหรือโปรเจค' });
    await user.click(toggleSearch);
    expect(screen.getByRole('searchbox')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(toggleSearch).toHaveFocus();
    expect(toggleSearch).toHaveAttribute('aria-expanded', 'false');
    const searchInput = screen.getByPlaceholderText(/ค้นหางานหรือโปรเจค/i);
    await user.type(searchInput, 'วิจัยการตลาด');
    expect(screen.queryByText(/ออกแบบวิจัยการตลาดประจำปี 2027/)).not.toBeInTheDocument();
  });

  it('shows Review Queue popover for Supervisor and Overdue shortcut navigating to /my-tasks?filter=overdue for Staff', async () => {
    const user = userEvent.setup();
    const onOpenTaskDetail = vi.fn();

    // Supervisor sees Review pill & clicking item triggers onOpenTaskDetail
    const repo1 = new LocalStorageRepository(() => '2026-11-20');
    const auth1 = new LocalAuthService(repo1);
    await auth1.loginAsDemoUser('u2');

    const { unmount } = render(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <AuthProvider authService={auth1}>
            <WorkspaceProvider repository={repo1}>
              <AppRoutes testOnOpenTaskDetail={onOpenTaskDetail} />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const reviewBtn = await screen.findByRole('button', { name: /รอตรวจ/i });
    await user.click(reviewBtn);
    const popover = await screen.findByTestId('review-queue-popover');
    const reviewItem = within(popover).getByText(/ทดสอบการเชื่อมต่อ Payment Gateway/);
    await user.click(reviewItem);
    expect(onOpenTaskDetail).toHaveBeenCalledWith('t104');
    unmount();

    // Staff sees Overdue pill & clicking navigates to /my-tasks?filter=overdue
    localStorage.clear();
    const repo2 = new LocalStorageRepository(() => '2026-11-20');
    const auth2 = new LocalAuthService(repo2);
    await auth2.loginAsDemoUser('u3');

    render(
      <MemoryRouter initialEntries={['/']}>
        <ToastProvider>
          <AuthProvider authService={auth2}>
            <WorkspaceProvider repository={repo2}>
              <LocationTracker />
              <AppRoutes />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    const header = await screen.findByRole('banner');
    const overdueBtn = await within(header).findByRole('button', { name: /เลยกำหนด/i });
    await user.click(overdueBtn);
    await waitFor(() =>
      expect(screen.getByTestId('location-display')).toHaveTextContent('/my-tasks?filter=overdue'),
    );
  });

  it('hides Admin sub-panel and Admin Topbar heading when non-Admin visits /admin/users or /admin/rbac directly (Important #3 / Review Focus #2)', async () => {
    const repo = new LocalStorageRepository(() => '2026-11-20');
    const auth = new LocalAuthService(repo);
    await auth.loginAsDemoUser('u3');

    const { unmount } = render(
      <MemoryRouter initialEntries={['/admin/users']}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              <AppRoutes />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText(/ไม่มีสิทธิ์เข้าถึงหน้านี้/)).toBeInTheDocument());
    expect(screen.queryByTestId('contextual-subpanel')).not.toBeInTheDocument();
    const banner = screen.getByRole('banner');
    expect(within(banner).queryByText(/จัดการผู้ใช้งาน/)).not.toBeInTheDocument();
    unmount();

    render(
      <MemoryRouter initialEntries={['/admin/rbac']}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              <AppRoutes />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByText(/ไม่มีสิทธิ์เข้าถึงหน้านี้/)).toBeInTheDocument());
    expect(screen.queryByTestId('contextual-subpanel')).not.toBeInTheDocument();
  });

  it('authenticates via real email/password form, displays Thai error on wrong password, and blocks Staff from /projects/p2 (Important #8)', async () => {
    // Password verification is server-side; simulate /api/auth/login.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        const { password } = JSON.parse(init.body) as { password: string };
        return password === '1234'
          ? new Response(JSON.stringify({ userId: KITTIPONG_ID }), { status: 200 })
          : new Response(JSON.stringify({ error: 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' }), { status: 401 });
      }),
    );
    const user = userEvent.setup();
    const { unmount } = renderApp(['/login']);

    await user.type(await screen.findByLabelText(/อีเมล/i), 'kittipong@taskflow.local');
    await user.type(screen.getByLabelText(/^รหัสผ่าน/), 'wrongpass');
    await user.click(screen.getByRole('button', { name: /^เข้าสู่ระบบ$/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/อีเมลหรือรหัสผ่านไม่ถูกต้อง/);

    const passInput = screen.getByLabelText(/^รหัสผ่าน/);
    await user.clear(passInput);
    await user.type(passInput, '1234');
    await user.click(screen.getByRole('button', { name: /^เข้าสู่ระบบ$/ }));
    await waitFor(() => expect(screen.getByTestId('location-display')).toHaveTextContent('/'));
    unmount();
    vi.unstubAllGlobals();
    vi.unstubAllGlobals();

    // Staff u3 is not a member of p2 -> direct /projects/p2 redirects to /projects
    const repo2 = new LocalStorageRepository(() => '2026-11-20');
    const auth2 = new LocalAuthService(repo2);
    await auth2.loginAsDemoUser('u3');

    render(
      <MemoryRouter initialEntries={['/projects/p2']}>
        <ToastProvider>
          <AuthProvider authService={auth2}>
            <WorkspaceProvider repository={repo2}>
              <LocationTracker />
              <AppRoutes />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId('location-display')).toHaveTextContent('/projects'),
    );
  });
});
