import { useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { moduleKey } from '../../domain/kanban';
import type { Task } from '../../types/models';
import { sortCards, type BoardSort } from './kanbanView';

interface TaskModuleGroupsProps {
  focusedTaskId?: string | null;
  tasks: Task[];
  progressTasks?: Task[];
  sort?: BoardSort;
  renderTask: (task: Task) => ReactNode;
  renderCells?: (key: string, cards: Task[]) => ReactNode;
}

export function TaskModuleGroups({
  tasks, progressTasks = tasks, sort, renderTask, renderCells, focusedTaskId,
}: TaskModuleGroupsProps) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  if (!progressTasks.some(moduleKey)) {
    if (!sort) return <div className="space-y-3">{tasks.map(renderTask)}</div>;
    return <section data-module="" className="space-y-2">
      <span className="sr-only">ไม่ได้ระบุ Module</span>
      {sortCards(tasks, sort).map(renderTask)}
    </section>;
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

  const sections = [...groups.entries()].map(([key, group]) => {
    const { total, done } = progressByModule.get(key)!;
    const progress = Math.round(done * 100 / total);
    const folded = collapsed.includes(key) && !group.tasks.some(task => task.id === focusedTaskId);
    const Chevron = folded ? ChevronRight : ChevronDown;
    const cards = sort ? sortCards(group.tasks, sort) : group.tasks;
    return <section key={key} data-module={key} className={renderCells ? 'contents' : 'space-y-2'}>
      <button type="button" aria-expanded={!folded}
        onClick={() => {
          const toggle = () => setCollapsed(prev => prev.includes(key) ? prev.filter(id => id !== key) : [...prev, key]);
          if (typeof document.startViewTransition === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            document.startViewTransition(() => flushSync(toggle));
          } else toggle();
        }}
        className={`flex w-full items-center gap-2 text-left text-[13px] hover:text-indigo-700 ${renderCells
          ? 'col-span-full border-b border-slate-200 bg-white py-2.5 pl-2 pr-4'
          : 'flex-wrap py-1'}`}>
        <Chevron size={15} className="shrink-0" />
        <span className="font-semibold [overflow-wrap:anywhere]">{group.name}</span>
        <span className="shrink-0 text-xs tabular-nums text-slate-600">เสร็จแล้ว {done}/{total}</span>
        <span className={`h-1.5 rounded-full bg-slate-200 ${renderCells ? 'w-32' : 'w-full'}`}>
          <span className="block h-full rounded-full bg-indigo-600" style={{ width: `${progress}%` }} />
        </span>
      </button>
      {!folded && (renderCells ? renderCells(key, cards) : cards.map(renderTask))}
    </section>;
  });
  return renderCells ? <>{sections}</> : <div className="space-y-3">{sections}</div>;
}
