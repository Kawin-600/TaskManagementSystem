import { usePageMotion } from '../hooks/usePageMotion';
import { ProjectOption } from '../components/ui/ProjectOption';
import { participatesInTask } from '../domain/rbac';
import { useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  GanttChart,
  ChevronLeft,
  ChevronRight,
  Columns3,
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
import { useScheduleEditing } from '../components/schedule/useScheduleEditing';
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
    updateTask,
    updateMilestone,
    deleteMilestone,
  } = useWorkspace();

  const editing = useScheduleEditing(currentUser, visibleProjects, updateTask);
  const todayStr = getTodayStr();
  const [mode, setMode] = useState<'calendar' | 'timeline' | 'roadmap'>('calendar');
  const [roadmapView, setRoadmapView] = useState<'gantt' | 'list' | 'board' | 'summary'>(() =>
    window.matchMedia?.('(max-width: 767px)').matches ? 'list' : 'gantt');
  const [milestoneModal, setMilestoneModal] = useState<{
    isOpen: boolean;
    milestone: Milestone | null;
    projectId?: string;
    phase?: number;
  }>({ isOpen: false, milestone: null });
  const [recenter, setRecenter] = useState(0);
  const motion = usePageMotion({
    header: ':scope > :first-child, .filter-controls',
    fade: ':scope > :nth-child(n+3)',
    view: mode === 'roadmap' ? roadmapView : mode,
  });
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
  const filterCount = [projectFilter, ...(isRoadmap ? [] : [statusFilter, assigneeFilter])].filter(value => value !== 'all').length;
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
    <div ref={motion} className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-2">
        {([
          ['calendar', 'ปฏิทิน', CalendarIcon],
          ['timeline', 'ไทม์ไลน์', GanttChart],
          ['roadmap', 'แผนงาน', MapIcon],
        ] as const).map(([key, label, Icon]) => (
          <button key={key} type="button" aria-pressed={mode === key} onClick={() => setMode(key)}
            className="schedule-control gap-1.5 text-[13px] text-slate-700">
            <Icon size={15} className="hidden sm:block" />
            {label}{key === 'roadmap' && <span className="sr-only"> (Roadmap)</span>}
          </button>
        ))}
      </div>
      <div className="filter-controls border-t-0 pt-0" role="group" aria-label="ตัวกรองตารางงาน">
          <select
            data-filter
            aria-label="กรองโปรเจค"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-700 sm:max-w-xs"
          >
            <option value="all">ทุกโปรเจคของฉัน</option>
            {visibleProjects.map((p) => (
              <ProjectOption key={p.id} project={p} />
            ))}
          </select>

          {!isRoadmap && (
            <>
          <select
            aria-label="กรองสถานะ"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-700 sm:flex-none"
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
            className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-slate-700 sm:max-w-xs sm:flex-none"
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
          {filterCount > 0 && <button type="button" className="schedule-control w-full text-indigo-700 sm:w-auto" onClick={() => {
            setProjectFilter('all');
            if (!isRoadmap) {
              setStatusFilter('all');
              setAssigneeFilter('all');
            }
          }}>ล้างตัวกรอง</button>}
      </div>

      {(mode === 'timeline' || (isRoadmap && roadmapView === 'gantt')) && (
        <div className="flex flex-wrap items-center gap-1 text-[13px]">
          <button type="button" className="schedule-control" aria-label="เดือนก่อนหน้า"
            onClick={() => setYearMonth(m => shiftMonth(m, -1))}><ChevronLeft size={16} /></button>
          <span className="text-center font-semibold text-slate-800">
            {isRoadmap ? 'กรอบเวลาแผนงาน: ' + getRoadmapRangeLabel(yearMonth) : getThaiMonthYearString(yearMonth)}
          </span>
          <button type="button" className="schedule-control" aria-label="เดือนถัดไป"
            onClick={() => setYearMonth(m => shiftMonth(m, 1))}><ChevronRight size={16} /></button>
          <button type="button" className="schedule-control text-indigo-700"
            onClick={() => {
                  setYearMonth(getMonthYearStr(todayStr));
                  setRecenter(value => value + 1);
                }}>เดือนนี้</button>
        </div>
      )}

      {isRoadmap && (
        <>
          <RoadmapStats stats={milestoneStats} />

          <div className="surface overflow-hidden">
            <div className="flex flex-col items-start justify-between gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center">
              <div className="view-tabs">
                <button
                  type="button"
                  aria-pressed={roadmapView === 'gantt'}
                  onClick={() => setRoadmapView('gantt')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    roadmapView === 'gantt'
                      ? 'view-tab-active'
                      : 'view-tab-idle'
                  }`}
                >
                  <GanttChart className="h-3.5 w-3.5" />
                  <span>ไทม์ไลน์ <span className="sr-only">(Gantt)</span></span>
                </button>
                <button
                  type="button"
                  aria-pressed={roadmapView === 'list'}
                  onClick={() => setRoadmapView('list')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    roadmapView === 'list'
                      ? 'view-tab-active'
                      : 'view-tab-idle'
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
                        ? 'view-tab-active'
                        : 'view-tab-idle'
                    }`}
                  >
                    <Columns3 className="h-3.5 w-3.5" />
                    <span>บอร์ดเฟส</span>
                  </button>
                )}
                <button type="button" className={roadmapView === 'summary' ? 'view-tab view-tab-active' : 'view-tab view-tab-idle'}
                  aria-pressed={roadmapView === 'summary'} onClick={() => setRoadmapView('summary')}>
                  สรุปผู้บริหาร
                </button>
              </div>

              {canAddMilestone && roadmapView !== 'summary' && (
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

            {roadmapView === 'gantt' && (
              <div className="flex flex-wrap items-center gap-3 px-4 py-2 text-xs text-slate-600">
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
            )}

            {roadmapMilestones.length === 0 ? (
              <p className="empty-state m-4 py-12">
                ยังไม่มี Milestone ในโปรเจคที่เลือก
              </p>
            ) : roadmapView === 'summary' ? (
              <RoadmapBoard yearMonth={yearMonth} {...roadmapViewProps} summary />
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
            editing={editing}
            onMonthChange={setYearMonth}
            yearMonth={yearMonth}
            todayStr={todayStr}
            tasks={filteredTasks}
            projects={roadmapProjects}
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
          recenter={recenter}
            editing={editing}
            milestones={roadmapMilestones}
            yearMonth={yearMonth}
            todayStr={todayStr}
            tasks={filteredTasks}
            projects={roadmapProjects}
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
