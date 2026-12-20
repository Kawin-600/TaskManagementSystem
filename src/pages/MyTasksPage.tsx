import { canCreateProject, canCreateTask, participatesInTask } from '../domain/rbac';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Calendar, Plus, Filter, CheckSquare, FolderOpen, RotateCcw } from 'lucide-react';
import { readOnboardingState, updateOnboardingState } from '../domain/onboarding';
import {
  addDays,
  calculateDaysBetween,
  formatThaiDateShort,
  getTodayStr,
  isTaskOverdue,
} from '../domain/dates';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { TaskPriority, TaskStatus } from '../types/models';
import { PriorityBadge, StatusBadge } from '../components/ui/Badges';
import { WorkspaceSkeleton } from '../components/ui/Loading';

type MyTasksFilter = 'all' | TaskStatus | 'overdue' | 'today' | 'week';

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
  'today',
  'week',
];

export function MyTasksPage({ onOpenTaskDetail, onOpenCreateTask }: MyTasksPageProps) {
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks, isLoading } = useWorkspace();
  const [searchParams, setSearchParams] = useSearchParams();

  const paramFilter = searchParams.get('filter') as MyTasksFilter | null;
  const statusFilter: MyTasksFilter =
    paramFilter && VALID_FILTERS.includes(paramFilter) ? paramFilter : 'all';

  const [filtersOpen, setFiltersOpen] = useState(false);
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
    const weekEnd = addDays(todayStr, 7);
    return myTasks
      .filter((t) => {
        if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
        if (statusFilter === 'today') return t.status !== 'completed' && t.dueDate === todayStr;
        if (statusFilter === 'week') return t.status !== 'completed' && t.dueDate > todayStr && t.dueDate <= weekEnd;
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
  if (isLoading) return <WorkspaceSkeleton label="กำลังโหลดงานของฉัน..." />;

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
    <div className="space-y-4">
      {/* Filter Controls Card */}
      <div className="surface space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="view-tabs max-sm:grid max-sm:w-full max-sm:grid-cols-2">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={statusFilter === tab.id}
                onClick={() => handleFilterClick(tab.id)}
                className={`view-tab ${
                  statusFilter === tab.id
                    ? tab.id === 'overdue'
                      ? 'bg-rose-700 text-white'
                      : 'view-tab-active'
                    : 'view-tab-idle'
                }`}
              >
                {tab.label} ({tab.count})
              </button>
            ))}
          </div>
        </div>

        {(statusFilter === 'today' || statusFilter === 'week') && (
          <button className="btn-secondary" onClick={() => handleFilterClick('all')}>
            {statusFilter === 'today' ? 'ครบกำหนดวันนี้' : 'ครบกำหนดใน 7 วันถัดไป'} · ล้างตัวกรอง
          </button>
        )}
        <button type="button" className="btn-secondary w-full sm:hidden" aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen(open => !open)}>
          <Filter size={16} /> ตัวกรองและการเรียงลำดับ {projectFilter !== 'all' || sortBy !== 'dueDate' ? '•' : ''}
        </button>
        <div className={`filter-controls ${filtersOpen ? '' : 'max-sm:hidden'}`}>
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
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-l-4 border-indigo-500 bg-indigo-50 px-3 py-3 text-sm font-semibold text-indigo-950 [overflow-wrap:anywhere] sm:px-4">
                  {group[0].module?.trim() && <span>{group[0].module}</span>}
                  <span className="text-[13px] font-medium text-indigo-800">{visibleProjects.find((p) => p.id === group[0].projectId)?.name ?? '-'} · {group.length} งาน</span>
                </div>
                <div className="divide-y divide-slate-100">
            {group.map((task) => {
              const overdue = isTaskOverdue(task, todayStr);
              const days = calculateDaysBetween(task.startDate, task.dueDate);

              return (
                <button
                  key={task.id}
                  type="button"
                  onClick={() => onOpenTaskDetail(task.id)}
                  className="group flex w-full flex-col justify-between gap-2 px-4 py-4 text-left transition-colors hover:bg-indigo-50/50 sm:flex-row sm:items-center sm:px-5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">

                      <span
                        className={`min-w-0 break-words text-sm font-semibold leading-relaxed ${
                          overdue ? 'text-rose-600' : 'text-slate-800 group-hover:text-indigo-700'
                        }`}
                      >
                        {task.title}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-relaxed text-slate-600 [overflow-wrap:anywhere]">

                      {task.feature?.trim() && task.feature.trim() !== task.title.trim() && <span>Feature: {task.feature}</span>}
                      <span className="flex items-center gap-1">
                        <Calendar className="h-3 w-3" />
                        {formatThaiDateShort(task.startDate)} - {formatThaiDateShort(task.dueDate)} (
                        {days} วัน)
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:pl-0">
                    {overdue && (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200">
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
