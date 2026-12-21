import { Fragment, useLayoutEffect, useRef, useMemo, useState, type DragEvent } from 'react';
import { ChevronDown, ChevronRight, Diamond } from 'lucide-react';
import { calculateDaysBetween, formatThaiDateShort, isTaskOverdue } from '../../domain/dates';
import { computeGanttBarBounds } from '../../domain/scheduleLayout';
import type { Milestone, Project, Task, TaskStatus, User } from '../../types/models';
import { AvatarCircle, getThaiStatusName } from '../ui/Badges';
import { scales, taskProgress, timelineScale, type Scale } from './timelineScale';
import type { DateField, ScheduleEditing } from './useScheduleEditing';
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
  const [drag, setDrag] = useState<{ id: string; field: DateField } | null>(null);
  const [target, setTarget] = useState('');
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

  function startDrag(event: DragEvent, id: string, field: DateField) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    setDrag({ id, field });
  }
  function endDrag() {
    setDrag(null);
    setTarget('');
  }
  function dragDate(event: DragEvent<HTMLDivElement>, task: Task) {
    if (drag?.id !== task.id || !editing?.canChange(task)) return '';
    const index = Math.floor((event.clientX - event.currentTarget.getBoundingClientRect().left) / width);
    const next = days[index]?.dateStr;
    if (!next || (drag.field === 'startDate' ? next > task.dueDate : next < task.startDate)) return '';
    return next;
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

    <div ref={viewport} className="overflow-auto rounded-lg border border-slate-200">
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
              const editable = editing?.canChange(task);
              const dependencies = (task.dependsOn || []).map(id => taskMap.get(id)).filter((t): t is Task => !!t && t.id !== task.id);
              return <div key={task.id} className="timeline-row relative flex border-b border-slate-100">
                <div className="timeline-label flex-col !items-stretch">
                  <button type="button" className="flex min-w-0 items-center gap-2 text-left hover:underline"
                    title={`${task.title} · ${formatThaiDateShort(task.startDate)} – ${formatThaiDateShort(task.dueDate)}`} onClick={() => onTaskClick(task.id)}>
                    <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: project?.color }} />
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
                  onDragOver={event => {
                    if (!drag) return;
                    event.preventDefault();
                    const date = dragDate(event, task);
                    event.dataTransfer.dropEffect = date ? 'move' : 'none';
                    setTarget(date);
                  }}
                  onDrop={event => {
                    event.preventDefault();
                    const date = dragDate(event, task);
                    if (date && drag) void editing?.changeDate(task, drag.field, date);
                    endDrag();
                  }}>
                  {bounds.isVisible && <div className="absolute flex h-7 items-center"
                    style={{ left: bounds.leftPx, width: bounds.widthPx }}>
                    <button type="button" data-testid={`gantt-bar-${task.id}`} onClick={() => onTaskClick(task.id)}
                      aria-label={task.title + ' · ' + summary} title={`${task.title} · ${formatThaiDateShort(task.startDate)} – ${formatThaiDateShort(task.dueDate)} · ${calculateDaysBetween(task.startDate, task.dueDate)} วัน · ${summary}`}
                      style={{ backgroundColor: color }}
                      className={`relative h-full w-full overflow-hidden rounded text-left text-[11px] ${overdue ? 'ring-1 ring-rose-500' : ''}`}>
                      <span className="absolute inset-0 bg-[var(--paper)] opacity-80" />
                      {progress !== null && <span className="absolute inset-y-0 left-0 opacity-30" style={{ backgroundColor: color, width: progress + '%' }} />}
                      <span className="relative block truncate px-3 font-semibold text-slate-900">{summary} · {task.feature || task.title}</span>
                    </button>
                    {editable && bounds.widthPx >= 26 && (['startDate', 'dueDate'] as const).map(field => {
                      if (dayIndex(task[field]) === -1) return null;
                      return <span key={field} draggable title={field === 'startDate' ? 'ลากเพื่อปรับวันเริ่มต้น' : 'ลากเพื่อปรับกำหนดส่ง'}
                        onDragStart={event => startDrag(event, task.id, field)} onDragEnd={endDrag}
                        className={`absolute inset-y-0 grid w-2.5 cursor-ew-resize place-items-center hover:bg-black/10 ${field === 'startDate' ? 'left-0' : 'right-0'}`}>
                        <span className="h-3 w-0.5 bg-slate-700/50" />
                      </span>;
                    })}
                  </div>}
                  {drag?.id === task.id && target && <span className="pointer-events-none absolute z-10 whitespace-nowrap rounded bg-indigo-700 px-2 py-1 text-white"
                    style={{ left: Math.min(width * dayIndex(target), width * days.length - 90) }}>{formatThaiDateShort(target)}</span>}
                </div>
              </div>;
            })}
          </Fragment>;
        })}
        {!tasks.length && <div className="timeline-label">ไม่มีรายการงาน</div>}
      </div>
    </div>
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
      {todayIndex >= 0 && <span className="border-l-2 border-rose-500 pl-2">วันนี้</span>}
      {markers.length > 0 && <span className="flex items-center gap-1"><Diamond size={12} className="fill-indigo-600 text-indigo-600" />กำหนดส่ง Milestone</span>}
      <span>เปอร์เซ็นต์จากเช็กลิสต์หรืองานที่เสร็จแล้ว</span>
    </div>
  </section>;
}
