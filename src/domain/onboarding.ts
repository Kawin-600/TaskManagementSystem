import type { Project, Task, User, UserRole } from '../types/models';
import { canAccessAdmin, canCreateProject, canViewProject, participatesInTask } from './rbac';

export interface OnboardingStep {
  id: string;
  label: string;
  description?: string;
  done: boolean;
  href?: string;
}

export interface OnboardingContext {
  userCount?: number;
  notificationsConnected?: boolean;
  visitedMyTasks?: boolean;
}

export interface OnboardingStorageState {
  welcomeSeen: boolean;
  dismissed: boolean;
  visitedMyTasks?: boolean;
  notificationsConnected?: boolean;
}

export interface RoleWelcomeInfo {
  summary: string;
  highlights: string[];
}

export const ONBOARDING_UPDATED_EVENT = 'taskflow:onboarding-updated';

export function getOnboardingStorageKey(userId: string): string {
  return `taskflow.onboarding.${userId}`;
}

export function readOnboardingState(userId: string): OnboardingStorageState {
  try {
    const raw = localStorage.getItem(getOnboardingStorageKey(userId));
    if (!raw) return { welcomeSeen: false, dismissed: false };
    const parsed = JSON.parse(raw) as Partial<OnboardingStorageState> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { welcomeSeen: false, dismissed: false };
    }
    return {
      welcomeSeen: parsed.welcomeSeen === true,
      dismissed: parsed.dismissed === true,
      visitedMyTasks: parsed.visitedMyTasks === true ? true : undefined,
      notificationsConnected: parsed.notificationsConnected === true ? true : undefined,
    };
  } catch {
    return { welcomeSeen: false, dismissed: false };
  }
}

export function writeOnboardingState(userId: string, state: OnboardingStorageState): void {
  try {
    localStorage.setItem(getOnboardingStorageKey(userId), JSON.stringify(state));
    window.dispatchEvent(new CustomEvent(ONBOARDING_UPDATED_EVENT, { detail: { userId } }));
  } catch {
    // Ignore storage errors (e.g. private browsing quota exceeded)
  }
}

export function updateOnboardingState(
  userId: string,
  patch: Partial<OnboardingStorageState>,
): OnboardingStorageState {
  const next: OnboardingStorageState = {
    ...readOnboardingState(userId),
    ...patch,
  };
  writeOnboardingState(userId, next);
  return next;
}

export function hasSavedNotificationPreferences(userId: string): boolean {
  try {
    return localStorage.getItem(`taskflow.telegramPreferences.${userId}`) !== null;
  } catch {
    return false;
  }
}

export function getOnboardingSteps(
  user: User,
  projects: Project[],
  tasks: Task[],
  context: OnboardingContext = {},
): OnboardingStep[] {
  const visibleProjects = projects.filter((project) => canViewProject(user, project));
  const visibleProjectIds = new Set(visibleProjects.map((project) => project.id));
  const visibleTasks = tasks.filter((task) => visibleProjectIds.has(task.projectId));

  const hasProject = visibleProjects.length > 0;
  const firstProjectHref = visibleProjects[0] ? `/projects/${visibleProjects[0].id}` : '/projects';

  if (user.role === 'admin' || user.role === 'executive') {
    const hasOtherMemberInProjects = visibleProjects.some(
      (project) =>
        project.memberIds.some((id) => id !== user.id) ||
        (Boolean(project.supervisorId) && project.supervisorId !== user.id),
    );
    const hasInvitedMembers =
      (context.userCount !== undefined && context.userCount > 1) || hasOtherMemberInProjects;

    return [
      {
        id: 'create-project',
        label: 'สร้างโปรเจคแรก',
        done: canCreateProject(user) && hasProject,
        href: '/projects',
      },
      {
        id: 'invite-members',
        label: 'เชิญสมาชิกเข้าทีม',
        done: hasInvitedMembers,
        href: canAccessAdmin(user) ? '/admin/invites' : '/admin/users',
      },
      {
        id: 'connect-notifications',
        label: 'เชื่อม Telegram / LINE',
        done: Boolean(context.notificationsConnected),
        href: canAccessAdmin(user) ? '/admin/telegram' : '/settings/telegram',
      },
      {
        id: 'create-task',
        label: 'สร้างงานแรก',
        done: visibleTasks.length > 0,
        href: firstProjectHref,
      },
    ];
  }

  if (user.role === 'supervisor') {
    const hasAddedMembers = visibleProjects.some((project) =>
      project.memberIds.some((id) => id !== user.id),
    );
    const hasAssignedTask = visibleTasks.some((task) => Boolean(task.assigneeId));

    return [
      {
        id: 'create-project',
        label: 'สร้างโปรเจคแรก',
        done: canCreateProject(user) && hasProject,
        href: '/projects',
      },
      {
        id: 'add-members',
        label: 'เพิ่มสมาชิกเข้าโปรเจค',
        done: hasAddedMembers,
        href: firstProjectHref,
      },
      {
        id: 'assign-task',
        label: 'มอบหมายงานแรก',
        done: hasAssignedTask,
        href: firstProjectHref,
      },
    ];
  }

  const hasOpenedOrProgressedTasks =
    Boolean(context.visitedMyTasks) ||
    visibleTasks.some(
      (task) =>
        participatesInTask(task, user.id) &&
        (task.status !== 'todo' || task.comments.some((comment) => comment.userId === user.id)),
    );

  return [
    {
      id: 'join-project',
      label: 'ได้รับเพิ่มเข้าโปรเจค',
      description: hasProject
        ? undefined
        : 'ยังไม่มีโปรเจคที่เข้าร่วม กรุณารอหัวหน้างาน (Supervisor) หรือ Admin เพิ่มคุณเข้าโปรเจค',
      done: hasProject,
      href: hasProject ? '/projects' : undefined,
    },
    {
      id: 'open-my-tasks',
      label: 'เปิดหน้า "งานของฉัน"',
      done: hasOpenedOrProgressedTasks,
      href: '/my-tasks',
    },
  ];
}

