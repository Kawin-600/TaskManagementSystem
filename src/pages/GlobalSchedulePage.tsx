import { participatesInTask } from '../domain/rbac';
import { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  GanttChart,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Filter,
  ListChecks,
  Map as MapIcon,
  Plus,
} from 'lucide-react';
import {
  formatThaiDateShort,
  getMonthYearStr,
  getThaiMonthYearString,
  getTodayStr,
  shiftMonth,
} from '../domain/dates';
import { canCreateTask, canManageMilestones } from '../domain/rbac';
import {
  MILESTONE_STATUS_LABELS,
  countMilestoneStats,
  getRoadmapRangeLabel,
} from '../domain/roadmap';
import type { Milestone } from '../types/models';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { CalendarBoard } from '../components/schedule/CalendarBoard';
import { RoadmapBoard } from '../components/schedule/RoadmapBoard';
import { RoadmapList } from '../components/schedule/RoadmapList';
import { RoadmapPhaseBoard } from '../components/schedule/RoadmapPhaseBoard';
import { RoadmapStats } from '../components/schedule/RoadmapStats';
import {
  MILESTONE_STATUS_ORDER,
  MILESTONE_STATUS_STYLES,
} from '../components/schedule/roadmapStyles';
import { MilestoneFormModal } from '../components/modals/MilestoneFormModal';
import {
  TimelineGantt,
  type TimelineColorMode,
  type TimelineZoom,
} from '../components/schedule/TimelineGantt';

interface GlobalSchedulePageProps {
  onOpenCreateTask: (opts?: { projectId?: string; startDate?: string }) => void;
  onOpenTaskDetail: (taskId: string) => void;
}

