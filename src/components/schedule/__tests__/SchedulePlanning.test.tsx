import { pointerDrag } from '../../../test/pointerDrag';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { Milestone, Project, Task, User } from '../../../types/models';
import { CalendarBoard } from '../CalendarBoard';
import { phaseProgress, RoadmapBoard } from '../RoadmapBoard';
import { TimelineGantt } from '../TimelineGantt';
import { taskProgress, timelineScale } from '../timelineScale';
import { useScheduleEditing } from '../useScheduleEditing';

const project: Project = { id: 'p', name: 'Release', color: '#13753c', memberIds: ['s'], supervisorId: 'u', description: '' };
const user: User = { id: 'u', name: 'Supervisor', role: 'supervisor', avatar: 'SV', color: 'green', email: 'sv@test' };
const task: Task = {
  id: 't', title: 'Check copy', assigneeId: 's', projectId: 'p', priority: 'medium', description: '',
  comments: [], status: 'in_progress', createdAt: '2026-12-01', startDate: '2026-12-02', dueDate: '2026-12-08',
};
const milestone: Milestone = {
  id: 'm', title: 'Launch', ownerId: 'u', projectId: 'p', phase: 1, progress: 40,
  startDate: '2026-12-01', endDate: '2026-12-10', createdAt: '2026-12-01',
};
const props = { tasks: [task], projects: [project], yearMonth: '2026-12', todayStr: '2026-12-05', onTaskClick: vi.fn() };
const calendar = { ...props, canAddTaskOnDate: false, onAddTaskOnDate: vi.fn() };

afterEach(() => vi.unstubAllGlobals());

function confirmDates() {
  fireEvent.click(screen.getByRole('button', { name: 'ยืนยันการเปลี่ยนวันที่' }));
}

