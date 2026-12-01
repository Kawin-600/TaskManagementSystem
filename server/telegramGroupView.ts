import type { Task } from '../src/types/models';

const pageSize = 5;
export function groupLauncher(view: 'tasks' | 'status') {
  return {
    text: view === 'tasks' ? 'กดเพื่อดูงานค้างรวม' : 'กดเพื่อดูสรุปงานรวม',
    reply_markup: { inline_keyboard: [[{ text: view === 'tasks' ? 'ดูงานค้าง' : 'ดูสรุป', callback_data: `group:${view}:0` }]] },
  };
}
export function groupView(tasks: Task[], view: 'tasks' | 'status', requestedPage = 0, scope: 'group' | 'private' = 'group') {
  const count = (status: Task['status']) => tasks.filter(task => task.status === status).length;
  const buttons = [
    { text: 'งานค้าง', callback_data: `${scope}:tasks:0` },
    { text: 'สรุป', callback_data: `${scope}:status:0` },
  ];
  if (view === 'status') return {
    text: `สรุปงาน ${tasks.length} งาน\n\nรอดำเนินการ ${count('todo')}\nกำลังทำ ${count('in_progress')}\nรอตรวจ ${count('review')}\nเสร็จแล้ว ${count('completed')}`,
    reply_markup: { inline_keyboard: [buttons] },
  };
  const open = tasks.filter(task => task.status !== 'completed');
  const pages = Math.max(1, Math.ceil(open.length / pageSize));
  const page = Math.min(Math.max(0, requestedPage), pages - 1);
  const statuses: Record<Task['status'], string> = { todo: 'รอดำเนินการ', in_progress: 'กำลังทำ', review: 'รอตรวจ', completed: 'เสร็จแล้ว' };
  const lines = open.slice(page * pageSize, (page + 1) * pageSize).map((task, index) => {
    const title = String(task.title || 'ไม่ระบุชื่อ').replace(/\s+/g, ' ').trim().slice(0, 70);
    const priority = task.priority === 'urgent' ? 'เร่งด่วน' : task.priority === 'high' ? 'สำคัญสูง' : '';
    const details = [statuses[task.status] || 'ไม่ระบุสถานะ', priority, task.dueDate ? `กำหนด ${String(task.dueDate).slice(0, 10)}` : ''].filter(Boolean);
    return `${page * pageSize + index + 1}. ${title}\n   ${details.join(' · ')}`;
  });
  const navigation = [
    ...(page > 0 ? [{ text: '‹ ก่อนหน้า', callback_data: `${scope}:tasks:${page - 1}` }] : []),
    ...(page + 1 < pages ? [{ text: 'ถัดไป ›', callback_data: `${scope}:tasks:${page + 1}` }] : []),
  ];
  return {
    text: [`งานค้าง ${open.length} งาน · หน้า ${page + 1}/${pages}`, '', ...(lines.length ? [lines.join('\n\n')] : ['ไม่มีงานค้าง'])].join('\n'),
    reply_markup: { inline_keyboard: [...(navigation.length ? [navigation] : []), buttons] },
  };
}
