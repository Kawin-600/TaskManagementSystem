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

  const accounts = ROLE_BUTTON_META.flatMap(meta => {
    const members = users.filter(user => user.role === meta.role);
    if (meta.role === 'executive' && members.length === 0) {
      return [{ ...meta, id: DEMO_EXECUTIVE_USER_ID, name: 'บัญชีตัวอย่าง' }];
    }
    return members.map(({ id, name }) => ({ ...meta, id, name }));
  });

  return (
    <section aria-label="ทดลองเข้าใช้งานด่วน" className="mt-4 border-t border-slate-200 pt-4">
      <div className="mb-2.5 flex items-center justify-between gap-2 text-xs">
        <h2 className="font-semibold text-slate-700">ทดลองเข้าใช้งานด่วน</h2>
        <span className="text-slate-500">Demo · {accounts.length} บัญชี</span>
      </div>
      <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto p-0.5">
        {accounts.map(({ id, name, label, style, Icon }) => (
          <button
            key={id}
            type="button"
            disabled={isSubmitting}
            onClick={() => onQuickLogin(id)}
            className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 px-2.5 py-2 text-left transition-colors hover:border-indigo-300 hover:bg-indigo-50 focus-visible:outline-indigo-600 disabled:opacity-50"
          >
            <Icon aria-hidden className={`h-4 w-4 shrink-0 max-[379px]:hidden ${style}`} />
            <span className="min-w-0">
              <span className="block text-[13px] font-semibold leading-5 text-slate-800 [overflow-wrap:anywhere]">{name}</span>
              <span className="block text-xs text-slate-500">{label}</span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
