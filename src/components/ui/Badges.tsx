import type { TaskPriority, TaskStatus, User, UserRole } from '../../types/models';

const STATUS_NAMES: Record<TaskStatus, string> = {
  todo: 'รอดำเนินการ',
  in_progress: 'กำลังทำ',
  review: 'รอตรวจสอบ',
  completed: 'เสร็จสิ้น',
};

const STATUS_STYLES: Record<TaskStatus, string> = {
  todo: 'bg-slate-50 text-slate-600 border-slate-200',
  in_progress: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  review: 'bg-amber-50 text-amber-700 border-amber-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const STATUS_DOTS: Record<TaskStatus, string> = {
  todo: 'bg-slate-400',
  in_progress: 'bg-indigo-500',
  review: 'bg-amber-500',
  completed: 'bg-emerald-500',
};

const PRIORITY_NAMES: Record<TaskPriority, string> = {
  low: 'ต่ำ',
  medium: 'ปานกลาง',
  high: 'สูง',
  urgent: 'ด่วนที่สุด',
};

const PRIORITY_STYLES: Record<TaskPriority, string> = {
  low: 'bg-transparent text-slate-500 ring-transparent',
  medium: 'bg-slate-50 text-slate-600 ring-slate-200',
  high: 'bg-amber-50 text-amber-700 ring-amber-200',
  urgent: 'bg-rose-50 text-rose-700 ring-rose-200',
};

const ROLE_NAMES: Record<UserRole, string> = {
  admin: 'Admin',
  supervisor: 'หัวหน้างาน',
  executive: 'ผู้บริหาร',
  staff: 'เจ้าหน้าที่',
};

const ROLE_STYLES: Record<UserRole, string> = {
  admin: 'bg-purple-100 text-purple-700 border-purple-200',
  supervisor: 'bg-indigo-100 text-indigo-700 border-indigo-200',
  executive: 'bg-sky-100 text-sky-700 border-sky-200',
  staff: 'bg-emerald-100 text-emerald-700 border-emerald-200',
};

const AVATAR_BG: Record<string, string> = {
  purple: 'bg-gradient-to-br from-purple-500 to-fuchsia-600',
  indigo: 'bg-gradient-to-br from-indigo-500 to-violet-600',
  emerald: 'bg-gradient-to-br from-emerald-500 to-teal-600',
  amber: 'bg-gradient-to-br from-amber-400 to-orange-500',
  rose: 'bg-gradient-to-br from-rose-500 to-pink-600',
  sky: 'bg-gradient-to-br from-sky-500 to-cyan-600',
};

export function getThaiStatusName(status: TaskStatus): string {
  return STATUS_NAMES[status];
}

export function getThaiRoleName(role: UserRole): string {
  return ROLE_NAMES[role];
}

export function StatusBadge({ status }: { status: TaskStatus }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium leading-4 ${STATUS_STYLES[status]}`}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STATUS_DOTS[status]}`} />
      {STATUS_NAMES[status]}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: TaskPriority }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium leading-4 ring-1 ring-inset ${PRIORITY_STYLES[priority]}`}
    >
      {PRIORITY_NAMES[priority]}
    </span>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${ROLE_STYLES[role]}`}
    >
      {ROLE_NAMES[role]}
    </span>
  );
}

export function AvatarGroup({ members, limit = 4 }: { members: User[]; limit?: number }) {
  if (!members.length) return null;
  const extra = members.length - limit;
  return (
    <span className="isolate inline-flex shrink-0 -space-x-1.5" role="img" aria-label={`สมาชิก ${members.length} คน`}>
      {members.slice(0, limit).map(member => (
        <span key={member.id} title={member.name} className="inline-flex rounded-full hover:z-10">
          <AvatarCircle avatar={member.avatar} color={member.color} size="sm" />
        </span>
      ))}
      {extra > 0 && (
        <span
          title={members.slice(limit).map(member => member.name).join(', ')}
          className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-indigo-100 px-1 text-[11px] font-semibold text-indigo-800 ring-2 ring-white"
        >
          +{extra}
        </span>
      )}
    </span>
  );
}

export function AvatarCircle({
  avatar,
  color = 'indigo',
  size = 'md',
}: {
  avatar: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const sizes = {
    xs: 'h-5 w-5 text-[9px]',
    sm: 'h-6 w-6 text-[10px]',
    md: 'h-8 w-8 text-xs',
    lg: 'h-11 w-11 text-sm',
  };
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white shadow-sm ring-2 ring-white ${AVATAR_BG[color] ?? AVATAR_BG.indigo} ${sizes[size]}`}
    >
      {avatar}
    </span>
  );
}
