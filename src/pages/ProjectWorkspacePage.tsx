import { usePageMotion } from '../hooks/usePageMotion';
import { useState, type CSSProperties } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Kanban,
  FolderOpen,
  ClockAlert,
  List,
  GanttChart,
  Calendar as CalendarIcon,
  Plus,
  Users,
  Pencil,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  getMonthYearStr,
  getThaiMonthYearString,
  getTodayStr,
  isTaskOverdue,
  shiftMonth,
} from '../domain/dates';
import { canCreateTaskInProject, canManageProject } from '../domain/rbac';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { Project } from '../types/models';
import { AvatarGroup } from '../components/ui/Badges';
import { ProjectEditAccess } from '../components/ui/ProjectEditAccess';
import { useScheduleEditing } from '../components/schedule/useScheduleEditing';
import { CalendarBoard } from '../components/schedule/CalendarBoard';
import {
  TimelineGantt,
  type TimelineColorMode,
  type TimelineZoom,
} from '../components/schedule/TimelineGantt';
import { KanbanBoard } from '../components/workspace/KanbanBoard';
import { useTaskReveal } from '../components/workspace/useTaskReveal';
import { TaskListTable } from '../components/workspace/TaskListTable';
import { AssignTasksBoard } from '../components/workspace/AssignTasksBoard';
import './project-workspace.css';

type WorkspaceTab = 'kanban' | 'list' | 'timeline' | 'calendar' | 'assign';

interface ProjectWorkspacePageProps {
  onOpenCreateTask: (opts?: { projectId?: string; startDate?: string; unassigned?: boolean }) => void;
  onOpenTaskDetail: (taskId: string) => void;
  onTaskRevealed?: (taskId: string) => void;
  onOpenEditProject: (project: Project) => void;
  onOpenMembers: (projectId: string) => void;
}

