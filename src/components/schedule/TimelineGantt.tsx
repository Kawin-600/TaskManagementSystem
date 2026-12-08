import { Fragment, useMemo } from 'react';
import { ZoomIn } from 'lucide-react';
import { calculateDaysBetween, isTaskOverdue } from '../../domain/dates';
import { buildGanttDays, computeGanttBarBounds } from '../../domain/scheduleLayout';
import type { Project, Task, TaskStatus, User } from '../../types/models';
import { AvatarCircle } from '../ui/Badges';

export type TimelineZoom = 'compact' | 'normal' | 'wide';
export type TimelineColorMode = 'project' | 'status';

interface TimelineGanttProps {
  yearMonth: string;
  todayStr: string;
  tasks: Task[];
  projects: Project[];
  users: User[];
  zoom: TimelineZoom;
  colorMode: TimelineColorMode;
  onZoomChange: (zoom: TimelineZoom) => void;
  onColorModeChange: (mode: TimelineColorMode) => void;
  onTaskClick: (taskId: string) => void;
}

const ZOOM_WIDTHS: Record<TimelineZoom, number> = {
  compact: 36,
  normal: 46,
  wide: 60,
};

const STATUS_BAR_COLORS: Record<TaskStatus, string> = {
  todo: '#64748b',
  in_progress: '#4f46e5',
  review: '#f59e0b',
  completed: '#10b981',
};

