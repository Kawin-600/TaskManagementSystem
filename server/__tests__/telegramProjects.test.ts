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
  expect(modules.text).toContain('Web · 2 งาน');
  expect(modules.text).not.toContain('Secret');
  const number = Number(modules.text.match(/(\d+)\. Web/)![1]);
  const tasks = open(modules.reply_markup.inline_keyboard[0][number - 1].callback_data);
  expect(tasks.text).toContain('1. Build\n   รอเริ่ม · ไม่มีกำหนดส่ง');
  expect(tasks.text).not.toContain('Other');
  const detail = tasks.reply_markup.inline_keyboard[0][0].callback_data;
  expect(open(detail).text).toContain('Ann');
  projects[0].memberIds = [];
  expect(open(detail).text).toContain('ไม่พบรายการ');
});
