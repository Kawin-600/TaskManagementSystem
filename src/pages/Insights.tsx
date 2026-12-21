import { useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, formatDateObj, formatThaiDateShort, getTodayStr, isTaskOverdue } from '../domain/dates';
import { useWorkspace } from '../state/WorkspaceContext';
import type { Task } from '../types/models';

function completion(task: Task) {
  if (task.status !== 'completed') return;
  return task.history?.find(
    (event, i, all) =>
      event.status === 'completed' &&
      (event.changes.includes('status') || event.changes.includes('created')) &&
      (i === 0 || all[i - 1].status !== 'completed') &&
      all.slice(i).every((e) => e.status === 'completed'),
  );
}
function date(at: string) {
  return formatDateObj(new Date(at));
}

export function Insights({ onOpen }: { onOpen: (id: string) => void }) {
  const { visibleTasks: tasks, visibleProjects } = useWorkspace();
  const [days, setDays] = useState(28);
  const today = getTodayStr();
  const from = addDays(today, 1 - days);
  const completed = tasks.map(completion).filter((e) => e && date(e.at) >= from && date(e.at) <= today);
  const onTime = completed.filter((e) => e && date(e.at) <= e.dueDate).length;
  const waits: number[] = [];
  const stalled = tasks.filter((task) => {
    let since: string | undefined;
    let previous: string | undefined;
    for (const event of task.history ?? []) {
      if (!event.changes.includes('status') && !event.changes.includes('created')) continue;
      if (event.status === previous) continue;
      if (previous === 'review' && since && date(event.at) >= from)
        waits.push((Date.parse(event.at) - Date.parse(since)) / 3600000);
      since = event.at;
      previous = event.status;
    }
    return (
      task.status !== 'completed' && task.status === previous && since && date(since) <= addDays(today, -7)
    );
  });
  const weeks = Array.from({ length: days / 7 }, (_, i) => {
    const start = addDays(from, 7 * i),
      end = addDays(start, 6);
    return {
      start,
      created: tasks.filter((t) => t.createdAt.slice(0, 10) >= start && t.createdAt.slice(0, 10) <= end)
        .length,
      done: completed.filter((e) => e && date(e.at) >= start && date(e.at) <= end).length,
    };
  });
  const max = Math.max(...weeks.flatMap((w) => [w.created, w.done]), 1);
  return (
    <details className="insights">
      <summary>แนวโน้มงานและการตรวจของทีม</summary>
      <div className="flex flex-wrap items-center gap-4 py-3">
        <select aria-label="ช่วงเวลาสถิติ" value={days} onChange={(e) => setDays(+e.target.value)}>
          {[7, 28, 84].map((n) => (
            <option value={n} key={n}>
              {n} วันล่าสุด
            </option>
          ))}
        </select>
        <span>
          เสร็จตามกำหนด <b>{completed.length ? Math.round((onTime / completed.length) * 100) + '%' : '—'}</b>
        </span>
        <span>
          เวลาตรวจเฉลี่ย{' '}
          <b>{waits.length ? (waits.reduce((a, b) => a + b, 0) / waits.length).toFixed(1) + ' ชม.' : '—'}</b>
        </span>
      </div>
      <p>งานเข้ารายสัปดาห์ / งานเสร็จ</p>
      {weeks.map((w) => (
        <div className="flex items-center gap-3 py-1" key={w.start}>
          <time>
            {formatThaiDateShort(w.start)} – {formatThaiDateShort(addDays(w.start, 6))}
          </time>
          <div className="flex-1">
            <div className="h-1.5 bg-indigo-500" style={{ width: (w.created / max) * 100 + '%' }} />
            <div className="h-1.5 bg-teal-500" style={{ width: (w.done / max) * 100 + '%' }} />
          </div>
          <b>
            {w.created} / {w.done}
          </b>
        </div>
      ))}
      <p className="text-xs text-slate-500">
        นับงานที่ยังมีในระบบและวันที่ปิดงานล่าสุดเท่าที่มีประวัติ เครื่องหมาย — หมายถึงยังไม่มีข้อมูล
      </p>
      <h4 className="mt-4 font-semibold">โปรเจกต์ที่มีงานเลยกำหนด</h4>
      {visibleProjects.map((p) => {
        const overdue = tasks.filter((t) => t.projectId === p.id && isTaskOverdue(t, today));
        return overdue.length ? (
          <Link key={p.id} className="block py-1" to={'/projects/' + p.id}>
            {p.name} · {overdue.length} งาน
          </Link>
        ) : null;
      })}
      {!tasks.some((t) => isTaskOverdue(t, today)) && <p>ไม่มีงานเลยกำหนด</p>}
      <h4 className="mt-4 font-semibold">สถานะคงเดิมอย่างน้อย 7 วัน ({stalled.length})</h4>
      {stalled.map((t) => (
        <button className="block py-1 text-left" key={t.id} onClick={() => onOpen(t.id)}>
          {t.title}
        </button>
      ))}
    </details>
  );
}