export function TimelineGantt({
  yearMonth,
  todayStr,
  tasks,
  projects,
  users,
  zoom,
  colorMode,
  onZoomChange,
  onColorModeChange,
  onTaskClick,
}: TimelineGanttProps) {
  const colWidth = ZOOM_WIDTHS[zoom];
  const dayColumns = useMemo(() => buildGanttDays(yearMonth, todayStr), [yearMonth, todayStr]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const orderedTasks = useMemo(() => {
    const groups = new Map<string, Task[]>();
    tasks.forEach((task) => {
      const key = JSON.stringify([task.projectId, (task.module?.trim() || '').toLocaleLowerCase()]);
      groups.set(key, [...(groups.get(key) ?? []), task]);
    });
    return [...groups.values()].flatMap((group) => group.map((task, index) => ({ task, first: index === 0, count: group.length })));
  }, [tasks]);

  const todayIdx = dayColumns.findIndex((d) => d.isToday);

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-slate-50 to-white px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 flex items-center gap-1.5 font-semibold text-slate-600">
            <span className="icon-chip h-7 w-7 rounded-lg bg-indigo-50 text-indigo-600"><ZoomIn className="h-3.5 w-3.5" /></span>
            ขนาดตาราง:
          </span>
          {(
            [
              { id: 'compact', label: 'กะทัดรัด' },
              { id: 'normal', label: 'ปกติ' },
              { id: 'wide', label: 'กว้าง' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onZoomChange(item.id)}
              className={`rounded-lg px-3 py-1.5 font-semibold transition ${
                zoom === item.id
                  ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-500/25'
                  : 'border border-slate-200 bg-white text-slate-600 shadow-sm hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200/60">
            <span className="px-1.5 text-[11px] font-semibold text-slate-500">สีแถบ:</span>
            <button
              type="button"
              onClick={() => onColorModeChange('project')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                colorMode === 'project' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              ตามโปรเจค
            </button>
            <button
              type="button"
              onClick={() => onColorModeChange('status')}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                colorMode === 'status' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              ตามสถานะ
            </button>
          </div>

          <div className="hidden items-center gap-3 text-[11px] text-slate-500 sm:flex">
            <span className="flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500 ring-2 ring-rose-200" />
              เลยกำหนด
            </span>
            <span className="flex items-center gap-1.5 font-semibold text-rose-600">
              <span className="relative h-3.5 w-0.5 rounded-full bg-rose-500"><span className="absolute -left-[3px] -top-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-rose-100" /></span>
              เส้นวันนี้
            </span>
          </div>
        </div>
      </div>

      {/* Split Scrollable Gantt */}
      <div className="relative flex overflow-x-auto">
        {/* Sticky Left Column */}
        <div className="sticky left-0 z-20 w-60 shrink-0 border-r border-slate-200/80 bg-white shadow-[4px_0_12px_-6px_rgb(15_23_42_/_0.12)] md:w-72">
          <div className="flex h-12 items-center border-b border-slate-200/80 bg-slate-50 px-3.5 text-xs font-bold uppercase tracking-wider text-slate-600">
            รายละเอียดงาน ({tasks.length})
          </div>
          {tasks.length === 0 ? (
            <div className="empty-state m-3 py-8 text-xs">ไม่มีรายการงานในช่วงนี้</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {orderedTasks.map(({ task, first, count }) => {
                const prj = projectMap.get(task.projectId);
                const assignee = userMap.get(task.assigneeId);
                const overdue = isTaskOverdue(task, todayStr);
                return (
                  <Fragment key={task.id}>
                  {first && <div className="flex h-8 items-center gap-2 border-l-4 border-indigo-500 bg-gradient-to-r from-indigo-50 to-violet-50/60 px-3 text-xs font-bold text-indigo-900"><span className="truncate">{task.module?.trim() || 'ไม่ได้ระบุ Module'}</span><span className="shrink-0 rounded-full bg-white/80 px-1.5 text-[10px] font-medium text-indigo-600 ring-1 ring-indigo-100">{count} งาน · {prj?.name}</span></div>}
                  <button
                    type="button"
                    onClick={() => onTaskClick(task.id)}
                    className="group flex h-12 w-full items-center justify-between gap-2 px-3 text-left transition hover:bg-indigo-50/40"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full ring-2 ring-white shadow-sm"
                          style={{ backgroundColor: prj?.color ?? '#94a3b8' }}
                        />
                        <span
                          className={`truncate text-xs font-semibold ${
                            overdue ? 'text-rose-600' : 'text-slate-800 group-hover:text-indigo-700'
                          }`}
                        >
                          {task.title}
                        </span>
                      </div>
                      <p className="truncate pl-3.5 text-[10px] text-slate-500">{task.feature?.trim() || 'ไม่ได้ระบุ Feature'}</p>
                    </div>
                    <AvatarCircle
                      avatar={assignee?.avatar ?? '?'}
                      color={assignee?.color}
                      size="xs"
                    />
                  </button>
                  </Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Timeline Grid */}
        <div className="min-w-max flex-1">
          <div className="flex h-12 items-end border-b border-slate-200/80 bg-slate-50">
            {dayColumns.map((day) => (
              <div
                key={day.dateStr}
                style={{ width: `${colWidth}px` }}
                className={`flex h-full shrink-0 flex-col items-center justify-center border-r border-slate-100 ${
                  day.isToday
                    ? 'bg-gradient-to-b from-indigo-100 to-violet-50 font-bold shadow-[inset_0_-2px_0_0_rgb(99_102_241)]'
                    : day.isWeekend
                      ? 'bg-slate-200/50'
                      : ''
                }`}
              >
                <span className="text-[10px] font-semibold text-slate-400">
                  {day.dayOfWeekName}
                </span>
                <span
                  className={`text-xs font-bold ${
                    day.isToday
                      ? 'text-indigo-700'
                      : day.isWeekend
                        ? 'text-rose-500'
                        : 'text-slate-700'
                  }`}
                >
                  {day.dayNum}
                </span>
              </div>
            ))}
          </div>

          <div className="relative divide-y divide-slate-100">
            {todayIdx !== -1 && (
              <div
                data-testid="gantt-today-line"
                style={{ left: `${todayIdx * colWidth + colWidth / 2}px` }}
                className="pointer-events-none absolute bottom-0 top-0 z-10 w-0.5 bg-gradient-to-b from-rose-500 to-rose-400/70 shadow-[0_0_6px_rgb(244_63_94_/_0.5)]"
              >
                <span aria-hidden="true" className="absolute -left-[3px] -top-1 h-2 w-2 rounded-full bg-rose-500 ring-2 ring-white" />
                <span className="absolute -left-4 top-2 rounded-full bg-rose-500 px-1.5 py-0.5 text-[9px] font-bold text-white shadow-md shadow-rose-500/30">
                  วันนี้
                </span>
              </div>
            )}

            {orderedTasks.map(({ task, first }) => {
              const prj = projectMap.get(task.projectId);
              const overdue = isTaskOverdue(task, todayStr);
              const bounds = computeGanttBarBounds(task, dayColumns, colWidth);
              const totalDays = calculateDaysBetween(task.startDate, task.dueDate);
              const barColor =
                colorMode === 'status'
                  ? STATUS_BAR_COLORS[task.status]
                  : prj?.color ?? '#4f46e5';

              return (
                <Fragment key={task.id}>
                {first && <div className="h-8 bg-gradient-to-r from-indigo-50/80 to-violet-50/40" />}
                <div className="relative flex h-12 items-center">
                  <div className="pointer-events-none absolute inset-0 flex">
                    {dayColumns.map((day) => (
                      <div
                        key={day.dateStr}
                        style={{ width: `${colWidth}px` }}
                        className={`h-full shrink-0 border-r border-slate-100 ${
                          day.isWeekend ? 'bg-rose-50/25' : ''
                        }`}
                      />
                    ))}
                  </div>

                  {bounds.isVisible && (
                    <button
                      type="button"
                      data-testid={`gantt-bar-${task.id}`}
                      onClick={() => onTaskClick(task.id)}
                      style={{
                        left: `${bounds.leftPx + 2}px`,
                        width: `${Math.max(bounds.widthPx - 4, 24)}px`,
                        backgroundColor: barColor,
                      }}
                      className={`absolute z-10 flex h-7 items-center justify-between overflow-hidden rounded-full bg-gradient-to-b from-white/20 to-transparent px-3 text-left text-[11px] font-semibold text-white shadow-md shadow-slate-900/15 transition hover:-translate-y-px hover:shadow-lg hover:brightness-110 ${
                        overdue ? 'ring-2 ring-rose-500 ring-offset-1 ring-offset-white' : ''
                      }`}
                    >
                      <span className="truncate">{task.feature?.trim() || task.title}</span>
                      <span className="ml-1 shrink-0 rounded-full bg-black/25 px-1.5 py-0.5 font-mono text-[9px]">
                        {totalDays} วัน
                      </span>
                    </button>
                  )}
                </div>
                </Fragment>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
