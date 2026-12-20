import { useState, type DragEvent } from 'react';
import {
  CircleDot,
  Loader2,
  Clock,
  CheckCircle2,
  Calendar,
  MessageSquare,
  Check,
  RotateCcw,
  Lock,
  GripVertical,
  Ban,
  ArrowDownToLine,
} from 'lucide-react';
import { formatThaiDateShort, getTodayStr, isTaskOverdue } from '../../domain/dates';
import { canApproveOrRejectTask, canEditTask, validateTaskStatusTransition } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import { moduleKey } from '../../domain/kanban';
import type { KanbanPlacement, Project, Task, TaskStatus } from '../../types/models';
import { AvatarCircle, PriorityBadge } from '../ui/Badges';
import { TaskModuleGroups } from './TaskModuleGroups';
import { useKanbanDragPreview } from './useKanbanDragPreview';

interface KanbanBoardProps {
  project: Project;
  tasks: Task[];
  onTaskClick: (taskId: string) => void;
}

const COLUMNS: Array<{
  id: TaskStatus;
  title: string;
  Icon: typeof CircleDot;
  iconColor: string;
  badgeStyle: string;
  accent: string;
  tint: string;
  chip: string;
}> = [
  {
    id: 'todo',
    title: 'รอดำเนินการ',
    Icon: CircleDot,
    iconColor: 'text-slate-500',
    badgeStyle: 'bg-white text-slate-700 ring-1 ring-slate-200',
    accent: 'from-slate-400 to-slate-500',
    tint: 'bg-slate-100/70',
    chip: 'bg-white text-slate-500 ring-1 ring-slate-200',
  },
  {
    id: 'in_progress',
    title: 'กำลังทำ',
    Icon: Loader2,
    iconColor: 'text-indigo-500',
    badgeStyle: 'bg-white text-indigo-700 ring-1 ring-indigo-200',
    accent: 'from-indigo-500 to-violet-500',
    tint: 'bg-indigo-50/50',
    chip: 'bg-white text-indigo-500 ring-1 ring-indigo-100',
  },
  {
    id: 'review',
    title: 'รอตรวจสอบ',
    Icon: Clock,
    iconColor: 'text-amber-500',
    badgeStyle: 'bg-white text-amber-700 ring-1 ring-amber-200',
    accent: 'from-amber-400 to-orange-500',
    tint: 'bg-amber-50/50',
    chip: 'bg-white text-amber-500 ring-1 ring-amber-100',
  },
  {
    id: 'completed',
    title: 'เสร็จสิ้น',
    Icon: CheckCircle2,
    iconColor: 'text-emerald-500',
    badgeStyle: 'bg-white text-emerald-700 ring-1 ring-emerald-200',
    accent: 'from-emerald-400 to-teal-500',
    tint: 'bg-emerald-50/50',
    chip: 'bg-white text-emerald-500 ring-1 ring-emerald-100',
  },
];

// Hit-test the whole group, including the gaps between cards.
function insertionAt(event: DragEvent<HTMLDivElement>, moving: Task): KanbanPlacement | undefined {
  const target = event.target as HTMLElement;
  const section = target.closest<HTMLElement>('[data-module]');
  if (!section || section.dataset.module !== moduleKey(moving)) return;
  const hovered = target.closest<HTMLElement>('[data-task-id]');
  if (hovered) {
    const anchorId = hovered.dataset.taskId!;
    if (anchorId === moving.id) return;
    const rect = hovered.getBoundingClientRect();
    return { anchorId, edge: event.clientY > rect.top + rect.height / 2 ? 'after' : 'before' };
  }
  let last: string | undefined;
  for (const card of section.querySelectorAll<HTMLElement>('[data-task-id]')) {
    const anchorId = card.dataset.taskId!;
    if (anchorId === moving.id) continue;
    if (event.clientY <= card.getBoundingClientRect().top) return { anchorId, edge: 'before' };
    last = anchorId;
  }
  return last ? { anchorId: last, edge: 'after' } : undefined;
}

