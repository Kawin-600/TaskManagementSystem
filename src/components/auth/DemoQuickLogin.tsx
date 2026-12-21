import { Shield, UserCheck, User, Briefcase } from 'lucide-react';
import { ENABLE_DEMO_AUTH } from '../../config/appConfig';
import type { User as AppUser, UserRole } from '../../types/models';

const DEMO_EXECUTIVE_USER_ID = 'demo-executive';

interface DemoQuickLoginProps {
  users: AppUser[];
  isSubmitting: boolean;
  onQuickLogin: (userId: string) => void;
}

const ROLE_BUTTON_META: Array<{
  role: UserRole;
  label: string;
  style: string;
  Icon: typeof Shield;
}> = [
  {
    role: 'admin',
    label: 'Admin',
    style: 'text-purple-700',
    Icon: Shield,
  },
  {
    role: 'supervisor',
    label: 'หัวหน้างาน',
    style: 'text-indigo-700',
    Icon: UserCheck,
  },
  {
    role: 'executive',
    label: 'ผู้บริหาร',
    style: 'text-sky-700',
    Icon: Briefcase,
  },
  {
    role: 'staff',
    label: 'เจ้าหน้าที่',
    style: 'text-emerald-700',
    Icon: User,
  },
];

export function DemoQuickLogin({ users, isSubmitting, onQuickLogin }: DemoQuickLoginProps) {
  if (!ENABLE_DEMO_AUTH) return null;

  return (
    <div className="mt-4 border-t border-slate-200 pt-4">
      <p className="mb-2.5 text-center text-xs font-medium text-slate-500">
        ทดลองเข้าใช้งานด่วน (Demo Mode · รหัสผ่านเริ่มต้น: 1234)
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ROLE_BUTTON_META.map(({ role, label, style, Icon }) => {
          const sample = users.find((u) => u.role === role);
          if (!sample && role !== 'executive') return null;
          return (
            <button
              key={role}
              type="button"
              disabled={isSubmitting}
              onClick={() => onQuickLogin(sample?.id ?? DEMO_EXECUTIVE_USER_ID)}
              className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 px-2 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-indigo-200 hover:bg-indigo-50 disabled:opacity-50"
            >
              <Icon className={`h-4 w-4 ${style}`} />
              <span>{label}</span>
              <span className="max-w-full truncate text-[10px] font-normal opacity-75">
                {sample?.name.split(' ')[0] ?? 'บัญชีตัวอย่าง'}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
