import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocalStorageRepository } from '../../services/workspaceRepository';
import { LocalAuthService } from '../../services/authService';
import { ToastProvider } from '../../state/ToastContext';
import { AuthProvider } from '../../state/AuthContext';
import { WorkspaceProvider } from '../../state/WorkspaceContext';
import { DashboardPage } from '../DashboardPage';

async function mountDashboard(userId: string, prepare?: (repo: LocalStorageRepository) => Promise<void>) {
  localStorage.clear();
  const repo = new LocalStorageRepository(() => '2026-11-20');
  const auth = new LocalAuthService(repo);
  await auth.loginAsDemoUser(userId);
  await prepare?.(repo);
  render(
    <MemoryRouter>
      <ToastProvider>
        <AuthProvider authService={auth}>
          <WorkspaceProvider repository={repo}>
            <DashboardPage onOpenTaskDetail={() => {}} />
          </WorkspaceProvider>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
  await screen.findByTestId('kpi-projects');
  expect(screen.queryByText('แนวโน้มงานและการตรวจของทีม')).not.toBeInTheDocument();
}

const kpi = (id: string) => screen.getByTestId(`kpi-${id}`).textContent ?? '';
const count = (id: string) => kpi(id).match(/\d+/)?.[0];

describe("DashboardPage counts only the signed-in person's own work", () => {
  // The sample data is dated from 2026-11-20, so today must be that day too.
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-20T10:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  it('starts on today even with no deadlines, then lets the user switch days and return from the week', async () => {
    await mountDashboard('u1');
    const panel = within(screen.getByText('กำหนดส่งของฉัน').closest('section')!);
    const days = panel.getAllByRole('button', { name: /มี \d+ งาน/ });
    expect(days).toHaveLength(7);
    expect(days[0]).toHaveAttribute('aria-current', 'date');
    expect(days[0]).toHaveAttribute('aria-pressed', 'true');
    expect(panel.queryByText('สรุปเล่มรายงานวิจัยส่งผู้บริหาร')).toBeNull();
    fireEvent.click(days[6]);
    expect(days[0]).toHaveAttribute('aria-pressed', 'false');
    expect(panel.getByText('สรุปเล่มรายงานวิจัยส่งผู้บริหาร')).toBeVisible();
    fireEvent.click(panel.getByText('ดูทั้งสัปดาห์'));
    fireEvent.click(panel.getByText('กลับมาวันนี้'));
    expect(days[0]).toHaveAttribute('aria-pressed', 'true');
  });

  it('includes today and the last visible day, but excludes day eight and completed work', async () => {
    await mountDashboard('u3', async repo => {
      await repo.updateTask('t102', { dueDate: '2026-11-20' });
      await repo.updateTask('t103', { dueDate: '2026-11-26' });
      await repo.updateTask('t105', { dueDate: '2026-11-27' });
      await repo.updateTask('t101', { dueDate: '2026-11-20' });
    });
    const panel = within(screen.getByText('กำหนดส่งของฉัน').closest('section')!);
    fireEvent.click(panel.getByText('ดูทั้งสัปดาห์'));
    expect(panel.getByText('ออกแบบ DB และ API Architecture')).toBeVisible();
    expect(panel.getByText(/พัฒนาหน้าแรก Mobile Banking/)).toBeVisible();
    expect(panel.queryByText(/จัดทำเอกสาร API/)).toBeNull();
    expect(panel.queryByText(/วิเคราะห์ Requirement/)).toBeNull();
  });

  it('counts the actual sender separately from a participating collaborator', async () => {
    await mountDashboard('u1', async (repo) => {
      await repo.submitTask('t102', 'u1', 'ส่งงานเพื่อตรวจสอบ\nเอกสาร');
      await repo.updateTask('t303', { status: 'in_progress' });
      await repo.submitTask('t303', 'u3', 'ส่งงานเพื่อตรวจสอบ\nงานของทีม');
      await repo.submitTask('t103', 'u1', 'ส่งงานเพื่อตรวจสอบ\nงานที่สอง');
    });
    const sent = screen.getByRole('link', { name: /งานที่ฉันส่งตรวจ/ });
    expect(sent).toHaveAttribute('href', '/my-tasks?filter=submitted');
    expect(sent).toHaveTextContent('2');
  });

  it('staff: own tasks, own projects, own overdue', async () => {
    // u3 owns t101 t102 t103 t105 (p1) and t301 t304 (p3); t101 and t301 are completed; t102 is overdue.
    await mountDashboard('u3');
    expect(screen.getByRole('link', { name: /เช็กลิสต์/ })).toHaveAttribute('href', '/checklist');
    expect(screen.queryByText('รอฉันตรวจ')).toBeNull();
    expect(count('projects')).toBe('2');
    expect(count('tasks')).toBe('6');
    expect(kpi('tasks')).toContain('เสร็จแล้ว 2 งาน');
    expect(count('review')).toBe('0');
    expect(count('overdue')).toBe('1');
  });

  it('supervisor: own tasks only, but still sees the team reviews waiting for their approval', async () => {
    // u2 owns only t202 (p2). t104 in p1 (u2 supervises) waits for review; t302 is in p3, which u2 does not supervise.
    await mountDashboard('u2');
    expect(within(screen.getByTestId('kpi-review')).getByRole('heading', { name: /^รอตรวจ/ })).toBeVisible();
    expect(screen.getByText('ภาระงานของทีม')).toBeVisible();
    expect(count('projects')).toBe('2');
    expect(count('tasks')).toBe('1');
    expect(count('review')).toBe('1');
    expect(count('overdue')).toBe('0');
  });

  it('keeps the review link but frees up the panel when a supervisor has no reviews', async () => {
    await mountDashboard('u2', async repo => {
      await repo.updateTask('t104', { status: 'completed' });
    });
    const review = screen.getByRole('link', { name: /ตรวจครบแล้ว/ });
    expect(review).toHaveAttribute('href', '/drafts?queue=tasks');
    expect(review.closest('section')).toBeNull();
    expect(count('review')).toBe('0');
    expect(screen.getByRole('group', { name: 'สถานะงานของฉัน' })).toBeVisible();
  });

  it('executive: shows the review total without personal approval actions', async () => {
    await mountDashboard('demo-executive');
    expect(screen.getByText('ภาพรวมองค์กร')).toBeVisible();
    expect(screen.getByText('งานรอตรวจทั้งองค์กร')).toBeVisible();
    expect(screen.getByTestId('org-review')).toHaveTextContent('2');
    expect(screen.queryByText('รอฉันตรวจ')).toBeNull();
    expect(screen.queryByText('คิวตรวจงาน')).toBeNull();
    expect(count('tasks')).toBe('0');
  });

  it('admin: own tasks and projects only, reviews from every project they can approve', async () => {
    // u1 owns t303 and is a member of p3 only; admins can approve t104 and t302.
    await mountDashboard('u1');
    expect(screen.getByText('ภาพรวมองค์กร')).toBeVisible();
    expect(screen.getByText('งานที่ฉันส่งตรวจ')).toBeVisible();
    expect(count('projects')).toBe('1');
    expect(count('tasks')).toBe('1');
    expect(screen.getByRole('link', { name: /7 วันถัดไป 1/ })).toHaveAttribute(
      'href',
      '/my-tasks?filter=week',
    );
    expect(screen.getByRole('link', { name: /ครบกำหนดวันนี้ 0/ })).toHaveAttribute(
      'href',
      '/my-tasks?filter=today',
    );
    expect(count('review')).toBe('2');
    expect(count('overdue')).toBe('0');
  });
});
