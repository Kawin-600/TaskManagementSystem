import type { KanbanPlacement, Task } from '../types/models';

export function moduleKey(task: Task) {
  return task.module?.trim().toLowerCase() ?? '';
}

// Unranked cards retain their original relative order, after ordered cards.
export function compareKanbanOrder(a: Task, b: Task) {
  return (a.kanbanOrder ?? Number.MAX_SAFE_INTEGER) - (b.kanbanOrder ?? Number.MAX_SAFE_INTEGER);
}

// Resolve the anchor against the latest snapshot, not the client's filtered list.
export function placeKanbanCard(tasks: Task[], moving: Task, placement: KanbanPlacement) {
  const group = tasks.filter(task =>
    task.id !== moving.id && task.projectId === moving.projectId &&
    task.status === moving.status && moduleKey(task) === moduleKey(moving)
  ).sort(compareKanbanOrder);
  const index = group.findIndex(task => task.id === placement.anchorId);
  if (index < 0 || !['before', 'after'].includes(placement.edge)) {
    throw new Error('ตำแหน่งการ์ดเปลี่ยนไปแล้ว กรุณาลองย้ายอีกครั้ง');
  }
  group.splice(index + (placement.edge === 'after' ? 1 : 0), 0, moving);
  group.forEach((task, order) => { task.kanbanOrder = order; });
}
