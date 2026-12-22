import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { LocalStorageRepository } from '../../services/workspaceRepository';
import { LocalAuthService } from '../../services/authService';
import { ToastProvider } from '../../state/ToastContext';
import { AuthProvider } from '../../state/AuthContext';
import { WorkspaceProvider } from '../../state/WorkspaceContext';
import { DashboardPage } from '../DashboardPage';
import { MyTasksPage } from '../MyTasksPage';
import { ProjectsOverviewPage } from '../ProjectsOverviewPage';
import { ProjectWorkspacePage } from '../ProjectWorkspacePage';

function LocationDisplay() {
  const loc = useLocation();
  return <div data-testid="loc">{`${loc.pathname}${loc.search}`}</div>;
}

async function mountWithUser(userId: string, initialEntries: string[], ui: JSX.Element, executive = false) {
  localStorage.clear();
  const repo = new LocalStorageRepository(() => '2026-11-20');
  const auth = new LocalAuthService(repo);
  if (executive) await repo.updateUserRole(userId, 'executive', 'u1');
  await auth.loginAsDemoUser(userId);

  return {
    repo,
    auth,
    ...render(
      <MemoryRouter initialEntries={initialEntries}>
        <ToastProvider>
          <AuthProvider authService={auth}>
            <WorkspaceProvider repository={repo}>
              <LocationDisplay />
              {ui}
            </WorkspaceProvider>
          </AuthProvider>
        </ToastProvider>
      </MemoryRouter>,
    ),
  };
}

