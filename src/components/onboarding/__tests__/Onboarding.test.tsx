import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Project, Task, User } from '../../../types/models';
import { LocalStorageRepository } from '../../../services/workspaceRepository';
import { LocalAuthService } from '../../../services/authService';
import { ToastProvider } from '../../../state/ToastContext';
import { AuthProvider } from '../../../state/AuthContext';
import { WorkspaceProvider } from '../../../state/WorkspaceContext';
import {
  getOnboardingStorageKey,
  ONBOARDING_UPDATED_EVENT,
  readOnboardingState,
  writeOnboardingState,
} from '../../../domain/onboarding';
import { WelcomeModal } from '../WelcomeModal';
import { SetupChecklist } from '../SetupChecklist';
import { DashboardPage } from '../../../pages/DashboardPage';
import { ProjectsOverviewPage } from '../../../pages/ProjectsOverviewPage';
import { MyTasksPage } from '../../../pages/MyTasksPage';

const adminUser: User = {
  id: 'u1',
  name: 'นพดล ใจดี',
  email: 'admin@taskflow.local',
  role: 'admin',
  avatar: 'นพ',
  color: 'purple',
};

const supervisorUser: User = {
  id: 'u2',
  name: 'วิภาวดี รักงาน',
  email: 'supervisor@taskflow.local',
  role: 'supervisor',
  avatar: 'วิ',
  color: 'indigo',
};

const staffUser: User = {
  id: 'u3',
  name: 'กิตติพงษ์ ขยันยิ่ง',
  email: 'kittipong@taskflow.local',
  role: 'staff',
  avatar: 'กต',
  color: 'emerald',
};

const sampleProject: Project = {
  id: 'p1',
  name: 'โปรเจคทดสอบ',
  description: '',
  color: '#4f46e5',
  supervisorId: 'u2',
  memberIds: ['u2', 'u3'],
};

const sampleTask: Task = {
  id: 't1',
  projectId: 'p1',
  title: 'งานทดสอบ',
  description: '',
  assigneeId: 'u3',
  status: 'in_progress',
  priority: 'medium',
  startDate: '2026-11-10',
  dueDate: '2026-11-22',
  createdAt: '2026-11-10',
  comments: [],
};

async function mountEmptyWorkspace(userId: string, initialEntries: string[], ui: JSX.Element) {
  localStorage.clear();
  const repo = new LocalStorageRepository(() => '2026-11-20');
  const snap = await repo.loadAll();
  for (const project of snap.projects) {
    await repo.deleteProject(project.id);
  }
  const auth = new LocalAuthService(repo);
  await auth.loginAsDemoUser(userId);
  // Pre-mark welcomeSeen so tests focus on page content
  writeOnboardingState(userId, { welcomeSeen: true, dismissed: false });

  return {
    repo,
    auth,
    ...render(
      <MemoryRouter initialEntries={initialEntries}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              {ui}
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    ),
  };
}

describe('WelcomeModal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows once on first login with role info, and closes permanently on "เริ่มเลย"', async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();

    const { unmount } = render(<WelcomeModal user={supervisorUser} onStart={onStart} />);

    const dialog = screen.getByRole('dialog', { name: /ยินดีต้อนรับสู่ TaskFlow Pro/i });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByText(/บทบาทของคุณ: หัวหน้างาน/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'เริ่มเลย' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'ข้าม' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'เริ่มเลย' }));
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(readOnboardingState(supervisorUser.id).welcomeSeen).toBe(true);
    unmount();

    // Remounting for the same user stays closed
    render(<WelcomeModal user={supervisorUser} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Another user still sees their own first-time welcome modal
    render(<WelcomeModal user={staffUser} />);
    expect(screen.getByRole('dialog', { name: /ยินดีต้อนรับสู่ TaskFlow Pro/i })).toBeInTheDocument();
    expect(screen.getByText(/บทบาทของคุณ: เจ้าหน้าที่/)).toBeInTheDocument();
  });

  it('marks welcomeSeen when clicking "ข้าม"', async () => {
    const user = userEvent.setup();
    const onSkip = vi.fn();

    render(<WelcomeModal user={adminUser} onSkip={onSkip} />);

    await user.click(screen.getByRole('button', { name: 'ข้าม' }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(readOnboardingState(adminUser.id)).toEqual({ welcomeSeen: true, dismissed: false });
  });
});

