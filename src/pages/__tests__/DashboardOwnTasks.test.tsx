import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LocalStorageRepository } from '../../services/workspaceRepository';
import { LocalAuthService } from '../../services/authService';
import { ToastProvider } from '../../state/ToastContext';
import { AuthProvider } from '../../state/AuthContext';
import { WorkspaceProvider } from '../../state/WorkspaceContext';
import { DashboardPage } from '../DashboardPage';

async function mountDashboard(userId: string) {
  localStorage.clear();
  const repo = new LocalStorageRepository(() => '2026-11-20');
  const auth = new LocalAuthService(repo);
  await auth.loginAsDemoUser(userId);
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
}

const kpi = (id: string) => screen.getByTestId(`kpi-${id}`).textContent ?? '';
const count = (id: string) => kpi(id).match(/\d+/)?.[0];

describe('DashboardPage counts only the signed-in person\'s own work', () => {
  // The sample data is dated from 2026-11-20, so today must be that day too.
  beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-20T10:00:00')); });
  afterEach(() => vi.useRealTimers());

  it('staff: own tasks, own projects, own overdue', async () => {
    // u3 owns t101 t102 t103 t105 (p1) and t301 t304 (p3); t101 and t301 are completed; t102 is overdue.
    await mountDashboard('u3');
    expect(count('projects')).toBe('2');
    expect(count('tasks')).toBe('6');
    expect(kpi('tasks')).toContain('เสร็จแล้ว 2 งาน');
    expect(count('review')).toBe('0');
    expect(count('overdue')).toBe('1');
  });

  it('supervisor: own tasks only, but still sees the team reviews waiting for their approval', async () => {
    // u2 owns only t202 (p2). t104 in p1 (u2 supervises) waits for review; t302 is in p3, which u2 does not supervise.
    await mountDashboard('u2');
    expect(count('projects')).toBe('2');
    expect(count('tasks')).toBe('1');
    expect(count('review')).toBe('1');
    expect(count('overdue')).toBe('0');
  });

  it('admin: own tasks and projects only, reviews from every project they can approve', async () => {
    // u1 owns t303 and is a member of p3 only; admins can approve t104 and t302.
    await mountDashboard('u1');
    expect(count('projects')).toBe('1');
    expect(count('tasks')).toBe('1');
    expect(screen.getByRole('link', { name: /7 วันถัดไป 1/ })).toHaveAttribute('href', '/my-tasks?filter=week');
    expect(screen.getByRole('link', { name: /ครบกำหนดวันนี้ 0/ })).toHaveAttribute('href', '/my-tasks?filter=today');
    expect(count('review')).toBe('2');
    expect(count('overdue')).toBe('0');
  });
});
