import { participatesInTask } from '../../domain/rbac';
import { Appearance } from './Appearance';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ListChecks,
  ClipboardList,
  Layers,
  PanelLeft,
  ChevronsUpDown,
  X,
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
import { AvatarCircle, RoleBadge, getThaiRoleName } from '../ui/Badges';

const preferenceKey = 'taskflow.navigation.collapsed';
const minRailWidth = 200;
const maxRailWidth = 320;

function RailResizeHandle({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  const [drag, setDrag] = useState<{ id: number; offset: number } | null>(null);
  const resize = (value: number) => onResize(Math.max(minRailWidth, Math.min(maxRailWidth, Math.round(value))));

  return (
    <div
      className="rail-resizer"
      role="separator"
      tabIndex={0}
      aria-label="ปรับความกว้างเมนูหลัก"
      aria-orientation="vertical"
      aria-controls="primary-navigation"
      aria-valuemin={minRailWidth}
      aria-valuemax={maxRailWidth}
      aria-valuenow={width}
      data-dragging={!!drag}
      onPointerDown={event => {
        if (event.button !== 0 || drag) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ id: event.pointerId, offset: event.clientX - width });
      }}
      onPointerMove={event => {
        if (drag?.id === event.pointerId) resize(event.clientX - drag.offset);
      }}
      onLostPointerCapture={() => setDrag(null)}
      onKeyDown={event => {
        switch (event.key) {
          case 'ArrowLeft': resize(width - 8); break;
          case 'ArrowRight': resize(width + 8); break;
          case 'Home': resize(minRailWidth); break;
          case 'End': resize(maxRailWidth); break;
          default: return;
        }
        event.preventDefault();
      }}
    />
  );
}

function readPreference() {
  try {
    const value = localStorage.getItem(preferenceKey);
    return value === null ? null : value === 'true';
  } catch {
    return null;
  }
}

interface IconRailProps {
  hasSubPanel?: boolean;
  onNavigate?: () => void;
  children?: ReactNode;
}

