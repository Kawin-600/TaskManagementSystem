import { createHash } from 'node:crypto';
import { STORAGE_KEYS } from '../src/config/appConfig';
import { getVisibleTasks, participatesInTask } from '../src/domain/rbac';
import { telegramPriorityLabels } from '../src/domain/telegramDigest';
import type { Project, Task, User } from '../src/types/models';

const statusLabels = { todo: 'รอเริ่ม', in_progress: 'กำลังทำ', review: 'รอตรวจ', completed: 'เสร็จแล้ว' };
const taskKey = (id: string) => createHash('sha256').update(id).digest('base64url');
const pageSize = 5;
const urgency = { urgent: 0, high: 1, medium: 2, low: 3 };
const bangkokDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });
const cancel = { text: '✗ ปิด', callback_data: 'tf:cancel' };

function deadline(date: string, today: string) {
  const days = (Date.parse(date) - Date.parse(today)) / 86400000;
  if (!Number.isFinite(days)) return 'ยังไม่มีกำหนดส่ง';
  const remaining = days < 0 ? `เกินกำหนด ${-days} วัน` : days === 0 ? 'ส่งวันนี้' : `เหลือ ${days} วัน`;
  return `${remaining} (${date})`;
}
type Button = { text: string; callback_data: string };

export function privateTaskView(snapshot: Record<string, unknown>, userId: string, action: string) {
  const users = snapshot[STORAGE_KEYS.users] as User[];
  const projects = snapshot[STORAGE_KEYS.projects] as Project[];
  const tasks = snapshot[STORAGE_KEYS.tasks] as Task[];
  const user = users.find((item) => item.id === userId);
  if (!user) throw new Error('Account unavailable');
  const own = getVisibleTasks(user, projects, tasks).filter(task => task.status !== 'completed' && participatesInTask(task, userId));
  const today = bangkokDate.format(new Date());
  const deadlineGroup = (date: string) => date && date < today ? 0 : date === today ? 1 : 2;
  own.sort((a, b) => deadlineGroup(a.dueDate) - deadlineGroup(b.dueDate)
    || (urgency[a.priority] ?? 2) - (urgency[b.priority] ?? 2)
    || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.id.localeCompare(b.id));
  const rows: Button[][] = [];
  if (!action.startsWith('tf:d:')) {
    const pages = Math.max(1, Math.ceil(own.length / pageSize));
    const page = Math.min(Number(action.slice(5)) || 0, pages - 1);
    const items = own.slice(page * pageSize, (page + 1) * pageSize);
    const lines = items.map((task, i) => `${page * pageSize + i + 1}. ${task.title.replace(/\s+/g, ' ').slice(0, 180)}\n   ${telegramPriorityLabels[task.priority] ?? 'ไม่ระบุความสำคัญ'} · ${deadline(task.dueDate, today)}`);
    if (items.length) rows.push(items.map((task, i) => ({ text: String(page * pageSize + i + 1), callback_data: 'tf:d:' + taskKey(task.id) })));
    const nav: Button[] = [];
    if (page > 0) nav.push({ text: '⟪ ก่อนหน้า', callback_data: 'tf:p:' + (page - 1) });
    if (page + 1 < pages) nav.push({ text: 'ถัดไป ⟫', callback_data: 'tf:p:' + (page + 1) });
    if (nav.length) rows.push(nav);
    rows.push([cancel]);
    const text = items.length ? [`งานที่ควรทำก่อน · หน้า ${page + 1}/${pages}`, ...lines].join('\n\n') : 'คุณไม่มีงานที่ยังไม่เสร็จ';
    return { text, reply_markup: { inline_keyboard: rows } };
  }
  const index = own.findIndex(item => taskKey(item.id) === action.slice(5));
  const task = own[index];
  rows.push([{ text: '← กลับไปรายการ', callback_data: 'tf:p:' + Math.floor(Math.max(0, index) / pageSize) }], [cancel]);
  if (!task) return { text: 'ไม่พบงานนี้ในรายการงานของคุณแล้ว', reply_markup: { inline_keyboard: rows } };
  const text = telegramTaskDetail(task, `งานของฉัน · ${index + 1}/${own.length}`, projects.find(p => p.id === task.projectId)?.name, users, today);
  return { text, reply_markup: { inline_keyboard: rows } };
}

export function telegramTaskDetail(task: Task, heading: string, projectName: string | undefined, users: User[], today: string) {
  let text = [
    heading,
    task.title.slice(0, 250),
    'โครงการ · ' + (projectName ?? 'ไม่ระบุ').slice(0, 160),
    'ผู้รับผิดชอบ · ' + (users.find((u) => u.id === task.assigneeId)?.name ?? 'ยังไม่ระบุ').slice(0, 160),
    'สถานะ · ' + statusLabels[task.status],
    'ความสำคัญ · ' + (telegramPriorityLabels[task.priority] ?? 'ไม่ระบุความสำคัญ'),
    'วันเริ่ม · ' + (task.startDate || 'ไม่ระบุ'),
    'กำหนดส่ง · ' + deadline(task.dueDate, today),
    '', 'รายละเอียด', task.description || 'ยังไม่มีรายละเอียด',
  ].join('\n');
  if (text.length > 4000) text = text.slice(0, 3980) + '… (ดูต่อใน TaskFlow)';
  return text;
}