describe('Core Workspace Pages', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  // jsdom has no layout or pointer capture. Supply just the hit-test result.
  function pointer(type: string, card: HTMLElement, hit: HTMLElement, x = 50, y = 0) {
    if (type === 'pointerdown') {
      card.setPointerCapture = vi.fn();
      card.hasPointerCapture = () => false;
    }
    document.elementFromPoint = () => hit;
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    fireEvent(card, event);
  }

  it('Dashboard separates personal totals from team approvals and opens the approval', async () => {
    const user = userEvent.setup();
    const onOpenTaskDetail = vi.fn();

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T10:00:00'));
    // Supervisor u2 owns t202. The overdue t102 belongs to u3, and t104 awaits approval.
    await mountWithUser('u2', ['/'], <DashboardPage onOpenTaskDetail={onOpenTaskDetail} />);

    expect(await screen.findByTestId('kpi-projects')).toHaveTextContent('2');
    expect(screen.getByTestId('kpi-tasks')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-review')).toHaveTextContent('1');
    expect(screen.getByTestId('kpi-overdue')).toHaveTextContent('0');
    expect(screen.getByRole('button', { name: 'รอดำเนินการ (1)' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'กำลังทำ (0)' })).toBeInTheDocument();
    expect(screen.queryByText(/ออกแบบวิจัยการตลาดประจำปี 2027/)).not.toBeInTheDocument();

    await user.click(screen.getByText(/ทดสอบการเชื่อมต่อ Payment Gateway/));
    expect(onOpenTaskDetail).toHaveBeenCalledWith('t104');
  });

  it.each([
    ['tasks', 'ทั้งหมด', 6],
    ['overdue', 'เลยกำหนด', 1],
    ['today', 'วันนี้', 0],
    ['week', '7 วันถัดไป', 3],
  ] as const)('opens the matching My Tasks filter and count from the %s card', async (id, tab, count) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T10:00:00'));
    const user = userEvent.setup();
    const { container } = await mountWithUser('u3', ['/'], (
      <Routes>
        <Route path="/" element={<DashboardPage onOpenTaskDetail={vi.fn()} />} />
        <Route path="/my-tasks" element={<MyTasksPage onOpenTaskDetail={vi.fn()} onOpenCreateTask={vi.fn()} />} />
      </Routes>
    ));
    const card = await screen.findByTestId('kpi-' + id);
    expect(card.querySelector('b')).toHaveTextContent(String(count));
    await user.click(card);
    expect(await screen.findByRole('button', { name: `${tab} (${count})`, pressed: true })).toBeVisible();
    expect(container.querySelectorAll('[data-task-id]')).toHaveLength(count);
  });

  it('drags My Tasks into an empty status, keeps review routing and blocks direct completion by staff', async () => {
    const open = vi.fn();
    const { container, repo } = await mountWithUser(
      'u3', ['/my-tasks'], <MyTasksPage onOpenTaskDetail={open} onOpenCreateTask={vi.fn()} />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'บอร์ด' }));
    const column = (status: string) => container.querySelector<HTMLElement>(`section[data-column="${status}"]`)!;
    const find = (id: string) => container.querySelector<HTMLElement>(`[data-task-id="${id}"]`)!;
    const move = (id: string, status: string) => {
      const card = find(id);
      const target = column(status);
      pointer('pointerdown', card, card);
      pointer('pointermove', card, target, 80);
      // A touch grip loses its initial capture when the card captures the pointer.
      pointer('lostpointercapture', card.querySelector<HTMLElement>('[data-grip]')!, target);
      expect(document.querySelectorAll('.kanban-drag-image')).toHaveLength(1);
      pointer('pointerup', card, target, 80);
      expect(document.querySelector('.kanban-drag-image')).toBeNull();
    };
    expect(column('review').querySelector('[data-task-id]')).toBeNull();
    expect(find('t101')).toHaveAttribute('data-movable', 'false');
    move('t102', 'completed');
    expect(column('in_progress')).toContainElement(find('t102'));
    move('t102', 'review');
    expect(open).toHaveBeenCalledWith('t102');
    expect((await repo.loadAll()).tasks.find(t => t.id === 't102')?.status).toBe('in_progress');
    move('t105', 'in_progress');
    await waitFor(() => expect(column('in_progress')).toContainElement(find('t105')));
    move('t105', 'todo');
    await waitFor(() => expect(column('todo')).toContainElement(find('t105')));
  });

  it('cancels a drag, reorders locally and respects the project WIP limit on My Tasks', async () => {
    const { container, repo } = await mountWithUser(
      'u3', ['/my-tasks'], <MyTasksPage onOpenTaskDetail={vi.fn()} onOpenCreateTask={vi.fn()} />,
    );
    await screen.findByText(/ออกแบบ DB และ API Architecture/);
    const card = container.querySelector<HTMLElement>('[data-task-id="t105"]')!;
    const first = container.querySelector<HTMLElement>('[data-task-id="t102"]')!;
    const status = container.querySelector<HTMLElement>('button[data-column="in_progress"]')!;
    const change = vi.spyOn(repo, 'updateTask');
    pointer('pointerdown', card, card);
    pointer('pointermove', card, first, 80);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('.kanban-drag-image')).toBeNull();
    expect(screen.getByLabelText('เรียงลำดับ')).toHaveValue('date');
    localStorage.setItem('taskflow.ui.u3.kanban.p1', JSON.stringify({ wip: 1 }));
    pointer('pointerdown', card, card);
    pointer('pointermove', card, status, 80);
    expect(status).toHaveAttribute('data-drop', 'blocked');
    pointer('pointerup', card, status, 80);
    pointer('pointerdown', card, card);
    pointer('pointermove', card, first, 80);
    pointer('pointerup', card, first, 80);
    expect(screen.getByLabelText('เรียงลำดับ')).toHaveValue('manual');
    expect(container.querySelector('[data-task-id]')).toHaveAttribute('data-task-id', 't105');
    expect(change).not.toHaveBeenCalled();
  });

  it('keeps the project and status filters when restoring a board and clears bulk selection', async () => {
    const user = userEvent.setup();
    const { container } = await mountWithUser('u3', ['/my-tasks'],
      <MyTasksPage onOpenTaskDetail={vi.fn()} onOpenCreateTask={vi.fn()} />,
    );
    await user.selectOptions(await screen.findByLabelText('กรองตามโปรเจค'), 'p1');
    await user.click(screen.getByRole('button', { name: 'กำลังทำ (2)' }));
    await user.click(screen.getByRole('button', { name: 'บอร์ด' }));
    expect(screen.getByLabelText('จัดกลุ่ม')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'บันทึกมุมมอง' }));
    await user.click(screen.getByRole('checkbox', { name: /เลือก ออกแบบ DB/ }));
    expect(screen.getByText('เลือก 1 งาน')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));
    expect(screen.queryByText('เลือก 1 งาน')).toBeNull();
    await user.click(screen.getByRole('button', { name: /บอร์ด.*กำลังทำ.*Mobile Banking/ }));
    expect(screen.getByRole('button', { name: 'บอร์ด', pressed: true })).toBeVisible();
    expect(screen.getByLabelText('กรองตามโปรเจค')).toHaveValue('p1');
    expect(container.querySelectorAll('[data-task-id]')).toHaveLength(2);
  });

  it('MyTasksPage lists only current user tasks and honors ?filter=overdue query param', async () => {
    const user = userEvent.setup();
    await mountWithUser(
      'u3',
      ['/my-tasks?filter=overdue'],
      <MyTasksPage onOpenTaskDetail={vi.fn()} onOpenCreateTask={vi.fn()} />,
    );

    // t102 is u3's overdue task; t101 is completed; t104 belongs to u4
    expect(await screen.findByText(/ออกแบบ DB และ API Architecture/)).toBeInTheDocument();
    expect(screen.getByLabelText('จัดกลุ่ม')).toBeVisible();
    expect(screen.getByLabelText('เรียงลำดับ')).toBeVisible();
    await user.selectOptions(screen.getByLabelText('กรองตามโปรเจค'), 'p3');
    expect(screen.queryByText(/ออกแบบ DB และ API Architecture/)).toBeNull();
    await user.click(screen.getByRole('button', { name: /ล้างตัวกรอง/ }));
    expect(screen.getByLabelText('กรองตามโปรเจค')).toHaveValue('all');
    await user.click(screen.getByRole('button', { name: /เลยกำหนด \(/ }));
    await user.click(screen.getByRole('button',{name:'ตาราง'}));
    expect(screen.getByRole('table')).toBeVisible();
    expect(screen.queryByLabelText(/กำหนดส่งของ/)).toBeNull();
    await user.click(screen.getByRole('button',{name:'รายการ'}));
    expect(screen.queryByText(/วิเคราะห์ Requirement หน้า UX\/UI ใหม่/)).not.toBeInTheDocument();
    expect(screen.queryByText(/ทดสอบการเชื่อมต่อ Payment Gateway/)).not.toBeInTheDocument();

    // Switching to "ทั้งหมด" shows u3's completed & upcoming tasks too, still excluding u4's t104
    await user.click(screen.getByRole('button', { name: /ทั้งหมด/ }));
    expect(await screen.findByText(/วิเคราะห์ Requirement หน้า UX\/UI ใหม่/)).toBeInTheDocument();
    expect(screen.queryByText(/ทดสอบการเชื่อมต่อ Payment Gateway/)).not.toBeInTheDocument();
  });

  it('ProjectsOverviewPage hides create/manage buttons for Staff and shows only visible projects', async () => {
    const { unmount } = await mountWithUser(
      'u3',
      ['/projects'],
      <ProjectsOverviewPage onOpenCreateProject={vi.fn()} onOpenEditProject={vi.fn()} />,
    );

    expect(await screen.findByText(/ปรับปรุงระบบ Mobile Banking 3.0/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Excel/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'พอร์ตโฟลิโอ' })).toBeNull();
    expect(screen.queryByRole('button', { name: /แก้ไขโปรเจค|ลบโปรเจค/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /สิทธิ์แก้ไข .*Mobile Banking/ }));
    expect(screen.getByText(/เจ้าหน้าที่แก้ไขข้อมูลโปรเจคไม่ได้/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'ตาราง' }));
    expect(screen.queryByRole('button', { name: /แก้ไขโปรเจค|ลบโปรเจค/ })).toBeNull();
    expect(screen.queryByText(/พัฒนาระบบ AI Chatbot บริการลูกค้า/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /สร้างโปรเจคใหม่/i })).not.toBeInTheDocument();
    expect(screen.queryByTitle(/ลบโปรเจค/)).not.toBeInTheDocument();
    unmount();

    await mountWithUser(
      'u2',
      ['/projects'],
      <ProjectsOverviewPage onOpenCreateProject={vi.fn()} onOpenEditProject={vi.fn()} />,
    );
    expect(await screen.findByRole('button', { name: /สร้างโปรเจคใหม่/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ส่งออก Excel' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'นำเข้า Excel' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'ตาราง' }));
    const table = screen.getByRole('table', { name: 'ตารางโปรเจค' });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(5);
    expect(within(table).getAllByRole('rowheader')).toHaveLength(2);
    expect(within(table).getByRole('button', { name: /แก้ไขโปรเจค .*Mobile Banking/ })).toHaveTextContent('แก้ไขโปรเจค');
    expect(within(table).getByRole('button', { name: /ลบโปรเจค .*Mobile Banking/ })).toBeVisible();
    expect(within(table).getByRole('link', { name: /Mobile Banking/ })).toHaveAttribute('href', '/projects/p1');
    expect(screen.getByRole('button', { name: 'ส่งออก Excel' })).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'นำเข้า Excel' }));
    expect(await screen.findByText('นำเข้าโปรเจคจาก Excel หรือ Google Sheets')).toBeVisible();
  });

  it('keeps status dragging disabled for executives but allows assignment through the mobile tray', async () => {
    const personal = await mountWithUser('u3', ['/my-tasks'],
      <MyTasksPage onOpenTaskDetail={vi.fn()} onOpenCreateTask={vi.fn()} />, true);
    await screen.findByText(/ออกแบบ DB และ API Architecture/);
    expect(personal.container.querySelector('[data-task-id="t105"]')).toHaveAttribute('data-movable', 'false');
    personal.unmount();
    const { repo } = await mountWithUser('u3', ['/projects/p1'], (
      <Routes><Route path="/projects/:projectId" element={
        <ProjectWorkspacePage onOpenCreateTask={vi.fn()} onOpenTaskDetail={vi.fn()}
          onOpenEditProject={vi.fn()} onOpenMembers={vi.fn()} />
      } /></Routes>
    ), true);
    expect(await screen.findByTestId('kanban-card-t103')).toHaveAttribute('data-movable', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'มอบหมายงาน' }));
    const card = screen.getByTestId('assign-card-t103');
    const selector = within(card).getByRole('combobox');
    pointer('pointerdown', selector, selector, 0);
    pointer('pointermove', selector, selector);
    expect(document.querySelector('.kanban-drag-image')).toBeNull();
    pointer('pointerup', selector, selector);

    const description = within(card).getByText(/รองรับ Dashboard/);
    pointer('pointerdown', description, description, 0);
    pointer('pointermove', description, description);
    const preview = document.querySelector<HTMLElement>('.kanban-drag-image')!;
    expect(preview).toHaveClass('assignment-card');
    expect(preview).toHaveTextContent('พัฒนาหน้าแรก Mobile Banking');
    expect(preview).toHaveTextContent('รองรับ Dashboard');
    expect(preview).toHaveTextContent('กำลังทำ');
    expect(preview).toHaveTextContent('สูง');
    expect(preview.querySelector('select')).toHaveValue('u3');
    expect(preview).toHaveAttribute('aria-hidden', 'true');
    expect(preview).not.toHaveAttribute('data-task-id');
    expect(card).toHaveAttribute('data-drag-origin');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(preview).not.toBeInTheDocument();
    expect(card).not.toHaveAttribute('data-drag-origin');
    expect((await repo.loadAll()).tasks.find(t => t.id === 't103')?.assigneeId).toBe('u3');

    const grip = card.querySelector<HTMLElement>('[data-grip]')!;
    pointer('pointerdown', grip, grip, 0);
    pointer('pointermove', grip, grip);
    const tray = document.querySelector<HTMLElement>('[data-drag-tray] [data-drop-id=""]')!;
    expect(tray).toBeInTheDocument();
    pointer('pointerup', grip, tray);
    await waitFor(async () => expect((await repo.loadAll()).tasks.find(t => t.id === 't103')?.assigneeId).toBe(''));
    expect(document.querySelector('[data-drag-tray]')).toBeNull();
    expect(document.querySelector('.kanban-drag-image')).toBeNull();
  });

  it('inserts a card between two cards across columns and reorders within the same module', async () => {
    const { repo } = await mountWithUser('u1', ['/projects/p1'], (
      <Routes>
        <Route path="/projects/:projectId" element={
          <ProjectWorkspacePage onOpenCreateTask={vi.fn()} onOpenTaskDetail={vi.fn()}
            onOpenEditProject={vi.fn()} onOpenMembers={vi.fn()} />
        } />
      </Routes>
    ));
    const column = await screen.findByTestId('kanban-col-in_progress');
    expect(within(column).getByText('ไม่ได้ระบุ Module')).toBeInTheDocument();
    const order = () => Array.from(column.querySelectorAll<HTMLElement>('[data-task-id]'), card => card.dataset.taskId);
    const card = (id: string) => screen.getByTestId('kanban-card-' + id);
    const drag = (id: string, before: string) => {
      pointer('pointerdown', card(id), card(id), 0);
      pointer('pointermove', card(id), card(before));
      expect(card(before)).toHaveAttribute('data-insert', 'before');
      pointer('pointerup', card(id), card(before));
      expect(document.querySelector('.kanban-drag-image')).toBeNull();
      expect(card(before)).not.toHaveAttribute('data-insert');
    };
    expect(order()).toEqual(['t102', 't103']);
    drag('t105', 't103');
    await waitFor(() => expect(order()).toEqual(['t102', 't105', 't103']));
    drag('t103', 't102');
    await waitFor(() => expect(order()).toEqual(['t103', 't102', 't105']));
    expect((await repo.loadAll()).tasks.find(task => task.id === 't103')?.kanbanOrder).toBe(0);

    // The bottom half of a card is an insert-after target, including at the end.
    pointer('pointerdown', card('t103'), card('t103'), 0);
    pointer('pointermove', card('t103'), card('t105'), 50, 100);
    expect(card('t105')).toHaveAttribute('data-insert', 'after');
    pointer('pointerup', card('t103'), card('t105'), 50, 100);
    await waitFor(() => expect(order()).toEqual(['t102', 't105', 't103']));
  });

  it('ProjectWorkspacePage enforces Kanban Staff completed lock, Supervisor inline approve, and isolated Timeline/Calendar state', async () => {
    const user = userEvent.setup();

    // 1. Staff view of p1 Kanban
    const { unmount } = await mountWithUser(
      'u3',
      ['/projects/p1'],
      <Routes>
        <Route
          path="/projects/:projectId"
          element={
            <ProjectWorkspacePage
              onOpenCreateTask={vi.fn()}
              onOpenTaskDetail={vi.fn()}
              onOpenEditProject={vi.fn()}
              onOpenMembers={vi.fn()}
            />
          }
        />
      </Routes>,
    );

    const completedCard = await screen.findByTestId('kanban-card-t101');
    const tabs = within(screen.getByRole('group', { name: 'มุมมองโปรเจกต์' }));
    expect(tabs.getByRole('button', { name: 'บอร์ด' })).toHaveAttribute('aria-pressed', 'true');
    expect(tabs.queryByRole('button', { name: 'มอบหมายงาน' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'แก้ไขโปรเจค' })).toBeNull();
    const inProgressCard = screen.getByTestId('kanban-card-t102');
    expect(completedCard).toHaveAttribute('data-movable', 'false');
    expect(inProgressCard).toHaveAttribute('data-movable', 'true');
    expect(inProgressCard).toHaveAttribute('draggable', 'false');
    expect(fireEvent.dragStart(inProgressCard)).toBe(false);
    pointer('pointerdown', inProgressCard, inProgressCard, 10, 15);
    pointer('pointermove', inProgressCard, inProgressCard, 12, 16);
    expect(document.querySelector('.kanban-drag-image')).toBeNull();
    pointer('pointermove', inProgressCard, inProgressCard, 110, 215);
    expect(document.querySelectorAll('.kanban-drag-image')).toHaveLength(1);
    const image = document.querySelector<HTMLElement>('.kanban-drag-image')!;
    expect(image.textContent).toBe(inProgressCard.textContent);
    expect(image.querySelector('h5')).toHaveTextContent('ออกแบบ DB และ API Architecture');
    expect(image).toHaveAttribute('aria-hidden', 'true');
    expect(inProgressCard).toHaveClass('is-dragging');
    expect(image.style.translate).toBe('100px 200px');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(inProgressCard).not.toHaveClass('is-dragging');
    await waitFor(() => expect(image).not.toBeInTheDocument());

    // Dropping Staff task onto completed column triggers warning toast and does not complete
    const completedCol = screen.getByTestId('kanban-col-completed');
    pointer('pointerdown', inProgressCard, inProgressCard, 0);
    pointer('pointermove', inProgressCard, completedCol);
    pointer('pointerup', inProgressCard, completedCol);
    expect(await screen.findByText(/ไม่สามารถย้ายงานไป "เสร็จสิ้น"/)).toBeInTheDocument();

    // Switching to Timeline & clicking Zoom/Next Month stays on /projects/p1 (fixes design.html leak!)
    await user.click(screen.getByRole('button', { name: /ไทม์ไลน์/ }));
    await user.click(screen.getByRole('button', { name: 'กว้าง' }));
    await user.click(screen.getByRole('button', { name: /เดือนถัดไป/i }));
    expect(screen.getByTestId('loc')).toHaveTextContent('/projects/p1');
    unmount();

    // 2. Supervisor inline approve on Review card
    const { repo } = await mountWithUser(
      'u2',
      ['/projects/p1'],
      <Routes>
        <Route
          path="/projects/:projectId"
          element={
            <ProjectWorkspacePage
              onOpenCreateTask={vi.fn()}
              onOpenTaskDetail={vi.fn()}
              onOpenEditProject={vi.fn()}
              onOpenMembers={vi.fn()}
            />
          }
        />
      </Routes>,
    );

    const approveBtn = await screen.findByRole('button', { name: /^อนุมัติ$/ });
    const progress = screen.getByRole('progressbar', { name: 'ความคืบหน้าโปรเจกต์' });
    expect(progress).toHaveAttribute('value', '20');
    expect(screen.getByRole('button', { name: 'แก้ไขโปรเจค' })).toHaveTextContent('แก้ไข');
    await user.click(approveBtn);
    await waitFor(async () => {
      const snap = await repo.loadAll();
      expect(snap.tasks.find((t) => t.id === 't104')?.status).toBe('completed');
      expect(progress).toHaveAttribute('value', '40');
    });
  });

  it('MyTasksPage resets overdue filter back to all when navigating back to /my-tasks without query param (Important #5)', async () => {
    const user = userEvent.setup();
    const { Link } = await import('react-router-dom');

    await mountWithUser(
      'u3',
      ['/my-tasks?filter=overdue'],
      <>
        <Link to="/my-tasks">ไปงานของฉันทั้งหมด</Link>
        <MyTasksPage onOpenTaskDetail={vi.fn()} onOpenCreateTask={vi.fn()} />
      </>,
    );

    expect(await screen.findByText(/ออกแบบ DB และ API Architecture/)).toBeInTheDocument();
    expect(screen.queryByText(/วิเคราะห์ Requirement หน้า UX\/UI ใหม่/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'ไปงานของฉันทั้งหมด' }));
    expect(await screen.findByText(/วิเคราะห์ Requirement หน้า UX\/UI ใหม่/)).toBeInTheDocument();
  });

  it('TaskListTable requires confirmation before permanently deleting a task (Important #7)', async () => {
    const user = userEvent.setup();
    const { repo } = await mountWithUser(
      'u2',
      ['/projects/p1'],
      <Routes>
        <Route
          path="/projects/:projectId"
          element={
            <ProjectWorkspacePage
              onOpenCreateTask={vi.fn()}
              onOpenTaskDetail={vi.fn()}
              onOpenEditProject={vi.fn()}
              onOpenMembers={vi.fn()}
            />
          }
        />
      </Routes>,
    );

    await user.click(await screen.findByRole('button', { name: /รายการ/ }));
    const search = screen.getByRole('searchbox', { name: 'ค้นหารายการงาน' });
    await user.type(search, 'API Documentation');
    expect(screen.getByText('จัดทำเอกสาร API Documentation')).toBeInTheDocument();
    expect(screen.queryByText('วิเคราะห์ Requirement หน้า UX/UI ใหม่')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'ล้างคำค้นหา' }));
    await user.click(await screen.findByRole('button', { name: /ลบงาน จัดทำเอกสาร API Documentation/ }));

    // Task must NOT be deleted immediately without confirming!
    expect((await repo.loadAll()).tasks.some((t) => t.id === 't105')).toBe(true);
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /ยืนยันลบงาน/ }));

    await waitFor(async () => {
      expect((await repo.loadAll()).tasks.some((t) => t.id === 't105')).toBe(false);
    });
  });
});