export function IconRail({ hasSubPanel = false, onNavigate, children }: IconRailProps) {
  const { currentUser, logout } = useAuth();
  const { visibleTasks } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const [accountOpen, setAccountOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const accountButton = useRef<HTMLButtonElement>(null);
  const [preference, setPreference] = useState(readPreference);
  const [width, setWidth] = useState(minRailWidth);
  const mobile = Boolean(onNavigate);
  const compact = !mobile && (preference ?? hasSubPanel);
  const resizable = !mobile && !compact;
  const toggleLabel = compact ? 'ขยายเมนูหลัก' : 'ย่อเมนูหลัก';

  function toggleRail() {
    setPreference(!compact);
    try {
      localStorage.setItem(preferenceKey, String(!compact));
    } catch {
      // Keep the in-memory choice when browser storage is unavailable.
    }
  }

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
    (t) => participatesInTask(t, currentUser.id) && (t.status === 'todo' || t.status === 'in_progress'),
  ).length;

  const hasDrafts = currentUser.role === 'admin' || currentUser.role === 'supervisor';
  const navItems = [
    { to: '/', label: 'แดชบอร์ด', Icon: LayoutDashboard, match: (p: string) => p === '/' },
    { to: '/checklist', label: 'เช็กลิสต์', Icon: ListChecks, match: (p: string) => p === '/checklist' },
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

  if (hasDrafts) {
    navItems.splice(3, 0, {
      to: '/drafts',
      label: 'โครงการรอตรวจ',
      Icon: ClipboardList,
      match: (p: string) => p === '/drafts',
    });
  }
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
      className="app-rail"
      data-compact={compact}
      style={resizable ? { '--rail-width': `${width}px` } as CSSProperties : undefined}
      onClick={event => {
        // Only the rail's own empty space toggles, never a link, menu or popover.
        if (mobile || !(event.target instanceof HTMLElement)) return;
        if (event.target.matches('.app-rail, .rail-header, .rail-scroll, nav, .rail-section, .rail-footer')) toggleRail();
      }}
    >
      <div className="rail-header">
        {mobile ? (
          <Link to="/" onClick={onNavigate} className="rail-brand">TaskFlow Pro</Link>
        ) : !compact && (
          <button type="button" className="rail-brand flex items-center gap-2" aria-label="TaskFlow Pro" onClick={toggleRail}
            aria-controls="primary-navigation" aria-expanded="true"><Layers size={19} className="shrink-0 text-indigo-200"/>TaskFlow Pro</button>
        )}
        {mobile ? (
          <button type="button" aria-label="ปิดเมนู" onClick={onNavigate}
            className="ml-auto grid h-10 w-10 shrink-0 place-items-center rounded-lg text-slate-200 hover:bg-white/10">
            <X size={20} />
          </button>
        ) : (
          <button
            type="button"
            className="rail-toggle"
            aria-label={toggleLabel}
            aria-controls="primary-navigation"
            aria-expanded={!compact}
            onClick={toggleRail}
          >
            {compact && <Layers size={21} className="rail-mark" />}
            <PanelLeft size={19} className="rail-panel-icon" />
            <span className="rail-tip" aria-hidden="true">{toggleLabel}</span>
          </button>
        )}
      </div>

      <div
        className="rail-scroll"
        onScroll={event => {
          const rail = event.currentTarget;
          rail.style.setProperty('--rail-offset', `-${rail.scrollTop}px`);
        }}
      >
        <nav aria-label="เมนูหลัก" id={mobile ? undefined : 'primary-navigation'}>
          {navItems.map(({ to, label, Icon, badge, match }) => (
            <Fragment key={to}>
              {(to === '/drafts' || (to === '/projects' && !hasDrafts)) &&
                <span className="rail-section">พื้นที่ทำงาน</span>}
              {to.startsWith('/admin') && <span className="rail-section">การจัดการ</span>}
              <Link
                to={to}
                onClick={onNavigate}
                aria-label={label}
                aria-current={match(location.pathname) ? 'page' : undefined}
                className="rail-item"
              >
                <Icon size={18} strokeWidth={1.7} className="shrink-0" />
                <span className="rail-label">{label}</span>
                {badge !== undefined && badge > 0 && (
                  <span className="rail-count" title="งานรอเริ่มและกำลังทำ">{badge > 99 ? '99+' : badge}</span>
                )}
              </Link>
            </Fragment>
          ))}
        </nav>
        {children}
      </div>

      <div
        ref={popoverRef}
        className="rail-footer"
        onKeyDown={event => {
          if (event.key === 'Escape' && accountOpen) {
            event.preventDefault();
            setAccountOpen(false);
            accountButton.current?.focus();
          }
        }}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setAccountOpen(false);
        }}
      >
        <button
          ref={accountButton}
          type="button"
          aria-label="บัญชีผู้ใช้"
          aria-expanded={accountOpen}
          onClick={() => setAccountOpen(prev => !prev)}
          className="rail-account"
          title={`${currentUser.name} (${currentUser.email})`}
        >
          <AvatarCircle avatar={currentUser.avatar} color={currentUser.color} size="md" />
          <span className="rail-text min-w-0 flex-1 text-left">
            <span className="block truncate text-sm font-medium">{currentUser.name}</span>
            <span className="block truncate text-xs text-slate-400">{getThaiRoleName(currentUser.role)}</span>
          </span>
          <ChevronsUpDown size={16} className="rail-text shrink-0 text-slate-400" />
        </button>

        {accountOpen && (
          <div className="absolute bottom-full left-2 z-50 max-h-[calc(100dvh-6rem)] w-64 max-w-[calc(100vw-2rem)] animate-scale-in overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 text-slate-800 shadow-lg">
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
            <Appearance/>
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
      {resizable && <RailResizeHandle width={width} onResize={setWidth} />}
    </aside>
  );
}
