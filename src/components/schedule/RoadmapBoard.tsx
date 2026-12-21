import { useMemo } from 'react';
import { calculateDaysBetween, formatThaiDateShort } from '../../domain/dates';
import {
  getMilestoneBar, getMilestoneStatus, getProjectProgress, getRoadmapWeeks,
  getTodayLinePct, groupMilestonesByProject, MILESTONE_STATUS_LABELS,
} from '../../domain/roadmap';
import type { Milestone, Project, User } from '../../types/models';
import { MILESTONE_STATUS_STYLES } from './roadmapStyles';

export interface RoadmapViewProps {
  yearMonth: string;
  todayStr: string;
  projects: Project[];
  milestones: Milestone[];
  users: User[];
  canManageProject: (projectId: string) => boolean;
  onMilestoneClick: (milestone: Milestone) => void;
}

export function phaseProgress(items: Milestone[], today: string) {
  const actual = getProjectProgress(items);
  const planned = items.map(m => {
    if (today < m.startDate) return 0;
    if (today >= m.endDate) return 100;
    return 100 * calculateDaysBetween(m.startDate, today) / calculateDaysBetween(m.startDate, m.endDate);
  });
  const expected = Math.round(planned.reduce((sum, value) => sum + value, 0) / items.length);
  const late = items.filter(m => getMilestoneStatus(m, today) === 'delayed');
  const behind = items.filter((m, i) => m.endDate >= today && m.progress < Math.round(planned[i]));
  const warning = late.length ? 'เลยกำหนด · ' + late.map(m => m.title).join(', ')
    : behind.length ? 'ต่ำกว่าแผน · ' + behind.map(m => m.title).join(', ') : '';
  return { actual, expected, warning, late: late.length };
}

