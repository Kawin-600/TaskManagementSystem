import type { ReactNode } from 'react';
import { compareKanbanOrder, moduleKey } from '../../domain/kanban';
import type { Task } from '../../types/models';

interface TaskModuleGroupsProps {
  tasks: Task[];
  progressTasks?: Task[];
  kanban?: boolean;
  renderTask: (task: Task) => ReactNode;
}

export function TaskModuleGroups({
  tasks, progressTasks = tasks, kanban = false, renderTask,
}: TaskModuleGroupsProps) {
  if (!kanban && !tasks.some(task => task.module?.trim())) {
    return <div className="space-y-3">{tasks.map(renderTask)}</div>;
  }
  const groups = new Map<string, { name: string; tasks: Task[] }>();
  for (const task of tasks) {
    const name = task.module?.trim() || 'ไม่ได้ระบุ Module';
    const key = moduleKey(task);
    const group = groups.get(key) ?? { name, tasks: [] };
    group.tasks.push(task);
    groups.set(key, group);
  }
  const progressByModule = new Map<string, { total: number; done: number }>();
  for (const task of progressTasks) {
    const key = moduleKey(task);
    const progress = progressByModule.get(key) ?? { total: 0, done: 0 };
    progress.total++;
    if (task.status === 'completed') progress.done++;
    progressByModule.set(key, progress);
  }

  return <div className="space-y-3">{[...groups.entries()].map(([key, group]) => {
    if (kanban) group.tasks.sort(compareKanbanOrder);
    const { total, done } = progressByModule.get(key) ?? { total: 0, done: 0 };
    const progress = total ? Math.round(done * 100 / total) : 0;
    return <section key={key} data-module={key} className="overflow-hidden rounded-xl bg-white/60 shadow-sm ring-1 ring-slate-200/70">
      <div className="space-y-2 border-b border-slate-200/60 bg-white/80 px-3.5 py-3">
        <div className="flex items-start justify-between gap-2 text-xs font-bold"><span className="min-w-0 break-words leading-relaxed text-slate-700">{group.name}</span><span className="shrink-0 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] text-indigo-600 ring-1 ring-indigo-100">{progress}%</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 shadow-inner"><div className="h-full rounded-full bg-indigo-500 transition-all duration-500" style={{ width: `${progress}%` }} /></div>
        <p className="text-[11px] leading-relaxed text-slate-600">{group.tasks.length} งานในคอลัมน์นี้ · เสร็จแล้ว {done}/{total}</p>
      </div>
      <div className="space-y-2 p-2">{group.tasks.map(renderTask)}</div>
    </section>;
  })}</div>;
}
