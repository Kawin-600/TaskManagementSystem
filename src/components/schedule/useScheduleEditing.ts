import { useRef } from 'react';
import { addDays, calculateDaysBetween } from '../../domain/dates';
import { canEditTask } from '../../domain/rbac';
import type { Project, Task, UpdateTaskInput, User } from '../../types/models';

export type ScheduleEditing = ReturnType<typeof useScheduleEditing>;
export type DateField = 'startDate' | 'dueDate';

export type ScheduleAction = DateField | 'move';

export function proposedDates(task: Task, action: ScheduleAction, date: string) {
  if (!date || task.status === 'completed') return;
  const startDate = action === 'dueDate' ? task.startDate : date;
  const dueDate = action === 'move'
    ? addDays(date, calculateDaysBetween(task.startDate, task.dueDate) - 1)
    : action === 'dueDate' ? date : task.dueDate;
  if (startDate > dueDate || startDate < '1000-01-01' || dueDate.length !== 10) return;
  return { startDate, dueDate };
}

export function useScheduleEditing(
  user: User | null,
  projects: Project[],
  updateTask: (id: string, input: UpdateTaskInput, expected?: Task) => Promise<Task | null>,
) {
  const pending = useRef(new Set<string>());

  function canChange(task: Task) {
    const project = projects.find(item => item.id === task.projectId);
    return Boolean(task.status !== 'completed' && user && user.role !== 'staff' && project && canEditTask(user, task, project));
  }

  async function changeDate(task: Task, field: ScheduleAction, date: string) {
    if (!canChange(task) || pending.current.has(task.id)) return;
    const dates = proposedDates(task, field, date);
    if (!dates || (dates.startDate === task.startDate && dates.dueDate === task.dueDate)) return;
    pending.current.add(task.id);
    try {
      await updateTask(task.id, field === 'move' ? dates : { [field]: date }, task);
    } finally {
      pending.current.delete(task.id);
    }
  }

  return { canChange, changeDate };
}
