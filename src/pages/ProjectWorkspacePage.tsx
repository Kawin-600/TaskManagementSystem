import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Kanban,
  List,
  GanttChart,
  Calendar as CalendarIcon,
  Plus,
  Users,
  Settings,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  getMonthYearStr,
  getThaiMonthYearString,
  getTodayStr,
  shiftMonth,
} from '../domain/dates';
import { canCreateTaskInProject, canManageProject } from '../domain/rbac';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { Project } from '../types/models';
import { AvatarGroup } from '../components/ui/Badges';
import { useScheduleEditing } from '../components/schedule/useScheduleEditing';
import { CalendarBoard } from '../components/schedule/CalendarBoard';
import {
  TimelineGantt,
  type TimelineColorMode,
  type TimelineZoom,
} from '../components/schedule/TimelineGantt';
import { KanbanBoard } from '../components/workspace/KanbanBoard';
import { TaskListTable } from '../components/workspace/TaskListTable';
import { AssignTasksBoard } from '../components/workspace/AssignTasksBoard';

type WorkspaceTab = 'kanban' | 'list' | 'timeline' | 'calendar' | 'assign';

interface ProjectWorkspacePageProps {
  onOpenCreateTask: (opts?: {
    projectId?: string;
    startDate?: string;
    unassigned?: boolean;
  }) => void;
  onOpenTaskDetail: (taskId: string) => void;
  onOpenEditProject: (project: Project) => void;
  onOpenMembers: (projectId: string) => void;
}

export function ProjectWorkspacePage({
  onOpenCreateTask,
  onOpenTaskDetail,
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
  const [recenter, setRecenter] = useState(0);
  const [yearMonth, setYearMonth] = useState<string>(getMonthYearStr(todayStr));
  const [zoom, setZoom] = useState<TimelineZoom>('normal');
  const [colorMode, setColorMode] = useState<TimelineColorMode>('project');

  const project = visibleProjects.find((p) => p.id === projectId);
  if (!currentUser || !project) return null;

  const projectTasks = visibleTasks.filter((t) => t.projectId === project.id);
  const doneCount = projectTasks.filter((t) => t.status === 'completed').length;
  const pct = projectTasks.length > 0 ? Math.round((doneCount / projectTasks.length) * 100) : 0;
  const members = users.filter(
    (u) => project.memberIds.includes(u.id) || u.id === project.supervisorId,
  );
  const manageable = canManageProject(currentUser, project);
  const canAddTask = canCreateTaskInProject(currentUser, project);

  const tabs: Array<{ id: WorkspaceTab; label: string; Icon: typeof Kanban }> = [
    { id: 'kanban', label: 'บอร์ด', Icon: Kanban },
    { id: 'list', label: 'รายการ', Icon: List },
    { id: 'timeline', label: 'ไทม์ไลน์', Icon: GanttChart },
    { id: 'calendar', label: 'ปฏิทิน', Icon: CalendarIcon },
  ];
  const canAssignTasks =
    currentUser.role === 'admin' ||
    currentUser.role === 'supervisor' ||
    currentUser.role === 'executive';
  if (canAssignTasks) {
    tabs.push({ id: 'assign', label: 'มอบหมายงาน', Icon: Users });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span aria-hidden className="h-5 w-1 rounded" style={{backgroundColor: project.color}} />
        <h2 className="min-w-0 text-xl font-semibold text-slate-900 [overflow-wrap:anywhere]" title={project.description}>
          {project.name}
        </h2>
        <div className="flex items-center gap-2 text-[13px] font-medium tabular-nums text-slate-600"
          title={`เสร็จแล้ว ${doneCount} จาก ${projectTasks.length} งาน`}>
          <span className="h-1.5 w-20 rounded-full bg-slate-200">
            <span className="block h-full rounded-full bg-indigo-600" style={{ width: `${pct}%` }} />
          </span>
          {pct}%
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => onOpenMembers(project.id)}
            className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-[13px] font-medium text-slate-700 hover:bg-slate-100">
            <AvatarGroup members={members} limit={3} />
            สมาชิก {members.length}
          </button>
          {manageable && <button type="button" title="ตั้งค่าโปรเจกต์" aria-label="ตั้งค่าโปรเจกต์"
            onClick={() => onOpenEditProject(project)}
            className="rounded-lg p-2.5 text-slate-600 hover:bg-slate-100">
            <Settings size={18} />
          </button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200">
          <div className="flex max-w-full gap-1 overflow-x-auto">
            {tabs.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                aria-pressed={activeTab === id}
                onClick={() => setActiveTab(id)}
                className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 border-b-2 px-2 text-[13px] md:px-3 ${
                  activeTab === id
                    ? 'border-indigo-600 font-semibold text-indigo-700'
                    : 'border-transparent text-slate-600 hover:text-indigo-700'
                }`}
              >
                <Icon className="hidden h-3.5 w-3.5 sm:block" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {activeTab === 'timeline' && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-50 p-1 ring-1 ring-slate-200/70">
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
                  setRecenter(value => value + 1);
                }}
                className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-semibold text-indigo-700 shadow-sm transition hover:bg-indigo-50"
              >
                เดือนนี้
              </button>
            </div>
          )}
          {canAddTask && activeTab === 'assign' && <button type="button"
            onClick={() => onOpenCreateTask({ projectId: project.id, unassigned: true })}
            className="btn-primary mb-1 px-3 text-xs">
            <Plus size={15} /> เพิ่มงานที่ยังไม่มอบหมาย
          </button>}
      </div>
      {activeTab === 'kanban' && (
        <KanbanBoard key={`${currentUser.id}:${project.id}`} project={project} tasks={projectTasks}
          focusedTaskId={params.get('task')} onTaskClick={onOpenTaskDetail} onAdd={() => onOpenCreateTask({ projectId: project.id })} />
      )}
      {activeTab === 'list' && (
        <TaskListTable project={project} tasks={projectTasks} onTaskClick={onOpenTaskDetail} />
      )}
      {activeTab === 'timeline' && (
        <TimelineGantt
          recenter={recenter}
          editing={editing}
          milestones={visibleMilestones.filter(m => m.projectId === project.id)}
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
      )}
      {activeTab === 'calendar' && (
        <CalendarBoard
          editing={editing}
          onMonthChange={setYearMonth}
          yearMonth={yearMonth}
          todayStr={todayStr}
          tasks={projectTasks}
          projects={[project]}
          canAddTaskOnDate={canAddTask}
          onTaskClick={onOpenTaskDetail}
          onAddTaskOnDate={(dateStr) =>
            onOpenCreateTask({ projectId: project.id, startDate: dateStr })
          }
        />
      )}
      {activeTab === 'assign' && canAssignTasks && (
        <AssignTasksBoard
          project={project}
          tasks={projectTasks}
          onTaskClick={onOpenTaskDetail}
        />
      )}
    </div>
  );
}
