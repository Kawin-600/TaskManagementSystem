import { compareKanbanOrder, moduleKey } from '../../domain/kanban';
import { participatesInTask, validateTaskStatusTransition } from '../../domain/rbac';
import type { KanbanPlacement, Project, Task, TaskPriority, TaskStatus, User } from '../../types/models';

export const statuses: TaskStatus[] = ['todo', 'in_progress', 'review', 'completed'];
export const priorities: Record<TaskPriority, string> = {
  urgent: 'ด่วนที่สุด', high: 'สูง', medium: 'ปานกลาง', low: 'ต่ำ',
};
export type BoardSort = 'manual' | 'priority' | 'due';
export type Density = 'compact' | 'standard' | 'detailed';
export type BoardPreferences = {
  grouping: 'columns' | 'rows';
  density: Density;
  hidden: TaskStatus[];
  collapsed: boolean;
  wip: number;
};

export const defaultBoard: BoardPreferences = {
  grouping: 'rows', density: 'standard', hidden: [], collapsed: false, wip: 0,
};
export const emptyFilters = { mine: false, assignee: '', priority: '' };
export function filterBoard(tasks: Task[], userId: string, filters: typeof emptyFilters) {
  return tasks.filter(task =>
    (!filters.mine || participatesInTask(task, userId)) &&
    (!filters.assignee || (task.assigneeId || 'unassigned') === filters.assignee) &&
    (!filters.priority || task.priority === filters.priority)
  );
}

const ranks = Object.keys(priorities);
export function sortCards(tasks: Task[], sort: BoardSort) {
  return [...tasks].sort((a, b) => {
    if (sort === 'priority') return ranks.indexOf(a.priority) - ranks.indexOf(b.priority) || compareKanbanOrder(a, b);
    if (sort === 'due') return a.dueDate.localeCompare(b.dueDate) || compareKanbanOrder(a, b);
    return compareKanbanOrder(a, b);
  });
}

export type Destination = { status: TaskStatus; placement?: KanbanPlacement };
export type CardMove = { id: string; module: string; from: Destination; to: Destination };

// Capture the original neighbor from the complete visible group, even with filters on.
export function recordMove(tasks: Task[], task: Task, to: Destination): CardMove {
  const module = moduleKey(task);
  const group = tasks.filter(item =>
    item.projectId === task.projectId && item.status === task.status && moduleKey(item) === module
  ).sort(compareKanbanOrder);
  const index = group.findIndex(item => item.id === task.id);
  const from: Destination = { status: task.status };
  if (group[index + 1]) from.placement = { anchorId: group[index + 1].id, edge: 'before' };
  else if (group[index - 1]) from.placement = { anchorId: group[index - 1].id, edge: 'after' };
  return { id: task.id, module, from, to };
}

// A teammate may have moved the card or its anchor since the last render.
export function replayMove(tasks: Task[], user: User, project: Project, move: CardMove, redo: boolean) {
  const [expected, target] = redo ? [move.from, move.to] : [move.to, move.from];
  const task = tasks.find(item => item.id === move.id);
  if (!task || task.projectId !== project.id || task.status !== expected.status || moduleKey(task) !== move.module) return;
  if (task.status === 'review' && target.status === 'in_progress') return;
  if (!validateTaskStatusTransition(user, task, target.status, project).allowed) return;
  const sameGroup = (item: Task) => item.projectId === project.id && moduleKey(item) === move.module;
  if (target.placement && !tasks.some(item =>
    item.id === target.placement?.anchorId && item.status === target.status && sameGroup(item))) return;
  if (expected.placement) {
    const group = tasks.filter(item => item.status === expected.status && sameGroup(item)).sort(compareKanbanOrder);
    const index = group.findIndex(item => item.id === move.id);
    const offset = expected.placement.edge === 'before' ? 1 : -1;
    if (group[index + offset]?.id !== expected.placement.anchorId) return;
  }
  return target;
}

