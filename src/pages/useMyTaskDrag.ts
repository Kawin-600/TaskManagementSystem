import { useState, type PointerEvent } from 'react';
import { defaultBoard, statuses } from '../components/workspace/kanbanView';
import { useDragPreview } from '../components/workspace/useDragPreview';
import { validateTaskStatusTransition } from '../domain/rbac';
import { readPreference } from '../state/usePreference';
import { useToast } from '../state/ToastContext';
import type { KanbanPlacement, Task, TaskStatus, User } from '../types/models';

interface Drop {
  status?: TaskStatus;
  placement?: KanbanPlacement;
}
interface Drag {
  task: Task;
  blocked: Map<TaskStatus, string>;
  target?: Drop;
}

function destination(element: Element | null, y: number, task: Task): Drop | undefined {
  const column = element?.closest<HTMLElement>('[data-column]');
  const status = column?.dataset.column as TaskStatus | undefined;
  let card = element?.closest<HTMLElement>('[data-task-id]');
  if (!card && column?.matches('section') && !element?.closest('.inbox-heading')) {
    card = column.querySelector<HTMLElement>('[data-task-id]:last-child');
  }
  if (!card) return status && status !== task.status ? { status } : undefined;
  const anchorId = card.dataset.taskId!;
  if (anchorId === task.id) return;
  const rect = card.getBoundingClientRect();
  return { status, placement: { anchorId, edge: y > rect.top + rect.height / 2 ? 'after' : 'before' } };
}

export function useMyTaskDrag(
  user: User | null,
  visibleTasks: Task[],
  onDrop: (task: Task, target: Drop) => void,
) {
  const startPreview = useDragPreview();
  const { showToast } = useToast();
  const [drag, setDrag] = useState<Drag | null>(null);

  function begin(event: PointerEvent<HTMLElement>, task: Task) {
    if (!user) return;
    const viewer = user;
    const blocked = new Map<TaskStatus, string>();
    startPreview(event, {
      label: event.pointerType === 'touch' ? task.title : undefined,
      maxWidth: 330,
      start() {
        for (const status of statuses) {
          const check = validateTaskStatusTransition(viewer, task, status);
          if (!check.allowed) blocked.set(status, check.reason ?? 'ไม่สามารถย้ายงานไปสถานะนี้ได้');
        }
        const { wip } = readPreference(viewer.id, 'kanban.' + task.projectId, defaultBoard);
        if (wip > 0 && task.status !== 'in_progress' && task.status !== 'review') {
          const count = visibleTasks.filter(
            (t) => t.projectId === task.projectId && t.status === 'in_progress',
          ).length;
          if (count >= wip) blocked.set('in_progress', 'จำนวนงานที่กำลังทำในโปรเจกต์นี้เต็มแล้ว');
        }
        setDrag({ task, blocked });
      },
      hover(element, y) {
        const next = destination(element, y, task);
        setDrag((prev) => {
          if (!prev) return prev;
          const last = prev.target;
          if (
            last?.status === next?.status &&
            last?.placement?.anchorId === next?.placement?.anchorId &&
            last?.placement?.edge === next?.placement?.edge
          )
            return prev;
          return { ...prev, target: next };
        });
      },
      finish(element, y) {
        setDrag(null);
        const target = destination(element, y, task);
        if (!target) return;
        const reason = target.status && blocked.get(target.status);
        if (reason) showToast(reason, 'warning');
        else onDrop(task, target);
      },
    });
  }

  const status = drag?.target?.status;
  const placement = status && drag?.blocked.has(status) ? undefined : drag?.target?.placement;
  function columnProps(column?: TaskStatus) {
    if (!column) return {};
    return {
      'data-column': column,
      'data-drop': !drag
        ? undefined
        : drag.blocked.has(column)
        ? status === column
          ? 'blocked'
          : 'disabled'
        : status === column
        ? 'over'
        : column !== drag.task.status
        ? 'available'
        : undefined,
    };
  }
  return { begin, columnProps, placement, dragging: drag?.task.id };
}
