import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  FileText, CheckCircle2, ChevronLeft, ChevronRight, CircleDot, Clock, Loader2, Plus, Redo2, Undo2,
} from 'lucide-react';
import { getTodayStr } from '../../domain/dates';
import { moduleKey } from '../../domain/kanban';
import { canCreateTaskInProject, validateTaskStatusTransition } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useToast } from '../../state/ToastContext';
import { usePreference } from '../../state/usePreference';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { KanbanPlacement, Project, Task, TaskStatus } from '../../types/models';
import { getThaiStatusName } from '../ui/Badges';
import { KanbanCard } from './KanbanCard';
import { KanbanQuickAdd, KanbanTools } from './KanbanTools';
import { TaskModuleGroups } from './TaskModuleGroups';
import { useDragPreview } from './useDragPreview';
import {
  defaultBoard, emptyFilters, filterBoard, recordMove, replayMove, statuses,
  type BoardSort, type CardMove, type Destination,
} from './kanbanView';
import './kanban.css';

interface KanbanBoardProps {
  focusedTaskId?: string | null;
  project: Project;
  tasks: Task[];
  onTaskClick: (taskId: string) => void;
  onAdd?: () => void;
}

const columns = {
  todo: { Icon: CircleDot, color: 'text-slate-500' },
  in_progress: { Icon: Loader2, color: 'text-indigo-600' },
  review: { Icon: Clock, color: 'text-amber-700' },
  completed: { Icon: CheckCircle2, color: 'text-emerald-700' },
};
// Hit-test the whole group, including the gaps between cards.
function insertionAt(target: Element, y: number, moving: Task): KanbanPlacement | undefined {
  const section = target.closest<HTMLElement>('[data-module]');
  if (!section || section.dataset.module !== moduleKey(moving)) return;
  const hovered = target.closest<HTMLElement>('[data-task-id]');
  if (hovered) {
    const anchorId = hovered.dataset.taskId!;
    if (anchorId === moving.id) return;
    const rect = hovered.getBoundingClientRect();
    return { anchorId, edge: y > rect.top + rect.height / 2 ? 'after' : 'before' };
  }
  let last: string | undefined;
  const cell = target.closest('.kanban-cell') ?? section;
  for (const card of cell.querySelectorAll<HTMLElement>('[data-task-id]')) {
    const anchorId = card.dataset.taskId!;
    if (anchorId === moving.id) continue;
    if (y <= card.getBoundingClientRect().top) return { anchorId, edge: 'before' };
    last = anchorId;
  }
  return last ? { anchorId: last, edge: 'after' } : undefined;
}