describe('SetupChecklist', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders steps and progress, invokes onCreateProject, and hides when clicking "ซ่อน"', async () => {
    const user = userEvent.setup();
    const onCreateProject = vi.fn();

    const { unmount } = render(
      <MemoryRouter>
        <SetupChecklist
          user={adminUser}
          projects={[]}
          tasks={[]}
          userCount={1}
          onCreateProject={onCreateProject}
        />
      </MemoryRouter>,
    );

    const card = screen.getByTestId('setup-checklist');
    expect(card).toBeInTheDocument();
    expect(within(card).getByText('สร้างโปรเจคแรก')).toBeInTheDocument();
    expect(within(card).getByText('เชิญสมาชิกเข้าทีม')).toBeInTheDocument();
    expect(within(card).getByText('เชื่อม Telegram / LINE')).toBeInTheDocument();
    expect(within(card).getByText('สร้างงานแรก')).toBeInTheDocument();
    expect(within(card).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');

    const createButtons = within(card).getAllByRole('button', { name: /ดำเนินการ/ });
    await user.click(createButtons[0]);
    expect(onCreateProject).toHaveBeenCalledTimes(1);

    await user.click(within(card).getByRole('button', { name: /ซ่อน/ }));
    expect(screen.queryByTestId('setup-checklist')).not.toBeInTheDocument();
    expect(readOnboardingState(adminUser.id).dismissed).toBe(true);
    expect(localStorage.getItem(getOnboardingStorageKey(adminUser.id))).toContain('"dismissed":true');
    unmount();

    // Stays hidden on remount for the same user
    render(
      <MemoryRouter>
        <SetupChecklist user={adminUser} projects={[]} tasks={[]} userCount={1} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('setup-checklist')).not.toBeInTheDocument();
  });

  it('auto-hides when all steps for the role are complete', () => {
    render(
      <MemoryRouter>
        <SetupChecklist
          user={supervisorUser}
          projects={[sampleProject]}
          tasks={[sampleTask]}
        />
      </MemoryRouter>,
    );

    expect(screen.queryByTestId('setup-checklist')).not.toBeInTheDocument();
  });

  it('shows waiting-for-supervisor/admin message for staff without projects', () => {
    render(
      <MemoryRouter>
        <SetupChecklist user={staffUser} projects={[]} tasks={[]} />
      </MemoryRouter>,
    );

    const card = screen.getByTestId('setup-checklist');
    expect(within(card).getByText('ได้รับเพิ่มเข้าโปรเจค')).toBeInTheDocument();
    expect(
      within(card).getByText(/กรุณารอหัวหน้างาน \(Supervisor\) หรือ Admin เพิ่มคุณเข้าโปรเจค/),
    ).toBeInTheDocument();
  });
});

describe('Role-aware empty states with CTAs', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows create-project CTAs for supervisor and explanatory text for staff on DashboardPage', async () => {
    const user = userEvent.setup();
    const onOpenCreateProject = vi.fn();

    const { unmount } = await mountEmptyWorkspace(
      'u2',
      ['/'],
      <DashboardPage onOpenTaskDetail={vi.fn()} onOpenCreateProject={onOpenCreateProject} />,
    );

    const checklist = await screen.findByTestId('setup-checklist');
    expect(checklist.compareDocumentPosition(screen.getByTestId('kpi-tasks')) &
      Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const createBtn = screen.getByRole('button', { name: /สร้างโปรเจคแรก/ });
    await user.click(createBtn);
    expect(onOpenCreateProject).toHaveBeenCalledTimes(1);
    unmount();

    await mountEmptyWorkspace(
      'u3',
      ['/'],
      <DashboardPage onOpenTaskDetail={vi.fn()} onOpenCreateProject={vi.fn()} />,
    );

    expect(await screen.findByTestId('setup-checklist')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /สร้างโปรเจค/ })).not.toBeInTheDocument();
    expect(
      screen.getAllByText(/กรุณารอหัวหน้างาน \(Supervisor\) หรือ Admin/).length,
    ).toBeGreaterThan(0);
  });

  it('shows create-project CTA for supervisor and explanatory text for staff on ProjectsOverviewPage', async () => {
    const user = userEvent.setup();
    const onOpenCreateProject = vi.fn();

    const { unmount } = await mountEmptyWorkspace(
      'u2',
      ['/projects'],
      <ProjectsOverviewPage onOpenCreateProject={onOpenCreateProject} onOpenEditProject={vi.fn()} />,
    );

    const ctaBtn = await screen.findByRole('button', { name: /สร้างโปรเจคแรก/ });
    await user.click(ctaBtn);
    expect(onOpenCreateProject).toHaveBeenCalledTimes(1);
    unmount();

    await mountEmptyWorkspace(
      'u3',
      ['/projects'],
      <ProjectsOverviewPage onOpenCreateProject={vi.fn()} onOpenEditProject={vi.fn()} />,
    );

    expect(
      await screen.findByText(/กรุณารอหัวหน้างาน \(Supervisor\) หรือ Admin เพิ่มคุณเป็นสมาชิกในโปรเจคก่อน/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /สร้างโปรเจค/ })).not.toBeInTheDocument();
  });

  it('marks visitedMyTasks on MyTasksPage once and skips redundant writes when already visited', async () => {
    const { unmount } = await mountEmptyWorkspace(
      'u3',
      ['/my-tasks'],
      <MyTasksPage onOpenTaskDetail={vi.fn()} onOpenCreateTask={vi.fn()} />,
    );

    expect(
      await screen.findByText(/คุณยังไม่ได้รับเพิ่มเข้าโปรเจคใด กรุณารอหัวหน้างาน/),
    ).toBeInTheDocument();
    expect(readOnboardingState('u3').visitedMyTasks).toBe(true);
    unmount();

    // Mounting again when visitedMyTasks is already true should not write or dispatch again
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem');
    const eventListener = vi.fn();
    window.addEventListener(ONBOARDING_UPDATED_EVENT, eventListener);

    const repo = new LocalStorageRepository(() => '2026-11-20');
    const auth = new LocalAuthService(repo);
    await auth.loginAsDemoUser('u3');
    setItemSpy.mockClear();

    render(
      <MemoryRouter initialEntries={['/my-tasks']}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              <MyTasksPage onOpenTaskDetail={vi.fn()} onOpenCreateTask={vi.fn()} />
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByLabelText('กรองตามโปรเจค')).toBeVisible();
    expect(eventListener).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalledWith(getOnboardingStorageKey('u3'), expect.anything());

    window.removeEventListener(ONBOARDING_UPDATED_EVENT, eventListener);
    setItemSpy.mockRestore();
  });
});
