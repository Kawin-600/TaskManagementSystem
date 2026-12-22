import { useMemo, useState } from 'react';
import { Layers, Search, Trash2, X } from 'lucide-react';
import { calculateDaysBetween, formatThaiDateShort, getTodayStr, isTaskOverdue } from '../../domain/dates';
import { canDeleteTask } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { Project, Task } from '../../types/models';
import { AvatarCircle, PriorityBadge, StatusBadge } from '../ui/Badges';
import { Modal } from '../ui/Modal';

interface TaskListTableProps {
  project: Project;
  tasks: Task[];
  onTaskClick: (taskId: string) => void;
}

export function TaskListTable({ project, tasks, onTaskClick }: TaskListTableProps) {
  const { currentUser } = useAuth();
  const { users, visibleMilestones, deleteTask } = useWorkspace();
  const [deletingTask, setDeletingTask] = useState<Task | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredTasks = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!query) return tasks;
    return tasks.filter((task) => {
      const assignee = users.find((user) => user.id === task.assigneeId);
      const milestone = visibleMilestones.find((item) => item.id === task.milestoneId);
      return [task.title, task.module, task.feature, task.description, assignee?.name, milestone?.title]
        .filter(Boolean)
        .some((value) => value!.toLocaleLowerCase().includes(query));
    });
  }, [searchQuery, tasks, users, visibleMilestones]);

  const groupedTasks = useMemo(() => {
    const groups = new Map<string, Task[]>();
    filteredTasks.forEach((task) => {
      const key = (task.module?.trim() || '').toLocaleLowerCase();
      const group = groups.get(key) ?? [];
      group.push(task);
      groups.set(key, group);
    });
    return Array.from(groups.entries());
  }, [filteredTasks]);

  if (!currentUser) return null;
  const todayStr = getTodayStr();

  const handleConfirmDelete = async () => {
    if (!deletingTask) return;
    await deleteTask(deletingTask.id);
    setDeletingTask(null);
  };

  return (
    <div className="workspace-list surface overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold">รายการงาน</h3>
          <span className="text-[13px] text-slate-500" role="status">
            {searchQuery.trim() && `แสดง ${filteredTasks.length} จาก `}
            {tasks.length} งาน
          </span>
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="ค้นหางาน, Feature, รายละเอียด, ผู้รับผิดชอบ..."
            aria-label="ค้นหารายการงาน"
            className="w-full rounded-xl border border-slate-200 bg-slate-50/60 py-2.5 pl-9 pr-9 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="ล้างคำค้นหา"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
      <table className="project-task-list w-full text-left" aria-label="รายการงาน">
        <thead>
          <tr>
            <th scope="col">ชื่องาน</th>
            <th scope="col">ผู้รับผิดชอบ</th>
            <th scope="col">ช่วงเวลา</th>
            <th scope="col">ความสำคัญ</th>
            <th scope="col">สถานะ</th>
            <th scope="col">
              <span className="sr-only">การจัดการ</span>
            </th>
          </tr>
        </thead>
        {filteredTasks.length === 0 && (
          <tbody>
            <tr>
              <td colSpan={6} className="text-center text-sm text-slate-500">
                {tasks.length === 0
                  ? 'ยังไม่มีงานในโปรเจกต์นี้'
                  : `ไม่พบงานที่ตรงกับ “${searchQuery.trim()}”`}
              </td>
            </tr>
          </tbody>
        )}
        {groupedTasks.map(([key, group]) => (
          <tbody key={key}>
            {(key || groupedTasks.length > 1) && (
              <tr>
                <th scope="rowgroup" colSpan={6}>
                  <div className="flex items-center gap-2">
                    <Layers size={15} className="shrink-0" />
                    {group[0].module?.trim() || 'ไม่ได้ระบุ Module'}
                    <span className="shrink-0 text-xs font-normal">{group.length} งาน</span>
                  </div>
                </th>
              </tr>
            )}
            {group.map((task) => {
              const assignee = users.find((u) => u.id === task.assigneeId);
              const milestone = visibleMilestones.find(
                (item) => item.id === task.milestoneId && item.projectId === task.projectId,
              );
              const totalDays = calculateDaysBetween(task.startDate, task.dueDate);
              const overdue = isTaskOverdue(task, todayStr);
              const deletable = canDeleteTask(currentUser, task, project);

              return (
                <tr
                  key={task.id}
                  data-task-id={task.id}
                  onClick={() => onTaskClick(task.id)}
                  className="cursor-pointer transition-colors hover:bg-indigo-50 focus-within:bg-indigo-50"
                >
                  <td className="task-list-title">
                    <button type="button" className="text-left text-sm font-semibold hover:underline">
                      {task.title}
                    </button>
                    {task.feature?.trim() && task.feature.trim() !== task.title.trim() && (
                      <p className="mt-1 text-xs text-slate-500">{task.feature.trim()}</p>
                    )}
                    {milestone && (
                      <span className="mt-1 inline-flex rounded-full border border-indigo-100 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        Milestone: {milestone.title}
                      </span>
                    )}
                  </td>
                  <td className="task-list-owner">
                    <div className="flex items-center gap-2">
                      <AvatarCircle avatar={assignee?.avatar ?? '?'} color={assignee?.color} size="sm" />
                      <span className="font-medium text-slate-700">{assignee?.name ?? 'ยังไม่มอบหมาย'}</span>
                    </div>
                  </td>
                  <td className="task-list-dates">
                    <div>
                      {formatThaiDateShort(task.startDate)} – {formatThaiDateShort(task.dueDate)}
                    </div>
                    <div className="text-slate-500">
                      {totalDays} วัน
                      {overdue && <span className="ml-2 font-medium text-rose-700">เลยกำหนด</span>}
                    </div>
                  </td>
                  <td className="task-list-priority">
                    <PriorityBadge priority={task.priority} />
                  </td>
                  <td className="task-list-state">
                    <StatusBadge status={task.status} />
                  </td>
                  <td className="task-list-action text-right" onClick={(e) => e.stopPropagation()}>
                    {deletable && (
                      <button
                        type="button"
                        title="ลบงาน"
                        aria-label={`ลบงาน ${task.title}`}
                        onClick={() => setDeletingTask(task)}
                        className="rounded-lg p-2.5 text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 hover:shadow-sm"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>

      <Modal
        isOpen={Boolean(deletingTask)}
        onClose={() => setDeletingTask(null)}
        title="ยืนยันการลบงาน"
        size="md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600">
            คุณต้องการลบงาน <strong className="text-slate-900">{deletingTask?.title}</strong>{' '}
            พร้อมความคิดเห็นทั้งหมดอย่างถาวรใช่หรือไม่?
            {deletingTask?.milestoneId && <span> Milestone ที่เชื่อมอยู่จะถูกลบไปพร้อมกัน</span>}
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeletingTask(null)} className="btn-secondary text-xs">
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 px-4 py-2 font-semibold text-white shadow-md shadow-rose-600/25 transition hover:from-rose-500 hover:to-pink-500"
            >
              ยืนยันลบงาน
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
