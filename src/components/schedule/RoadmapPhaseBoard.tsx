import { useMemo, useState, type DragEvent } from 'react';
import { Calendar as CalendarIcon, Plus } from 'lucide-react';
import { formatThaiDateShort } from '../../domain/dates';
import {
  MILESTONE_STATUS_LABELS,
  getMilestoneStatus,
  getPhaseCount,
  getProjectProgress,
  groupMilestonesByPhase,
} from '../../domain/roadmap';
import type { Milestone } from '../../types/models';
import type { RoadmapViewProps } from './RoadmapBoard';
import { MILESTONE_STATUS_STYLES } from './roadmapStyles';

type RoadmapPhaseBoardProps = Omit<RoadmapViewProps, 'yearMonth'> & {
  onMovePhase: (milestone: Milestone, phase: number | null) => void;
  onAddInPhase: (projectId: string, phase: number) => void;
};

export function RoadmapPhaseBoard({
  todayStr,
  projects,
  milestones,
  users,
  canManageProject,
  onMilestoneClick,
  onMovePhase,
  onAddInPhase,
}: RoadmapPhaseBoardProps) {
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverKey, setDragOverKey] = useState<string | null>(null);
  const userNames = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);

  const sections = useMemo(
    () =>
      projects
        .map((project) => {
          const projectMilestones = milestones.filter((m) => m.projectId === project.id);
          return {
            project,
            projectMilestones,
            unassignedMilestones: projectMilestones.filter((m) => m.phase === null),
            phases: groupMilestonesByPhase(projectMilestones),
            phaseCount: getPhaseCount(projectMilestones),
          };
        })
        .filter((section) => section.projectMilestones.length > 0),
    [projects, milestones],
  );

  const handleDrop = (
    e: DragEvent<HTMLDivElement>,
    projectId: string,
    phase: number | null,
  ) => {
    e.preventDefault();
    setDragOverKey(null);
    const id = draggedId || e.dataTransfer?.getData('text/plain');
    setDraggedId(null);
    const milestone = milestones.find((m) => m.id === id);
    // A card only moves between phases of its own project.
    if (!canManageProject(projectId) || !milestone || milestone.projectId !== projectId || milestone.phase === phase) return;
    onMovePhase(milestone, phase);
  };

  const renderMilestoneCard = (m: Milestone, manageable: boolean) => {
    const status = getMilestoneStatus(m, todayStr);
    const styles = MILESTONE_STATUS_STYLES[status];
    return (
      <div
        key={m.id}
        data-testid={`phase-card-${m.id}`}
        data-phase={m.phase ?? ''}
        draggable={manageable}
        onDragStart={(e) => {
          if (!manageable) {
            e.preventDefault();
            return;
          }
          setDraggedId(m.id);
          e.dataTransfer?.setData('text/plain', m.id);
        }}
        onDragEnd={() => {
          setDraggedId(null);
          setDragOverKey(null);
        }}
        role={manageable ? 'button' : undefined}
        tabIndex={manageable ? 0 : undefined}
        onKeyDown={event => {
          if (manageable && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            onMilestoneClick(m);
          }
        }}
        onClick={() => manageable && onMilestoneClick(m)}
        className={`rounded-xl border border-slate-200/80 bg-white p-3 text-xs shadow-sm transition ${
          manageable
            ? 'cursor-grab hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-card-hover active:cursor-grabbing'
            : ''
        } ${draggedId === m.id ? 'rotate-1 opacity-50' : ''}`}
      >
        <div className="flex items-start justify-between gap-2">
          <p className="font-bold leading-snug text-slate-800">{m.title}</p>
          <span
            className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${styles.badge}`}
          >
            {MILESTONE_STATUS_LABELS[status]}
          </span>
        </div>
        <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-500">
          <CalendarIcon className="h-3 w-3" />
          {formatThaiDateShort(m.startDate)} – {formatThaiDateShort(m.endDate)}
        </p>
        <div className="mt-2 flex items-center gap-2">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div className={`h-full rounded-full ${styles.dot}`} style={{ width: `${m.progress}%` }} />
          </div>
          <span className="w-9 text-right font-bold text-slate-700">{m.progress}%</span>
        </div>
        <p className="mt-2 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
          ผู้ดูแล: {userNames.get(m.ownerId) ?? '-'}
        </p>
      </div>
    );
  };

  return (
    <div className="space-y-8 p-4 md:p-5">
      {sections.map(({ project, projectMilestones, unassignedMilestones, phases, phaseCount }) => {
        const manageable = canManageProject(project.id);
        const dropProps = (phase: number | null, key: string) =>
          manageable
            ? {
                onDragOver: (e: DragEvent<HTMLDivElement>) => {
                  e.preventDefault();
                  setDragOverKey(key);
                },
                onDragLeave: () => setDragOverKey(null),
                onDrop: (e: DragEvent<HTMLDivElement>) => handleDrop(e, project.id, phase),
              }
            : {};

        return (
          <section key={project.id} aria-label={project.name}>
            <div className="mb-3 flex items-center gap-2.5 text-sm">
              <span
                className="h-3 w-3 shrink-0 rounded-full shadow-sm ring-2 ring-white"
                style={{ backgroundColor: project.color }}
              />
              <h4 className="min-w-0 truncate font-bold text-slate-800">{project.name}</h4>
              <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-600 ring-1 ring-indigo-100">
                {getProjectProgress(projectMilestones)}%
              </span>
            </div>

            <div className="flex items-stretch gap-4 overflow-x-auto pb-3">
              {(manageable || unassignedMilestones.length > 0) && (
                <div
                  data-testid={`phase-col-${project.id}-unassigned`}
                  {...dropProps(null, `${project.id}-unassigned`)}
                  className={`flex w-72 shrink-0 flex-col rounded-2xl border p-3 transition ${
                    dragOverKey === `${project.id}-unassigned`
                      ? 'border-indigo-400 bg-indigo-50/80'
                      : 'border-dashed border-slate-300 bg-slate-50/70'
                  }`}
                >
                  <div className="mb-3 flex items-center justify-between border-b border-slate-200/70 px-0.5 pb-2.5">
                    <span className="text-sm font-bold text-slate-700">ยังไม่จัด Phase</span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 shadow-sm ring-1 ring-slate-200">
                      {unassignedMilestones.length}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col gap-2.5">
                    {unassignedMilestones.map((m) => renderMilestoneCard(m, manageable))}
                  </div>
                </div>
              )}

              {phases.map(({ phase, milestones: phaseMilestones }) => {
                const key = `${project.id}-${phase}`;
                const phaseProgress = getProjectProgress(phaseMilestones);
                return (
                  <div
                    key={key}
                    data-testid={`phase-col-${project.id}-${phase}`}
                    {...dropProps(phase, key)}
                    className={`flex w-72 shrink-0 flex-col rounded-2xl border p-3 transition ${
                      dragOverKey === key
                        ? 'border-indigo-400 bg-indigo-50/80'
                        : 'border-slate-200/70 bg-slate-50'
                    }`}
                  >
                    <div className="mb-3 flex items-center justify-between border-b border-slate-200/70 px-0.5 pb-2.5">
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-slate-800"><span aria-hidden="true" className="h-2 w-2 rounded-full bg-indigo-500 ring-4 ring-indigo-100" />Phase {phase}</span>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 shadow-sm ring-1 ring-slate-200">
                          {phaseMilestones.length}
                        </span>
                        {manageable && (
                          <button
                            type="button"
                            aria-label={`เพิ่ม Milestone ใน Phase ${phase} ของ ${project.name}`}
                            onClick={() => onAddInPhase(project.id, phase)}
                            className="rounded-lg p-1 text-slate-500 transition hover:bg-white hover:text-indigo-700 hover:shadow-sm"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div
                      data-testid={`phase-group-${project.id}-${phase}`}
                      className="overflow-hidden rounded-xl border border-slate-200/80 bg-white"
                    >
                      <div className="border-b border-slate-100 bg-indigo-50/50 p-3">
                        <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold">
                          <span className="text-slate-500">ความคืบหน้า Phase {phase}</span>
                          <span
                            data-testid={`phase-progress-${project.id}-${phase}`}
                            className="text-indigo-600"
                          >
                            {phaseProgress}%
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-indigo-500 transition-all duration-500"
                            style={{ width: `${phaseProgress}%` }}
                          />
                        </div>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {phaseMilestones.map((m) => {
                          const status = getMilestoneStatus(m, todayStr);
                          const styles = MILESTONE_STATUS_STYLES[status];
                          return (
                            <div
                              key={m.id}
                              data-testid={`phase-card-${m.id}`}
                              data-phase={m.phase ?? ''}
                              draggable={manageable}
                              onDragStart={(e) => {
                                if (!manageable) {
                                  e.preventDefault();
                                  return;
                                }
                                setDraggedId(m.id);
                                e.dataTransfer?.setData('text/plain', m.id);
                              }}
                              onDragEnd={() => {
                                setDraggedId(null);
                                setDragOverKey(null);
                              }}
                              onClick={() => manageable && onMilestoneClick(m)}
                              className={`p-3 text-xs transition ${
                                manageable
                                  ? 'cursor-grab hover:bg-indigo-50/60 active:cursor-grabbing'
                                  : ''
                              } ${draggedId === m.id ? 'opacity-50' : ''}`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="font-bold leading-snug text-slate-800">{m.title}</p>
                                <span
                                  className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${styles.badge}`}
                                >
                                  {MILESTONE_STATUS_LABELS[status]}
                                </span>
                              </div>
                              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-slate-500">
                                <CalendarIcon className="h-3 w-3" />
                                {formatThaiDateShort(m.startDate)} – {formatThaiDateShort(m.endDate)}
                              </p>
                              <p className="mt-1 text-[11px] text-slate-400">
                                ผู้ดูแล: {userNames.get(m.ownerId) ?? '-'}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}

              {manageable && (
                <div
                  data-testid={`phase-col-${project.id}-new`}
                  {...dropProps(phaseCount + 1, `${project.id}-new`)}
                  className={`flex w-56 shrink-0 flex-col items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed p-4 text-center text-xs transition ${
                    dragOverKey === `${project.id}-new`
                      ? 'border-indigo-400 bg-indigo-50/80 text-indigo-700'
                      : 'border-slate-200 text-slate-400 hover:border-indigo-200 hover:bg-indigo-50/30'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onAddInPhase(project.id, phaseCount + 1)}
                    className="btn-secondary px-3 text-xs hover:border-indigo-200 hover:text-indigo-700"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    เพิ่ม Phase {phaseCount + 1}
                  </button>
                  <span>หรือลากการ์ดมาวางเพื่อเปิด Phase ใหม่</span>
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
