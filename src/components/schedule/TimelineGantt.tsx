import { useDragPreview } from '../workspace/useDragPreview';
import { Fragment, useLayoutEffect, useRef, useMemo, useState, type PointerEvent } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Diamond, LockKeyhole } from 'lucide-react';
import { addDays, calculateDaysBetween, formatThaiDateShort, isTaskOverdue } from '../../domain/dates';
import { computeGanttBarBounds } from '../../domain/scheduleLayout';
import type { Milestone, Project, Task, TaskStatus, User } from '../../types/models';
import { AvatarCircle, getThaiStatusName } from '../ui/Badges';
import { scales, taskProgress, timelineScale, type Scale } from './timelineScale';
import { proposedDates, type ScheduleAction, type ScheduleEditing } from './useScheduleEditing';
import { DateEdge, useScheduleChange } from './useScheduleChange';
import './schedule.css';

export type TimelineZoom = 'compact' | 'normal' | 'wide';
export type TimelineColorMode = 'project' | 'status';

interface TimelineGanttProps {
  recenter?: number;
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
  milestones?: Milestone[];
  editing?: ScheduleEditing;
}

const sizes = { compact: 'กะทัดรัด', normal: 'ปกติ', wide: 'กว้าง' };
const STATUS_BAR_COLORS: Record<TaskStatus, string> = {
  todo: '#64748b',
  in_progress: '#4f46e5',
  review: '#f59e0b',
  completed: '#10b981',
};

