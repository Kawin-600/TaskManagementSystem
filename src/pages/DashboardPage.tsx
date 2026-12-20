import { useState } from 'react';
import { canApproveOrRejectTask, canCreateProject, canCreateTask, participatesInTask } from '../domain/rbac';
import { Link } from 'react-router-dom';
import {
  FolderOpen,
  ListChecks,
  Clock,
  AlertTriangle,
  UserCheck,
  Bell,
  ArrowRight,
  Calendar,
  Plus,
} from 'lucide-react';
import { addDays, formatThaiDateShort, getTodayStr, isTaskOverdue } from '../domain/dates';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { StatusBadge } from '../components/ui/Badges';
import { WorkspaceSkeleton } from '../components/ui/Loading';
import { SetupChecklist } from '../components/onboarding/SetupChecklist';
import { DashboardTaskChart, taskGroups, type TaskGroup } from './DashboardTaskChart';
import './dashboard.css';

function StatCount({ value }: { value: number }) {
  return (
    <>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true" className="dashboard-count" style={{ '--count': value } as React.CSSProperties} />
    </>
  );
}

interface DashboardPageProps {
  onOpenTaskDetail: (taskId: string) => void;
  onOpenCreateTask?: (opts?: { projectId?: string; startDate?: string }) => void;
  onOpenCreateProject?: () => void;
}

