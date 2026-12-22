import { Suspense, useLayoutEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { CalendarDays, House, ListChecks, Menu, Plus } from 'lucide-react';
import { useTheme } from './Appearance';
import { TaskAssistant } from './TaskAssistant';
import './navigation.css';
import { canCreateTask, canManageUsers } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { Project } from '../../types/models';
import { LoadError, WorkspaceSkeleton } from '../ui/Loading';
import { IconRail } from './IconRail';
import { ContextualSubPanel } from './ContextualSubPanel';
import { Topbar } from './Topbar';
import { WelcomeModal } from '../onboarding/WelcomeModal';

interface AppShellProps {
  onOpenCreateTask: (opts?: { projectId?: string; startDate?: string }) => void;
  onOpenTaskDetail: (taskId: string) => void;
  onOpenCreateProject: () => void;
  onOpenEditProject: (project: Project) => void;
}

export function AppShell({
  onOpenCreateTask, onOpenTaskDetail, onOpenCreateProject, onOpenEditProject,
}: AppShellProps) {
  const { currentUser } = useAuth();
  useTheme();
  const { loadFailed, isLoading, retryLoad, visibleProjects, visibleTasks } = useWorkspace();
  const previousTasks = useRef(visibleTasks);
  useLayoutEffect(() => {
    const previous = previousTasks.current;
    previousTasks.current = visibleTasks;
    if (
      !previous.length ||
      !Element.prototype.animate ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return;
    const times = new Map(previous.map((t) => [t.id, t.history?.[t.history.length - 1]?.at]));
    const changed = new Set(
      visibleTasks
        .filter((t) => times.has(t.id) && times.get(t.id) !== t.history?.[t.history.length - 1]?.at)
        .map((t) => t.id),
    );
    if (!changed.size) return;
    document.querySelectorAll<HTMLElement>('main [data-task-id]').forEach((row) => {
      if (changed.has(row.dataset.taskId!))
        row.animate([{ boxShadow: 'inset 3px 0 var(--accent)' }, { boxShadow: 'inset 0 0 transparent' }], {
          duration: 800,
          easing: 'ease-out',
        });
    });
  }, [visibleTasks]);
  const location = useLocation();
  const [subPanelCollapsed, setSubPanelCollapsed] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState<'main' | 'projects' | null>(null);

  const drawer = useRef<HTMLDialogElement>(null);
  const closeDrawer = () => setMobileDrawer(null);

  useLayoutEffect(() => {
    const dialog = drawer.current;
    if (!mobileDrawer || !dialog) return;
    const trigger = document.activeElement;
    dialog.showModal();
    const desktop = window.matchMedia('(min-width: 1024px)');
    const onResize = () => {
      if (desktop.matches) closeDrawer();
    };
    desktop.addEventListener('change', onResize);
    return () => {
      desktop.removeEventListener('change', onResize);
      dialog.close();
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
    };
  }, [mobileDrawer]);

  const subPanelMode: 'projects' | 'admin' | null = location.pathname.startsWith('/projects')
    ? 'projects'
    : location.pathname.startsWith('/admin') && currentUser && canManageUsers(currentUser)
    ? 'admin'
    : null;

  return (
    <div className="app-shell flex h-dvh overflow-hidden">
      {/* Desktop Dual-Rail */}
      <div className="hidden h-full shrink-0 lg:flex">
        <IconRail hasSubPanel={subPanelMode !== null} />
        {subPanelMode && !subPanelCollapsed && (
          <ContextualSubPanel
            mode={subPanelMode}
            onCollapse={() => setSubPanelCollapsed(true)}
            onOpenCreateProject={onOpenCreateProject}
            onOpenEditProject={onOpenEditProject}
          />
        )}
      </div>

      {mobileDrawer && (
        <dialog
          ref={drawer}
          id="navigation-drawer"
          aria-label={mobileDrawer === 'projects' ? 'เมนูโปรเจค' : 'เมนูนำทาง'}
          onCancel={(event) => {
            event.preventDefault();
            closeDrawer();
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) closeDrawer();
          }}
          className="navigation-drawer"
        >
          {mobileDrawer === 'projects' ? (
            <ContextualSubPanel
              mode="projects"
              onOpenEditProject={onOpenEditProject}
              onNavigate={closeDrawer}
              onCollapse={closeDrawer}
              onOpenCreateProject={() => {
                closeDrawer();
                onOpenCreateProject();
              }}
            />
          ) : (
            <IconRail onNavigate={closeDrawer}>
              {subPanelMode === 'admin' && (
                <ContextualSubPanel
                  mode={subPanelMode}
                  onOpenEditProject={onOpenEditProject}
                  onOpenCreateProject={() => {
                    closeDrawer();
                    onOpenCreateProject();
                  }}
                  onNavigate={closeDrawer}
                />
              )}
            </IconRail>
          )}
        </dialog>
      )}

      {/* Main Content Area */}
      <div className="workspace-pane flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar
          hasSubPanelRoute={subPanelMode !== null}
          isSubPanelCollapsed={subPanelCollapsed}
          onExpandSubPanel={() => setSubPanelCollapsed(false)}
          onOpenMobileDrawer={() => setMobileDrawer('main')}
          onOpenProjectDrawer={subPanelMode === 'projects' ? () => setMobileDrawer('projects') : undefined}
          onOpenCreateTask={onOpenCreateTask}
          onOpenTaskDetail={onOpenTaskDetail}
        />
        <main
          className={`relative flex-1 overflow-y-auto px-3 pt-4 sm:px-5 lg:px-7 lg:pt-7 2xl:px-10 ${
            location.pathname === '/drafts' ? 'pb-3' : 'pb-24'
          }`}
        >
          <div key={location.pathname} className="page-enter mx-auto w-full max-w-[1600px]">
            {isLoading ? (
              <WorkspaceSkeleton label="กำลังโหลดพื้นที่ทำงาน…" />
            ) : loadFailed ? (
              <LoadError retry={retryLoad} />
            ) : (
              <Suspense fallback={<WorkspaceSkeleton label="กำลังโหลดหน้า…" />}>
                <Outlet />
              </Suspense>
            )}
          </div>
        </main>
        <nav aria-label="ทางลัดมือถือ" className="mobile-nav lg:hidden">
          <NavLink to="/">
            <House />
            หน้าหลัก
          </NavLink>
          <NavLink to="/my-tasks">
            <ListChecks />
            งาน
          </NavLink>
          {currentUser && canCreateTask(currentUser) && (
            <button
              className="quick-create"
              aria-label="เพิ่มงานด่วน"
              disabled={!visibleProjects.length}
              onClick={() =>
                onOpenCreateTask({
                  projectId: location.pathname.startsWith('/projects/')
                    ? location.pathname.split('/')[2]
                    : undefined,
                })
              }
            >
              <Plus />
            </button>
          )}
          <NavLink to="/schedule">
            <CalendarDays />
            ปฏิทิน
          </NavLink>
          <button onClick={() => setMobileDrawer('main')}>
            <Menu />
            เพิ่มเติม
          </button>
        </nav>
      </div>
      {currentUser && !loadFailed && !isLoading && (
        <WelcomeModal key={`welcome-${currentUser.id}`} user={currentUser} />
      )}
      {currentUser && !loadFailed && !isLoading && (
        <TaskAssistant key={currentUser.id} userId={currentUser.id} onOpenTaskDetail={onOpenTaskDetail} />
      )}
    </div>
  );
}
