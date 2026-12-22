import { lazy, useCallback, useEffect, useState } from 'react';
import { ReviewCenter } from './pages/ReviewCenter';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { canAccessAdmin, canManageUsers } from './domain/rbac';
import { ToastProvider, useToast } from './state/ToastContext';
import { AuthProvider, useAuth } from './state/AuthContext';
import { WorkspaceProvider, useWorkspace } from './state/WorkspaceContext';
import type { Project } from './types/models';
import { AppShell } from './components/layout/AppShell';
import { WorkspaceSkeleton } from './components/ui/Loading';
import { CreateTaskModal } from './components/modals/CreateTaskModal';
import { TaskDetailModal } from './components/modals/TaskDetailModal';
import { ProjectFormModal } from './components/modals/ProjectFormModal';
import { ProjectMembersModal } from './components/modals/ProjectMembersModal';
import { CreateUserModal } from './components/modals/CreateUserModal';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { DashboardPage } from './pages/DashboardPage';
import DraftsPage, { isDirectDraft } from './pages/DraftsPage';
import { MyTasksPage } from './pages/MyTasksPage';
const ChecklistPage = lazy(() =>
  import('./pages/ChecklistPage').then((module) => ({ default: module.ChecklistPage })),
);
const ProjectsOverviewPage = lazy(() =>
  import('./pages/ProjectsOverviewPage').then((module) => ({ default: module.ProjectsOverviewPage })),
);
const ProjectWorkspacePage = lazy(() =>
  import('./pages/ProjectWorkspacePage').then((module) => ({ default: module.ProjectWorkspacePage })),
);
const GlobalSchedulePage = lazy(() =>
  import('./pages/GlobalSchedulePage').then((module) => ({ default: module.GlobalSchedulePage })),
);
const TeamWorkloadPage = lazy(() =>
  import('./pages/TeamWorkloadPage').then((module) => ({ default: module.TeamWorkloadPage })),
);
const AdminUsersPage = lazy(() =>
  import('./pages/AdminUsersPage').then((module) => ({ default: module.AdminUsersPage })),
);
const AdminRbacPage = lazy(() =>
  import('./pages/AdminRbacPage').then((module) => ({ default: module.AdminRbacPage })),
);
const AdminTelegramPage = lazy(() =>
  import('./pages/AdminTelegramPage').then((module) => ({ default: module.AdminTelegramPage })),
);
const AdminInvitesPage = lazy(() =>
  import('./pages/AdminInvitesPage').then((module) => ({ default: module.AdminInvitesPage })),
);
const TelegramSettingsPage = lazy(() =>
  import('./pages/TelegramSettingsPage').then((module) => ({ default: module.TelegramSettingsPage })),
);

