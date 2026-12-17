import { describe, it, expect, beforeEach } from 'vitest';
import type { Project, Task, User } from '../../types/models';
import {
  getOnboardingSteps,
  getOnboardingStorageKey,
  readOnboardingState,
  updateOnboardingState,
} from '../onboarding';

const admin: User = {
  id: 'u1',
  name: 'นพดล ใจดี',
  email: 'admin@taskflow.local',
  role: 'admin',
  avatar: 'นพ',
  color: 'purple',
};

const executive: User = {
  id: 'u5',
  name: 'ธนากร ผู้บริหาร',
  email: 'exec@taskflow.local',
  role: 'executive',
  avatar: 'ธน',
  color: 'sky',
};

const supervisor: User = {
  id: 'u2',
  name: 'วิภาวดี รักงาน',
  email: 'supervisor@taskflow.local',
  role: 'supervisor',
  avatar: 'วิ',
  color: 'indigo',
};

const staff: User = {
  id: 'u3',
  name: 'กิตติพงษ์ ขยันยิ่ง',
  email: 'kittipong@taskflow.local',
  role: 'staff',
  avatar: 'กต',
  color: 'emerald',
};

const makeProject = (overrides: Partial<Project> = {}): Project => ({
  id: 'p1',
  name: 'Mobile Banking',
  description: '',
  color: '#4f46e5',
  supervisorId: 'u2',
  memberIds: ['u2', 'u3'],
  ...overrides,
});

const makeTask = (overrides: Partial<Task> = {}): Task => ({
  id: 't1',
  projectId: 'p1',
  title: 'งานทดสอบ',
  description: '',
  assigneeId: 'u3',
  status: 'todo',
  priority: 'medium',
  startDate: '2026-11-10',
  dueDate: '2026-11-22',
  createdAt: '2026-11-10',
  comments: [],
  ...overrides,
});

