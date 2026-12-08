import { participatesInTask } from '../domain/rbac';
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
} from 'lucide-react';
import { formatThaiDateShort, getTodayStr, isTaskOverdue } from '../domain/dates';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { StatusBadge } from '../components/ui/Badges';

interface DashboardPageProps {
  onOpenTaskDetail: (taskId: string) => void;
}

export function DashboardPage({ onOpenTaskDetail }: DashboardPageProps) {
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks, users } = useWorkspace();

  if (!currentUser) return null;

  const todayStr = getTodayStr();
  const completedTasks = visibleTasks.filter((t) => t.status === 'completed');
  const reviewTasks = visibleTasks.filter((t) => t.status === 'review');
  const overdueTasks = visibleTasks.filter((t) => isTaskOverdue(t, todayStr));
  const myTasks = visibleTasks.filter((t) => participatesInTask(t, currentUser.id));
  const urgentQueue = visibleTasks
    .filter((t) => t.status === 'review' || isTaskOverdue(t, todayStr))
    .slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Greeting hero */}
      <section className="page-hero">
        <div className="relative z-10 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm font-medium text-indigo-100">
              {new Date().toLocaleDateString('th-TH', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </p>
            <h2 className="mt-1 text-2xl font-bold tracking-tight md:text-3xl">
              สวัสดี, {currentUser.name.split(' ')[0]} 👋
            </h2>
            <p className="mt-1.5 max-w-xl text-sm text-indigo-100/90">
              ภาพรวมงานและโปรเจคที่คุณเกี่ยวข้อง อัปเดตแบบเรียลไทม์
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/my-tasks"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-sm font-semibold text-indigo-700 shadow-lg shadow-indigo-900/20 transition hover:-translate-y-0.5 hover:shadow-xl"
            >
              <UserCheck className="h-4 w-4" />
              ไปที่งานของฉัน
            </Link>
            <Link
              to="/schedule"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/30 backdrop-blur transition hover:bg-white/25"
            >
              <Calendar className="h-4 w-4" />
              ปฏิทินรวม
            </Link>
          </div>
        </div>
      </section>

      {/* 4 Scoped KPI Stat Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          data-testid="kpi-projects"
          className="surface surface-hover relative flex items-center justify-between overflow-hidden p-5"
        >
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-500">
              โปรเจคของฉัน
            </p>
            <h3 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-800">
              {visibleProjects.length}{' '}
              <span className="text-xs font-normal text-slate-500">โปรเจค</span>
            </h3>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
            <FolderOpen className="h-6 w-6" />
          </div>
        </div>

        <div
          data-testid="kpi-tasks"
          className="surface surface-hover relative flex items-center justify-between overflow-hidden p-5"
        >
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-500">
              งานทั้งหมด
            </p>
            <h3 className="mt-1.5 text-3xl font-bold tracking-tight text-slate-800">
              {visibleTasks.length} <span className="text-xs font-normal text-slate-500">งาน</span>
            </h3>
            <p className="mt-1 text-xs font-medium text-emerald-600">
              เสร็จแล้ว {completedTasks.length} งาน
            </p>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-600 text-white shadow-lg shadow-emerald-500/30">
            <ListChecks className="h-6 w-6" />
          </div>
        </div>

        <div
          data-testid="kpi-review"
          className="surface surface-hover relative flex items-center justify-between overflow-hidden p-5"
        >
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-500">
              รอตรวจสอบ (Review)
            </p>
            <h3 className="mt-1.5 text-3xl font-bold tracking-tight text-amber-600">
              {reviewTasks.length} <span className="text-xs font-normal text-slate-500">งาน</span>
            </h3>
            <p className="mt-1 text-xs font-medium text-amber-600">ต้องการการอนุมัติ</p>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white shadow-lg shadow-amber-500/30">
            <Clock className="h-6 w-6" />
          </div>
        </div>

        <div
          data-testid="kpi-overdue"
          className="surface surface-hover relative flex items-center justify-between overflow-hidden p-5"
        >
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-500">
              งานเลยกำหนด (Overdue)
            </p>
            <h3 className="mt-1.5 text-3xl font-bold tracking-tight text-rose-600">
              {overdueTasks.length} <span className="text-xs font-normal text-slate-500">งาน</span>
            </h3>
            <p className="mt-1 text-xs font-medium text-rose-500">เลยกำหนดส่ง ณ วันนี้</p>
          </div>
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-lg shadow-rose-500/30">
            <AlertTriangle className="h-6 w-6" />
          </div>
        </div>
      </div>

      {/* Main 2-Column Body */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* My Tasks Preview */}
          <div className="surface p-5 md:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="section-title">
                <span className="icon-chip bg-indigo-50 text-indigo-600"><UserCheck className="h-5 w-5" /></span>
                <span>งานของฉัน ({currentUser.name})</span>
              </h3>
              <Link
                to="/my-tasks"
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50"
              >
                <span>ดูทั้งหมด ({myTasks.length})</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {myTasks.length === 0 ? (
              <p className="empty-state">
                ไม่มีงานที่ได้รับมอบหมายในขณะนี้
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {myTasks.slice(0, 5).map((task) => {
                  const prj = visibleProjects.find((p) => p.id === task.projectId);
                  const overdue = isTaskOverdue(task, todayStr);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onOpenTaskDetail(task.id)}
                      className="group flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-indigo-50/50"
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
                        <div className="flex items-center gap-3 pl-4 text-xs text-slate-400">
                          <span>{prj?.name ?? '-'}</span>
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            กำหนด: {formatThaiDateShort(task.dueDate)}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {overdue && (
                          <span className="rounded bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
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
          <div className="surface p-5 md:p-6">
            <h3 className="section-title mb-4">
              <span className="icon-chip bg-amber-50 text-amber-600"><Bell className="h-5 w-5" /></span>
              <span>งานเร่งรัด &amp; รอการอนุมัติ</span>
            </h3>

            {urgentQueue.length === 0 ? (
              <p className="empty-state">
                ไม่มีงานเลยกำหนดหรือค้างรอตรวจสอบ
              </p>
            ) : (
              <div className="space-y-2.5">
                {urgentQueue.map((task) => {
                  const prj = visibleProjects.find((p) => p.id === task.projectId);
                  const assignee = users.find((u) => u.id === task.assigneeId);
                  return (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => onOpenTaskDetail(task.id)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-100 bg-gradient-to-r from-slate-50 to-white p-3.5 text-left transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <span className="text-[10px] font-bold uppercase text-slate-400">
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
                        <span className="shrink-0 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-3 py-1 text-xs font-semibold text-white shadow-sm shadow-amber-500/30">
                          อนุมัติงาน
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-gradient-to-r from-rose-500 to-pink-600 px-2.5 py-1 text-xs font-semibold text-white shadow-sm shadow-rose-500/30">
                          เร่งรัด
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Col: Visible Projects Progress */}
        <div className="surface p-5 md:p-6">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="section-title">ความคืบหน้าโปรเจคของฉัน</h3>
            <Link to="/projects" className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50">
              ดูทั้งหมด
            </Link>
          </div>

          {visibleProjects.length === 0 ? (
            <p className="empty-state">ยังไม่มีโปรเจคที่เข้าร่วม</p>
          ) : (
            <div className="space-y-4">
              {visibleProjects.map((project) => {
                const prjTasks = visibleTasks.filter((t) => t.projectId === project.id);
                const done = prjTasks.filter((t) => t.status === 'completed').length;
                const pct = prjTasks.length > 0 ? Math.round((done / prjTasks.length) * 100) : 0;
                const supervisor = users.find((u) => u.id === project.supervisorId);

                return (
                  <Link
                    key={project.id}
                    to={`/projects/${project.id}`}
                    className="block rounded-xl border border-slate-100 p-3.5 transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md"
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
                    <div className="mb-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 shadow-inner">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: project.color }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-400">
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
  );
}
