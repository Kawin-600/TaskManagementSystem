import { useRef } from 'react';
import { canEditTask } from '../../domain/rbac';
import type { Project, Task, UpdateTaskInput, User } from '../../types/models';

export type ScheduleEditing = ReturnType<typeof useScheduleEditing>;
export type DateField = 'startDate' | 'dueDate';

export function useScheduleEditing(
  user: User | null,
  projects: Project[],
  updateTask: (id: string, input: UpdateTaskInput) => Promise<Task | null>,
) {
  const pending = useRef(new Set<string>());

  function canChange(task: Task) {
    const project = projects.find(item => item.id === task.projectId);
    return Boolean(user && user.role !== 'staff' && project && canEditTask(user, task, project));
  }

  async function changeDate(task: Task, field: DateField, date: string) {
    if (!canChange(task) || pending.current.has(task.id) || !date || task[field] === date) return;
    if (field === 'startDate' ? date > task.dueDate : date < task.startDate) return;
    pending.current.add(task.id);
    try {
      await updateTask(task.id, { [field]: date });
    } finally {
      pending.current.delete(task.id);
    }
  }

  return { canChange, changeDate };
}