const ROLE_WELCOME_INFO: Record<UserRole, RoleWelcomeInfo> = {
  admin: {
    summary:
      'คุณมีสิทธิ์ผู้ดูแลระบบเต็มรูปแบบ สามารถสร้างและดูแลทุกโปรเจค เชิญสมาชิกเข้าทีม กำหนดสิทธิ์การใช้งาน และตั้งค่าบอทแจ้งเตือน Telegram / LINE',
    highlights: [
      'สร้างโปรเจคและติดตามภาพรวมงานของทุกทีมในระบบ',
      'ส่งรหัสเชิญทางอีเมล (Invite ID) และจัดการบทบาทผู้ใช้งาน',
      'เชื่อมต่อบอทกลุ่ม Telegram / LINE เพื่อแจ้งเตือนและสรุปงานอัตโนมัติ',
    ],
  },
  executive: {
    summary:
      'คุณสามารถดูภาพรวมทุกโปรเจคในองค์กร สร้างโปรเจค มอบหมายงาน และบริหารจัดการรายชื่อผู้ใช้งาน',
    highlights: [
      'ติดตามความคืบหน้าและภาระงานของทุกโปรเจคแบบเรียลไทม์',
      'สร้างโปรเจคใหม่ เพิ่มผู้ใช้งาน และมอบหมายงานให้ทีม',
      'ตั้งค่าการแจ้งเตือนส่วนตัวผ่าน Telegram / LINE เพื่อไม่พลาดงานสำคัญ',
    ],
  },
  supervisor: {
    summary:
      'คุณสามารถสร้างโปรเจค เพิ่มสมาชิกเข้าทีม มอบหมายงาน และตรวจสอบอนุมัติงานที่ทีมส่งเข้ามาได้',
    highlights: [
      'สร้างโปรเจคและเพิ่มสมาชิกที่รับผิดชอบในแต่ละโปรเจค',
      'มอบหมายงาน กำหนดวันส่ง และติดตามผ่าน Kanban / List / Timeline',
      'ตรวจสอบ อนุมัติ หรือส่งกลับแก้ไขงานที่อยู่ในสถานะรอตรวจสอบ',
    ],
  },
  staff: {
    summary:
      'คุณสามารถติดตามงานที่ได้รับมอบหมาย อัปเดตความคืบหน้า ส่งงานให้หัวหน้าตรวจสอบ และสื่อสารในแต่ละงานได้ทันที',
    highlights: [
      'ดูรายการงานและวันกำหนดส่งทั้งหมดของคุณได้ที่หน้า "งานของฉัน"',
      'อัปเดตสถานะงานและส่งงานเพื่อรอหัวหน้างานตรวจสอบ',
      'เชื่อมต่อการแจ้งเตือนส่วนตัว Telegram / LINE เพื่อรับแจ้งเตือนงานใหม่',
    ],
  },
};

export function getRoleWelcomeInfo(role: UserRole): RoleWelcomeInfo {
  return ROLE_WELCOME_INFO[role];
}
