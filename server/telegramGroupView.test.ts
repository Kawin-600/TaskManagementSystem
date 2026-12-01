import { describe, expect, it } from 'vitest';
import type { Task } from '../src/types/models';
import { groupLauncher, groupView } from './telegramGroupView';

const task = (number: number, status: Task['status'] = 'todo'): Task => ({
  id: String(number), title: `งาน ${number}`, projectId: 'p', description: '', assigneeId: '',
  status, priority: 'medium', startDate: '', dueDate: '', createdAt: '', comments: [],
});

describe('Telegram group view', () => {
  it('keeps the shared launcher free of task data', () => {
    expect(groupLauncher('tasks').reply_markup.inline_keyboard[0][0].callback_data).toBe('group:tasks:0');
    expect(groupLauncher('status').text).not.toContain('งานทั้งหมด');
  });
  it('paginates open tasks and clamps a stale page after tasks change', () => {
    const tasks = Array.from({ length: 7 }, (_, i) => task(i + 1));
    const first = groupView(tasks, 'tasks');
    expect(first.text).toContain('หน้า 1/2');
    expect(first.text).not.toContain('งาน 6');
    expect(first.reply_markup.inline_keyboard.flat()).toContainEqual({ text: 'ถัดไป ›', callback_data: 'group:tasks:1' });
    const last = groupView(tasks, 'tasks', 9);
    expect(last.text).toContain('หน้า 2/2');
    expect(last.text).toContain('งาน 6');
  });
  it('summarizes all statuses and handles an empty list', () => {
    expect(groupView([task(1), task(2, 'completed')], 'status').text).toContain('เสร็จแล้ว 1');
    expect(groupView([], 'tasks').text).toContain('ไม่มีงานค้าง');
  });
  it('uses private callbacks for personal views', () => {
    const view = groupView(Array.from({ length: 6 }, (_, i) => task(i)), 'tasks', 0, 'private');
    expect(view.reply_markup.inline_keyboard.flat()).toContainEqual({ text: 'ถัดไป ›', callback_data: 'private:tasks:1' });
    expect(view.reply_markup.inline_keyboard.flat()).toContainEqual({ text: 'สรุป', callback_data: 'private:status:0' });
  });
});
