import { ProjectTree } from './ProjectTree';
import { Link, useLocation } from 'react-router-dom';
import { Plus, PanelLeftClose, LayoutGrid, UserCog, Shield, Bot, KeyRound } from 'lucide-react';
import { canAccessAdmin, canCreateProject } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { Project } from '../../types/models';

interface ContextualSubPanelProps {
  mode: 'projects' | 'admin';
  onCollapse?: () => void;
  onOpenCreateProject: () => void;
  onOpenEditProject: (project: Project) => void;
  onNavigate?: () => void;
}

export function ContextualSubPanel({
  mode,
  onCollapse,
  onOpenCreateProject,
  onOpenEditProject,
  onNavigate,
}: ContextualSubPanelProps) {
  const { currentUser } = useAuth();
  const { visibleProjects } = useWorkspace();
  const location = useLocation();

  if (!currentUser) return null;

  return (
    <aside
      data-testid="contextual-subpanel"
      aria-label={mode === 'projects' ? 'รายการโปรเจค' : 'เมนูผู้ดูแล'}
      className={`context-panel flex shrink-0 flex-col bg-white ${
        mode === 'projects' ? 'project-panel' : ''
      }`}
    >
      <div className="context-heading flex h-14 shrink-0 items-center justify-between border-b border-slate-100 pl-4 pr-2 lg:h-16 lg:pl-6">
        <span className="text-sm font-semibold text-slate-800">
          {mode === 'projects' ? 'โปรเจคของฉัน' : canAccessAdmin(currentUser) ? 'จัดการระบบ' : 'จัดการผู้ใช้'}
        </span>
        <div className="flex items-center gap-1">
          {mode === 'projects' && canCreateProject(currentUser) && (
            <button
              type="button"
              onClick={onOpenCreateProject}
              title="สร้างโปรเจคใหม่"
              aria-label="สร้างโปรเจคใหม่"
              className="project-add rounded-lg p-2 text-indigo-600 transition hover:bg-indigo-100"
            >
              <Plus className="h-4 w-4" />
            </button>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="ซ่อนแผง"
              aria-label="ซ่อนแผง"
              className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div data-drag-pane className="flex-1 space-y-1 overflow-y-auto p-2.5">
        {mode === 'projects' ? (
          <>
            <Link
              to="/projects"
              aria-current={location.pathname === '/projects' ? 'page' : undefined}
              onClick={onNavigate}
              className="project-overview"
            >
              <LayoutGrid size={17} aria-hidden />
              <span>โปรเจคทั้งหมด</span>
              <span className="project-count">{visibleProjects.length}</span>
            </Link>

            <ProjectTree close={onNavigate} onOpenEditProject={onOpenEditProject} />
          </>
        ) : (
          <>
            <Link
              to="/admin/users"
              aria-current={location.pathname === '/admin/users' ? 'page' : undefined}
              onClick={onNavigate}
              className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] font-semibold transition ${
                location.pathname === '/admin/users'
                  ? 'bg-indigo-50 text-indigo-800'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <UserCog className="h-4 w-4 shrink-0" />
              <span>จัดการผู้ใช้งาน</span>
            </Link>
            {canAccessAdmin(currentUser) && (
              <Link
                to="/admin/rbac"
                aria-current={location.pathname === '/admin/rbac' ? 'page' : undefined}
                onClick={onNavigate}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] font-semibold transition ${
                  location.pathname === '/admin/rbac'
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Shield className="h-4 w-4 shrink-0" />
                <span>ตารางสิทธิ์ (RBAC Matrix)</span>
              </Link>
            )}
            {canAccessAdmin(currentUser) && (
              <Link
                to="/admin/telegram"
                aria-current={location.pathname === '/admin/telegram' ? 'page' : undefined}
                onClick={onNavigate}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] font-semibold transition ${
                  location.pathname === '/admin/telegram'
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Bot className="h-4 w-4 shrink-0" />
                <span>บอทกลุ่ม (Telegram / LINE)</span>
              </Link>
            )}
            {canAccessAdmin(currentUser) && (
              <Link
                to="/admin/invites"
                aria-current={location.pathname === '/admin/invites' ? 'page' : undefined}
                onClick={onNavigate}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-[13px] font-semibold transition ${
                  location.pathname === '/admin/invites'
                    ? 'bg-indigo-50 text-indigo-800'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <KeyRound className="h-4 w-4 shrink-0" />
                <span>ส่งรหัสเชิญทางอีเมล (Invite ID)</span>
              </Link>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