export function TimelineGantt({
  recenter, yearMonth, todayStr, tasks, projects, users, zoom, colorMode, onZoomChange, onColorModeChange,
  onTaskClick, milestones = [], editing,
}: TimelineGanttProps) {
  const [scale, setScale] = useState<Scale>(() => window.matchMedia?.('(max-width: 767px)').matches ? 'week' : 'day');
  const viewport = useRef<HTMLDivElement>(null);
  const [showMarkers, setShowMarkers] = useState(() => !window.matchMedia?.('(max-width: 767px)').matches);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const beginDrag = useDragPreview();
  const [preview, setPreview] = useState<Task>();
  const { requestChange, confirming, confirmation } = useScheduleChange(tasks, projects, editing);
  const { days, headers } = useMemo(() => timelineScale(yearMonth, todayStr, scale), [yearMonth, todayStr, scale]);
  const width = Math.round(scales[scale].dayWidth * ({ compact: 0.75, normal: 1, wide: 1.5 })[zoom]);
  const projectMap = new Map(projects.map(p => [p.id, p]));
  const userMap = new Map(users.map(u => [u.id, u]));
  const taskMap = new Map(tasks.map(task => [task.id, task]));
  const groups = useMemo(() => {
    const byModule = new Map<string, Task[]>();
    for (const task of tasks) {
      const key = JSON.stringify([task.projectId, task.module?.trim().toLocaleLowerCase() || '']);
      const group = byModule.get(key) ?? [];
      group.push(task);
      byModule.set(key, group);
    }
    return [...byModule];
  }, [tasks]);
  const withModules = new Set(tasks.filter(task => task.module?.trim()).map(task => task.projectId));
  const todayIndex = days.findIndex(day => day.isToday);
  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const labelWidth = el.querySelector<HTMLElement>('.timeline-label')?.offsetWidth ?? 0;
    el.scrollLeft = todayIndex < 0 ? 0 : (todayIndex + 0.5) * width - (el.clientWidth - labelWidth) / 2;
  }, [todayIndex, yearMonth, width, recenter]);
  const markers = milestones.filter(m => m.endDate >= days[0].dateStr && m.endDate <= days[days.length - 1].dateStr);
  const dayIndex = (date: string) => days.findIndex(day => day.dateStr === date);

  function pan(direction: number) {
    const el = viewport.current;
    if (!el) return;
    const label = el.querySelector<HTMLElement>('.timeline-label')?.offsetWidth ?? 0;
    const step = Math.max(1, Math.floor((el.clientWidth - label) * .8 / width));
    el.scrollBy({ left: direction * step * width,
      behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }

  function dragDates(event: PointerEvent<HTMLElement>, task: Task, action: ScheduleAction) {
    const row = event.currentTarget.closest<HTMLElement>('[data-gantt-row]');
    if (!row || confirming || !editing?.canChange(task)) return;
    const startX = event.clientX - row.getBoundingClientRect().left;
    const original = action === 'dueDate' ? task.dueDate : task.startDate;
    // Measure movement within the row, including horizontal auto-scroll and clipped bars.
    function targetDate(element: Element | null, x: number) {
      if (!element || !row?.contains(element)) return;
      const offset = x - row.getBoundingClientRect().left;
      if (offset < 0 || offset >= days.length * width) return;
      const shift = Math.round((offset - startX) / width);
      const date = addDays(original, shift);
      if (action !== 'move' && dayIndex(date) < 0) return;
      return date;
    }
    let last: string | undefined | null = null;
    beginDrag(event, {
      label: task.title || 'ปรับวันที่',
      holdOnTouch: action === 'move',
      horizontalInset: viewport.current?.querySelector<HTMLElement>('.timeline-label')?.offsetWidth ?? 0,
      start: () => setPreview(task),
      hover(element, _, x, image) {
        const date = targetDate(element, x);
        if (date === last) return;
        last = date;
        const dates = date && proposedDates(task, action, date);
        image.textContent = dates
          ? `${formatThaiDateShort(dates.startDate)} – ${formatThaiDateShort(dates.dueDate)} · ${calculateDaysBetween(dates.startDate, dates.dueDate)} วัน`
          : date ? 'วันเริ่มต้นต้องไม่เกินกำหนดส่ง' : 'วางในแถวเดิมของงาน';
        image.classList.add('calendar-resize-label');
        image.dataset.invalid = String(!dates);
        setPreview(dates ? { ...task, ...dates } : task);
      },
      finish(element, _, x) {
        setPreview(undefined);
        requestChange(task, action, targetDate(element, x));
      },
    });
  }

  return <section className="min-w-0 bg-white text-xs">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div className="view-tabs" role="group" aria-label="ช่วงเวลา">
        {(Object.keys(scales) as Scale[]).map(id => (
          <button key={id} type="button" className={scale === id ? 'view-tab view-tab-active' : 'view-tab view-tab-idle'}
            aria-pressed={scale === id} onClick={() => setScale(id)}>{scales[id].label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label="ขนาดตาราง">
        {(Object.keys(sizes) as TimelineZoom[]).map(id => (
          <button key={id} type="button" className="schedule-control" aria-pressed={zoom === id}
            onClick={() => onZoomChange(id)}>{sizes[id]}</button>
        ))}
      </div>
      <div className="flex gap-0.5" role="group" aria-label="สีแถบ">
        <button type="button" className="schedule-control" aria-pressed={colorMode === 'project'}
          onClick={() => onColorModeChange('project')}>ตามโปรเจค</button>
        <button type="button" className="schedule-control" aria-pressed={colorMode === 'status'}
          onClick={() => onColorModeChange('status')}>ตามสถานะ</button>
      </div>
    </div>

    <div className="mb-2 flex items-center justify-between gap-2">
      <div className="flex shrink-0 rounded-lg border border-slate-200" role="group" aria-label="เลื่อนดูไทม์ไลน์">
        <button type="button" className="schedule-control" aria-label="เลื่อนไปทางซ้าย" onClick={() => pan(-1)}><ChevronLeft size={16} /></button>
        <button type="button" className="schedule-control" aria-label="เลื่อนไปทางขวา" onClick={() => pan(1)}><ChevronRight size={16} /></button>
      </div>
      {tasks.some(task => editing?.canChange(task)) && (
        <p className="text-right text-slate-500">กดค้างแล้วลากแถบเพื่อย้ายงาน หรือลากขอบเพื่อปรับวันที่</p>
      )}
    </div>
    <div data-drag-root ref={viewport} className="overflow-auto rounded-lg border border-slate-200">
      <div className="relative w-max [--label:160px] md:[--label:260px]">
        <div className="pointer-events-none absolute inset-y-0 left-[var(--label)] flex">
          {headers.map((header, index) => <span key={index} style={{ width: header.count * width }}
            className={`border-r border-slate-100 ${header.weekend ? 'bg-slate-50' : ''}`} />)}
          {todayIndex >= 0 && <span data-testid="gantt-today-line" title="วันนี้"
            style={{ left: width * (todayIndex + 0.5) }} className="absolute inset-y-0 z-10 border-l-2 border-rose-500" />}
        </div>
        <div className="relative z-10 flex border-b border-slate-200 bg-slate-50">
          <div className="timeline-label font-semibold">รายละเอียดงาน ({tasks.length})</div>
          {headers.map((header, index) => <div key={index} title={header.label} style={{ width: header.count * width }}
            className={`grid h-10 place-items-center overflow-hidden whitespace-nowrap border-r border-slate-200 text-[11px] ${header.current ? 'bg-indigo-100 font-bold text-indigo-800' : 'text-slate-600'}`}>
            {header.label}
          </div>)}
        </div>
        {markers.length > 0 && (
          <div className="flex border-b">
            <button type="button" className="timeline-label text-sm font-medium hover:text-indigo-700"
              aria-expanded={showMarkers} onClick={() => setShowMarkers(!showMarkers)}>
              {showMarkers ? <ChevronDown size={14} /> : <ChevronRight size={14} />} หมุดหมาย ({markers.length})
            </button>
          </div>
        )}
        {showMarkers && markers.map(m => <div key={m.id} className="relative flex items-center border-b border-slate-100">
          <div className="timeline-label" title={projectMap.get(m.projectId)?.name + ' · ' + m.title}>
            <Diamond size={12} className="shrink-0 fill-indigo-600 text-indigo-600" />
            <span className="min-w-0 flex-1">
              <span className="line-clamp-2 break-words">{m.title}</span>
              <time className="block text-[11px] text-slate-500">{formatThaiDateShort(m.endDate)}</time>
            </span>
          </div>
          <div className="relative h-9">
            <Diamond size={14} aria-label={'Milestone ' + m.title} className="absolute top-3 fill-indigo-600 text-indigo-600"
              style={{ left: width * (dayIndex(m.endDate) + 0.5) - 7 }} />
          </div>
        </div>)}
        {groups.map(([key, group]) => {
          const first = group[0];
          const project = projectMap.get(first.projectId);
          const showHeading = withModules.has(first.projectId) || projects.length > 1;
          const folded = showHeading && collapsed.includes(key);
          return <Fragment key={key}>
            {showHeading && <div className="relative border-b border-slate-200 bg-slate-50">
              <button type="button" className="timeline-label text-left font-semibold" aria-expanded={!folded}
                onClick={() => setCollapsed(value => folded ? value.filter(k => k !== key) : [...value, key])}>
                {folded ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                <span className="flex-1 truncate">
                  {first.module?.trim() || (withModules.has(first.projectId) && 'งานอื่น')}
                  {withModules.has(first.projectId) && ' · '}{project?.name}
                </span>
                <span className="text-slate-500">{group.length}</span>
              </button>
            </div>}
            {!folded && group.map(task => {
              const assignee = userMap.get(task.assigneeId);
              const overdue = isTaskOverdue(task, todayStr);
              const bounds = computeGanttBarBounds(task, days, width);
              const color = colorMode === 'status' ? STATUS_BAR_COLORS[task.status] : project?.color ?? '#4f46e5';
              const progress = taskProgress(task);
              const summary = progress === null ? getThaiStatusName(task.status) : progress + '%';
              const locked = task.status === 'completed';
              const editable = !locked && editing?.canChange(task);
              const proposed = preview?.id === task.id ? computeGanttBarBounds(preview, days, width) : null;
              const dependencies = (task.dependsOn || []).map(id => taskMap.get(id)).filter((t): t is Task => !!t && t.id !== task.id);
              return <div key={task.id} className="timeline-row relative flex border-b border-slate-100">
                <div className="timeline-label flex-col !items-stretch">
                  <button type="button" data-task-id={task.id} className="flex min-w-0 items-center gap-2 text-left hover:underline"
                    title={`${task.title} · ${formatThaiDateShort(task.startDate)} – ${formatThaiDateShort(task.dueDate)}`} onClick={() => onTaskClick(task.id)}>
                    {locked ? <LockKeyhole size={14} className="shrink-0 text-emerald-600" aria-label="ล็อกงานที่เสร็จแล้ว" />
                      : <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: project?.color }} />}
                    <span className="min-w-0 flex-1">
                      <span className={`block truncate font-medium ${overdue ? 'text-rose-700' : ''}`}>{task.title}</span>
                      <span className="block truncate text-[11px] text-slate-500">{task.feature || getThaiStatusName(task.status)}</span>
                    </span>
                    <AvatarCircle avatar={assignee?.avatar ?? '?'} color={assignee?.color} size="xs" />
                  </button>
                  {dependencies.map(dependency => <button key={dependency.id} type="button"
                    className="truncate text-left text-[11px] text-indigo-700 hover:underline" title={dependency.title}
                    onClick={() => onTaskClick(dependency.id)}>↳ ต้องทำก่อน · {dependency.title}</button>)}
                </div>
                <div style={{ width: days.length * width }} className="relative flex items-center"
                  data-gantt-row={task.id}>
                  {bounds.isVisible && <div className="absolute flex h-7 items-center" data-drag-origin={!!proposed || undefined}
                    style={{ left: bounds.leftPx, width: bounds.widthPx }}>
                    <button type="button" data-task-id={task.id} data-testid={`gantt-bar-${task.id}`} onClick={() => onTaskClick(task.id)}
                      data-completed={locked} data-grip={editable ? '' : undefined}
                      onPointerDown={editable ? event => dragDates(event, task, 'move') : undefined}
                      onKeyDown={editable ? event => {
                        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                        event.preventDefault();
                        requestChange(task, 'move', addDays(task.startDate, event.key === 'ArrowLeft' ? -1 : 1));
                      } : undefined}
                      aria-label={task.title + ' · ' + summary} title={`${task.title} · ${formatThaiDateShort(task.startDate)} – ${formatThaiDateShort(task.dueDate)} · ${calculateDaysBetween(task.startDate, task.dueDate)} วัน · ${summary}`}
                      style={{ backgroundColor: color }}
                      className={`timeline-bar relative h-full w-full overflow-hidden rounded text-left text-[11px] ${locked ? 'ring-2 ring-emerald-500' : overdue ? 'ring-1 ring-rose-500' : ''}`}>
                      <span className="absolute inset-0 bg-[var(--paper)] opacity-80" />
                      {progress !== null && <span className="absolute inset-y-0 left-0 opacity-30" style={{ backgroundColor: color, width: progress + '%' }} />}
                      <span className="relative block truncate px-3 font-semibold text-slate-900">{summary} · {task.feature || task.title}</span>
                    </button>
                    {editable && (['startDate', 'dueDate'] as const).map(field => {
                      if (dayIndex(task[field]) === -1) return null;
                      const left = field === 'startDate';
                      // Leave the middle of short bars available for opening and moving the task.
                      const space = left ? bounds.leftPx : days.length * width - bounds.leftPx - bounds.widthPx;
                      const narrow = bounds.widthPx < 48;
                      const side = narrow && space >= 16 ? (left ? 'right-full' : 'left-full') : (left ? 'left-0' : 'right-0');
                      const vertical = narrow && space < 16 ? 'top-0 h-3.5' : 'inset-y-0';
                      return <DateEdge key={field} task={task} field={field} first={days[0].dateStr} last={days[days.length - 1].dateStr}
                        requestChange={requestChange} onPointerDown={event => dragDates(event, task, field)}
                        className={`absolute grid w-4 cursor-ew-resize place-items-center hover:bg-black/10 ${side} ${vertical}`}>
                        <span className="h-3 w-0.5 bg-slate-700/50" />
                      </DateEdge>;
                    })}
                  </div>}
                  {proposed?.isVisible && <span className="pointer-events-none absolute h-7 rounded border-2 border-indigo-600 bg-indigo-500/20"
                    style={{ left: proposed.leftPx, width: proposed.widthPx }} />}
                </div>
              </div>;
            })}
          </Fragment>;
        })}
        {!tasks.length && <div className="timeline-label">ไม่มีรายการงาน</div>}
      </div>
    </div>
    {confirmation}
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
      {todayIndex >= 0 && <span className="border-l-2 border-rose-500 pl-2">วันนี้</span>}
      {markers.length > 0 && <span className="flex items-center gap-1"><Diamond size={12} className="fill-indigo-600 text-indigo-600" />กำหนดส่ง Milestone</span>}
      <span>เปอร์เซ็นต์จากเช็กลิสต์หรืองานที่เสร็จแล้ว</span>
    </div>
  </section>;
}