export function RoadmapBoard({
  yearMonth, todayStr, projects, milestones, users, canManageProject, onMilestoneClick, summary,
}: RoadmapViewProps & { summary?: boolean }) {
  const weeks = useMemo(() => getRoadmapWeeks(yearMonth), [yearMonth]);
  const groups = useMemo(() => groupMilestonesByProject(projects, milestones), [projects, milestones]);
  const userNames = useMemo(() => new Map(users.map(user => [user.id, user.name])), [users]);
  const todayPct = getTodayLinePct(todayStr, weeks);

  return <>
    <details className="px-4 py-2 text-xs text-slate-600">
      <summary className="w-fit hover:text-indigo-700">วิธีคำนวณความคืบหน้า</summary>
      <p className="mt-2">แผนประมาณจากสัดส่วนวันที่ผ่านไปถึง {formatThaiDateShort(todayStr)} เทียบกับความคืบหน้าจริงเฉลี่ยของแต่ละเฟส</p>
    </details>
    <div className="overflow-x-auto">
      <div className={summary ? 'text-sm' : 'min-w-[1000px] text-xs'}>
        {!summary && <div className="flex border-b border-slate-200 bg-slate-50">
          <div className="w-80 shrink-0 px-4 py-3 font-medium text-slate-600">โปรเจกต์และเป้าหมาย</div>
          <div className="grid flex-1 grid-cols-8">
            {weeks.map(week => <div key={week.key} className="border-l border-slate-200 px-1 py-2 text-center">
              <p className="font-medium text-slate-700">{week.rangeLabel}</p>
            </div>)}
          </div>
        </div>}
        <div className="relative">
          {groups.map(({ project, milestones: projectMilestones }) => {
            const phases = [...new Set(projectMilestones.map(m => m.phase))].sort((a, b) => (a ?? Infinity) - (b ?? Infinity));
            const editable = canManageProject(project.id);
            return <section key={project.id}>
              <h3 className="flex items-center gap-2 border-y border-slate-200 bg-slate-50 px-4 py-3 font-semibold text-slate-800">
                <span className="h-3 w-3 shrink-0 rounded-sm" style={{ backgroundColor: project.color }} />
                <span className="truncate">{project.name}</span>
                <span data-testid={`roadmap-project-progress-${project.id}`} className="text-indigo-700">{getProjectProgress(projectMilestones)}%</span>
              </h3>
              {phases.map(phase => {
                const items = projectMilestones.filter(m => m.phase === phase);
                return { phase, items, ...phaseProgress(items, todayStr) };
              }).sort((a, b) => summary
                ? Number(!!b.late) - Number(!!a.late) || (b.expected - b.actual) - (a.expected - a.actual)
                : 0
              ).map(({ phase, items, actual, expected, warning, late }) => {
                const label = phase === null ? 'ยังไม่จัด Phase' : 'Phase ' + phase;
                return <div key={phase ?? 'unassigned'} className="border-b border-slate-200">
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 font-medium tabular-nums">
                    <strong className="text-indigo-800">{label}</strong>
                    <span>แผน {expected}%</span>
                    <span>ผลจริง {actual}%</span>
                    <span className="relative h-2 w-28 rounded-full bg-slate-200">
                      <span className="absolute inset-y-0 left-0 rounded-full bg-indigo-500" style={{ width: actual + '%' }} />
                      <span className="absolute -inset-y-1 border-l-2 border-slate-900" style={{ left: expected + '%' }} />
                    </span>
                    <span className={`min-w-0 [overflow-wrap:anywhere] ${late ? 'text-rose-700' : warning ? 'text-amber-700' : 'text-slate-600'}`}>
                      {warning || (actual === 100 ? 'บรรลุเป้าหมายแล้ว' : 'เป็นไปตามแผน')}
                    </span>
                  </div>
                  {items.map(m => {
                    const status = getMilestoneStatus(m, todayStr);
                    const styles = MILESTONE_STATUS_STYLES[status];
                    const bounds = getMilestoneBar(m, weeks);
                    const dates = formatThaiDateShort(m.startDate) + ' – ' + formatThaiDateShort(m.endDate);
                    if (summary) return <div key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 pb-3 text-slate-600">
                      <span className="min-w-0 flex-1 basis-56 text-slate-900 [overflow-wrap:anywhere]">{m.title}</span>
                      <span className="break-words">{userNames.get(m.ownerId) ?? '-'}</span>
                      <span>{dates}</span>
                      <span className={styles.text}>{MILESTONE_STATUS_LABELS[status]} · {m.progress}%</span>
                    </div>;
                    const Bar = editable ? 'button' : 'div';
                    return <div key={m.id} data-testid={`roadmap-row-${m.id}`} className="flex hover:bg-slate-50">
                      <div className="w-80 shrink-0 px-4 pb-3">
                        <div className="flex items-center gap-2">
                          <span className="shrink-0 text-slate-500">{label}</span>
                          {editable ? <button type="button" title={m.title} onClick={() => onMilestoneClick(m)}
                            className="truncate font-medium text-slate-900 hover:underline">{m.title}</button>
                            : <span title={m.title} className="truncate font-medium text-slate-900">{m.title}</span>}
                        </div>
                        <div className="mt-1 flex justify-between gap-2 text-[11px] text-slate-600">
                          <span className="truncate">{userNames.get(m.ownerId) ?? '-'}</span><span className="shrink-0">{dates}</span>
                        </div>
                      </div>
                      <div className="relative flex-1">
                        <div className="absolute inset-0 grid grid-cols-8">{weeks.map(w => <div key={w.key} className="border-l border-dashed border-slate-200" />)}</div>
                        {bounds && <Bar data-testid={`roadmap-bar-${m.id}`} data-status={status}
                          aria-label={m.title + ' · ' + MILESTONE_STATUS_LABELS[status] + ' ' + m.progress + '%'}
                          title={m.title + ' · ' + dates} onClick={editable ? () => onMilestoneClick(m) : undefined}
                          style={{ left: bounds.leftPct + '%', width: bounds.widthPct + '%' }}
                          className={`roadmap-bar absolute flex h-7 items-center overflow-hidden rounded border ${styles.track} ${styles.text}`}>
                          <span className={`absolute inset-y-0 left-0 ${styles.fill}`} style={{ width: m.progress + '%' }} />
                          <span className="relative truncate px-2 font-semibold">{m.progress}%</span>
                        </Bar>}
                      </div>
                    </div>;
                  })}
                </div>;
              })}
            </section>;
          })}
          {!summary && todayPct !== null && <div className="pointer-events-none absolute inset-y-0 left-80 right-0">
            <div data-testid="roadmap-today-line" className="absolute inset-y-0 border-l-2 border-dashed border-rose-400" style={{ left: todayPct + '%' }} />
          </div>}
        </div>
      </div>
    </div>
  </>;
}