function ProtectedRoute({ children }: { children: JSX.Element }) {
  const { currentUser, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="p-4 sm:p-6">
        <WorkspaceSkeleton label="กำลังโหลดข้อมูลระบบ..." />
      </div>
    );
  }
  if (!currentUser) {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function DraftsRoute() {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  if (currentUser?.role !== 'admin' && currentUser?.role !== 'supervisor') {
    return <Navigate to="/" replace />;
  }
  return (
    <ReviewCenter onSaveError={(message) => showToast(message, 'error')} />
  );
}

function AdminRoute({ children }: { children: JSX.Element }) {
  const { currentUser } = useAuth();
  if (!currentUser || !canAccessAdmin(currentUser)) {
    return (
      <div className="mx-auto mt-12 max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-rose-500" />
        <h3 className="text-base font-bold text-slate-800">ไม่มีสิทธิ์เข้าถึงหน้านี้</h3>
        <p className="mt-1 text-xs text-slate-500">
          เมนูการจัดการระบบสงวนสิทธิ์เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น
        </p>
      </div>
    );
  }
  return children;
}

function UserManagementRoute({ children }: { children: JSX.Element }) {
  const { currentUser } = useAuth();
  if (!currentUser || !canManageUsers(currentUser)) {
    return (
      <div className="mx-auto mt-12 max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
        <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-rose-500" />
        <h3 className="text-base font-bold text-slate-800">ไม่มีสิทธิ์เข้าถึงหน้านี้</h3>
        <p className="mt-1 text-xs text-slate-500">สงวนสิทธิ์สำหรับ Admin และผู้บริหาร</p>
      </div>
    );
  }
  return children;
}

function ProjectAccessGuard({ children }: { children: JSX.Element }) {
  const { projectId } = useParams();
  const { visibleProjects, isLoading } = useWorkspace();
  if (isLoading) {
    return <WorkspaceSkeleton label="กำลังโหลดโปรเจค..." />;
  }
  const hasAccess = visibleProjects.some((p) => p.id === projectId);
  if (!hasAccess) {
    return <Navigate to="/projects" replace />;
  }
  return children;
}

export function AppRoutes({
  testOnOpenTaskDetail,
}: {
  testOnOpenTaskDetail?: (taskId: string) => void;
} = {}) {
  const navigate = useNavigate();

  const [createTaskModal, setCreateTaskModal] = useState<{
    isOpen: boolean;
    projectId?: string;
    startDate?: string;
    defaultTitle?: string;
    dueDate?: string;
    onCreated?: () => void;
    unassigned?: boolean;
  }>({ isOpen: false });
  const [params, setParams] = useSearchParams();
  const { pathname } = useLocation();
  const { visibleTasks } = useWorkspace();
  const { currentUser: activeUser } = useAuth();
  const requestedTask = activeUser ? params.get('task') : null;
  const [revealedTask, setRevealedTask] = useState<string | null>(null);
  const waitingForCard = !!requestedTask && pathname.startsWith('/projects/') && requestedTask !== revealedTask;
  const closeTask = useCallback(() => {
    if (params.has('task')) {
      const next = new URLSearchParams(params);
      next.delete('task');
      setParams(next, { replace: true });
    }
  }, [params, setParams]);
  useEffect(() => {
    if (!requestedTask) setRevealedTask(null);
    if (!waitingForCard) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) closeTask();
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [requestedTask, waitingForCard, closeTask]);
  const [projectFormModal, setProjectFormModal] = useState<{
    isOpen: boolean;
    project?: Project | null;
  }>({ isOpen: false });
  const [membersProjectId, setMembersProjectId] = useState<string | null>(null);
  const [createUserOpen, setCreateUserOpen] = useState(false);

  const handleOpenCreateTask = (opts?: { projectId?: string; startDate?: string; unassigned?: boolean }) => {
    setCreateTaskModal({
      isOpen: true,
      projectId: opts?.projectId,
      startDate: opts?.startDate,
      unassigned: opts?.unassigned,
    });
  };

  const handleOpenTaskDetail = (taskId: string) => {
    const task = visibleTasks.find(item => item.id === taskId);
    if (!task) return;
    testOnOpenTaskDetail?.(taskId);
    const projectPath = '/projects/' + encodeURIComponent(task.projectId);
    const sameProject = pathname === projectPath;
    const search = new URLSearchParams(sameProject ? params : undefined);
    search.set('task', task.id);
    navigate({ pathname: projectPath, search: search.toString() }, { replace: sameProject });
  };

  const handleOpenCreateProject = () => {
    setProjectFormModal({ isOpen: true, project: null });
  };

  const handleOpenEditProject = (project: Project) => {
    setProjectFormModal({ isOpen: true, project });
  };

  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route
          element={
            <ProtectedRoute>
              <AppShell
                onOpenCreateTask={handleOpenCreateTask}
                onOpenTaskDetail={handleOpenTaskDetail}
                onOpenCreateProject={handleOpenCreateProject}
                onOpenEditProject={handleOpenEditProject}
              />
            </ProtectedRoute>
          }
        >
          <Route
            path="/"
            element={
              <DashboardPage
                onOpenTaskDetail={handleOpenTaskDetail}
                onOpenCreateTask={handleOpenCreateTask}
                onOpenCreateProject={handleOpenCreateProject}
              />
            }
          />
          <Route
            path="/checklist"
            element={
              <ChecklistPage
                onConvert={(title, due, onCreated) =>
                  setCreateTaskModal({
                    isOpen: true,
                    defaultTitle: title,
                    dueDate: due || undefined,
                    onCreated,
                  })
                }
              />
            }
          />
          <Route path="/drafts" element={<DraftsRoute />} />
          <Route
            path="/my-tasks"
            element={
              <MyTasksPage onOpenTaskDetail={handleOpenTaskDetail} onOpenCreateTask={handleOpenCreateTask} />
            }
          />
          <Route
            path="/projects"
            element={
              <ProjectsOverviewPage
                onOpenCreateProject={handleOpenCreateProject}
                onOpenEditProject={handleOpenEditProject}
              />
            }
          />
          <Route
            path="/projects/:projectId"
            element={
              <ProjectAccessGuard>
                <ProjectWorkspacePage
                  onOpenCreateTask={handleOpenCreateTask}
                  onOpenTaskDetail={handleOpenTaskDetail}
                  onTaskRevealed={setRevealedTask}
                  onOpenEditProject={handleOpenEditProject}
                  onOpenMembers={(pid) => setMembersProjectId(pid)}
                />
              </ProjectAccessGuard>
            }
          />
          <Route
            path="/schedule"
            element={
              <GlobalSchedulePage
                onOpenCreateTask={handleOpenCreateTask}
                onOpenTaskDetail={handleOpenTaskDetail}
              />
            }
          />
          <Route path="/team" element={<TeamWorkloadPage onOpenTaskDetail={handleOpenTaskDetail} />} />
          <Route path="/settings/telegram" element={<TelegramSettingsPage />} />
          <Route
            path="/admin/users"
            element={
              <UserManagementRoute>
                <AdminUsersPage onOpenCreateUser={() => setCreateUserOpen(true)} />
              </UserManagementRoute>
            }
          />
          <Route
            path="/admin/rbac"
            element={
              <AdminRoute>
                <AdminRbacPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/telegram"
            element={
              <AdminRoute>
                <AdminTelegramPage />
              </AdminRoute>
            }
          />
          <Route
            path="/admin/invites"
            element={
              <AdminRoute>
                <AdminInvitesPage />
              </AdminRoute>
            }
          />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>

      {/* Center Modals */}
      <CreateTaskModal
        isOpen={createTaskModal.isOpen}
        defaultProjectId={createTaskModal.projectId}
        defaultStartDate={createTaskModal.startDate}
        defaultTitle={createTaskModal.defaultTitle}
        defaultDueDate={createTaskModal.dueDate}
        onCreated={createTaskModal.onCreated}
        defaultUnassigned={createTaskModal.unassigned}
        onClose={() => setCreateTaskModal({ isOpen: false })}
      />
      <TaskDetailModal
        key={activeUser?.id}
        taskId={waitingForCard ? null : requestedTask}
        onNavigate={id => {
          // Keep the panel mounted when using its previous/next controls.
          setRevealedTask(id);
          handleOpenTaskDetail(id);
        }}
        onClose={closeTask}
      />
      <ProjectFormModal
        isOpen={projectFormModal.isOpen}
        project={projectFormModal.project}
        onClose={() => setProjectFormModal({ isOpen: false })}
        onSaved={(saved) => {
          if (!projectFormModal.project) {
            navigate(`/projects/${saved.id}`);
          }
        }}
      />
      <ProjectMembersModal projectId={membersProjectId} onClose={() => setMembersProjectId(null)} />
      <CreateUserModal isOpen={createUserOpen} onClose={() => setCreateUserOpen(false)} />
    </>
  );
}

export default function App() {
  // A ticket from chat only authorizes the linked draft, not a workspace session.
  if (isDirectDraft) return <DraftsPage />;
  return (
    <ToastProvider>
      <AuthProvider>
        <WorkspaceProvider>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </WorkspaceProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