describe('getOnboardingSteps', () => {
  it('returns 4 admin steps (not done -> done) with AdminInvitesPage and Telegram/LINE links', () => {
    const emptySteps = getOnboardingSteps(admin, [], []);
    expect(emptySteps.map((s) => s.id)).toEqual([
      'create-project',
      'invite-members',
      'connect-notifications',
      'create-task',
    ]);
    expect(emptySteps.every((s) => s.done === false)).toBe(true);
    expect(emptySteps.find((s) => s.id === 'invite-members')?.href).toBe('/admin/invites');
    expect(emptySteps.find((s) => s.id === 'connect-notifications')?.href).toBe('/admin/telegram');

    const soloProject = makeProject({ id: 'p-solo', supervisorId: admin.id, memberIds: [admin.id] });
    const partialSteps = getOnboardingSteps(admin, [soloProject], []);
    expect(partialSteps.map((s) => s.done)).toEqual([true, false, false, false]);

    const fullSteps = getOnboardingSteps(
      admin,
      [makeProject()],
      [makeTask()],
      { userCount: 3, notificationsConnected: true },
    );
    expect(fullSteps.map((s) => s.done)).toEqual([true, true, true, true]);
  });

  it('returns 4 executive steps (not done -> done) using accessible routes', () => {
    const emptySteps = getOnboardingSteps(executive, [], []);
    expect(emptySteps.map((s) => s.id)).toEqual([
      'create-project',
      'invite-members',
      'connect-notifications',
      'create-task',
    ]);
    expect(emptySteps.every((s) => s.done === false)).toBe(true);
    expect(emptySteps.find((s) => s.id === 'invite-members')?.href).toBe('/admin/users');
    expect(emptySteps.find((s) => s.id === 'connect-notifications')?.href).toBe('/settings/telegram');

    const fullSteps = getOnboardingSteps(
      executive,
      [makeProject({ supervisorId: executive.id, memberIds: [executive.id, staff.id] })],
      [makeTask()],
      { notificationsConnected: true },
    );
    expect(fullSteps.every((s) => s.done === true)).toBe(true);
  });

  it('returns 3 supervisor steps respecting canViewProject for hidden projects', () => {
    const hiddenProject = makeProject({
      id: 'p-hidden',
      supervisorId: admin.id,
      memberIds: [admin.id, staff.id],
    });
    const hiddenTask = makeTask({ projectId: 'p-hidden', assigneeId: staff.id });

    const withHiddenOnly = getOnboardingSteps(supervisor, [hiddenProject], [hiddenTask]);
    expect(withHiddenOnly.map((s) => s.id)).toEqual([
      'create-project',
      'add-members',
      'assign-task',
    ]);
    expect(withHiddenOnly.map((s) => s.done)).toEqual([false, false, false]);

    const soloProject = makeProject({ supervisorId: supervisor.id, memberIds: [supervisor.id] });
    expect(getOnboardingSteps(supervisor, [soloProject], []).map((s) => s.done)).toEqual([
      true,
      false,
      false,
    ]);

    const projectWithMember = makeProject({
      supervisorId: supervisor.id,
      memberIds: [supervisor.id, staff.id],
    });
    const unassignedTask = makeTask({ assigneeId: '' });
    expect(
      getOnboardingSteps(supervisor, [projectWithMember], [unassignedTask]).map((s) => s.done),
    ).toEqual([true, true, false]);

    const assignedTask = makeTask({ assigneeId: staff.id });
    expect(
      getOnboardingSteps(supervisor, [projectWithMember], [assignedTask]).map((s) => s.done),
    ).toEqual([true, true, true]);
  });

  it('returns 2 staff steps with waiting hint when not in any visible project', () => {
    const hiddenProject = makeProject({
      id: 'p-hidden',
      supervisorId: supervisor.id,
      memberIds: [supervisor.id],
    });

    const withoutProject = getOnboardingSteps(staff, [hiddenProject], []);
    expect(withoutProject.map((s) => s.id)).toEqual(['join-project', 'open-my-tasks']);
    expect(withoutProject.map((s) => s.done)).toEqual([false, false]);
    expect(withoutProject[0].description).toContain('หัวหน้างาน');
    expect(withoutProject[0].description).toContain('Admin');
    expect(withoutProject[0].href).toBeUndefined();

    const joinedProject = makeProject({ memberIds: [supervisor.id, staff.id] });
    const todoTask = makeTask({ assigneeId: staff.id, status: 'todo' });
    const joinedOnly = getOnboardingSteps(staff, [joinedProject], [todoTask]);
    expect(joinedOnly.map((s) => s.done)).toEqual([true, false]);
    expect(joinedOnly[0].description).toBeUndefined();
    expect(joinedOnly[0].href).toBe('/projects');

    const visitedSteps = getOnboardingSteps(staff, [joinedProject], [todoTask], {
      visitedMyTasks: true,
    });
    expect(visitedSteps.map((s) => s.done)).toEqual([true, true]);

    const progressedTask = makeTask({ assigneeId: staff.id, status: 'in_progress' });
    const progressedSteps = getOnboardingSteps(staff, [joinedProject], [progressedTask]);
    expect(progressedSteps.map((s) => s.done)).toEqual([true, true]);
  });
});

describe('onboarding localStorage state', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('stores welcomeSeen and dismissed per user.id and recovers from invalid JSON', () => {
    expect(readOnboardingState('u1')).toEqual({ welcomeSeen: false, dismissed: false });

    updateOnboardingState('u1', { welcomeSeen: true });
    expect(readOnboardingState('u1')).toEqual({ welcomeSeen: true, dismissed: false });
    expect(readOnboardingState('u2')).toEqual({ welcomeSeen: false, dismissed: false });

    updateOnboardingState('u1', { dismissed: true });
    expect(readOnboardingState('u1')).toEqual({ welcomeSeen: true, dismissed: true });

    localStorage.setItem(getOnboardingStorageKey('u3'), '{broken json');
    expect(readOnboardingState('u3')).toEqual({ welcomeSeen: false, dismissed: false });
  });
});
