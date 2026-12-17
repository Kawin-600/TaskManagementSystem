import { canCreateProject, canCreateTask, participatesInTask } from '../domain/rbac';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar, Plus, Filter, CheckSquare, FolderOpen, RotateCcw } from 'lucide-react';
import { readOnboardingState, updateOnboardingState } from '../domain/onboarding';
import {
  calculateDaysBetween,
  formatThaiDateShort,
  getTodayStr,
  isTaskOverdue,
} from '../domain/dates';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { TaskPriority, TaskStatus } from '../types/models';
import { PriorityBadge, StatusBadge } from '../components/ui/Badges';

type MyTasksFilter = 'all' | TaskStatus | 'overdue';

interface MyTasksPageProps {
  onOpenTaskDetail: (taskId: string) => void;
  onOpenCreateTask: (opts?: { projectId?: string; startDate?: string }) => void;
}

const PRIORITY_RANK: Record<TaskPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const VALID_FILTERS: MyTasksFilter[] = [
  'all',
  'todo',
  'in_progress',
  'review',
  'completed',
  'overdue',
];

export function MyTasksPage({ onOpenTaskDetail, onOpenCreateTask }: MyTasksPageProps) {
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramFilter = searchParams.get('filter') as MyTasksFilter | null;
  const statusFilter: MyTasksFilter =
    paramFilter && VALID_FILTERS.includes(paramFilter) ? paramFilter : 'all';

  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<'dueDate' | 'priority'>('dueDate');

  useEffect(() => {
    if (!currentUser) return;
    if (!readOnboardingState(currentUser.id).visitedMyTasks) {
      updateOnboardingState(currentUser.id, { visitedMyTasks: true });
    }
  }, [currentUser]);

  const todayStr = getTodayStr();
  const myTasks = useMemo(
    () => (currentUser ? visibleTasks.filter((t) => participatesInTask(t, currentUser.id)) : []),
    [currentUser, visibleTasks],
  );

  const filteredTasks = useMemo(() => {
    return myTasks
      .filter((t) => {
        if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
        if (statusFilter === 'overdue') return isTaskOverdue(t, todayStr);
        if (statusFilter !== 'all' && t.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'priority') {
          const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
          if (diff !== 0) return diff;
        }
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [myTasks, projectFilter, statusFilter, sortBy, todayStr]);

  const groupedTasks = useMemo(() => {
    const groups = new Map<string, typeof filteredTasks>();
    for (const task of filteredTasks) {
      const key = JSON.stringify([task.projectId, (task.module?.trim() || '').toLocaleLowerCase()]);
      const group = groups.get(key) ?? [];
      group.push(task);
      groups.set(key, group);
    }
    return [...groups.entries()];
  }, [filteredTasks]);

  if (!currentUser) return null;

  const handleFilterClick = (next: MyTasksFilter) => {
    if (next === 'all') {
      setSearchParams({});
    } else {
      setSearchParams({ filter: next });
    }
  };

  const tabs: Array<{ id: MyTasksFilter; label: string; count: number }> = [
    { id: 'all', label: 'ทั้งหมด', count: myTasks.length },
    { id: 'todo', label: 'รอดำเนินการ', count: myTasks.filter((t) => t.status === 'todo').length },
    {
      id: 'in_progress',
      label: 'กำลังทำ',
      count: myTasks.filter((t) => t.status === 'in_progress').length,
    },
    { id: 'review', label: 'รอตรวจสอบ', count: myTasks.filter((t) => t.status === 'review').length },
    {
      id: 'completed',
      label: 'เสร็จสิ้น',
      count: myTasks.filter((t) => t.status === 'completed').length,
    },
    {
      id: 'overdue',
      label: 'เลยกำหนด',
      count: myTasks.filter((t) => isTaskOverdue(t, todayStr)).length,
    },
  ];

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Filter Controls Card */}
      <div className="surface space-y-4 p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleFilterClick(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === tab.id
                    ? tab.id === 'overdue'
                      ? 'bg-gradient-to-r from-rose-500 to-pink-600 text-white shadow-sm shadow-rose-500/30'
                      : 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>

          {canCreateTask(currentUser) && (
            <button
              type="button"
              disabled={visibleProjects.length === 0}
              onClick={() => onOpenCreateTask()}
              className="btn-primary px-3.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>เพิ่มงานใหม่</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-slate-500">
            <span className="icon-chip h-7 w-7 rounded-lg bg-indigo-50 text-indigo-600"><Filter className="h-3.5 w-3.5" /></span>
            กรองเพิ่มเติม:
          </span>

          <select
            aria-label="กรองตามโปรเจค"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
          >
            <option value="all">ทุกโปรเจคของฉัน</option>
            {visibleProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="เรียงลำดับ"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'dueDate' | 'priority')}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
          >
            <option value="dueDate">เรียงตามวันกำหนดส่ง</option>
            <option value="priority">เรียงตามความสำคัญ</option>
          </select>
        </div>
      </div>

      {/* Tasks List */}
      <div className="surface overflow-hidden">
        {filteredTasks.length === 0 ? (
          <div className="empty-state m-4">
            <CheckSquare className="h-9 w-9 text-slate-300" />
            {myTasks.length > 0 ? (
              <>
                <p className="font-semibold text-slate-600">ไม่มีงานที่ตรงกับตัวกรองที่เลือก</p>
                <p className="max-w-md text-xs text-slate-500">
                  ลองเปลี่ยนสถานะหรือโปรเจคที่กรอง หรือล้างตัวกรองเพื่อดูงานทั้งหมดของคุณ
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setProjectFilter('all');
                    handleFilterClick('all');
                  }}
                  className="btn-secondary mt-1 text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>ล้างตัวกรอง</span>
                </button>
              </>
            ) : canCreateTask(currentUser) && visibleProjects.length > 0 ? (
              <>
                <p className="font-semibold text-slate-600">ยังไม่มีงานที่ได้รับมอบหมาย</p>
                <p className="max-w-md text-xs text-slate-500">
                  เริ่มต้นสร้างงานแรกเพื่อวางแผนกำหนดส่งและติดตามความคืบหน้า
                </p>
                <button
                  type="button"
                  onClick={() => onOpenCreateTask()}
                  className="btn-primary mt-1 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>สร้างงานแรก</span>
                </button>
              </>
            ) : canCreateProject(currentUser) && visibleProjects.length === 0 ? (
              <>
                <p className="font-semibold text-slate-600">ยังไม่มีโปรเจคและงานในระบบ</p>
                <p className="max-w-md text-xs text-slate-500">
                  สร้างโปรเจคแรกก่อน จึงจะสามารถสร้างและมอบหมายงานได้
                </p>
                <Link to="/projects" className="btn-primary mt-1 text-xs">
                  <FolderOpen className="h-3.5 w-3.5" />
                  <span>สร้างโปรเจคแรก</span>
                </Link>
              </>
            ) : (
              <>
                <p className="font-semibold text-slate-600">ยังไม่มีงานที่ได้รับมอบหมายในขณะนี้</p>
                <p className="max-w-md text-xs text-slate-500">
                  {visibleProjects.length === 0
                    ? 'คุณยังไม่ได้รับเพิ่มเข้าโปรเจคใด กรุณารอหัวหน้างาน (Supervisor) หรือ Admin เพิ่มคุณเข้าโปรเจคและมอบหมายงาน'
                    : 'เมื่อหัวหน้างาน (Supervisor) หรือ Admin มอบหมายงานให้คุณ รายการงานจะแสดงที่นี่'}
                </p>
                {visibleProjects.length > 0 && (
                  <Link to="/projects" className="btn-secondary mt-1 text-xs">
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>ดูโปรเจคที่เข้าร่วม</span>
                  </Link>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {groupedTasks.map(([key, group]) => (
              <section key={key}>
                <div className="flex flex-wrap items-center gap-2 border-l-4 border-indigo-500 bg-gradient-to-r from-indigo-50 via-violet-50/60 to-transparent px-5 py-2.5 text-xs font-semibold text-indigo-900">
                  <span>{group[0].module?.trim() || 'ไม่ได้ระบุ Module'}</span>
                  <span className="rounded-full bg-white/80 px-2 py-0.5 font-medium text-indigo-600 ring-1 ring-indigo-100">{visibleProjects.find((p) => p.id === group[0].projectId)?.name ?? '-'} · {group.length} งาน</span>
                </div>
                <div className="divide-y divide-slate-100">
            {group.map((task) => {
              const prj = visibleProjects.find((p) => p.id === task.projectId);
              const overdue = isTaskOverdue(task, todayStr);
              const days = calculateDaysBetween(task.startDate, task.dueDate);

              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onOpenTaskDetail(task.id)}
                  className="group flex w-full flex-col justify-between gap-3 px-5 py-3.5 text-left transition hover:bg-indigo-50/40 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full shadow-sm ring-2 ring-white"
                        style={{ backgroundColor: prj?.color ?? '#4f46e5' }}
                      />
                      <span
                        className={`min-w-0 break-words text-sm font-semibold leading-relaxed ${
                          overdue ? 'text-rose-600' : 'text-slate-800 group-hover:text-indigo-700'
                        }`}
                      >
                        {task.title}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 pl-4 text-xs text-slate-400">
                      <span>{prj?.name ?? '-'}</span>
                      {task.feature?.trim() && task.feature.trim() !== task.title.trim() && <span>Feature: {task.feature}</span>}
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {formatThaiDateShort(task.startDate)} - {formatThaiDateShort(task.dueDate)} (
                        {days} วัน)
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 pl-4 sm:pl-0">
                    {overdue && (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                        เลยกำหนด
                      </span>
                    )}
                    <PriorityBadge priority={task.priority} />
                    <StatusBadge status={task.status} />
                  </div>
                </button>
              );
            })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
