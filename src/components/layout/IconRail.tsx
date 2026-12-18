import { participatesInTask } from '../../domain/rbac';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ListChecks, ClipboardList, Layers,
  LayoutDashboard,
  CheckSquare,
  FolderKanban,
  CalendarRange,
  Users,
  ShieldCheck,
  LogOut,
  Bell,
} from 'lucide-react';
import { canAccessAdmin, canManageUsers } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import { AvatarCircle, RoleBadge } from '../ui/Badges';

interface IconRailProps {
  onNavigate?: () => void;
}

export function IconRail({ onNavigate }: IconRailProps) {
  const { currentUser, logout } = useAuth();
  const { visibleTasks } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const [accountOpen, setAccountOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!accountOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setAccountOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [accountOpen]);

  if (!currentUser) return null;

  const myActiveCount = visibleTasks.filter(
    (t) => participatesInTask(t, currentUser.id) && t.status !== 'completed',
  ).length;

  const navItems = [
    { to: '/', label: 'แดชบอร์ด', Icon: LayoutDashboard, match: (p: string) => p === '/' },
    { to: '/checklist', label: 'Checklist', Icon: ListChecks, match: (p: string) => p === '/checklist' },
    {
      to: '/my-tasks',
      label: 'งานของฉัน',
      Icon: CheckSquare,
      badge: myActiveCount,
      match: (p: string) => p.startsWith('/my-tasks'),
    },
    {
      to: '/projects',
      label: 'โปรเจค',
      Icon: FolderKanban,
      match: (p: string) => p.startsWith('/projects'),
    },
    {
      to: '/schedule',
      label: 'ปฏิทิน & ไทม์ไลน์รวม',
      Icon: CalendarRange,
      match: (p: string) => p.startsWith('/schedule'),
    },
    {
      to: '/team',
      label: 'ทีมงาน & ภาระงาน',
      Icon: Users,
      match: (p: string) => p.startsWith('/team'),
    },
  ];

  if (['admin','supervisor'].includes(currentUser.role)) navItems.splice(3,0,{to:'/drafts',label:'โครงการรอตรวจ',Icon:ClipboardList,match:p=>p==='/drafts'});
  if (canManageUsers(currentUser)) {
    navItems.push({
      to: '/admin/users',
      label: canAccessAdmin(currentUser) ? 'จัดการระบบ' : 'จัดการผู้ใช้',
      Icon: ShieldCheck,
      match: (p: string) => p.startsWith('/admin'),
    });
  }

  const handleLogout = async () => {
    setAccountOpen(false);
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <aside
      aria-label="แถบนำทางหลัก"
      className="app-rail relative z-30 flex h-full w-[72px] shrink-0 flex-col items-center justify-between gap-3 bg-[#172440] p-3 text-slate-200"
    >
      <div className="flex min-h-0 w-full flex-col gap-4">
        <Link
          to="/"
          onClick={onNavigate}
          title="TaskFlow Pro"
          className="rail-brand flex h-10 shrink-0 items-center justify-center gap-2.5 text-lg font-semibold tracking-tight text-white"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500"><Layers className="h-6 w-6" /></span>
          <span className="rail-text">TaskFlow Pro</span>
        </Link>

        <nav aria-label="เมนูหลัก" className="flex flex-col gap-1.5">
          {navItems.map(({ to, label, Icon, badge, match }) => {
            const active = match(location.pathname);
            return (
              <Link
                key={to}
                reloadDocument={to==='/drafts'}
                to={to}
                onClick={onNavigate}
                title={label}
                aria-label={label}
                className={`rail-item group relative flex min-h-11 shrink-0 items-center justify-center gap-3 rounded-lg text-sm font-medium transition-colors focus-visible:outline-white ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {badge !== undefined && badge > 0 && (
                  <span className="rail-count order-last absolute right-0 top-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-semibold text-white">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
                <span className="rail-label">{label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div ref={popoverRef} className="relative w-full">
        <button
          type="button"
          aria-label="บัญชีผู้ใช้"
          onClick={() => setAccountOpen((prev) => !prev)}
          className="rail-account flex w-full items-center justify-center gap-3 rounded-lg py-1.5 text-sm text-white hover:bg-white/10 focus-visible:outline-white"
          title={`${currentUser.name} (${currentUser.email})`}
        >
          <AvatarCircle avatar={currentUser.avatar} color={currentUser.color} size="md" />
          <span className="rail-text truncate">{currentUser.name}</span>
        </button>

        {accountOpen && (
          <div className="absolute bottom-full left-0 z-50 mb-2 w-64 animate-scale-in overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-2xl">
            <div className="-mx-4 -mt-4 mb-3 flex items-center gap-3 bg-gradient-to-br from-indigo-50 to-violet-50 px-4 py-4">
              <AvatarCircle avatar={currentUser.avatar} color={currentUser.color} size="md" />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-800">{currentUser.name}</p>
                <p className="truncate text-[11px] text-slate-500">{currentUser.email}</p>
              </div>
            </div>
            <div className="mb-3">
              <RoleBadge role={currentUser.role} />
            </div>
            <Link to="/settings/telegram" onClick={() => { setAccountOpen(false); onNavigate?.(); }}
              className="mb-2 flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-indigo-50 hover:text-indigo-700">
              <Bell className="h-3.5 w-3.5" />
              ตั้งค่าบัญชีและการแจ้งเตือน
            </Link>
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>ออกจากระบบ</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
