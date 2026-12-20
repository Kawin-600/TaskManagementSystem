import { useState } from 'react';

export const taskGroups = {
  todo: { label: 'รอดำเนินการ', color: '#94a3b8' },
  review: { label: 'รอตรวจสอบ', color: '#d97706' },
  in_progress: { label: 'กำลังทำ', color: '#6366f1' },
  completed: { label: 'เสร็จสิ้น', color: '#10b981' },
};

export type TaskGroup = keyof typeof taskGroups;

export function DashboardTaskChart({ counts }: { counts: Record<TaskGroup, number> }) {
  const [highlight, setHighlight] = useState<TaskGroup | null>(null);
  const order: TaskGroup[] = ['todo', 'in_progress', 'review', 'completed'];
  const total = order.reduce((sum, key) => sum + counts[key], 0);
  const gap = order.filter(key => counts[key] > 0).length > 1 ? 0.7 : 0;
  let offset = 0;
  const segments = order.map(key => {
    const percent = total ? counts[key] * 100 / total : 0;
    const padding = Math.min(gap, percent / 3);
    const start = offset + padding / 2;
    offset += percent;
    return { key, ...taskGroups[key], start, length: percent - padding, percent };
  });
  const hovered = segments.find(segment => segment.key === highlight);
  const midpoint = hovered ? hovered.start + hovered.length / 2 : 0;
  const tooltipPosition = midpoint < 25 || midpoint > 75 ? '-bottom-2' : '-top-2';

  return (
    <section className="surface min-w-0 p-4 sm:p-5" aria-labelledby="dashboard-chart-title">
      <h3 id="dashboard-chart-title" className="section-title">สัดส่วนสถานะงานของฉัน</h3>
      <div
        className="mt-3 flex items-center justify-between gap-3"
        onMouseLeave={() => setHighlight(null)}
        onKeyDown={event => { if (event.key === 'Escape') setHighlight(null); }}
      >
        <div className="relative w-[40%] max-w-40 shrink-0">
          <svg viewBox="0 0 120 120" aria-hidden="true" className="block w-full">
            <g transform="rotate(-90 60 60)" fill="none" strokeWidth="17">
              {!total && <circle cx="60" cy="60" r="49" stroke="#e2e8f0" />}
              {segments.map(({ key, color, start, length }) => length > 0 && (
                <circle
                  key={key}
                  cx="60" cy="60" r="49" pathLength="100"
                  stroke={color}
                  strokeDasharray={`${length} 100`}
                  strokeDashoffset={-start}
                  opacity={highlight && highlight !== key ? 0.45 : 1}
                  className="transition-opacity duration-150"
                  onPointerEnter={() => setHighlight(key)}
                  onPointerLeave={() => setHighlight(null)}
                  onClick={() => setHighlight(key)}
                />
              ))}
            </g>
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
            <strong className="text-2xl font-semibold tabular-nums text-slate-900 sm:text-3xl">{total}</strong>
            <span className="text-xs text-slate-600">งานทั้งหมด</span>
          </div>
          {hovered && (
            <div role="tooltip" className={`pointer-events-none absolute left-0 z-10 w-max rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-sm ${tooltipPosition}`}>
              {hovered.label} {counts[hovered.key]} งาน ({hovered.percent.toFixed(1)}%)
            </div>
          )}
        </div>
        <ul className="min-w-0 max-w-52 flex-1 space-y-1">
          {segments.map(({ key, label, color, percent }) => (
            <li key={key}>
              <button
                type="button"
                aria-label={`${label} ${counts[key]} งาน ${percent.toFixed(1)}%`}
                onMouseEnter={() => setHighlight(key)}
                onMouseLeave={() => setHighlight(null)}
                onFocus={() => setHighlight(key)}
                onBlur={() => setHighlight(null)}
                onClick={() => setHighlight(key)}
                className="flex min-h-9 w-full items-center gap-1.5 rounded-lg px-1 text-xs text-slate-700 hover:bg-slate-50 focus-visible:bg-slate-50 sm:gap-2 sm:text-sm"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                {label}
                <strong className="ml-auto font-semibold tabular-nums text-slate-900">{counts[key]}</strong>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