export function KanbanBoard({ project, tasks, onTaskClick }: KanbanBoardProps) {
  const { currentUser } = useAuth();
  const { users, moveTaskStatus, approveTask } = useWorkspace();
  const startPreview = useKanbanDragPreview();
  const [target, setTarget] = useState<{ status: TaskStatus; placement?: KanbanPlacement } | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);

  if (!currentUser) return null;
  const todayStr = getTodayStr();
  const draggedTask = draggedTaskId ? tasks.find(task => task.id === draggedTaskId) : undefined;

  const handleDragStart = (e: DragEvent<HTMLDivElement>, task: Task) => {
    startPreview(e);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    setDraggedTaskId(task.id);
    e.dataTransfer?.setData('text/plain', task.id);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>, status: TaskStatus) => {
    if (!draggedTask || currentUser.role === 'executive') return;
    e.preventDefault();
    const placement = insertionAt(e, draggedTask);
    if (target?.status !== status || target.placement?.anchorId !== placement?.anchorId ||
        target.placement?.edge !== placement?.edge) {
      setTarget({ status, placement });
    }
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
    setTarget(null);
  };

  const handleDrop = async (e: DragEvent<HTMLDivElement>, newStatus: TaskStatus) => {
    e.preventDefault();
    setTarget(null);
    setDraggedTaskId(null);
    if (!draggedTask || currentUser.role === 'executive') return;
    const { id, status } = draggedTask;
    const placement = insertionAt(e, draggedTask);
    if (status === newStatus && !placement) return;
    if (status === 'review' && newStatus === 'in_progress') {
      onTaskClick(id);
      return;
    }
    await moveTaskStatus(id, newStatus, placement);
  };

  return (
    <div className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-2 xl:grid-cols-4">
      {COLUMNS.map(({ id, title, Icon, iconColor, badgeStyle, accent, tint, chip }) => {
        const colTasks = tasks.filter((t) => t.status === id);
        const isOver = draggedTask && target?.status === id && (draggedTask.status !== id || target.placement !== undefined);
        const blocked = isOver && !validateTaskStatusTransition(currentUser, draggedTask, id, project).allowed;
        const opensDetail = draggedTask?.status === 'review' && id === 'in_progress';

        return (
          <div
            key={id}
            data-testid={`kanban-col-${id}`}
            onDragOver={(e) => handleDragOver(e, id)}
            onDragLeave={handleDragLeave}
            onDrop={(e) => handleDrop(e, id)}
            className={`kanban-col relative flex min-h-0 lg:min-h-[400px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200/70 ${tint} p-2.5 pt-4 shadow-sm transition ${
              isOver ? (blocked ? 'drag-blocked' : 'drag-over') : ''
            }`}
          >
            <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${accent}`} />
            <div className="mb-3 flex items-center justify-between border-b border-slate-200/60 pb-3">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <span className={`flex h-7 w-7 items-center justify-center rounded-lg shadow-sm ${chip}`}>
                  <Icon className={`h-4 w-4 ${iconColor}`} />
                </span>
                <span>{title}</span>
              </div>
              {isOver ? (
                <span className={`pointer-events-none flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold ${blocked ? 'bg-rose-100 text-rose-800' : 'bg-indigo-100 text-indigo-800'}`}>
                  {blocked ? <Ban size={14} /> : <ArrowDownToLine size={14} />}
                  {blocked ? 'ย้ายไม่ได้' : opensDetail ? 'เปิดงาน' : 'วางที่นี่'}
                </span>
              ) : (
                <span className={`flex h-6 min-w-[24px] items-center justify-center rounded-full px-2 text-xs font-bold shadow-sm ${badgeStyle}`}>
                  {colTasks.length}
                </span>
              )}
            </div>

            <div className="flex-1 space-y-2.5">
              {colTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300/70 bg-white/40 py-10 text-center text-sm text-slate-600">
                  ไม่มีงานในสถานะนี้
                </div>
              ) : (
                <TaskModuleGroups kanban tasks={colTasks} progressTasks={tasks} renderTask={(task) => {
                  const assignee = users.find((u) => u.id === task.assigneeId);
                  const overdue = isTaskOverdue(task, todayStr);
                  const draggable = currentUser.role !== 'executive' && canEditTask(currentUser, task, project);
                  const showApproveControls = canApproveOrRejectTask(currentUser, task, project);
                  const lockedForStaff = currentUser.role === 'staff' && task.status === 'completed';

                  return (
                    <div
                      key={task.id}
                      data-testid={`kanban-card-${task.id}`}
                      data-task-id={task.id}
                      data-insert={isOver && !blocked && !opensDetail && target.placement?.anchorId === task.id
                        ? target.placement.edge : undefined}
                      draggable={draggable}
                      onDragStart={(e) => {
                        if (!draggable) {
                          e.preventDefault();
                          return;
                        }
                        handleDragStart(e, task);
                      }}
                      onDragEnd={() => {
                        setDraggedTaskId(null);
                        setTarget(null);
                      }}
                      onClick={() => onTaskClick(task.id)}
                      className={`kanban-card group space-y-2.5 rounded-lg border border-slate-200 bg-white p-3 shadow-sm hover:border-indigo-300 hover:bg-indigo-50 ${draggedTaskId === task.id ? 'is-dragging' : ''} ${
                        draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                      }`}
                    >
                      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                        <h5 className="min-w-0 grow basis-32 text-sm font-semibold leading-relaxed text-slate-800 group-hover:text-indigo-600">
                          <button type="button" className="w-full text-left [overflow-wrap:anywhere]"
                            onClick={event => { event.stopPropagation(); onTaskClick(task.id); }}>
                            {task.title}
                          </button>
                        </h5>
                        <span className="shrink-0"><PriorityBadge priority={task.priority} /></span>
                      </div>

                      {(task.module?.trim() || task.feature?.trim()) && (
                        <div className="space-y-1 text-xs leading-relaxed text-slate-600">
                          {task.feature?.trim() && task.feature.trim() !== task.title.trim() && <p className="break-words"><span className="text-slate-400">Feature: </span>{task.feature}</p>}
                        </div>
                      )}

                      {task.description && (
                        <p className="line-clamp-2 break-words font-body text-sm leading-relaxed text-slate-600">{task.description}</p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <span
                          className={`flex items-center gap-1 ${
                            overdue ? 'font-bold text-rose-600' : ''
                          }`}
                        >
                          <Calendar className="h-3.5 w-3.5" />
                          {formatThaiDateShort(task.startDate)} – {formatThaiDateShort(task.dueDate)}
                        </span>
                        <div className="flex items-center gap-1.5">
                          {lockedForStaff && (
                            <span
                              title="งานที่อนุมัติแล้วถูกล็อกสำหรับเจ้าหน้าที่"
                              className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200"
                            >
                              <Lock className="h-2.5 w-2.5" />
                              ล็อก
                            </span>
                          )}
                          {overdue && (
                            <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 ring-1 ring-rose-200">
                              เลยกำหนด
                            </span>
                          )}
                        </div>
                      </div>

                      {showApproveControls && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2"
                        >
                          <button
                            type="button"
                            onClick={() => approveTask(task.id)}
                            className="inline-flex min-h-9 min-w-[68px] flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-700 text-xs font-semibold text-white transition-colors hover:bg-emerald-800"
                          >
                            <Check className="h-3.5 w-3.5" />
                            <span>อนุมัติ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onTaskClick(task.id)}
                            className="inline-flex min-h-9 min-w-[68px] flex-1 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>ส่งแก้ไข</span>
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between border-t border-slate-100 pt-2 text-xs text-slate-500">
                        <div className="flex items-center gap-1.5">
                          <AvatarCircle
                            avatar={assignee?.avatar ?? '?'}
                            color={assignee?.color}
                            size="xs"
                          />
                          <span className="text-[11px] font-medium">
                            {assignee ? assignee.name.split(' ')[0] : '-'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {task.comments.length > 0 && (
                            <span className="flex items-center gap-1 text-xs text-slate-500">
                              <MessageSquare className="h-3 w-3" />
                              {task.comments.length}
                            </span>
                          )}
                          {draggable && (
                            <span title="ลากเพื่อเรียงใน Module หรือเปลี่ยนสถานะ" className="text-slate-400 group-hover:text-indigo-600">
                              <GripVertical aria-hidden="true" size={16} />
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
