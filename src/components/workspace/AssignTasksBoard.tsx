import { useState, type DragEvent } from 'react';
import { Calendar, GripVertical } from 'lucide-react';
import { canEditTask, getAssignableMembers } from '../../domain/rbac';
import { formatThaiDateShort, getTodayStr, isTaskOverdue } from '../../domain/dates';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { Project, Task } from '../../types/models';
import { AvatarCircle, PriorityBadge, StatusBadge } from '../ui/Badges';
import { TaskModuleGroups } from './TaskModuleGroups';

interface AssignTasksBoardProps {
  project: Project;
  tasks: Task[];
  onTaskClick: (taskId: string) => void;
}

export function AssignTasksBoard({ project, tasks, onTaskClick }: AssignTasksBoardProps) {
  const { currentUser } = useAuth();
  const { users, updateTask } = useWorkspace();
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [dragOverMemberId, setDragOverMemberId] = useState<string | null>(null);
  const [selectedMember, setSelectedMember] = useState<string>();
  const todayStr = getTodayStr();

  if (
    !currentUser ||
    (currentUser.role !== 'admin' &&
      currentUser.role !== 'supervisor' &&
      currentUser.role !== 'executive')
  ) {
    return null;
  }

  const members = getAssignableMembers(currentUser, project, users);
  const handleDrop = async (e: DragEvent<HTMLElement>, memberId: string) => {
    e.preventDefault();
    setDragOverMemberId(null);
    const taskId = draggedTaskId || e.dataTransfer?.getData('text/plain');
    setDraggedTaskId(null);
    if (!taskId) return;

    await assign(taskId, memberId);
  };

  const assign = async (taskId: string, memberId: string) => {
    const task = tasks.find((item) => item.id === taskId);
    if (!task || task.assigneeId === memberId || !canEditTask(currentUser, task, project)) return;
    await updateTask(task.id, { assigneeId: memberId });
  };

  const unassignedTasks = tasks.filter((task) => !task.assigneeId);
  const activeMember = selectedMember === '' || members.some(m => m.id === selectedMember)
    ? selectedMember
    : unassignedTasks.length ? '' : members.find(m => tasks.some(t => t.assigneeId === m.id))?.id ?? '';
  const renderTaskCard = (task: Task) => {
    const draggable = canEditTask(currentUser, task, project);
    const overdue = isTaskOverdue(task, todayStr);
    return (
      <article
        key={task.id}
        data-testid={`assign-card-${task.id}`}
        draggable={draggable}
        onDragStart={(e) => {
          if (!draggable) {
            e.preventDefault();
            return;
          }
          setDraggedTaskId(task.id);
          e.dataTransfer?.setData('text/plain', task.id);
        }}
        onDragEnd={() => {
          setDraggedTaskId(null);
          setDragOverMemberId(null);
        }}
        onClick={() => onTaskClick(task.id)}
        className={`group cursor-pointer space-y-2.5 rounded-xl border border-slate-200/70 bg-white p-3.5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md ${
          draggable ? 'cursor-grab active:cursor-grabbing' : ''
        } ${draggedTaskId === task.id ? 'opacity-50 ring-2 ring-indigo-300' : ''}`}
      >
        <div className="flex items-start gap-2">
          <div className="flex min-w-0 flex-1 items-start gap-1.5">
            {draggable && <GripVertical className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 transition group-hover:text-indigo-400" />}
            <h3 className="min-w-0 break-words text-sm font-semibold leading-relaxed text-slate-800 group-hover:text-indigo-600">
              {task.title}
            </h3>
          </div>
          <PriorityBadge priority={task.priority} />
        </div>

        {task.feature?.trim() && task.feature.trim() !== task.title.trim() && <p className="break-words text-xs leading-relaxed text-slate-500">Feature: {task.feature}</p>}
        {task.description && <p className="line-clamp-2 break-words text-xs leading-relaxed text-slate-500">{task.description}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
          <span
            className={`flex items-center gap-1 text-xs ${
              overdue ? 'font-bold text-rose-600' : 'text-slate-400'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            {formatThaiDateShort(task.startDate)} – {formatThaiDateShort(task.dueDate)}
          </span>
          <StatusBadge status={task.status} />
        </div>
        {draggable && (
          <select className="min-h-10 w-full text-sm md:hidden" aria-label={`มอบหมาย ${task.title}`}
            value={task.assigneeId || ''} onClick={e => e.stopPropagation()}
            onChange={e => void assign(task.id, e.target.value)}>
            <option value="">ยังไม่มอบหมาย</option>
            {members.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        )}
      </article>
    );
  };

  return (
    <div className="assignment-board flex flex-col items-start gap-4 overflow-x-auto pb-4 md:flex-row">
      <select className="min-h-10 w-full md:hidden" aria-label="ดูงานตามผู้รับผิดชอบ"
        value={activeMember} onChange={e => setSelectedMember(e.target.value)}>
        <option value="">ยังไม่มอบหมาย ({unassignedTasks.length})</option>
        {members.map(m => <option key={m.id} value={m.id}>
          {m.name} ({tasks.filter(t => t.assigneeId === m.id).length})
        </option>)}
      </select>
      <section data-active={activeMember === ''}
        data-testid="assign-column-unassigned"
        onDragOver={(e) => {
          e.preventDefault();
          setDragOverMemberId('');
        }}
        onDragLeave={() => setDragOverMemberId(null)}
        onDrop={(e) => void handleDrop(e, '')}
        className={`relative flex w-full md:min-h-[280px] md:w-80 shrink-0 flex-col overflow-hidden rounded-2xl border p-3.5 pt-4 shadow-sm transition ${
          dragOverMemberId === ''
            ? 'border-indigo-400 bg-indigo-50 shadow-glow'
            : 'border-dashed border-slate-300 bg-slate-50/80'
        }`}
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-slate-300 to-slate-400" />
        <div className="mb-3 flex items-center justify-between border-b border-slate-200/60 pb-3">
          <h2 className="truncate text-sm font-bold text-slate-800">ยังไม่มอบหมาย</h2>
          <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-white px-2 text-xs font-bold text-slate-600 shadow-sm ring-1 ring-slate-200">
            {unassignedTasks.length}
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-2.5">
          {unassignedTasks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300/70 bg-white/40 px-3 py-10 text-center text-xs text-slate-400">
              งานใหม่ที่ยังไม่มีผู้รับผิดชอบจะแสดงที่นี่
            </div>
          ) : (
            <TaskModuleGroups tasks={unassignedTasks} renderTask={renderTaskCard} />
          )}
        </div>
      </section>

      {members.map((member) => {
        const memberTasks = tasks.filter((task) => task.assigneeId === member.id);
        const isOver = dragOverMemberId === member.id;

        return (
          <section
            key={member.id}
            data-active={activeMember === member.id}
            data-testid={`assign-column-${member.id}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverMemberId(member.id);
            }}
            onDragLeave={() => setDragOverMemberId(null)}
            onDrop={(e) => void handleDrop(e, member.id)}
            className={`relative flex w-full md:min-h-[280px] md:w-80 shrink-0 flex-col overflow-hidden rounded-2xl border p-3.5 pt-4 shadow-sm transition ${
              isOver ? 'border-indigo-400 bg-indigo-50 shadow-glow' : 'border-slate-200/70 bg-slate-100/70'
            }`}
          >
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-500 to-violet-500" />
            <div className="mb-3 flex items-center justify-between border-b border-slate-200/60 pb-3">
              <div className="flex min-w-0 items-center gap-2">
                <AvatarCircle avatar={member.avatar} color={member.color} size="sm" />
                <h2 className="truncate text-sm font-bold text-slate-800">{member.name}</h2>
              </div>
              <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-white px-2 text-xs font-bold text-slate-600 shadow-sm ring-1 ring-slate-200">
                {memberTasks.length}
              </span>
            </div>

            <div className="flex flex-1 flex-col gap-2.5">
              {memberTasks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-300/70 bg-white/40 px-3 py-10 text-center text-xs text-slate-400">
                  ลากงานมามอบหมายให้ {member.name}
                </div>
              ) : (
                  <TaskModuleGroups tasks={memberTasks} renderTask={renderTaskCard} />
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
