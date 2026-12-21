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
    const dataTransfer = { setData: vi.fn() };
    fireEvent.dragStart(screen.getAllByText(task.title)[0], { dataTransfer });
    fireEvent.drop(screen.getByRole('button', { name: '1 ธันวาคม 2569' }), { dataTransfer });
    expect(update).not.toHaveBeenCalled();
    fireEvent.dragStart(screen.getAllByText(task.title)[0], { dataTransfer });
    fireEvent.drop(screen.getByRole('button', { name: '6 ธันวาคม 2569' }), { dataTransfer });
    expect(update).toHaveBeenCalledWith('t', { dueDate: '2026-12-06' });
    const staff = renderHook(() => useScheduleEditing({ ...user, role: 'staff', id: 's' }, [project], update));
    expect(staff.result.current.canChange(task)).toBe(false);
    await staff.result.current.changeDate(task, 'startDate', '2026-12-03');
    expect(update).toHaveBeenCalledTimes(1);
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
    const resize = (title: string, day: number) => {
      const handle = screen.getByTitle(title);
      fireEvent.dragStart(handle, { dataTransfer: { setData: vi.fn() } });
      fireEvent(handle, new MouseEvent('drop', { bubbles: true, clientX: (day - 1) * 40 + 5 }));
    };
    resize('ลากเพื่อปรับวันเริ่มต้น', 3);
    expect(changeDate).toHaveBeenLastCalledWith(task, 'startDate', '2026-12-03');
    resize('ลากเพื่อปรับกำหนดส่ง', 10);
    expect(changeDate).toHaveBeenLastCalledWith(task, 'dueDate', '2026-12-10');
    resize('ลากเพื่อปรับกำหนดส่ง', 1);
    expect(changeDate).toHaveBeenCalledTimes(2);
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