export function ProjectWorkspacePage({
  onOpenCreateTask,
  onOpenTaskDetail,
  onTaskRevealed,
  onOpenEditProject,
  onOpenMembers,
}: ProjectWorkspacePageProps) {
  const { projectId } = useParams();
  const [params] = useSearchParams();
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks, users, visibleMilestones, updateTask } = useWorkspace();
  const editing = useScheduleEditing(currentUser, visibleProjects, updateTask);

  const todayStr = getTodayStr();
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('kanban');
  const motion = usePageMotion({
    header: '.workspace-summary, .workspace-navigation',
    fade: ':scope > :not(header)',
    bars: '.workspace-progress progress',
    view: activeTab,
  });
  const [recenter, setRecenter] = useState(0);
  const [yearMonth, setYearMonth] = useState<string>(getMonthYearStr(todayStr));
  const [zoom, setZoom] = useState<TimelineZoom>('normal');
  const [colorMode, setColorMode] = useState<TimelineColorMode>('project');

  const project = visibleProjects.find((p) => p.id === projectId);
  const taskId = params.get('task');
  const focusId = project && visibleTasks.some(t => t.id === taskId && t.projectId === project.id) ? taskId : null;
  useTaskReveal(focusId, activeTab, setActiveTab, onTaskRevealed);
  if (!currentUser || !project) return null;

  const projectTasks = visibleTasks.filter((t) => t.projectId === project.id);
  const doneCount = projectTasks.filter((t) => t.status === 'completed').length;
  const overdue = projectTasks.filter((t) => isTaskOverdue(t, todayStr)).length;
  const pct = projectTasks.length > 0 ? Math.round((doneCount / projectTasks.length) * 100) : 0;
  const members = users.filter((u) => project.memberIds.includes(u.id) || u.id === project.supervisorId);
  const manageable = canManageProject(currentUser, project);
  const canAddTask = canCreateTaskInProject(currentUser, project);

  const tabs: Array<{ id: WorkspaceTab; label: string; Icon: typeof Kanban }> = [
    { id: 'kanban', label: 'บอร์ด', Icon: Kanban },
    { id: 'list', label: 'รายการ', Icon: List },
    { id: 'timeline', label: 'ไทม์ไลน์', Icon: GanttChart },
    { id: 'calendar', label: 'ปฏิทิน', Icon: CalendarIcon },
  ];
  const canAssignTasks =
    currentUser.role === 'admin' || currentUser.role === 'supervisor' || currentUser.role === 'executive';
  if (canAssignTasks) {
    tabs.push({ id: 'assign', label: 'มอบหมายงาน', Icon: Users });
  }

  return (
    <div ref={motion} className="project-workspace" style={{ '--project-color': project.color } as CSSProperties}>
      <header className="workspace-header">
        <div className="workspace-summary">
          <div className="workspace-title">
            <span className="workspace-folder">
              <FolderOpen size={25} aria-hidden />
            </span>
            <div className="min-w-0">
              <h2>{project.name}</h2>
              {project.description && <p title={project.description}>{project.description}</p>}
            </div>
          </div>
          <div className="workspace-progress">
            <div>
              <span>
                เสร็จแล้ว {doneCount}/{projectTasks.length} งาน
              </span>
              <strong>{pct}%</strong>
            </div>
            <progress aria-label="ความคืบหน้าโปรเจกต์" value={pct} max={100} />
          </div>
          <div className="workspace-team">
            <button
              type="button"
              onClick={() => onOpenMembers(project.id)}
              aria-label={`สมาชิก ${members.length} คน`}
            >
              <AvatarGroup members={members} limit={3} />
              <span>สมาชิก {members.length}</span>
            </button>
            {manageable ? (
              <button
                type="button"
                className="workspace-edit"
                aria-label="แก้ไขโปรเจค"
                onClick={() => onOpenEditProject(project)}
              >
                <Pencil size={16} aria-hidden />
                แก้ไขโปรเจค
              </button>
            ) : <ProjectEditAccess role={currentUser.role} />}
          </div>
        </div>
        <div className="workspace-navigation">
          <div className="workspace-tabs" role="group" aria-label="มุมมองโปรเจกต์">
            {tabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                aria-pressed={activeTab === id}
                onClick={() => setActiveTab(id)}
              >
                <Icon size={17} aria-hidden />
                <span>{label}</span>
              </button>
            ))}
          </div>
          {overdue > 0 && activeTab !== 'timeline' && activeTab !== 'assign' && (
            <span className="workspace-late">
              <ClockAlert size={15} />
              เกินกำหนด {overdue} งาน
            </span>
          )}
          {activeTab === 'timeline' && (
            <div className="workspace-month">
              <button
                type="button"
                aria-label="เดือนก่อนหน้า"
                onClick={() => setYearMonth((m) => shiftMonth(m, -1))}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-white hover:text-indigo-600 hover:shadow-sm"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[132px] text-center text-xs font-bold text-slate-800">
                {getThaiMonthYearString(yearMonth)}
              </span>
              <button
                type="button"
                aria-label="เดือนถัดไป"
                onClick={() => setYearMonth((m) => shiftMonth(m, 1))}
                className="rounded-lg p-1.5 text-slate-500 transition hover:bg-white hover:text-indigo-600 hover:shadow-sm"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setYearMonth(getMonthYearStr(todayStr));
                  setRecenter((value) => value + 1);
                }}
                className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-sm transition hover:bg-indigo-50"
              >
                เดือนนี้
              </button>
            </div>
          )}
          {canAddTask && activeTab === 'assign' && (
            <button
              type="button"
              onClick={() => onOpenCreateTask({ projectId: project.id, unassigned: true })}
              className="btn-primary px-3 text-xs"
            >
              <Plus size={15} /> เพิ่มงานที่ยังไม่มอบหมาย
            </button>
          )}
        </div>
      </header>
      {activeTab === 'kanban' && (
        <KanbanBoard
          key={`${currentUser.id}:${project.id}`}
          project={project}
          tasks={projectTasks}
          focusedTaskId={focusId}
          onTaskClick={onOpenTaskDetail}
          onAdd={() => onOpenCreateTask({ projectId: project.id })}
        />
      )}
      {activeTab === 'list' && (
        <TaskListTable project={project} tasks={projectTasks} onTaskClick={onOpenTaskDetail} />
      )}
      {activeTab === 'timeline' && (
        <div className="workspace-schedule">
          <TimelineGantt
            recenter={recenter}
            editing={editing}
            milestones={visibleMilestones.filter((m) => m.projectId === project.id)}
            yearMonth={yearMonth}
            todayStr={todayStr}
            tasks={projectTasks}
            projects={[project]}
            users={users}
            zoom={zoom}
            colorMode={colorMode}
            onZoomChange={setZoom}
            onColorModeChange={setColorMode}
            onTaskClick={onOpenTaskDetail}
          />
        </div>
      )}
      {activeTab === 'calendar' && (
        <div className="workspace-schedule">
          <CalendarBoard
            editing={editing}
            onMonthChange={setYearMonth}
            yearMonth={yearMonth}
            todayStr={todayStr}
            tasks={projectTasks}
            projects={[project]}
            canAddTaskOnDate={canAddTask}
            onTaskClick={onOpenTaskDetail}
            onAddTaskOnDate={(dateStr) => onOpenCreateTask({ projectId: project.id, startDate: dateStr })}
          />
        </div>
      )}
      {activeTab === 'assign' && canAssignTasks && (
        <AssignTasksBoard project={project} tasks={projectTasks} onTaskClick={onOpenTaskDetail} />
      )}
    </div>
  );
}
