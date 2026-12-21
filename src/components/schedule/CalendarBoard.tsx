import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import {
  addDays, calculateDaysBetween, formatThaiDateFull, formatThaiDateShort, getThaiMonthYearString,
  isTaskOverdue, shiftMonth,
} from '../../domain/dates';
import { buildCalendarWeeks, packWeekLanes } from '../../domain/scheduleLayout';
import type { Project, Task } from '../../types/models';
import { StatusBadge } from '../ui/Badges';
import type { ScheduleEditing } from './useScheduleEditing';
import './schedule.css';

interface CalendarBoardProps {
  yearMonth: string;
  todayStr: string;
  tasks: Task[];
  projects: Project[];
  canAddTaskOnDate: boolean;
  onTaskClick: (taskId: string) => void;
  onAddTaskOnDate: (dateStr: string) => void;
  onMonthChange?: (month: string) => void;
  editing?: ScheduleEditing;
}

const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const views = { day: 'วัน', week: 'สัปดาห์', month: 'เดือน', agenda: 'รายการ' };
type View = keyof typeof views;
const MAX_VISIBLE_LANES = 3;

export function CalendarBoard({
  yearMonth, todayStr, tasks, projects, canAddTaskOnDate, onTaskClick, onAddTaskOnDate, onMonthChange, editing,
}: CalendarBoardProps) {
  const [view, setView] = useState<View>(() => window.matchMedia?.('(max-width: 767px)').matches ? 'agenda' : 'month');
  const [selected, setSelected] = useState(todayStr);
  const [panelOpen, setPanelOpen] = useState(false);
  const [expandedWeeks, setExpandedWeeks] = useState<string[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [target, setTarget] = useState('');
  const inspector = useRef<HTMLElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const date = selected.startsWith(yearMonth) ? selected : yearMonth + '-01';
  const dragging = tasks.find(task => task.id === dragId);
  const projectMap = useMemo(() => new Map(projects.map(p => [p.id, p])), [projects]);
  const weeks = useMemo(() => buildCalendarWeeks(yearMonth, todayStr), [yearMonth, todayStr]);
  const week = weeks.find(days => days.some(day => day.dateStr === date)) ?? weeks[0];
  const daysShown = view === 'week' ? [week] : weeks;
  const byDueDate = useMemo(() => [...tasks].sort((a, b) => a.dueDate.localeCompare(b.dueDate)), [tasks]);
  const inRange = (start: string, end: string) => byDueDate.filter(task => task.startDate <= end && task.dueDate >= start);
  const unit = view === 'day' || view === 'week' ? views[view] : 'เดือน';
  const range = view === 'day' ? formatThaiDateFull(date) : view === 'week'
    ? formatThaiDateShort(week[0].dateStr) + ' – ' + formatThaiDateShort(week[6].dateStr)
    : getThaiMonthYearString(yearMonth);

  function toggleWeek(start: string) {
    setExpandedWeeks(current => current.includes(start)
      ? current.filter(date => date !== start)
      : [...current, start]);
  }

  function select(next: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(next) || next < '1000' || next > '9999-12-31') return;
    setSelected(next);
    onMonthChange?.(next.slice(0, 7));
  }

  function move(direction: number) {
    if (view === 'day' || view === 'week') select(addDays(date, direction * (view === 'week' ? 7 : 1)));
    else select(shiftMonth(yearMonth, direction) + '-01');
  }

  useEffect(() => {
    if (panelOpen) inspector.current?.focus();
  }, [date, panelOpen]);

  function closePanel() {
    setPanelOpen(false);
    origin.current?.focus();
  }

  function featureLabel(task: Task) {
    const feature = task.feature?.trim();
    return feature && feature !== task.title.trim() ? ' · ' + feature : '';
  }

  function taskList(items: Task[], empty: string) {
    return <div className="divide-y divide-slate-100">
      {!items.length && <div className="empty-state">{empty}</div>}
      {items.map(task => (
        <button type="button" key={task.id} onClick={() => onTaskClick(task.id)}
          style={{ borderLeftColor: projectMap.get(task.projectId)?.color }}
          className="block w-full space-y-1 border-l-[3px] px-3 py-3 text-left hover:bg-indigo-50">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <span className={isTaskOverdue(task, todayStr) ? 'font-medium text-rose-700' : 'text-slate-600'}>
              {isTaskOverdue(task, todayStr) && 'เลยกำหนด · '}
              {formatThaiDateShort(task.startDate)} – {formatThaiDateShort(task.dueDate)}
            </span>
            <StatusBadge status={task.status} />
          </div>
          <div className="text-sm font-semibold [overflow-wrap:anywhere]">{task.title}</div>
          <div className="text-xs text-slate-600 [overflow-wrap:anywhere]">
            {projectMap.get(task.projectId)?.name}{featureLabel(task)}
          </div>
        </button>
      ))}
    </div>;
  }

  function dailyList() {
    return <>
      {canAddTaskOnDate && <button type="button" className="btn-secondary mb-2 w-full text-xs" onClick={() => onAddTaskOnDate(date)}>
        <Plus size={15} /> เพิ่มงานวันที่ {formatThaiDateShort(date)}
      </button>}
      {taskList(inRange(date, date), 'ไม่มีงานในวันที่เลือก')}
    </>;
  }

  return (
    <section className="min-w-0 text-[13px]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex max-w-full flex-wrap items-center gap-1">
          <button type="button" className="schedule-control" aria-label={unit + 'ก่อนหน้า'} onClick={() => move(-1)}><ChevronLeft size={16} /></button>
          <label className="relative flex min-h-10 items-center gap-2 rounded-md px-1 font-semibold text-slate-800 hover:bg-slate-50 focus-within:ring-2">
            {range} <CalendarDays size={14} className="text-slate-500" />
            <input type="date" min="1000-01-01" max="9999-12-31" aria-label="ข้ามไปวันที่" className="schedule-date-picker"
              value={date} onChange={event => select(event.target.value)} />
          </label>
          <button type="button" className="schedule-control" aria-label={unit + 'ถัดไป'} onClick={() => move(1)}><ChevronRight size={16} /></button>
          <button type="button" className="schedule-control text-indigo-700" onClick={() => select(todayStr)}>วันนี้</button>
        </div>
        <div className="view-tabs">
          {(Object.keys(views) as View[]).map(id => (
            <button type="button" key={id} aria-pressed={view === id}
              aria-label={id === 'agenda' ? 'ดูแบบรายการ' : id === 'month' ? 'ดูแบบตารางรายเดือน' : 'ราย' + views[id]}
              className={view === id ? 'view-tab view-tab-active' : 'view-tab view-tab-idle'}
              onClick={() => { setPanelOpen(false); setView(id); }}>{views[id]}</button>
          ))}
        </div>
      </div>

      {view === 'agenda' ? <>
        <p className="mb-2 text-xs text-slate-600">เรียงตามกำหนดส่ง</p>
        {taskList(inRange(yearMonth + '-01', addDays(shiftMonth(yearMonth, 1) + '-01', -1)), 'ไม่พบงานในเดือนนี้ ลองเปลี่ยนเดือนหรือตัวกรอง')}
      </> : view === 'day' ? dailyList() : (
        <div className="flex flex-col gap-3 xl:flex-row">
          <div className="min-w-0 flex-1 overflow-x-auto [container-type:inline-size]">
            <div className="min-w-[630px] overflow-hidden rounded-lg border border-slate-200">
              <div className="grid grid-cols-7 bg-slate-50 py-2 text-center text-xs font-medium text-slate-600">
                {THAI_DAYS.map(name => <span key={name}>{name}</span>)}
              </div>
              {daysShown.map(days => {
                const lanes = packWeekLanes(days, tasks);
                const start = days[0].dateStr;
                const expanded = expandedWeeks.includes(start);
                const limit = view === 'week' || expanded ? lanes.length : MAX_VISIBLE_LANES;
                const extra = view === 'month' ? lanes.slice(MAX_VISIBLE_LANES).flat().length : 0;
                return <div key={start} data-week={start} className="relative min-h-[94px] border-t border-slate-200">
                  <div className="absolute inset-0 grid grid-cols-7 divide-x divide-slate-100">
                    {days.map(day => {
                      const allowed = dragging && day.dateStr >= dragging.startDate && editing?.canChange(dragging);
                      return <div key={day.dateStr} className={`group relative ${target === day.dateStr ? 'bg-indigo-100' :
                        date === day.dateStr ? 'bg-indigo-50' : day.isWeekend || !day.isCurrentMonth ? 'bg-slate-50' : ''}`}
                        onDragOver={event => {
                          if (!dragging) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = allowed ? 'move' : 'none';
                          setTarget(allowed ? day.dateStr : '');
                        }}
                        onDrop={event => {
                          event.preventDefault();
                          if (allowed) void editing?.changeDate(dragging, 'dueDate', day.dateStr);
                          setDragId(null);
                          setTarget('');
                        }}>
                        <button type="button" className="flex h-full w-full items-start p-1 hover:bg-indigo-50/60"
                          aria-label={formatThaiDateFull(day.dateStr)} aria-pressed={date === day.dateStr}
                          aria-current={day.isToday ? 'date' : undefined}
                          onClick={event => {
                            origin.current = event.currentTarget;
                            select(day.dateStr);
                            setPanelOpen(true);
                            inspector.current?.focus();
                          }}>
                          <span className={`grid h-7 w-7 place-items-center rounded-full text-xs font-semibold ${day.isToday
                            ? 'bg-indigo-600 text-white' : date === day.dateStr ? 'text-indigo-700 ring-1 ring-indigo-500'
                            : !day.isCurrentMonth ? 'text-slate-400' : 'text-slate-700'}`}>{day.dayNum}</span>
                        </button>
                        {canAddTaskOnDate && <button type="button" title={`เพิ่มงานวันที่ ${day.dateStr}`}
                          onClick={() => onAddTaskOnDate(day.dateStr)}
                          className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-lg text-indigo-700 hover:bg-indigo-100 focus-visible:opacity-100 group-hover:opacity-100 md:opacity-0">
                          <Plus size={15} />
                        </button>}
                      </div>;
                    })}
                  </div>
                  <div className="pointer-events-none relative space-y-1 px-0.5 pb-2 pt-9">
                    {lanes.slice(0, limit).map((lane, index) => (
                      <div key={index} data-testid="calendar-lane" className="grid grid-cols-7">
                        {lane.map(({ task, startCol, spanCols, isStartInWeek, isEndInWeek }) => {
                          const color = projectMap.get(task.projectId)?.color ?? '#4f46e5';
                          const overdue = isTaskOverdue(task, todayStr);
                          const duration = calculateDaysBetween(task.startDate, task.dueDate);
                          const label = task.title + featureLabel(task);
                          return <button key={task.id} type="button" draggable={!!editing?.canChange(task)}
                            onDragStart={event => {
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', task.id);
                              setDragId(task.id);
                            }}
                            onDragEnd={() => { setDragId(null); setTarget(''); }}
                            onClick={() => onTaskClick(task.id)}
                            title={`${label} · ${duration} วัน · ${formatThaiDateShort(task.dueDate)}`}
                            style={{ gridColumn: `${startCol + 1} / span ${spanCols}`, backgroundColor: color }}
                            className={`mx-0.5 flex h-6 min-w-0 items-center justify-between overflow-hidden bg-gradient-to-b from-white/15 to-transparent px-2 text-left text-[11px] font-medium text-white shadow-md shadow-slate-900/10 transition hover:shadow-lg hover:brightness-110 motion-safe:hover:-translate-y-px
                              ${isStartInWeek ? 'rounded-l-lg' : 'rounded-l-none'} ${isEndInWeek ? 'rounded-r-lg' : 'rounded-r-none'}
                              ${overdue ? 'ring-2 ring-rose-500 ring-offset-1 ring-offset-[var(--paper)]' : ''}
                              ${dragging ? '' : 'pointer-events-auto'}`}>
                            {overdue && <span className="sr-only">เลยกำหนด </span>}
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/90" />
                              <span className="truncate">{label}</span>
                            </span>
                            <span className="ml-1 shrink-0 rounded-md bg-black/20 px-1 py-0.5 text-[10px] tabular-nums">
                              {duration} วัน
                            </span>
                          </button>;
                        })}
                      </div>
                    ))}
                    {extra > 0 && (
                      <div className="sticky left-0 flex max-w-[100cqw] justify-center pt-1">
                        <button type="button" aria-expanded={expanded}
                          title={`${formatThaiDateShort(start)} – ${formatThaiDateShort(days[6].dateStr)}`}
                          onClick={event => {
                            const toggle = event.currentTarget;
                            toggleWeek(start);
                            if (expanded) {
                              requestAnimationFrame(() => toggle.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }));
                            }
                          }}
                          className="pointer-events-auto inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-indigo-50 px-3 text-xs font-medium text-indigo-700 transition-colors hover:bg-indigo-100 max-md:min-h-10">
                          {expanded ? 'ย่อสัปดาห์นี้' : `+ อีก ${extra} งาน`}
                          <ChevronDown size={14} aria-hidden className={`transition-transform ${expanded ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                    )}
                  </div>
                </div>;
              })}
            </div>
          </div>
          {panelOpen && <aside ref={inspector} tabIndex={-1} aria-label="งานของวันที่เลือก"
            onKeyDown={e => { if (e.key === 'Escape') closePanel(); }}
            className="min-w-0 focus:outline-none xl:w-72">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold">{formatThaiDateFull(date)}</h3>
              <button type="button" className="schedule-control" aria-label="ปิดรายการงาน" onClick={closePanel}><X size={16} /></button>
            </div>
            {dailyList()}
          </aside>}
        </div>
      )}

      {projects.length > 0 && <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-600">
        {projects.map(project => <span key={project.id} className="inline-flex min-w-0 items-center gap-1.5">
          <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: project.color }} />
          <span className="truncate" title={project.name}>{project.name}</span>
        </span>)}
      </div>}

    </section>
  );
}
