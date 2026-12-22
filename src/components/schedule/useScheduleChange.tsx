import { useState, type PointerEventHandler, type ReactNode } from 'react';
import { addDays, calculateDaysBetween, formatThaiDateFull, formatThaiDateShort } from '../../domain/dates';
import type { Project, Task } from '../../types/models';
import { Modal } from '../ui/Modal';
import { proposedDates, type DateField, type ScheduleAction, type ScheduleEditing } from './useScheduleEditing';

type DateChange = { task: Task; action: ScheduleAction; date: string };

export function useScheduleChange(tasks: Task[], projects: Project[], editing?: ScheduleEditing) {
  const [change, setChange] = useState<DateChange>();
  const proposed = change && proposedDates(change.task, change.action, change.date);
  const current = change && tasks.find(task => task.id === change.task.id);
  const unchanged = current && editing?.canChange(current) && JSON.stringify(current) === JSON.stringify(change?.task);

  function requestChange(task: Task, action: ScheduleAction, next?: string) {
    if (!next || !editing?.canChange(task) || change) return;
    const dates = proposedDates(task, action, next);
    if (!dates || (dates.startDate === task.startDate && dates.dueDate === task.dueDate)) return;
    setChange({ task, action, date: next });
  }

  const confirmation = change && proposed && (
    <Modal isOpen title={change.action === 'move' ? 'ยืนยันย้ายงาน' : 'ยืนยันปรับวันที่'} size="md"
      onClose={() => setChange(undefined)} headerAccent={projects.find(p => p.id === change.task.projectId)?.color}>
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
  );
  return { requestChange, confirming: !!change, confirmation };
}

interface DateEdgeProps {
  task: Task;
  field: DateField;
  first: string;
  last: string;
  className: string;
  onPointerDown: PointerEventHandler<HTMLSpanElement>;
  requestChange: ReturnType<typeof useScheduleChange>['requestChange'];
  children?: ReactNode;
}

export function DateEdge({ task, field, first, last, className, requestChange, onPointerDown, children }: DateEdgeProps) {
  const left = field === 'startDate';
  const title = left ? 'ลากเพื่อปรับวันเริ่มต้น' : 'ลากเพื่อปรับกำหนดส่ง';
  const min = !left && task.startDate > first ? task.startDate : first;
  const max = left && task.dueDate < last ? task.dueDate : last;
  function commit(next: string) {
    if (next >= min && next <= max) requestChange(task, field, next);
  }

  return <span data-grip data-edge={field} title={title}
    className={className} tabIndex={0} role="slider"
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
    onPointerDown={onPointerDown}
  >{children}</span>;
}