export function DashboardPage({
  onOpenTaskDetail,
  onOpenCreateTask,
  onOpenCreateProject,
}: DashboardPageProps) {
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks, users, isLoading } = useWorkspace();
  const [selectedGroup, setSelectedGroup] = useState<TaskGroup | null>(null);

  if (!currentUser) return null;
  if (isLoading) return <WorkspaceSkeleton label="กำลังโหลดภาพรวมงาน..." />;

  const todayStr = getTodayStr();
  // The dashboard counts the signed-in person's own work only. The one exception is reviews they can approve,
  // so a supervisor still sees the team's tasks waiting for them.
  const myProjects = visibleProjects.filter(
    (p) => p.supervisorId === currentUser.id || p.memberIds.includes(currentUser.id),
  );
  const myTasks = visibleTasks.filter((t) => participatesInTask(t, currentUser.id));
  const completedTasks = myTasks.filter((t) => t.status === 'completed');
  const canReview = currentUser.role === 'admin' || currentUser.role === 'supervisor';
  const reviewTasks = canReview
    ? visibleTasks.filter(task => canApproveOrRejectTask(currentUser, task))
    : myTasks.filter(task => task.status === 'review');
  const overdueTasks = myTasks.filter(t => isTaskOverdue(t, todayStr));
  const upcoming = myTasks.filter(t => t.status !== 'completed' && t.dueDate >= todayStr);
  const weekEnd = addDays(todayStr, 7);
  const dueToday = upcoming.filter(t => t.dueDate === todayStr);
  const dueSoon = upcoming.filter(t => t.dueDate > todayStr && t.dueDate <= weekEnd);
  const groups = {
    todo: myTasks.filter(t => t.status === 'todo'),
    in_progress: myTasks.filter(t => t.status === 'in_progress'),
    review: myTasks.filter(t => t.status === 'review'),
    completed: completedTasks,
  };
  const counts = {
    todo: groups.todo.length, in_progress: groups.in_progress.length,
    review: groups.review.length, completed: groups.completed.length,
  };
  const tabs: TaskGroup[] = ['todo', 'in_progress', 'review', 'completed'];
  const selected = selectedGroup ?? tabs.find(key => counts[key] > 0) ?? 'todo';
  const urgentQueue = [...reviewTasks, ...overdueTasks.filter(t => t.status !== 'review')]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  return (
    <div className="dashboard-page space-y-4 md:space-y-6">
      {/* Greeting hero */}
      <section className="flex flex-wrap items-center justify-between gap-3 py-1">
        <div className="min-w-0 md:max-w-[70%]">
          <p className="text-xs font-medium text-indigo-700">
            {new Date().toLocaleDateString('th-TH', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
          <h2 className="my-0.5 break-words text-xl font-bold text-slate-900 sm:text-2xl">
            สวัสดี, {currentUser.name.split(' ')[0]}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Link className="btn-secondary" to="/my-tasks?filter=today">
            ครบกำหนดวันนี้ <strong className="text-indigo-700">{dueToday.length}</strong>
          </Link>
          <Link className="btn-secondary" to="/my-tasks?filter=week">
            7 วันถัดไป <strong className="text-indigo-700">{dueSoon.length}</strong>
          </Link>
        </div>
      </section>

      {/* First-time setup checklist (auto-hides when complete or dismissed) */}
      <SetupChecklist
        key={currentUser.id}
        user={currentUser}
        projects={visibleProjects}
        tasks={visibleTasks}
        userCount={users.length}
        onCreateProject={onOpenCreateProject}
      />

      {/* 4 Scoped KPI Stat Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 lg:grid-cols-4">
        <Link to="/projects"
          data-testid="kpi-projects"
          className="dashboard-stat"
        >
          <div>
            <p className="text-xs font-medium text-slate-600 sm:text-sm">
              โปรเจคของฉัน
            </p>
            <h3 className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl text-slate-800">
              <StatCount value={myProjects.length} />{' '}
              <span className="text-xs font-normal text-slate-500">โปรเจค</span>
            </h3>
          </div>
          <div className="stat-icon bg-indigo-50 text-indigo-700">
            <FolderOpen className="h-5 w-5" />
          </div>
        </Link>

        <Link to="/my-tasks"
          data-testid="kpi-tasks"
          className="dashboard-stat"
        >
          <div>
            <p className="text-xs font-medium text-slate-600 sm:text-sm">
              งานของฉันทั้งหมด
            </p>
            <h3 className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl text-slate-800">
              <StatCount value={myTasks.length} /> <span className="text-xs font-normal text-slate-500">งาน</span>
            </h3>
            <p className="mt-1 text-xs font-medium text-emerald-700">
              เสร็จแล้ว {completedTasks.length} งาน
            </p>
          </div>
          <div className="stat-icon bg-emerald-50 text-emerald-700">
            <ListChecks className="h-5 w-5" />
          </div>
        </Link>

        <a href="#review-list"
          data-testid="kpi-review"
          className="dashboard-stat"
        >
          <div>
            <p className="text-xs font-medium text-slate-600 sm:text-sm">
              {canReview ? 'รอฉันตรวจ' : 'งานที่ส่งตรวจ'}
            </p>
            <h3 className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl text-amber-700">
              <StatCount value={reviewTasks.length} /> <span className="text-xs font-normal text-slate-500">งาน</span>
            </h3>
            <p className="mt-1 text-xs font-medium text-amber-700">{canReview ? 'ทุกโปรเจคที่ตรวจได้' : 'ส่งให้ผู้ดูแลแล้ว'}</p>
          </div>
          <div className="stat-icon bg-amber-50 text-amber-700">
            <Clock className="h-5 w-5" />
          </div>
        </a>

        <Link to="/my-tasks?filter=overdue"
          data-testid="kpi-overdue" data-clear={!overdueTasks.length}
          className="dashboard-stat"
        >
          <div>
            <p className="text-xs font-medium text-slate-600 sm:text-sm">
              งานของฉันเลยกำหนด
            </p>
            <h3 className="mt-1 text-2xl font-semibold tabular-nums sm:text-3xl text-rose-600">
              <StatCount value={overdueTasks.length} /> <span className="text-xs font-normal text-slate-500">งาน</span>
            </h3>
            <p className="mt-1 text-xs font-medium text-rose-700">{overdueTasks.length ? 'ต้องติดตาม' : 'ไม่มีงานค้างส่ง'}</p>
          </div>
          <div className="stat-icon bg-rose-50 text-rose-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
        </Link>
      </div>

      {/* Main 2-Column Body */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.8fr)_minmax(320px,1fr)]">
        <div className="contents lg:block lg:min-w-0 lg:space-y-6">
          {/* My Tasks Preview */}
          <div className="surface min-w-0 p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
              <h3 className="section-title">
                <span className="icon-chip bg-indigo-50 text-indigo-600"><UserCheck className="h-5 w-5" /></span>
                <span>งานของฉัน<span className="hidden sm:inline"> ({currentUser.name})</span></span>
              </h3>
              <Link
                to="/my-tasks"
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50"
              >
                <span>ดูทั้งหมด ({myTasks.length})</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div role="group" aria-label="กรองงานของฉันตามสถานะ" className="mb-2 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 xl:grid-cols-4">
              {tabs.map(key => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected === key}
                  onClick={() => setSelectedGroup(key)}
                  className="min-h-9 rounded-lg px-1 py-1 text-xs font-medium text-slate-600 transition-colors hover:text-indigo-700 aria-pressed:bg-white aria-pressed:font-semibold aria-pressed:text-indigo-700 aria-pressed:shadow-sm sm:text-sm"
                >
                  {taskGroups[key].label} <span className="tabular-nums">({counts[key]})</span>
                </button>
              ))}
            </div>
            {myTasks.length === 0 ? (
              <div className="empty-state">
                <ListChecks className="h-8 w-8 text-slate-300" />
                <p className="font-semibold text-slate-600">ไม่มีงานที่ได้รับมอบหมายในขณะนี้</p>
                {canCreateProject(currentUser) ? (
                  visibleProjects.length > 0 ? (
                    <>
                      <p className="max-w-sm text-xs text-slate-500">
                        เริ่มต้นสร้างงานใหม่เพื่อติดตามความคืบหน้าและกำหนดส่งของทีม
                      </p>
                      {canCreateTask(currentUser) && onOpenCreateTask ? (
                        <button
                          type="button"
                          onClick={() => onOpenCreateTask()}
                          className="btn-secondary mt-1 px-3.5 text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>สร้างงานใหม่</span>
                        </button>
                      ) : (
                        <Link to="/my-tasks" className="btn-secondary mt-1 px-3.5 text-xs">
                          ไปที่งานของฉัน
                        </Link>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="max-w-sm text-xs text-slate-500">
                        ยังไม่มีโปรเจคในระบบ สร้างโปรเจคแรกก่อนเพื่อเริ่มสร้างและมอบหมายงาน
                      </p>
                      {onOpenCreateProject ? (
                        <button
                          type="button"
                          onClick={onOpenCreateProject}
                          className="btn-secondary mt-1 px-3.5 text-xs"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>สร้างโปรเจคแรก</span>
                        </button>
                      ) : (
                        <Link to="/projects" className="btn-secondary mt-1 px-3.5 text-xs">
                          <Plus className="h-3.5 w-3.5" />
                          <span>สร้างโปรเจคแรก</span>
                        </Link>
                      )}
                    </>
                  )
                ) : (
                  <p className="max-w-sm text-xs text-slate-500">
                    {visibleProjects.length === 0
                      ? 'คุณยังไม่ได้รับเพิ่มเข้าโปรเจค กรุณารอหัวหน้างาน (Supervisor) หรือ Admin เพิ่มคุณเข้าโปรเจคและมอบหมายงาน'
                      : 'เมื่อหัวหน้างานหรือ Admin มอบหมายงานให้คุณ รายการงานจะแสดงที่นี่'}
                  </p>
                )}
              </div>
            ) : groups[selected].length === 0 ? (
              <div className="empty-state">ไม่มีงานในกลุ่มนี้</div>
            ) : (
              <div className="space-y-0.5">
                {groups[selected].slice(0, 5).map((task) => {
                  const prj = visibleProjects.find((p) => p.id === task.projectId);
                  const overdue = isTaskOverdue(task, todayStr);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onOpenTaskDetail(task.id)}
                      className="dashboard-task flex w-full flex-col gap-2 rounded-lg px-1 py-2.5 text-left hover:bg-indigo-50/60 sm:flex-row sm:items-center sm:justify-between sm:px-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full shadow-sm ring-2 ring-white"
                            style={{ backgroundColor: prj?.color ?? '#94a3b8' }}
                          />
                          <h4 className="min-w-0 break-words text-sm font-semibold leading-relaxed text-slate-800">
                            {task.title}
                          </h4>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pl-[18px] text-xs leading-relaxed text-slate-600 [overflow-wrap:anywhere]">
                          <span>{prj?.name ?? '-'}</span>
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            กำหนด: {formatThaiDateShort(task.dueDate)}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pl-[18px] sm:shrink-0 sm:pl-0">
                        {overdue && (
                          <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                            เลยกำหนด
                          </span>
                        )}
                        <StatusBadge status={task.status} />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Urgent & Review Queue */}
          <div id="review-list" tabIndex={-1} className="surface min-w-0 p-4 sm:p-5">
            <h3 className="section-title mb-3 border-b border-slate-100 pb-3">
              <span className="icon-chip bg-amber-50 text-amber-700"><Bell className="h-5 w-5" /></span>
              <span>งานที่ต้องติดตาม</span>
            </h3>

            {urgentQueue.length === 0 ? (
              <div className="empty-state">
                <Bell className="h-8 w-8 text-slate-300" />
                <p className="font-semibold text-slate-600">ไม่มีงานเลยกำหนดหรือค้างรอตรวจสอบ</p>
                <p className="max-w-sm text-xs text-slate-500">
                  ยอดเยี่ยม! ยังไม่มีงานเร่งด่วนค้างอยู่ในขณะนี้ คุณสามารถดูตารางงานล่วงหน้าได้ในปฏิทินรวม
                </p>
                <Link to="/schedule" className="btn-secondary mt-1 px-3.5 text-xs">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>ดูปฏิทินรวม</span>
                </Link>
              </div>
            ) : (
              <div className="max-h-80 space-y-2.5 overflow-y-auto p-1">
                {urgentQueue.map((task) => {
                  const prj = visibleProjects.find((p) => p.id === task.projectId);
                  const assignee = users.find((u) => u.id === task.assigneeId);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onOpenTaskDetail(task.id)}
                      className="dashboard-task flex w-full flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 text-left hover:bg-indigo-50 sm:flex-nowrap"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <span className="break-words text-xs font-medium text-slate-600">
                          {prj?.name ?? ''}
                        </span>
                        <h5 className="break-words text-sm font-semibold leading-relaxed text-slate-800">
                          {task.title}
                        </h5>
                        <p className="text-xs text-slate-500">
                          ผู้รับผิดชอบ: {assignee?.name ?? '-'} ·{' '}
                          {formatThaiDateShort(task.startDate)} - {formatThaiDateShort(task.dueDate)}
                        </p>
                      </div>
                      {task.status === 'review' ? (
                        <span className="shrink-0 rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-900">
                          {canReview ? 'ตรวจงาน' : 'รอตรวจสอบ'}
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-lg bg-rose-100 px-3 py-1.5 text-xs font-semibold text-rose-800">
                          เลยกำหนด
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="contents lg:block lg:min-w-0 lg:space-y-6">
          <DashboardTaskChart counts={counts} />
          {/* Right Col: Visible Projects Progress */}
          <div className="surface min-w-0 p-4 sm:p-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-1 border-b border-slate-100 pb-3">
              <h3 className="section-title">ความคืบหน้าโปรเจคของฉัน</h3>
              <Link to="/projects" className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50">
                ดูทั้งหมด
              </Link>
            </div>

            {myProjects.length === 0 ? (
              <div className="empty-state">
                <FolderOpen className="h-8 w-8 text-slate-300" />
                <p className="font-semibold text-slate-600">ยังไม่มีโปรเจคที่เข้าร่วม</p>
                {canCreateProject(currentUser) ? (
                  <>
                    <p className="max-w-xs text-xs text-slate-500">
                      เริ่มต้นสร้างโปรเจคแรกเพื่อจัดระเบียบงานและเชิญสมาชิกเข้าทีม
                    </p>
                    {onOpenCreateProject ? (
                      <button
                        type="button"
                        onClick={onOpenCreateProject}
                        className="btn-secondary mt-1 px-3.5 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>สร้างโปรเจคใหม่</span>
                      </button>
                    ) : (
                      <Link to="/projects" className="btn-secondary mt-1 px-3.5 text-xs">
                        <Plus className="h-3.5 w-3.5" />
                        <span>สร้างโปรเจคใหม่</span>
                      </Link>
                    )}
                  </>
                ) : (
                  <p className="max-w-xs text-xs text-slate-500">
                    กรุณารอหัวหน้างาน (Supervisor) หรือ Admin เพิ่มคุณเป็นสมาชิกในโปรเจค จึงจะสามารถเข้าดูความคืบหน้าได้ที่นี่
                  </p>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {myProjects.map((project) => {
                  const prjTasks = visibleTasks.filter((t) => t.projectId === project.id);
                  const done = prjTasks.filter((t) => t.status === 'completed').length;
                  const pct = prjTasks.length > 0 ? Math.round((done / prjTasks.length) * 100) : 0;
                  const supervisor = users.find((u) => u.id === project.supervisorId);

                  return (
                    <Link
                      key={project.id}
                      to={`/projects/${project.id}`}
                      className="block rounded-lg px-1 py-4 transition-colors hover:bg-indigo-50/60 sm:px-2"
                    >
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-800">
                          <span
                            className="h-3 w-3 shrink-0 rounded-full"
                            style={{ backgroundColor: project.color }}
                          />
                          <span className="truncate">{project.name}</span>
                        </span>
                        <span className="shrink-0 text-xs font-bold text-slate-700">{pct}%</span>
                      </div>
                      <div className="my-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="dashboard-progress h-full rounded-full"
                          style={{ width: `${pct}%`, backgroundColor: project.color }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
                        <span>หัวหน้า: {supervisor ? supervisor.name.split(' ')[0] : '-'}</span>
                        <span>
                          {done}/{prjTasks.length} งานเสร็จสิ้น
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
