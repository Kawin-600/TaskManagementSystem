import { useLayoutEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import './navigation.css';
import { canManageUsers } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import { LoadError, WorkspaceSkeleton } from '../ui/Loading';
import { IconRail } from './IconRail';
import { ContextualSubPanel } from './ContextualSubPanel';
import { Topbar } from './Topbar';
import { WelcomeModal } from '../onboarding/WelcomeModal';

interface AppShellProps {
  onOpenCreateTask: (opts?: { projectId?: string; startDate?: string }) => void;
  onOpenTaskDetail: (taskId: string) => void;
  onOpenCreateProject: () => void;
}

export function AppShell({
  onOpenCreateTask,
  onOpenTaskDetail,
  onOpenCreateProject,
}: AppShellProps) {
  const { currentUser } = useAuth();
  const { loadFailed, isLoading, retryLoad } = useWorkspace();
  const location = useLocation();
  const [subPanelCollapsed, setSubPanelCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const searchInput = useRef<HTMLInputElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const closeDrawer = () => setMobileDrawerOpen(false);

  useLayoutEffect(() => {
    const dialog = drawer.current;
    if (!mobileDrawerOpen || !dialog) return;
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
  }, [mobileDrawerOpen]);

  const subPanelMode: 'projects' | 'admin' | null = location.pathname.startsWith('/projects')
    ? 'projects'
    : location.pathname.startsWith('/admin') && currentUser && canManageUsers(currentUser)
      ? 'admin'
      : null;

  return (
    <div className="flex h-dvh overflow-hidden">
      {/* Desktop Dual-Rail */}
      <div className="hidden h-full shrink-0 lg:flex">
        <IconRail onSearch={() => searchInput.current?.focus()} hasSubPanel={subPanelMode !== null} />
        {subPanelMode && !subPanelCollapsed && (
          <ContextualSubPanel
            mode={subPanelMode}
            onCollapse={() => setSubPanelCollapsed(true)}
            onOpenCreateProject={onOpenCreateProject}
          />
        )}
      </div>

      {mobileDrawerOpen && (
        <dialog
          ref={drawer}
          id="navigation-drawer"
          aria-label="เมนูนำทาง"
          onCancel={event => {
            event.preventDefault();
            closeDrawer();
          }}
          onClick={event => { if (event.target === event.currentTarget) closeDrawer(); }}
          className="navigation-drawer"
        >
          <IconRail onNavigate={closeDrawer}>
            {subPanelMode && (
              <ContextualSubPanel
                mode={subPanelMode}
                onOpenCreateProject={() => {
                  closeDrawer();
                  onOpenCreateProject();
                }}
                onNavigate={closeDrawer}
              />
            )}
          </IconRail>
        </dialog>
      )}

      {/* Main Content Area */}
      <div className="workspace-pane flex min-w-0 flex-1 flex-col overflow-hidden">
        <Topbar
          searchInput={searchInput}
          hasSubPanelRoute={subPanelMode !== null}
          isSubPanelCollapsed={subPanelCollapsed}
          onExpandSubPanel={() => setSubPanelCollapsed(false)}
          onOpenMobileDrawer={() => setMobileDrawerOpen(true)}
          onOpenCreateTask={onOpenCreateTask}
          onOpenTaskDetail={onOpenTaskDetail}
        />
        <main className={`relative flex-1 overflow-y-auto px-3 pt-4 sm:px-5 lg:px-7 lg:pt-7 2xl:px-10 ${location.pathname === '/drafts' ? 'pb-3' : 'pb-24'}`}>
          <div key={location.pathname} className="page-enter mx-auto w-full max-w-[1600px]">
            {isLoading ? <WorkspaceSkeleton label="กำลังโหลดพื้นที่ทำงาน…" /> :
              loadFailed ? <LoadError retry={retryLoad} /> : <Outlet />}
          </div>
        </main>
      </div>
      {currentUser && !loadFailed && !isLoading && (
        <WelcomeModal key={`welcome-${currentUser.id}`} user={currentUser} />
      )}
    </div>
  );
}