describe('Schedule planning', () => {
  it('shows earlier and upcoming tasks together in due-date order on phones', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const earlier = { ...task, id: 'old', title: 'Older work', dueDate: '2026-12-04' };
    render(<CalendarBoard {...calendar} tasks={[task, earlier]} />);
    const rows = screen.getAllByRole('button', { name: /Release/ });
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(earlier.title);
    expect(rows[0]).toBeVisible();
    expect(rows[1]).toHaveTextContent(task.title);
    expect(screen.queryByText(/ก่อนวันนี้/)).toBeNull();
  });

  it('keeps full project color and total duration across week boundaries', () => {
    const onTaskClick = vi.fn();
    render(<CalendarBoard {...calendar} onTaskClick={onTaskClick} />);
    const bars = screen.getAllByRole('button', { name: /Check copy/ });
    expect(bars).toHaveLength(2);
    for (const bar of bars) {
      expect(bar).toHaveStyle({ backgroundColor: project.color });
      expect(bar).toHaveTextContent('7 วัน');
    }
    expect(bars[0]).toHaveClass('rounded-l-lg', 'rounded-r-none');
    expect(bars[1]).toHaveClass('rounded-l-none', 'rounded-r-lg');
    fireEvent.click(bars[1]);
    expect(onTaskClick).toHaveBeenCalledWith(task.id);
  });

  it('defaults to agenda on phones, then selects a day or a week without losing the date', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const onMonthChange = vi.fn();
    render(<CalendarBoard {...calendar} onMonthChange={onMonthChange} />);
    expect(screen.getByRole('button', { name: 'ดูแบบรายการ' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'รายสัปดาห์' }));
    fireEvent.click(screen.getByRole('button', { name: '4 ธันวาคม 2569' }));
    expect(within(screen.getByRole('complementary')).getByText(task.title)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'รายวัน' }));
    expect(screen.getByLabelText('ข้ามไปวันที่')).toHaveValue('2026-12-04');
    fireEvent.change(screen.getByLabelText('ข้ามไปวันที่'), { target: { value: '2027-01-01' } });
    expect(onMonthChange).toHaveBeenLastCalledWith('2027-01');
  });

  it('accepts valid calendar drops and rejects invalid or staff edits', async () => {
    const update = vi.fn().mockResolvedValue(task);
    const { result } = renderHook(() => useScheduleEditing(user, [project], update));
    render(<CalendarBoard {...calendar} editing={result.current} />);
    const due = screen.getByTitle('ลากเพื่อปรับกำหนดส่ง');
    pointerDrag(due, screen.getByRole('button', { name: '1 ธันวาคม 2569' }));
    expect(update).not.toHaveBeenCalled();
    pointerDrag(due, screen.getByRole('button', { name: '6 ธันวาคม 2569' }));
    expect(update).not.toHaveBeenCalled();
    confirmDates();
    expect(update).toHaveBeenCalledWith('t', { dueDate: '2026-12-06' }, task);
    const staff = renderHook(() => useScheduleEditing({ ...user, role: 'staff', id: 's' }, [project], update));
    expect(staff.result.current.canChange(task)).toBe(false);
    await staff.result.current.changeDate(task, 'startDate', '2026-12-03');
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('resizes only the true calendar edges across weeks and leaves the title for opening the task', () => {
    const changeDate = vi.fn();
    const onTaskClick = vi.fn();
    const editing = { canChange: () => true, changeDate };
    const { rerender } = render(<CalendarBoard {...calendar} editing={editing} onTaskClick={onTaskClick} />);
    const start = screen.getByTitle('ลากเพื่อปรับวันเริ่มต้น');
    const end = screen.getByTitle('ลากเพื่อปรับกำหนดส่ง');
    const labels = screen.getAllByText(task.title);
    expect(start.parentElement).toContainElement(labels[0]);
    expect(end.parentElement).toContainElement(labels[1]);
    const day = (n: number) => screen.getByRole('button', { name: n + ' ธันวาคม 2569' });
    pointerDrag(labels[0], day(6));
    expect(screen.getByRole('dialog', { name: 'ยืนยันย้ายงาน' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    pointerDrag(start, day(9));
    pointerDrag(start, day(2));
    expect(changeDate).not.toHaveBeenCalled();
    fireEvent.click(labels[1]);
    expect(onTaskClick).toHaveBeenCalledWith(task.id);
    pointerDrag(start, day(7), 60, 'touch');
    confirmDates();
    expect(changeDate).toHaveBeenLastCalledWith(task, 'startDate', '2026-12-07');
    pointerDrag(end, day(2));
    confirmDates();
    expect(changeDate).toHaveBeenLastCalledWith(task, 'dueDate', '2026-12-02');
    expect(changeDate).toHaveBeenCalledTimes(2);
    rerender(<CalendarBoard {...calendar} editing={{ ...editing, canChange: () => false }} />);
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it('supports keyboard resizing of one-day tasks and hides cut-off edges in week view', () => {
    const changeDate = vi.fn();
    const editing = { canChange: () => true, changeDate };
    const oneDay = { ...task, dueDate: task.startDate };
    const { rerender } = render(<CalendarBoard {...calendar} editing={editing} tasks={[oneDay]} />);
    const start = screen.getByTitle('ลากเพื่อปรับวันเริ่มต้น');
    const end = screen.getByTitle('ลากเพื่อปรับกำหนดส่ง');
    fireEvent.keyDown(start, { key: 'ArrowRight' });
    fireEvent.keyDown(end, { key: 'ArrowLeft' });
    expect(changeDate).not.toHaveBeenCalled();
    fireEvent.keyDown(start, { key: 'ArrowLeft' });
    confirmDates();
    expect(changeDate).toHaveBeenLastCalledWith(oneDay, 'startDate', '2026-12-01');
    fireEvent.keyDown(end, { key: 'ArrowRight' });
    confirmDates();
    expect(changeDate).toHaveBeenLastCalledWith(oneDay, 'dueDate', '2026-12-03');
    rerender(<CalendarBoard {...calendar} editing={editing} />);
    fireEvent.click(screen.getByRole('button', { name: 'รายสัปดาห์' }));
    expect(screen.queryByTitle('ลากเพื่อปรับกำหนดส่ง')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'สัปดาห์ถัดไป' }));
    expect(screen.queryByTitle('ลากเพื่อปรับวันเริ่มต้น')).toBeNull();
    expect(screen.getByTitle('ลากเพื่อปรับกำหนดส่ง')).toBeVisible();
  });

  it('moves a multi-week task backwards in one update after confirmation, preserving the grabbed day', () => {
    const update = vi.fn().mockResolvedValue(task);
    const { result } = renderHook(() => useScheduleEditing(user, [project], update));
    render(<CalendarBoard {...calendar} editing={result.current} />);
    // The second segment starts on Dec 6. Dragging it to Dec 4 shifts the entire task by -2 days.
    pointerDrag(screen.getAllByText(task.title)[1], screen.getByRole('button', { name: '4 ธันวาคม 2569' }));
    expect(update).not.toHaveBeenCalled();
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByText('30 พ.ย. 69 – 6 ธ.ค. 69')).toBeVisible();
    expect(dialog.getAllByText('7 วัน')).toHaveLength(2);
    confirmDates();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('t', { startDate: '2026-11-30', dueDate: '2026-12-06' }, task);
  });

  it('blocks a stale confirmation and keeps completed tasks readable but locked', async () => {
    const update = vi.fn();
    const { result } = renderHook(() => useScheduleEditing(user, [project], update));
    const onTaskClick = vi.fn();
    const board = (item: Task) => <CalendarBoard {...calendar} editing={result.current} tasks={[item]} onTaskClick={onTaskClick} />;
    const { rerender } = render(board(task));
    const first = screen.getAllByText(task.title)[0];
    pointerDrag(first, screen.getByRole('button', { name: '1 ธันวาคม 2569' }));
    const completed = { ...task, status: 'completed' as const };
    rerender(board(completed));
    expect(screen.getByRole('button', { name: 'ยืนยันการเปลี่ยนวันที่' })).toBeDisabled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('slider')).toBeNull();
    const bar = screen.getAllByText(task.title)[0].closest('button')!;
    expect(bar).toHaveAttribute('data-completed', 'true');
    expect(bar).not.toHaveAttribute('data-grip');
    fireEvent.click(bar);
    expect(onTaskClick).toHaveBeenCalledWith(task.id);
    await result.current.changeDate(completed, 'move', '2026-12-01');
    expect(update).not.toHaveBeenCalled();
  });

  it('groups actual calendar quarters, covers leap days and preserves every day at each scale', () => {
    const { headers, days } = timelineScale('2027-12', '2028-02-29', 'quarter');
    expect(days[0].dateStr).toBe('2027-10-01');
    expect(days).toHaveLength(366);
    expect(headers.map(h => h.current)).toEqual([false, true, false, false]);
    for (const scale of ['day', 'week', 'month', 'quarter'] as const) {
      const grid = timelineScale('2026-12', '2026-12-05', scale);
      expect(grid.headers.reduce((sum, h) => sum + h.count, 0)).toBe(grid.days.length);
    }
    expect(taskProgress(task)).toBeNull();
    expect(taskProgress({ ...task, checklist: [{ id: '1', title: 'Draft', done: true }, { id: '2', title: 'Review', done: false }] })).toBe(50);
  });

  it('links only visible dependencies and allows module collapse', () => {
    const onTaskClick = vi.fn();
    render(<TimelineGantt {...props} users={[user]} milestones={[milestone]} zoom="normal" colorMode="project"
      onColorModeChange={vi.fn()} onZoomChange={vi.fn()} onTaskClick={onTaskClick}
      tasks={[task, { ...task, id: 'next', title: 'Publish', module: 'News', dependsOn: ['t', 'secret'] }]} />);
    fireEvent.click(screen.getByRole('button', { name: /ต้องทำก่อน/ }));
    expect(onTaskClick).toHaveBeenCalledWith('t');
    expect(screen.queryByText(/secret/)).toBeNull();
    expect(screen.getByText('Launch')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /News/ }));
    expect(screen.queryByTestId('gantt-bar-next')).toBeNull();
  });

  it('resizes either edge of a timeline bar within a valid date range', () => {
    const changeDate = vi.fn();
    render(<TimelineGantt {...props} users={[user]} zoom="normal" colorMode="project"
      editing={{ canChange: () => true, changeDate }} onZoomChange={vi.fn()} onColorModeChange={vi.fn()} />);
    const resize = (title: string, delta: number) => {
      const handle = screen.getByTitle(title);
      pointerDrag(handle, handle, delta * 40);
    };
    resize('ลากเพื่อปรับวันเริ่มต้น', 1);
    expect(changeDate).not.toHaveBeenCalled();
    confirmDates();
    expect(changeDate).toHaveBeenLastCalledWith(task, 'startDate', '2026-12-03');
    resize('ลากเพื่อปรับกำหนดส่ง', 2);
    confirmDates();
    expect(changeDate).toHaveBeenLastCalledWith(task, 'dueDate', '2026-12-10');
    resize('ลากเพื่อปรับกำหนดส่ง', -7);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changeDate).toHaveBeenCalledTimes(2);
  });

  it('does not scroll backwards when dragging a handle away from the left edge', () => {
    render(<TimelineGantt {...props} users={[user]} zoom="normal" colorMode="project"
      editing={{ canChange: () => true, changeDate: vi.fn() }} onZoomChange={vi.fn()} onColorModeChange={vi.fn()} />);
    const handle = screen.getByTitle('ลากเพื่อปรับวันเริ่มต้น');
    const viewport = handle.closest<HTMLElement>('[data-drag-root]')!;
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 600, 400));
    viewport.scrollLeft = 100;
    const frame = vi.fn().mockImplementationOnce((callback: FrameRequestCallback) => callback(0));
    vi.stubGlobal('requestAnimationFrame', frame);
    pointerDrag(handle, handle, 12);
    expect(frame).toHaveBeenCalled();
    expect(viewport.scrollLeft).toBe(100);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('moves the whole timeline interval after confirmation, and ignores cancellation and off-row drops', () => {
    const update = vi.fn();
    const { result } = renderHook(() => useScheduleEditing(user, [project], update));
    const other = { ...task, id: 'other', title: 'Other task' };
    render(<TimelineGantt {...props} tasks={[task, other]} users={[user]} zoom="normal" colorMode="project"
      editing={result.current} onZoomChange={vi.fn()} onColorModeChange={vi.fn()} />);
    const bar = screen.getByTestId('gantt-bar-t');
    pointerDrag(bar, screen.getByTestId('gantt-bar-other'), 80);
    expect(screen.queryByRole('dialog')).toBeNull();
    pointerDrag(bar, bar, 80);
    expect(screen.getByRole('dialog', { name: 'ยืนยันย้ายงาน' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'ยกเลิก' }));
    expect(update).not.toHaveBeenCalled();
    const row = bar.closest<HTMLElement>('[data-gantt-row]')!;
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(-100, 0, 1240, 44));
    pointerDrag(bar, bar, -40);
    expect(update).not.toHaveBeenCalled();
    confirmDates();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith('t', { startDate: '2026-12-01', dueDate: '2026-12-07' }, task);
  });

  it('guards timeline dates against changes while confirming and locks completed and read-only tasks', () => {
    const changeDate = vi.fn();
    const onTaskClick = vi.fn();
    const board = (item: Task, allowed = true) => <TimelineGantt {...props} tasks={[item]} users={[user]}
      zoom="normal" colorMode="project" onTaskClick={onTaskClick} editing={{ canChange: () => allowed, changeDate }}
      onZoomChange={vi.fn()} onColorModeChange={vi.fn()} />;
    const { rerender } = render(board(task));
    const bar = screen.getByTestId('gantt-bar-t');
    fireEvent.keyDown(bar, { key: 'ArrowRight' });
    rerender(board({ ...task, description: 'Edited by someone else' }));
    expect(screen.getByRole('button', { name: 'ยืนยันการเปลี่ยนวันที่' })).toBeDisabled();
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(screen.getByRole('slider', { name: /กำหนดส่ง/ }), { key: 'ArrowLeft' });
    rerender(board(task, false));
    expect(screen.getByRole('button', { name: 'ยืนยันการเปลี่ยนวันที่' })).toBeDisabled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('slider')).toBeNull();
    expect(bar).not.toHaveAttribute('data-grip');
    rerender(board({ ...task, status: 'completed' }));
    expect(bar).toHaveAttribute('data-completed', 'true');
    expect(screen.queryByRole('slider')).toBeNull();
    pointerDrag(bar, bar, 80);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(changeDate).not.toHaveBeenCalled();
    fireEvent.click(bar);
    expect(onTaskClick).toHaveBeenCalledWith(task.id);
  });

  it('compares recorded progress with elapsed days and displays the source of phase risk', () => {
    expect(phaseProgress([milestone], props.todayStr)).toMatchObject({ expected: 50, actual: 40, warning: 'ต่ำกว่าแผน · Launch' });
    expect(phaseProgress([milestone], '2026-12-11').late).toBe(1);
    render(<RoadmapBoard {...props} users={[user]} milestones={[milestone]} canManageProject={() => true}
      onMilestoneClick={vi.fn()} summary />);
    expect(screen.getByText('ต่ำกว่าแผน · Launch')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

