import { formatThaiDateShort, getThaiMonthShort, shiftMonth } from '../../domain/dates';
import { buildGanttDays } from '../../domain/scheduleLayout';
import type { Task } from '../../types/models';

export const scales = {
  day: { label: 'วัน', months: 1, dayWidth: 40 },
  week: { label: 'สัปดาห์', months: 3, dayWidth: 15 },
  month: { label: 'เดือน', months: 6, dayWidth: 6 },
  quarter: { label: 'ไตรมาส', months: 12, dayWidth: 3 },
};
export type Scale = keyof typeof scales;

export function timelineScale(yearMonth: string, today: string, scale: Scale) {
  const start = scale === 'quarter' ? shiftMonth(yearMonth, -((Number(yearMonth.slice(5)) - 1) % 3)) : yearMonth;
  const days = Array.from({ length: scales[scale].months }, (_, i) =>
    buildGanttDays(shiftMonth(start, i), today)).flat();

  const headers: { label: string; count: number; current: boolean; weekend: boolean }[] = [];
  days.forEach(day => {
    const month = Number(day.dateStr.slice(5, 7));
    const year = Number(day.dateStr.slice(0, 4)) + 543;
    const first = scale === 'day' || (scale === 'week' ? day.dayOfWeekName === 'อา'
      : day.dayNum === 1 && (scale === 'month' || month % 3 === 1));
    if (first || !headers.length) {
      const label = scale === 'day' ? day.dayOfWeekName + ' ' + day.dayNum
        : scale === 'week' ? formatThaiDateShort(day.dateStr)
        : scale === 'month' ? getThaiMonthShort(month) + ' ' + year
        : 'ไตรมาส ' + Math.ceil(month / 3) + ' ปี ' + year;
      headers.push({ label, count: 0, current: false, weekend: scale === 'day' && day.isWeekend });
    }
    const head = headers[headers.length - 1];
    head.count += 1;
    head.current ||= day.isToday;
  });
  return { days, headers };
}

export function taskProgress(task: Task) {
  if (task.status === 'completed') return 100;
  if (!task.checklist?.length) return null;
  return Math.round(task.checklist.filter(item => item.done).length * 100 / task.checklist.length);
}

