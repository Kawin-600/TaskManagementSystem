import { STORAGE_KEYS } from '../src/config/appConfig';
import { getVisibleProjects, getVisibleTasks } from '../src/domain/rbac';
import type { Project, Task, User } from '../src/types/models';
import { personLabel } from './groupChat';

/**
 * The tasks one TaskFlow user may see, as JSON for a 1:1 AI chat (at most 200, soonest due first);
 * null when the user no longer exists. Throws when the workspace is unreadable.
 */
export function personalTaskContext(snapshot: Record<string, unknown>, taskflowUserId: string): string | null {
  const users = snapshot[STORAGE_KEYS.users] as User[];
  const projects = snapshot[STORAGE_KEYS.projects] as Project[];
  const tasks = snapshot[STORAGE_KEYS.tasks] as Task[];
  if (!Array.isArray(users) || !Array.isArray(projects) || !Array.isArray(tasks)) throw new Error('Workspace unavailable');
  const user = users.find((item) => item.id === taskflowUserId);
  if (!user) return null;
  const visibleProjects = getVisibleProjects(user, projects);
  const visibleTasks = getVisibleTasks(user, projects, tasks);
  const selected = visibleTasks.slice().sort((a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999')).slice(0, 200);
  return JSON.stringify({ today: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()), user: user.name, projects: visibleProjects.map((project) => project.name), totalVisibleTasks: visibleTasks.length, shownTasks: selected.length, tasks: selected.map((task) => ({ title: task.title, project: visibleProjects.find((project) => project.id === task.projectId)?.name, assignee: personLabel(users.find((item) => item.id === task.assigneeId)), ...(task.sheetOwner ? { sheetOwner: task.sheetOwner } : {}), assignedToUser: task.assigneeId === user.id || !!task.collaboratorIds?.includes(user.id), status: task.status, priority: task.priority, startDate: task.startDate, dueDate: task.dueDate })) });
}
