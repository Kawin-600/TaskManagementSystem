import { telegramTaskDetail, telegramTaskList } from './telegramPrivateTasks';
import { createHash } from 'node:crypto';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { getVisibleProjects, getVisibleTasks, participatesInTask } from '../src/domain/rbac';
import type { Project, Task, User } from '../src/types/models';

const key = (value: string) => createHash('sha256').update(value).digest('base64url').slice(0, 16);
const status = { todo: 'รอเริ่ม', in_progress: 'กำลังทำ', review: 'รอตรวจ', completed: 'เสร็จแล้ว' };
const pageSize = 5;
const priorityRank = { urgent: 0, high: 1, medium: 2, low: 3 };
type Button = { text: string; callback_data: string };
const button = (text: string, callback_data: string): Button => ({ text, callback_data });
const cancel = button('✗ ปิด', 'tf:cancel');
const clean = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 160);
const compare = (a: string, b: string) => a.localeCompare(b, 'th');

function menu(title: string, entries: { label: string; action: string }[], prefix: string, requested: number, back?: Button) {
  const pages = Math.max(1, Math.ceil(entries.length / pageSize));
  const page = Math.min(requested, pages - 1);
  const offset = page * pageSize;
  const visible = entries.slice(offset, offset + pageSize);
  const rows: Button[][] = [];
  if (visible.length) rows.push(visible.map((entry, i) => button(String(offset + i + 1), entry.action)));
  const nav: Button[] = [];
  if (page > 0) nav.push(button('⟪ ก่อนหน้า', prefix + (page - 1)));
  if (page + 1 < pages) nav.push(button('ถัดไป ⟫', prefix + (page + 1)));
  if (nav.length) rows.push(nav);
  if (back) rows.push([back]);
  rows.push([cancel]);
  const lines = visible.map((entry, i) => `${offset + i + 1}. ${entry.label}`);
  const list = telegramTaskList(title, lines, `หน้า ${page + 1}/${pages}`, prefix.startsWith('pr:t:'));
  return { ...list, reply_markup: { inline_keyboard: rows } };
}

export const projectAction = /^pr:(?:p:\d{1,10}|m:[\w-]{16}:\d{1,10}|t:[\w-]{16}:[\w-]{16}:\d{1,10}|d:[\w-]{16})$/;

export function projectView(snapshot: Record<string, unknown>, userId: string, action: string) {
  const users = snapshot[STORAGE_KEYS.users] as User[];
  const user = users.find(u => u.id === userId);
  if (!user) throw new Error('Account unavailable');
  const allTasks = snapshot[STORAGE_KEYS.tasks] as Task[];
  const visibleProjects = getVisibleProjects(user, snapshot[STORAGE_KEYS.projects] as Project[]);
  const visibleTasks = getVisibleTasks(user, visibleProjects, allTasks);
  const myOpenTasks = visibleTasks.filter(task => task.status !== 'completed' && participatesInTask(task, userId));
  const projectsWithTasks = new Set(allTasks.map(task => task.projectId));
  const projectsWithOpenTasks = new Set(allTasks.filter(task => task.status !== 'completed').map(task => task.projectId));
  const projectsWithMyOpenTasks = new Set(myOpenTasks.map(task => task.projectId));
  const projects = visibleProjects
    .filter(project => !project.completedSince && (!projectsWithTasks.has(project.id) || projectsWithOpenTasks.has(project.id))
      && projectsWithMyOpenTasks.has(project.id))
    .sort((a, b) => compare(a.name, b.name));
  const visibleProjectIds = new Set(projects.map(project => project.id));
  const tasks = myOpenTasks.filter(task => visibleProjectIds.has(task.projectId));
  const [, level, id, moduleId, page] = action.split(':');
  const list = 'pr:p:';
  const home = button('← กลับไปเลือกโปรเจกต์', list + '0');
  const missing = { text: 'ไม่พบรายการนี้ในบัญชีของคุณแล้ว', reply_markup: { inline_keyboard: [[home], [cancel]] } };
  if (level === 'p') {
    return menu(projects.length ? 'เลือกโปรเจกต์' : 'ไม่มีโปรเจกต์ที่ยังไม่เสร็จในรายการของคุณ', projects.map(p => ({
      label: clean(p.name), action: 'pr:m:' + key(p.id) + ':0',
    })), list, Number(id));
  }
  const selectedTask = level === 'd' ? tasks.find(t => key(t.id) === id) : undefined;
  const project = projects.find(p => level === 'd' ? p.id === selectedTask?.projectId : key(p.id) === id);
  if (!project) return missing;
  const projectTasks = tasks.filter(t => t.projectId === project.id);
  const modules = new Map<string, { name: string; tasks: Task[] }>();
  for (const task of projectTasks) {
    const name = task.module?.trim() || '';
    const hash = key(name.toLocaleLowerCase());
    const group = modules.get(hash) ?? { name: name || 'ไม่ระบุโมดูล', tasks: [] };
    group.tasks.push(task);
    modules.set(hash, group);
  }
  const groups = [...modules.entries()].sort((a, b) => compare(a[1].name, b[1].name));
  const modPrefix = 'pr:m:' + key(project.id) + ':';
  const taskPrefix = 'pr:t:' + key(project.id) + ':';
  const projectName = clean(project.name);
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (level === 'm') {
    const pending = projectTasks.filter(t => t.status !== 'completed');
    const soon = pending.map(t => t.dueDate).filter(d => d && d >= today).sort()[0];
    const summary = `ยังไม่เสร็จ ${pending.length} · รอตรวจ ${pending.filter(t => t.status === 'review').length} · เกินกำหนด ${pending.filter(t => t.dueDate && t.dueDate < today).length}`;
    return menu([projectName, summary, soon && 'กำหนดส่งถัดไป ' + soon, groups.length ? 'เลือกโมดูล' : 'ยังไม่มีงานที่คุณมองเห็น'].filter(Boolean).join('\n'), groups.map(([hash, g]) => ({
      label: clean(g.name) + ' · ' + g.tasks.length + ' งาน', action: taskPrefix + hash + ':0',
    })), modPrefix, Number(moduleId), button(home.text, list + Math.floor(projects.indexOf(project) / pageSize)));
  }
  const hash = selectedTask ? key((selectedTask.module?.trim() || '').toLocaleLowerCase()) : moduleId;
  const group = modules.get(hash);
  if (!group) return missing;
  group.tasks.sort((a, b) => Number(a.status === 'completed') - Number(b.status === 'completed')
    || (priorityRank[a.priority] ?? 2) - (priorityRank[b.priority] ?? 2)
    || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || compare(a.title, b.title));
  const prefix = taskPrefix + hash + ':';
  const heading = projectName + ' › ' + clean(group.name);
  if (selectedTask) {
    const index = group.tasks.indexOf(selectedTask);
    const detail = telegramTaskDetail(selectedTask, `งานในโมดูล ${clean(group.name)} · งาน ${index + 1}/${group.tasks.length}`, project.name, users, today);
    return { ...detail, reply_markup: { inline_keyboard: [[button('← กลับไปงานในโมดูล', prefix + Math.floor(index / pageSize))], [cancel]] } };
  }
  return menu(heading, group.tasks.map(t => ({
    label: `${clean(t.title)}\n   ${status[t.status]} · ${t.dueDate ? 'กำหนดส่ง ' + t.dueDate : 'ไม่มีกำหนดส่ง'}`,
    action: 'pr:d:' + key(t.id),
  })), prefix, Number(page), button('← กลับไปเลือกโมดูล', modPrefix + Math.floor(groups.findIndex(([k]) => k === hash) / pageSize)));
}
