import type { PointerEvent } from 'react';
import { Calendar, Check, Ellipsis, GripVertical, ListChecks, Lock, MessageSquare, Paperclip, RotateCcw } from 'lucide-react';
import { formatThaiDateShort, isTaskOverdue } from '../../domain/dates';
import { canApproveOrRejectTask, canEditTask } from '../../domain/rbac';
import type { KanbanPlacement, Project, Task, User } from '../../types/models';
import { AvatarCircle, AvatarGroup, PriorityBadge } from '../ui/Badges';
import type { Density } from './kanbanView';

interface CardProps {
  task: Task;
  today: string;
  users: User[];
  viewer: User;
  project: Project;
  density: Density;
  dragging: boolean;
  placement?: KanbanPlacement;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
  onDrag: (event: PointerEvent<HTMLDivElement>) => void;
  onApprove: () => void;
}

export function KanbanCard({
  task, today, users, viewer, project, density, dragging, placement,
  onOpen, onMenu, onDrag, onApprove,
}: CardProps) {
  const assignee = users.find(user => user.id === task.assigneeId);
  const draggable = viewer.role !== 'executive' && canEditTask(viewer, task, project);
  const locked = viewer.role === 'staff' && task.status === 'completed';
  const overdue = isTaskOverdue(task, today);
  const compact = density === 'compact';
  const detailed = density === 'detailed';
  const checklist = task.checklist ?? [];
  const attachments = detailed ? task.comments.filter(comment => comment.image).length : 0;
  const collaborators = detailed ? users.filter(user => task.collaboratorIds?.includes(user.id)) : [];
  const ownerName = assignee?.name || task.sheetOwner || 'ยังไม่มอบหมาย';
  const owner = <span title={ownerName} aria-label={ownerName} role="img">
    <AvatarCircle avatar={assignee?.avatar ?? '?'} color={assignee?.color} size="xs" />
  </span>;

  return <div
    data-testid={`kanban-card-${task.id}`} data-task-id={task.id}
    data-insert={placement?.anchorId === task.id ? placement.edge : undefined}
    draggable={false} data-movable={draggable}
    onPointerDown={draggable ? onDrag : undefined}
    onClick={onOpen}
    onContextMenu={event => { event.preventDefault(); onMenu(event.clientX, event.clientY); }}
    className={`kanban-card group rounded-xl border border-slate-200 bg-white text-[13px] text-slate-600 hover:border-indigo-300
      ${dragging ? 'is-dragging' : ''} ${draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'}
      ${compact ? 'space-y-1 px-2.5 py-2' : 'space-y-2 p-3'}`}>
    <div className="flex items-start gap-1.5">
      <h5 className="min-w-0 flex-1 text-[15px] font-semibold leading-relaxed text-slate-900 group-hover:text-indigo-700">
        <button type="button" data-card-title className="w-full text-left [overflow-wrap:anywhere]"
          onClick={event => { event.stopPropagation(); onOpen(); }}>
          {task.title}
        </button>
      </h5>
      {compact && owner}
      <button type="button" className="-mr-1 rounded p-1 hover:bg-indigo-50 hover:text-indigo-700"
        aria-label={`จัดการการ์ด ${task.title}`} aria-haspopup="dialog"
        onClick={event => {
          event.stopPropagation();
          const rect = event.currentTarget.getBoundingClientRect();
          onMenu(rect.left, rect.bottom);
        }}><Ellipsis size={16} /></button>
    </div>

    {!compact && <div className="flex flex-wrap items-center gap-1.5">
      <PriorityBadge priority={task.priority} />

    </div>}
    {detailed && <>
      {task.feature?.trim() && task.feature.trim() !== task.title.trim() &&
        <p className="break-words font-medium">{task.feature}</p>}
      {task.description && <p className="line-clamp-3 break-words text-sm leading-relaxed">{task.description}</p>}
      <div className="flex flex-wrap items-center gap-3 empty:hidden">
        {checklist.length > 0 && <span className="flex items-center gap-1" title="เช็กลิสต์">
          <ListChecks size={15} />{checklist.filter(item => item.done).length}/{checklist.length}
        </span>}
        {attachments > 0 && <span className="flex items-center gap-1" title="ไฟล์แนบในความคิดเห็น">
          <Paperclip size={15} />{attachments}
        </span>}
        <AvatarGroup members={collaborators} limit={3} />
      </div>
    </>}

    {canApproveOrRejectTask(viewer, task, project) && <div
      onClick={event => event.stopPropagation()} className="flex flex-wrap gap-2">
      <button type="button" onClick={onApprove}
        className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg bg-emerald-700 px-2 text-xs font-semibold text-white hover:bg-emerald-800">
        <Check size={14} /> อนุมัติ
      </button>
      <button type="button" onClick={onOpen}
        className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 text-xs font-semibold text-rose-700 hover:bg-rose-100">
        <RotateCcw size={14} /> ส่งแก้ไข
      </button>
    </div>}

    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1.5 ${compact ? '' : 'border-t border-slate-100 pt-2'}`}>
      {!compact && owner}
      {detailed && <span className="min-w-0 max-w-[75%] truncate">{ownerName}</span>}
      <span className={`flex items-center gap-1 tabular-nums ${overdue ? 'font-medium text-rose-700' : ''}`}>
        <Calendar size={13} />
        {detailed && `${formatThaiDateShort(task.startDate)} – `}
        {formatThaiDateShort(task.dueDate)}
      </span>
      {overdue && !compact && <span className="text-xs font-medium text-rose-700">เลยกำหนด</span>}
      {locked && <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
        <Lock size={12} />ล็อก
      </span>}
      {task.comments.length > 0 && (
        <span className="ml-auto flex items-center gap-1" aria-label={`${task.comments.length} ความคิดเห็น`}>
          <MessageSquare size={13} />{task.comments.length}
        </span>
      )}
      {draggable && <span data-grip title="ลากเพื่อเรียงใน Module หรือเปลี่ยนสถานะ"
        className={`-my-2 -mr-2 touch-none p-2 text-slate-500 group-hover:text-indigo-600 ${task.comments.length ? '' : 'ml-auto'}`}>
        <GripVertical aria-hidden size={16} />
      </span>}
    </div>
  </div>;
}
