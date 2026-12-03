// @vitest-environment node
import { expect, it } from 'vitest';
import { projectAction, projectView } from '../telegramProjects';
import { STORAGE_KEYS } from '../../src/config/appConfig';

it('browses visible projects, normalized modules and their tasks, rechecking access on each tap', () => {
  const projects = [{ id: 'p', name: 'Alpha', memberIds: ['u'] }, { id: 'q', name: 'Hidden', memberIds: [] }];
  const task = { id: 'a', title: 'Design', projectId: 'p', module: 'Web', assigneeId: 'u', status: 'todo' };
  const snapshot = {
    [STORAGE_KEYS.users]: [{ id: 'u', name: 'Ann', role: 'staff' }],
    [STORAGE_KEYS.projects]: projects,
    [STORAGE_KEYS.tasks]: [task, { ...task, id: 'b', module: ' WEB ', title: 'Build' },
      { ...task, id: 'c', module: '', title: 'Other' }, { ...task, id: 'd', module: 'Secret', assigneeId: 'other' }],
  };
  const open = (action: string) => {
    expect(projectAction.test(action)).toBe(true);
    expect(Buffer.byteLength(action)).toBeLessThanOrEqual(64);
    return projectView(snapshot, 'u', action);
  };
  const root = open('pr:p:0');
  expect(root.text).toBe('เลือกโปรเจกต์ · หน้า 1/1\n\n1. Alpha');
  expect(root.text).not.toContain('Hidden');
  const modules = open(root.reply_markup.inline_keyboard[0][0].callback_data);
  expect(modules.text).toContain('ไม่ระบุโมดูล');
  expect(modules.text).toContain('Web · 1 งาน');
  expect(modules.text).not.toContain('Secret');
  const number = Number(modules.text.match(/(\d+)\. Web/)![1]);
  const tasks = open(modules.reply_markup.inline_keyboard[0][number - 1].callback_data);
  expect(tasks.text).toContain('1. Build\n   รอเริ่ม · ไม่มีกำหนดส่ง');
  expect(tasks.text).not.toContain('Other');
  const detail = tasks.reply_markup.inline_keyboard[0][0].callback_data;
  expect(open(detail).text).toBe([
    'งานในโมดูล Web (1/1)', '', 'Design', '', 'โครงการ ‣ Alpha', 'โมดูล ‣ Web', 'ผู้รับผิดชอบ ‣ Ann', 'สถานะ ‣ รอเริ่ม',
    'ความสำคัญ ‣ ไม่ระบุความสำคัญ', 'วันเริ่ม ‣ ไม่ระบุ', 'กำหนดส่ง ‣ ยังไม่มีกำหนดส่ง',
    '', 'รายละเอียด', '', 'ยังไม่มีรายละเอียด', '', 'เปิดงานนี้ใน TaskFlow',
  ].join('\n'));
  const view = open(detail);
  expect(view).toMatchObject({ entities: expect.arrayContaining([{
    type: 'text_link', url: 'http://127.0.0.1:3000/tasks/a',
    offset: view.text.indexOf('เปิดงานนี้ใน TaskFlow'), length: 'เปิดงานนี้ใน TaskFlow'.length,
  }, { type: 'bold', offset: view.text.indexOf('Design'), length: 'Design'.length },
    { type: 'bold', offset: view.text.indexOf('โครงการ'), length: 'โครงการ'.length },
    { type: 'italic', offset: 0, length: 'งานในโมดูล Web (1/2)'.length }]) });
  if (!('entities' in view) || !view.entities) throw new Error('Missing formatting');
  expect(view.entities.filter(e => e.type === 'bold').map(e => view.text.slice(e.offset, e.offset + e.length)))
    .toEqual(['Design', 'โครงการ', 'โมดูล', 'ผู้รับผิดชอบ', 'สถานะ', 'ความสำคัญ', 'วันเริ่ม', 'กำหนดส่ง', 'รายละเอียด']);
  expect(root).toMatchObject({ entities: [
    { type: 'bold', offset: 0, length: 'เลือกโปรเจกต์'.length },
    { type: 'italic', offset: root.text.indexOf('หน้า'), length: 'หน้า 1/1'.length },
  ] });
  projects[0].memberIds = [];
  expect(open(detail).text).toContain('ไม่พบรายการ');
});

it('omits finished projects and ranks unfinished module tasks by priority then deadline', () => {
  const item = { projectId: 'active', module: 'Web', assigneeId: 'u', status: 'todo', priority: 'high' };
  const snapshot = {
    [STORAGE_KEYS.users]: [{ id: 'u', role: 'admin' }],
    [STORAGE_KEYS.projects]: ['active', 'done', 'empty'].map(id => ({ id, name: id })),
    [STORAGE_KEYS.tasks]: [
      { ...item, id: 'a', title: 'Later', dueDate: '2026-12-10' },
      { ...item, id: 'b', title: 'Urgent', priority: 'urgent', dueDate: '2026-12-12' },
      { ...item, id: 'c', title: 'Earlier', dueDate: '2026-12-03' },
      { ...item, id: 'd', title: 'Unscheduled', dueDate: '' },
      { ...item, id: 'e', title: 'Finished', priority: 'urgent', status: 'completed' },
      { ...item, id: 'f', title: 'Other', projectId: 'done', status: 'completed' },
    ],
  };
  const open = (action: string) => projectView(snapshot, 'u', action);
  const root = open('pr:p:0');
  expect(root.text).not.toContain('empty');
  expect(root.text).not.toContain('done');
  const modules = open(root.reply_markup.inline_keyboard[0][0].callback_data);
  const tasks = open(modules.reply_markup.inline_keyboard[0][0].callback_data);
  expect(tasks.text.match(/^\d+\. .+$/gm)).toEqual(['1. Urgent', '2. Earlier', '3. Later', '4. Unscheduled']);
  snapshot[STORAGE_KEYS.tasks].forEach(task => { task.status = 'completed'; });
  expect(open(tasks.reply_markup.inline_keyboard[0][0].callback_data).text).toContain('ไม่พบรายการ');
});