export function KanbanBoard({ project, tasks, focusedTaskId, onTaskClick, onAdd }: KanbanBoardProps) {
  const { currentUser } = useAuth();
  const { users, moveTaskStatus, approveTask } = useWorkspace();
  const { showToast } = useToast();
  const startPreview = useDragPreview();
  const [prefs, setPrefs] = usePreference('kanban.' + project.id, defaultBoard);
  const [filters, setFilters] = useState(emptyFilters);
  const [sort, setSort] = useState<BoardSort>('manual');
  const [target, setTarget] = useState<Destination | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [quick, setQuick] = useState<TaskStatus | null>(null);
  const [selected, setSelected] = useState<TaskStatus>('todo');
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [history, setHistory] = useState<{ move: CardMove; redo: boolean } | null>(null);
  const pending = useRef(false);
  const scroll = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const focusedStatus = focusedTaskId ? tasks.find(task => task.id === focusedTaskId)?.status : undefined;

  useEffect(() => {
    if (!focusedTaskId || !focusedStatus) return;
    setSelected(focusedStatus);
    const frame = requestAnimationFrame(() => {
      const cards = scroll.current?.querySelectorAll<HTMLElement>('[data-task-id]');
      const card = Array.from(cards ?? []).find(item => item.dataset.taskId === focusedTaskId);
      card?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusedTaskId, focusedStatus]);

  useEffect(() => {
    if (!menu && !fullscreen) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (menu) setMenu(null);
      else if (!document.querySelector('[aria-modal="true"]')) setFullscreen(false);
    };
    const outside = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenu(null);
    };
    window.addEventListener('keydown', keydown);
    if (menu) {
      menuRef.current?.querySelector('button')?.focus();
      document.addEventListener('pointerdown', outside);
      document.addEventListener('focusin', outside);
    }
    return () => {
      window.removeEventListener('keydown', keydown);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [menu, fullscreen]);

  if (!currentUser) return null;
  const viewer = currentUser;
  const canAdd = canCreateTaskInProject(viewer, project);
  const today = getTodayStr();
  const filtered = filterBoard(tasks, viewer.id, filters);
  const visible = statuses.filter(id => !prefs.hidden.includes(id));
  const active = visible.includes(selected) ? selected : visible[0];
  const hasModules = tasks.some(moduleKey);
  const rows = hasModules && prefs.grouping === 'rows' && filtered.length > 0;
  const collapse = prefs.collapsed && visible.length > 1;
  const dragged = tasks.find(task => task.id === draggedTaskId);
  const menuTask = tasks.find(task => task.id === menu?.id);
  const wip = tasks.filter(task => task.status === 'in_progress').length;
  const full = prefs.wip > 0 && wip >= prefs.wip;
  const atLimit = (id: TaskStatus, task?: Task) => full && id === 'in_progress' && task?.status !== id;
  const change = (patch: Partial<typeof prefs>) => setPrefs(previous => ({ ...previous, ...patch }));
  const replay = history && replayMove(tasks, viewer, project, history.move, history.redo);
  const UndoIcon = history?.redo ? Redo2 : Undo2;

  async function move(task: Task, next: Destination, previous?: typeof history) {
    if (pending.current || (next.status === task.status && !next.placement)) return;
    if (task.status === 'review' && next.status === 'in_progress') {
      onTaskClick(task.id);
      return;
    }
    if (atLimit(next.status, task)) {
      showToast('จำนวนงานที่กำลังทำเต็มแล้ว กรุณาเคลียร์งานหรือปรับเพดานในตั้งค่าบอร์ด', 'warning');
      return;
    }
    pending.current = true;
    try {
      const record = previous?.move ?? recordMove(tasks, task, next);
      if (await moveTaskStatus(task.id, next.status, next.placement)) {
        setHistory({ move: record, redo: previous ? !previous.redo : false });
      }
    } finally {
      pending.current = false;
    }
  }

  function beginDrag(event: PointerEvent<HTMLDivElement>, task: Task) {
    function destination(element: Element | null, y: number) {
      const status = element?.closest<HTMLElement>('[data-column]')?.dataset.column as TaskStatus | undefined;
      if (!status || !element) return null;
      return { status, placement: sort === 'manual' ? insertionAt(element, y, task) : undefined };
    }
    startPreview(event, {
      label: event.pointerType === 'touch' ? task.title : undefined,
      start: () => setDraggedTaskId(task.id),
      hover(element, y) {
        const next = destination(element, y);
        setTarget(prev => prev?.status === next?.status &&
          prev?.placement?.anchorId === next?.placement?.anchorId &&
          prev?.placement?.edge === next?.placement?.edge ? prev : next);
      },
      finish(element, y) {
        setTarget(null);
        setDraggedTaskId(null);
        const next = destination(element, y);
        if (!next) return;
        if (next.status === task.status && !next.placement && element?.closest('[data-task-id]')?.getAttribute('data-task-id') !== task.id) {
          showToast(sort === 'manual' ? 'ลากไปวางบนงานใน Module เดียวกันเพื่อจัดลำดับ' : 'เลือก “เรียงเอง” ก่อนจัดลำดับงาน', 'warning');
          return;
        }
        void move(task, next);
      },
    });
  }

  const over = dragged && target && (dragged.status !== target.status || target.placement) ? target.status : null;
  const blocked = over && dragged && (atLimit(over, dragged) ||
    !validateTaskStatusTransition(viewer, dragged, over, project).allowed);
  const opensDetail = dragged?.status === 'review' && over === 'in_progress';
  function renderTask(task: Task) {
    return <KanbanCard key={task.id} task={task} project={project} viewer={viewer} users={users} today={today}
      density={prefs.density} dragging={task.id === draggedTaskId}
      placement={over && !blocked && !opensDetail ? target?.placement : undefined}
      onDrag={event => beginDrag(event, task)} onOpen={() => onTaskClick(task.id)}
      onApprove={() => void approveTask(task.id)} onMenu={(x, y) => setMenu({ id: task.id, x, y })} />;
  }

  function dropClass(id: TaskStatus) {
    return over === id ? blocked ? 'drag-blocked' : 'drag-over' : '';
  }

  function renderColumn(id: TaskStatus) {
    const { Icon, color } = columns[id];
    const title = getThaiStatusName(id);
    const cards = filtered.filter(task => task.status === id);
    const folded = collapse && id === 'completed';
    const FoldIcon = folded ? ChevronLeft : ChevronRight;
    const canQuickAdd = canAdd && (id === 'todo' || viewer.role !== 'executive');
    const count = id === 'in_progress' && prefs.wip > 0 ? `${wip}/${prefs.wip}` : cards.length;
    const header = <div key={id} data-testid={rows ? `kanban-col-${id}` : undefined}
      data-column={id} data-active={id === active} data-folded={folded}
      className={`kanban-heading kanban-col ${dropClass(id)}`}>
      <Icon size={16} className={color} />
      <span className="kanban-label">{title}</span>
      <span className={`text-[13px] tabular-nums ${atLimit(id) || (over === id && blocked) ? 'text-rose-700' : 'text-slate-600'}`}
        title={id === 'in_progress' && prefs.wip ? 'จำนวนงานก่อนกรอง / จำนวนสูงสุด' : undefined}>
        {over === id ? blocked ? 'ย้ายไม่ได้' : opensDetail ? 'เปิดงาน' : 'วางที่นี่' : count}
      </span>
      {canQuickAdd && <button type="button" aria-label={`เพิ่มงานด่วนใน${title}`} title={atLimit(id) ? 'จำนวนงานเต็มแล้ว' : 'เพิ่มงานด่วน'}
        className="kanban-plus ml-auto rounded-md p-1 hover:bg-indigo-100 hover:text-indigo-700 disabled:opacity-40"
        disabled={atLimit(id)} onClick={() => setQuick(id)}><Plus size={17} /></button>}
      {id === 'completed' && visible.length > 1 &&
        <button type="button" aria-label={folded ? 'ขยายคอลัมน์เสร็จสิ้น' : 'พับคอลัมน์เสร็จสิ้น'}
          className="kanban-fold rounded-md p-1 hover:bg-indigo-100" onClick={() => change({ collapsed: !folded })}>
          <FoldIcon size={16} />
        </button>}
    </div>;

    if (rows) return header;
    return <div key={id} data-testid={`kanban-col-${id}`} data-active={id === active}
      data-folded={folded} data-column={id} className={`kanban-col kanban-stack ${dropClass(id)}`}>
      {header}
      <div className="kanban-stack-body p-2">
        {cards.length === 0 ? <p className="py-8 text-center text-sm text-slate-500">ไม่มีงานในสถานะนี้</p> :
          <TaskModuleGroups tasks={cards} progressTasks={tasks} sort={sort} renderTask={renderTask} />}
      </div>
    </div>;
  }

  const board = <div className={fullscreen ? 'kanban-fullscreen' : 'min-w-0'}>
    {fullscreen && <h2 className="mb-2 truncate font-semibold">{project.name}</h2>}
    <KanbanTools prefs={prefs} change={change} hasModules={hasModules} filters={filters} setFilters={setFilters}
      members={users.filter(user => project.memberIds.includes(user.id) || user.id === project.supervisorId ||
        tasks.some(task => task.assigneeId === user.id))}
      sort={sort} setSort={setSort} fullscreen={fullscreen} toggleFullscreen={() => setFullscreen(!fullscreen)}
      onAdd={canAdd ? onAdd : undefined} />
    <div className="flex flex-wrap items-center gap-3 text-[13px] text-slate-600 empty:hidden">
      {Object.values(filters).some(Boolean) && <button type="button" className="py-1.5 text-indigo-700"
        onClick={() => setFilters(emptyFilters)}>แสดง {filtered.length}/{tasks.length} งาน · ล้างตัวกรอง</button>}
      {sort !== 'manual' && <button type="button" onClick={() => setSort('manual')}>กลับไปเรียงเองเพื่อลากจัดลำดับ</button>}
      {history && replay && <button type="button" className="inline-flex items-center gap-1.5 py-1.5 text-indigo-700"
        disabled={atLimit(replay.status, tasks.find(item => item.id === history.move.id))}
        onClick={() => void move(tasks.find(item => item.id === history.move.id)!, replay, history)}>
        <UndoIcon size={15} />{history.redo ? 'ทำซ้ำการย้าย' : 'ย้อนการย้าย'}
      </button>}
    </div>
    <div ref={scroll} data-drag-root data-kanban-board data-dragging={!!dragged} className="kanban-scroll" onDragStart={event => event.preventDefault()}>
      <div className="kanban-mobile-tabs" data-drag-toolbar>
        {visible.map(id => <button type="button" key={id} data-column={id}
          className={`kanban-col ${dropClass(id)}`} aria-pressed={active === id}
          onClick={() => { setSelected(id); if (scroll.current) scroll.current.scrollTop = 0; }}>
          {getThaiStatusName(id)}
        </button>)}
      </div>
      <div className="kanban-grid" style={{ gridTemplateColumns: visible.map(id =>
        id === 'completed' && collapse ? '3.25rem' : 'minmax(13.5rem, 1fr)').join(' ') }}>
        {visible.map(renderColumn)}
        {rows && <TaskModuleGroups sort={sort} tasks={filtered} progressTasks={tasks} renderTask={renderTask}
          renderCells={(key, cards) => visible.map(id => <div key={id} data-column={id} data-active={id === active}
            data-folded={collapse && id === 'completed'}
            className={`kanban-col kanban-cell ${dragged && key === moduleKey(dragged) ? dropClass(id) : ''}`}>
            <div className="space-y-2">{cards.filter(task => task.status === id).map(renderTask)}</div>
          </div>)} />}
      </div>
    </div>

    {quick && <KanbanQuickAdd status={quick} project={project} user={viewer}
      tasks={tasks} full={atLimit(quick)} onClose={() => setQuick(null)} />}
    {menu && menuTask && createPortal(
      <div role="dialog" aria-label="จัดการการ์ด" ref={menuRef} className="kanban-context menu-panel menu-list"
        style={{ left: Math.max(8, Math.min(menu.x, window.innerWidth - 240)),
          top: Math.max(8, Math.min(menu.y, window.innerHeight - 248)) }}>
        <p className="mb-1 truncate border-b border-slate-100 px-3 py-2 text-sm font-semibold">{menuTask.title}</p>
        <button type="button" onClick={() => { setMenu(null); onTaskClick(menuTask.id); }}><FileText size={16} aria-hidden />เปิดรายละเอียด</button>
        {statuses.filter(id => id !== menuTask.status &&
          validateTaskStatusTransition(viewer, menuTask, id, project).allowed).map(id =>
          <button key={id} type="button" disabled={atLimit(id, menuTask)}
            onClick={() => { setMenu(null); void move(menuTask, { status: id }); }}>
            <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full bg-current mx-1 ${columns[id].color}`} />
            {menuTask.status === 'review' && id === 'in_progress' ? 'เปิดงานเพื่อส่งแก้ไข' : `ย้ายไป${getThaiStatusName(id)}`}
          </button>)}
      </div>, document.body)}
  </div>;
  return fullscreen ? createPortal(board, document.body) : board;
}