export function GlobalSchedulePage({
  onOpenCreateTask,
  onOpenTaskDetail,
}: GlobalSchedulePageProps) {
  const { currentUser } = useAuth();
  const {
    visibleProjects,
    visibleTasks,
    visibleTeamUsers,
    visibleMilestones,
    users,
    updateMilestone,
    deleteMilestone,
  } = useWorkspace();

  const todayStr = getTodayStr();
  const [mode, setMode] = useState<'calendar' | 'timeline' | 'roadmap'>('calendar');
  const [roadmapView, setRoadmapView] = useState<'gantt' | 'list' | 'board'>('gantt');
  const [milestoneModal, setMilestoneModal] = useState<{
    isOpen: boolean;
    milestone: Milestone | null;
    projectId?: string;
    phase?: number;
  }>({ isOpen: false, milestone: null });
  const [yearMonth, setYearMonth] = useState<string>(getMonthYearStr(todayStr));
  const [zoom, setZoom] = useState<TimelineZoom>('normal');
  const [colorMode, setColorMode] = useState<TimelineColorMode>('project');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');

  const filteredTasks = useMemo(() => {
    return visibleTasks.filter((t) => {
      if (projectFilter !== 'all' && t.projectId !== projectFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (assigneeFilter !== 'all' && !participatesInTask(t, assigneeFilter)) return false;
      return true;
    });
  }, [visibleTasks, projectFilter, statusFilter, assigneeFilter]);

  const roadmapProjects = useMemo(
    () =>
      projectFilter === 'all'
        ? visibleProjects
        : visibleProjects.filter((p) => p.id === projectFilter),
    [visibleProjects, projectFilter],
  );

  const roadmapMilestones = useMemo(
    () =>
      projectFilter === 'all'
        ? visibleMilestones
        : visibleMilestones.filter((m) => m.projectId === projectFilter),
    [visibleMilestones, projectFilter],
  );

  const milestoneStats = useMemo(
    () => countMilestoneStats(roadmapMilestones, todayStr),
    [roadmapMilestones, todayStr],
  );

  if (!currentUser) return null;

  const isRoadmap = mode === 'roadmap';
  const canViewPhaseBoard = currentUser.role !== 'staff';
  const canManageProjectMilestones = (projectId: string) => {
    const project = visibleProjects.find((p) => p.id === projectId);
    return Boolean(project && canManageMilestones(currentUser, project));
  };
  const canAddMilestone = visibleProjects.some((p) => canManageMilestones(currentUser, p));
  const openMilestoneEditor = (milestone: Milestone) => {
    if (!canManageProjectMilestones(milestone.projectId)) return;
    setMilestoneModal({ isOpen: true, milestone });
  };
  const handleDeleteMilestone = (milestone: Milestone) => {
    if (!window.confirm(`ยืนยันการลบ Milestone "${milestone.title}"?`)) return;
    void deleteMilestone(milestone.id);
  };
  const roadmapViewProps = {
    todayStr,
    projects: roadmapProjects,
    milestones: roadmapMilestones,
    users,
    canManageProject: canManageProjectMilestones,
    onMilestoneClick: openMilestoneEditor,
  };

  return (
    <div className="space-y-5 animate-fade-up">
      {/* Controls & Filters */}
      <div className="surface space-y-4 p-4 md:p-5">
        <div className="flex flex-col items-start justify-between gap-3 md:flex-row md:items-center">
          <div className="flex max-w-full flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200/60">
            <button
              type="button"
              onClick={() => setMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                mode === 'calendar'
                  ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200/70'
                  : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
              }`}
            >
              <CalendarIcon className="h-3.5 w-3.5" />
              <span>มุมมองปฏิทิน (Calendar)</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('timeline')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                mode === 'timeline'
                  ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200/70'
                  : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
              }`}
            >
              <GanttChart className="h-3.5 w-3.5" />
              <span>มุมมองไทม์ไลน์ (Gantt Chart)</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('roadmap')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
                isRoadmap
                  ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200/70'
                  : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              <span>แผนงาน (Roadmap)</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="เดือนก่อนหน้า"
              onClick={() => setYearMonth((m) => shiftMonth(m, -1))}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span
              className={`rounded-xl bg-gradient-to-r from-indigo-50 to-violet-50 px-3 py-1.5 text-center text-sm font-bold text-indigo-900 ring-1 ring-inset ring-indigo-100 ${
                isRoadmap ? 'min-w-[210px]' : 'min-w-[136px]'
              }`}
            >
              {isRoadmap ? getRoadmapRangeLabel(yearMonth) : getThaiMonthYearString(yearMonth)}
            </span>
            <button
              type="button"
              aria-label="เดือนถัดไป"
              onClick={() => setYearMonth((m) => shiftMonth(m, 1))}
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setYearMonth(getMonthYearStr(todayStr))}
              className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md shadow-indigo-600/25 transition hover:from-indigo-500 hover:to-violet-500"
            >
              เดือนนี้
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
          <span className="flex items-center gap-1.5 font-semibold text-slate-500">
            <span className="icon-chip h-7 w-7 rounded-lg bg-indigo-50 text-indigo-600"><Filter className="h-3.5 w-3.5" /></span>
            ตัวกรอง:
          </span>

          <select
            aria-label="กรองโปรเจค"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
          >
            <option value="all">ทุกโปรเจคของฉัน</option>
            {visibleProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          {!isRoadmap && (
            <>
          <select
            aria-label="กรองสถานะ"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
          >
            <option value="all">ทุกสถานะ</option>
            <option value="todo">รอดำเนินการ</option>
            <option value="in_progress">กำลังทำ</option>
            <option value="review">รอตรวจสอบ</option>
            <option value="completed">เสร็จสิ้น</option>
          </select>

          <select
            aria-label="กรองผู้รับผิดชอบ"
            value={assigneeFilter}
            onChange={(e) => setAssigneeFilter(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-medium text-slate-700 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
          >
            <option value="all">ทุกคนในทีม</option>
            {visibleTeamUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
            </>
          )}
        </div>
      </div>

      {isRoadmap && (
        <>
          <RoadmapStats stats={milestoneStats} />

          <div className="surface overflow-hidden">
            <div className="flex flex-col items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-slate-50/80 to-white p-4 sm:flex-row sm:items-center">
              <div className="flex max-w-full flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 ring-1 ring-inset ring-slate-200/60">
                <button
                  type="button"
                  aria-pressed={roadmapView === 'gantt'}
                  onClick={() => setRoadmapView('gantt')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    roadmapView === 'gantt'
                      ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200/70'
                      : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                  }`}
                >
                  <GanttChart className="h-3.5 w-3.5" />
                  <span>ไทม์ไลน์ (Gantt)</span>
                </button>
                <button
                  type="button"
                  aria-pressed={roadmapView === 'list'}
                  onClick={() => setRoadmapView('list')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    roadmapView === 'list'
                      ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200/70'
                      : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                  }`}
                >
                  <ListChecks className="h-3.5 w-3.5" />
                  <span>รายการเฟสงาน</span>
                </button>
                {canViewPhaseBoard && (
                  <button
                    type="button"
                    aria-pressed={roadmapView === 'board'}
                    onClick={() => setRoadmapView('board')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      roadmapView === 'board'
                        ? 'bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200/70'
                        : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'
                    }`}
                  >
                    <Columns3 className="h-3.5 w-3.5" />
                    <span>บอร์ดเฟส</span>
                  </button>
                )}
              </div>

              {canAddMilestone && (
                <button
                  type="button"
                  onClick={() => setMilestoneModal({ isOpen: true, milestone: null })}
                  className="btn-primary text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>เพิ่ม Milestone ใหม่</span>
                </button>
              )}
            </div>

            <div className="flex flex-col items-start justify-between gap-2 px-4 py-3 text-xs sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5 font-bold text-slate-800">
                <span className="icon-chip h-8 w-8 bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/30"><CalendarIcon className="h-4 w-4" /></span>
                <span>กรอบเวลาแผนงาน: {getRoadmapRangeLabel(yearMonth)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600">
                {MILESTONE_STATUS_ORDER.map((status) => (
                  <span key={status} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2 py-0.5 ring-1 ring-slate-200/70">
                    <span
                      className={`h-2 w-2 rounded-full ring-2 ring-white ${MILESTONE_STATUS_STYLES[status].dot}`}
                    />
                    {MILESTONE_STATUS_LABELS[status]}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-600 ring-1 ring-rose-100">
                  <span className="h-3 border-l-2 border-dashed border-rose-400" />
                  วันนี้ ({formatThaiDateShort(todayStr)})
                </span>
              </div>
            </div>

            {roadmapMilestones.length === 0 ? (
              <p className="empty-state m-4 py-12">
                ยังไม่มี Milestone ในโปรเจคที่เลือก
              </p>
            ) : roadmapView === 'gantt' || (roadmapView === 'board' && !canViewPhaseBoard) ? (
              <div className="border-t border-slate-100">
                <RoadmapBoard yearMonth={yearMonth} {...roadmapViewProps} />
              </div>
            ) : roadmapView === 'list' ? (
              <div className="border-t border-slate-100">
                <RoadmapList {...roadmapViewProps} onDelete={handleDeleteMilestone} />
              </div>
            ) : (
              <div className="border-t border-slate-100">
                <RoadmapPhaseBoard
                  {...roadmapViewProps}
                  onMovePhase={(milestone, phase) => void updateMilestone(milestone.id, { phase })}
                  onAddInPhase={(projectId, phase) =>
                    setMilestoneModal({ isOpen: true, milestone: null, projectId, phase })
                  }
                />
              </div>
            )}
          </div>

          <MilestoneFormModal
            isOpen={milestoneModal.isOpen}
            milestone={milestoneModal.milestone}
            defaultProjectId={
              milestoneModal.projectId ?? (projectFilter !== 'all' ? projectFilter : undefined)
            }
            defaultPhase={milestoneModal.phase}
            onClose={() => setMilestoneModal({ isOpen: false, milestone: null })}
          />
        </>
      )}

      {/* Shared Calendar or Gantt Component */}
      {!isRoadmap && (
      <div className="surface p-3 md:p-4">
        {mode === 'calendar' ? (
          <CalendarBoard
            yearMonth={yearMonth}
            todayStr={todayStr}
            tasks={filteredTasks}
            projects={visibleProjects}
            canAddTaskOnDate={canCreateTask(currentUser) && visibleProjects.length > 0}
            onTaskClick={onOpenTaskDetail}
            onAddTaskOnDate={(dateStr) =>
              onOpenCreateTask({
                projectId: projectFilter !== 'all' ? projectFilter : undefined,
                startDate: dateStr,
              })
            }
          />
        ) : (
          <TimelineGantt
            yearMonth={yearMonth}
            todayStr={todayStr}
            tasks={filteredTasks}
            projects={visibleProjects}
            users={users}
            zoom={zoom}
            colorMode={colorMode}
            onZoomChange={setZoom}
            onColorModeChange={setColorMode}
            onTaskClick={onOpenTaskDetail}
          />
        )}
      </div>
      )}
    </div>
  );
}
