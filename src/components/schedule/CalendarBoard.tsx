import { useDragPreview } from '../workspace/useDragPreview';
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { CalendarDays, LockKeyhole, ChevronDown, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import {
  addDays, calculateDaysBetween, formatThaiDateFull, formatThaiDateShort, getThaiMonthYearString,
  isTaskOverdue, shiftMonth,
} from '../../domain/dates';
import { buildCalendarWeeks, packWeekLanes } from '../../domain/scheduleLayout';
import type { Project, Task } from '../../types/models';
import { StatusBadge } from '../ui/Badges';
import { Modal } from '../ui/Modal';
import { proposedDates, type DateField, type ScheduleAction, type ScheduleEditing } from './useScheduleEditing';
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

type DateChange = { task: Task; action: ScheduleAction; date: string };
type ResizePreview = { task: Task; target?: string };

// Before pointer capture takes effect the pointer may still be over a bar.
function calendarDateAt(element: Element | null, x: number) {
  const cell = element?.closest<HTMLElement>('[data-drop-id]');
  if (cell) return cell.dataset.dropId;
  const week = element?.closest<HTMLElement>('[data-week]');
  if (!week) return;
  const { left, width } = week.getBoundingClientRect();
  const column = Math.floor(7 * (x - left) / width);
  return week.querySelectorAll<HTMLElement>('[data-drop-id]')[column]?.dataset.dropId;
}

export function CalendarBoard({
  yearMonth, todayStr, tasks, projects, canAddTaskOnDate, onTaskClick, onAddTaskOnDate, onMonthChange, editing,
}: CalendarBoardProps) {
  const [view, setView] = useState<View>(() => window.matchMedia?.('(max-width: 767px)').matches ? 'agenda' : 'month');
  const [selected, setSelected] = useState(todayStr);
  const [panelOpen, setPanelOpen] = useState(false);
  const [expandedWeeks, setExpandedWeeks] = useState<string[]>([]);
  const beginDrag = useDragPreview();
  const [change, setChange] = useState<DateChange>();
  const proposed = change && proposedDates(change.task, change.action, change.date);
  const current = change && tasks.find(task => task.id === change.task.id);
  const unchanged = current && editing?.canChange(current) && JSON.stringify(current) === JSON.stringify(change?.task);
  const [preview, setPreview] = useState<ResizePreview>();
  const inspector = useRef<HTMLElement>(null);
  const origin = useRef<HTMLButtonElement | null>(null);
  const date = selected.startsWith(yearMonth) ? selected : yearMonth + '-01';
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

  function requestChange(task: Task, action: ScheduleAction, next?: string) {
    if (!next || !editing?.canChange(task) || change) return;
    const dates = proposedDates(task, action, next);
    if (!dates || (dates.startDate === task.startDate && dates.dueDate === task.dueDate)) return;
    setChange({ task, action, date: next });
  }

  function dragDates(event: PointerEvent<HTMLElement>, task: Task, action: ScheduleAction, segmentStart?: string) {
    if (change || !editing?.canChange(task)) return;
    // Keep the grabbed day under the pointer, even on a continuation in a later week.
    const grabbed = calendarDateAt(event.currentTarget, event.clientX) ?? segmentStart ?? task.startDate;
    const offset = action === 'move' ? calculateDaysBetween(task.startDate, grabbed) - 1 : 0;
    const nextDate = (target: string) => offset ? addDays(target, -offset) : target;
    let lastTarget: string | undefined | null = null;
    beginDrag(event, {
      label: task.title || 'ปรับวันที่',
      start: () => setPreview({ task }),
      hover(element, _, x, image) {
        const target = calendarDateAt(element, x);
        if (target === lastTarget) return;
        lastTarget = target;
        const dates = target && proposedDates(task, action, nextDate(target));
        image.textContent = dates
          ? `${formatThaiDateShort(dates.startDate)} – ${formatThaiDateShort(dates.dueDate)} · ${calculateDaysBetween(dates.startDate, dates.dueDate)} วัน`
          : target ? 'วันเริ่มต้นต้องไม่เกินกำหนดส่ง' : 'วางบนวันที่ในปฏิทิน';
        image.classList.add('calendar-resize-label');
        image.dataset.invalid = String(!dates);
        setPreview(dates ? { task: { ...task, ...dates }, target } : { task });
      },
      finish(element, _, x) {
        setPreview(undefined);
        const target = calendarDateAt(element, x);
        if (target) requestChange(task, action, nextDate(target));
      },
    });
  }

  function resizeHandle(task: Task, field: DateField) {
    const left = field === 'startDate';
    const title = left ? 'ลากเพื่อปรับวันเริ่มต้น' : 'ลากเพื่อปรับกำหนดส่ง';
    const first = daysShown[0][0].dateStr;
    const last = daysShown[daysShown.length - 1][6].dateStr;
    const min = !left && task.startDate > first ? task.startDate : first;
    const max = left && task.dueDate < last ? task.dueDate : last;
    function commit(next: string) {
      if (next >= min && next <= max) requestChange(task, field, next);
    }

    return <span data-grip data-edge={field} title={title}
      className="calendar-edge cursor-ew-resize" tabIndex={0} role="slider"
      aria-label={`${left ? 'วันเริ่มต้น' : 'กำหนดส่ง'} ${task.title}`}
      aria-valuemin={1} aria-valuemax={calculateDaysBetween(min, max)}
      aria-valuenow={calculateDaysBetween(min, task[field])}
      aria-valuetext={formatThaiDateFull(task[field])}
      onKeyDown={event => {
        const key = event.key;
        if (key === 'Home') commit(min);
        else if (key === 'End') commit(max);
        else if (key === 'ArrowRight' || key === 'ArrowUp') commit(addDays(task[field], 1));
        else if (key === 'ArrowLeft' || key === 'ArrowDown') commit(addDays(task[field], -1));
        else return;
        event.preventDefault();
      }}
      onPointerDown={event => dragDates(event, task, field)}
    />;
  }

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
          data-task-id={task.id}
          data-completed={task.status === 'completed'}
          style={{ borderLeftColor: task.status === 'completed' ? '#059669' : projectMap.get(task.projectId)?.color }}
          className="calendar-item block w-full space-y-1 border-l-[3px] px-3 py-3 text-left hover:bg-indigo-50">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <span className={isTaskOverdue(task, todayStr) ? 'font-medium text-rose-700' : 'text-slate-600'}>
              {isTaskOverdue(task, todayStr) && 'เลยกำหนด · '}
              {formatThaiDateShort(task.startDate)} – {formatThaiDateShort(task.dueDate)}
            </span>
            <span className="inline-flex items-center gap-1">
              {task.status === 'completed' && <LockKeyhole size={14} className="text-emerald-700" aria-label="ล็อกวันที่แล้ว" />}
              <StatusBadge status={task.status} />
            </span>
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
          <div data-drag-root className="min-w-0 flex-1 overflow-x-auto [container-type:inline-size]">
            <div className="min-w-[630px] overflow-hidden rounded-lg border border-slate-200">
              <div className="grid grid-cols-7 bg-slate-50 py-2 text-center text-xs font-medium text-slate-600">
                {THAI_DAYS.map(name => <span key={name}>{name}</span>)}
              </div>
              {daysShown.map(days => {
                const lanes = packWeekLanes(days, tasks);
                // Keep the source mounted and the rows still while resizing across weeks.
                const ghost = preview?.target && packWeekLanes(days, [preview.task])[0]?.[0];
                const start = days[0].dateStr;
                const expanded = expandedWeeks.includes(start);
                const limit = view === 'week' || expanded ? lanes.length : MAX_VISIBLE_LANES;
                const visible = lanes.slice(0, limit);
                const ghostRow = ghost ? visible.findIndex(lane => lane.some(bar => bar.task.id === ghost.task.id)) : -1;
                const extra = view === 'month' ? lanes.slice(MAX_VISIBLE_LANES).flat().length : 0;
                return <div key={start} data-week={start} className="calendar-week relative min-h-[94px] border-t border-slate-200">
                  <div className="absolute inset-0 grid grid-cols-7 divide-x divide-slate-100">
                    {days.map(day => {
                      return <div key={day.dateStr} className={`group relative ${preview?.target === day.dateStr ? 'calendar-target' :
                        preview?.target && day.dateStr >= preview.task.startDate && day.dateStr <= preview.task.dueDate ? 'calendar-range' :
                        date === day.dateStr ? 'bg-indigo-50' : day.isWeekend || !day.isCurrentMonth ? 'bg-slate-50' : ''}`}
                        data-drop-id={day.dateStr}>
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
                  {ghost && (
                    <div aria-hidden="true" className="calendar-ghost pointer-events-none absolute inset-x-0 z-10 grid grid-cols-7 px-0.5"
                      style={{ top: `calc(2.25rem + ${Math.max(0, ghostRow)} * (var(--bar-height) + 0.25rem))` }}>
                      <div className={`calendar-bar flex items-center gap-1 px-2 text-xs font-medium text-white shadow-md
                        ${ghost.isStartInWeek ? 'rounded-l-lg' : ''} ${ghost.isEndInWeek ? 'rounded-r-lg' : ''}`}
                        style={{ gridColumn: `${ghost.startCol + 1} / span ${ghost.spanCols}`,
                          backgroundColor: projectMap.get(ghost.task.projectId)?.color ?? '#4f46e5' }}>
                        <span className="truncate">{ghost.task.title}</span>
                        <span className="calendar-duration ml-auto shrink-0 rounded-md bg-black/20 px-1">
                          {calculateDaysBetween(ghost.task.startDate, ghost.task.dueDate)} วัน
                        </span>
                      </div>
                    </div>
                  )}
                  <div className="pointer-events-none relative space-y-1 px-0.5 pb-2 pt-9">
                    {visible.map((lane, index) => (
                      <div key={index} data-testid="calendar-lane" className="grid grid-cols-7">
                        {lane.map(({ task, startCol, spanCols, isStartInWeek, isEndInWeek }) => {
                          const color = projectMap.get(task.projectId)?.color ?? '#4f46e5';
                          const overdue = isTaskOverdue(task, todayStr);
                          const duration = calculateDaysBetween(task.startDate, task.dueDate);
                          const label = task.title + featureLabel(task);
                          const locked = task.status === 'completed';
                          const editable = !locked && editing?.canChange(task);
                          const hint = locked ? ' · เสร็จแล้ว ล็อกวันที่' : editable ? ' · กดค้างแล้วลากเพื่อย้ายทั้งช่วง' : '';
                          const startGrip = editable && isStartInWeek && resizeHandle(task, 'startDate');
                          const endGrip = editable && isEndInWeek && resizeHandle(task, 'dueDate');
                          return <div key={task.id} data-calendar-task={task.id} data-task-id={task.id}
                            style={{ gridColumn: `${startCol + 1} / span ${spanCols}` }}
                            className={`calendar-bar ${preview ? 'pointer-events-none' : 'pointer-events-auto'}`}
                            data-drag-origin={preview?.task.id === task.id || undefined}>
                            {startGrip}
                            <button type="button" onClick={() => onTaskClick(task.id)}
                              data-completed={locked}
                              data-grip={editable ? '' : undefined}
                              onPointerDown={editable ? event => dragDates(event, task, 'move', days[startCol].dateStr) : undefined}
                              onKeyDown={editable ? event => {
                                if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                                event.preventDefault();
                                requestChange(task, 'move', addDays(task.startDate, event.key === 'ArrowLeft' ? -1 : 1));
                              } : undefined}
                              title={`${label} · ${formatThaiDateShort(task.startDate)} – ${formatThaiDateShort(task.dueDate)} · ${duration} วัน${hint}`}
                              style={{ backgroundColor: color }}
                              className={`flex h-full w-full min-w-0 items-center justify-between gap-1 bg-gradient-to-b from-white/15 to-transparent text-left text-xs font-medium text-white shadow-sm
                                ${isStartInWeek ? 'rounded-l-lg' : 'rounded-l-none'} ${isEndInWeek ? 'rounded-r-lg' : 'rounded-r-none'}
                                ${overdue ? 'ring-2 ring-rose-500 ring-offset-1 ring-offset-[var(--paper)]' : ''}`}>
                              {locked && <LockKeyhole size={14} aria-label="ล็อกวันที่แล้ว" className="shrink-0" />}
                              {overdue && <span className="sr-only">เลยกำหนด </span>}
                              <span className="min-w-0 flex-1 truncate">{label}</span>
                              <span className="calendar-duration shrink-0 rounded-md bg-black/20 px-1 tabular-nums">
                                {duration} วัน
                              </span>
                            </button>
                            {endGrip}
                          </div>;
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

      {change && proposed && (
        <Modal isOpen title={change.action === 'move' ? 'ยืนยันย้ายงาน' : 'ยืนยันปรับวันที่'} size="md"
          onClose={() => setChange(undefined)} headerAccent={projectMap.get(change.task.projectId)?.color}>
          <div className="space-y-4 text-sm">
            <p className="font-semibold [overflow-wrap:anywhere]">{change.task.title}</p>
            <dl className="space-y-2">
              {([['เดิม', change.task], ['ใหม่', proposed]] as const).map(([label, dates]) => (
                <div key={label} className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2.5 ${label === 'ใหม่' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-50 text-slate-600'}`}>
                  <dt className="font-semibold">{label}</dt>
                  <dd>{formatThaiDateShort(dates.startDate)} – {formatThaiDateShort(dates.dueDate)}</dd>
                  <dd className="ml-auto font-medium">{calculateDaysBetween(dates.startDate, dates.dueDate)} วัน</dd>
                </div>
              ))}
            </dl>
            <p className="text-[13px] leading-relaxed text-amber-700" role="alert">
              {unchanged ? 'การเปลี่ยนวันที่อาจกระทบแผนงานของทีม กรุณาตรวจสอบก่อนยืนยัน'
                : 'งานหรือสิทธิ์มีการเปลี่ยนแปลง กรุณาปิดหน้าต่างแล้วตรวจสอบงานอีกครั้ง'}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary" autoFocus onClick={() => setChange(undefined)}>ยกเลิก</button>
              <button type="button" className="btn-primary" disabled={!unchanged} onClick={() => {
                if (!unchanged) return;
                setChange(undefined);
                void editing?.changeDate(change.task, change.action, change.date);
              }}>ยืนยันการเปลี่ยนวันที่</button>
            </div>
          </div>
        </Modal>
      )}

      {(view === 'week' || view === 'month') && tasks.some(task => editing?.canChange(task)) && (
        <p className="mt-2 text-xs text-slate-500">ลากกลางแถบเพื่อย้ายทั้งช่วง หรือลากขอบเพื่อปรับวันเริ่มต้นและกำหนดส่ง</p>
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
