import { usePageMotion } from '../hooks/usePageMotion';
import { ProjectOption } from '../components/ui/ProjectOption';
import { useEffect, useState } from 'react';
import { submittedBy } from '../domain/taskReview';
import { Link, useSearchParams } from 'react-router-dom';
import {
  LayoutList,
  Table2,
  Columns3,
  GripVertical,
  Bookmark,
  RotateCcw,
  CalendarDays,
  CalendarRange,
  ClockAlert,
  Clock3,
  Circle,
  CircleDashed,
  CircleCheck,
  Layers3,
  Send,
  Flag,
  Folder,
  Focus,
  ArrowDownWideNarrow,
  ChevronDown,
  ListChecks,
  X,
} from 'lucide-react';
import { canCreateTask, canEditTask, participatesInTask, validateTaskStatusTransition } from '../domain/rbac';
import {
  addDays,
  calculateDaysBetween,
  deadlineDates,
  formatThaiDateShort,
  getTodayStr,
  isTaskOverdue,
} from '../domain/dates';
import { readOnboardingState, updateOnboardingState } from '../domain/onboarding';
import { useWorkspace } from '../state/WorkspaceContext';
import { useAuth } from '../state/AuthContext';
import { usePreference } from '../state/usePreference';
import { getThaiStatusName, PriorityBadge, StatusBadge } from '../components/ui/Badges';
import type { KanbanPlacement, Task, TaskStatus } from '../types/models';
import { statuses } from '../components/workspace/kanbanView';
import { useMyTaskDrag } from './useMyTaskDrag';
import { WorkspaceSkeleton } from '../components/ui/Loading';
import './inbox.css';

const filterIcons = {
  all: Layers3,
  today: CalendarDays,
  week: CalendarRange,
  deadlines: CalendarRange,
  overdue: ClockAlert,
  submitted: Send,
  todo: Circle,
  in_progress: CircleDashed,
  review: Clock3,
  completed: CircleCheck,
};
const compactLabels = {
  all: 'ทั้งหมด',
  today: 'วันนี้',
  week: '7 วันถัดไป',
  deadlines: '7 วันรวมวันนี้',
  overdue: 'เลยกำหนด',
  submitted: 'ส่งตรวจ',
  todo: 'รอทำ',
  in_progress: 'กำลังทำ',
  review: 'รอตรวจ',
  completed: 'เสร็จสิ้น',
};
const periodTones = {
  เลยกำหนด: 'overdue',
  วันนี้: 'today',
  '7 วันถัดไป': 'week',
  ภายหลัง: 'later',
  เสร็จสิ้น: 'completed',
} as const;
const periods = Object.keys(periodTones);

const ranks = { urgent: 0, high: 1, medium: 2, low: 3 };
const filters = [
  'all',
  'today',
  'week',
  'overdue',
  'submitted',
  'todo',
  'in_progress',
  'review',
  'completed',
] as const;
const labels = {
  all: 'ทั้งหมด',
  today: 'วันนี้',
  week: '7 วันถัดไป',
  deadlines: '7 วันรวมวันนี้',
  overdue: 'เลยกำหนด',
  submitted: 'งานที่ฉันส่งตรวจ',
};
type FilterKey = (typeof filters)[number] | 'deadlines';
type View = { filter: FilterKey; project: string; group: string; sort: string; layout: string };
const defaults: View = { filter: 'all', project: 'all', group: 'due', sort: 'date', layout: 'รายการ' };
interface Props {
  onOpenTaskDetail: (id: string) => void;
  onOpenCreateTask: (opts?: { projectId?: string; startDate?: string }) => void;
}

export function MyTasksPage({ onOpenTaskDetail: open, onOpenCreateTask }: Props) {
  const { currentUser: user } = useAuth();
  const { visibleTasks, visibleProjects, isLoading, moveTaskStatus, updateTask } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [view, change] = useState(defaults);
  const motion = usePageMotion({
    header: '.inbox-tabs, .inbox-filters',
    fade: '.inbox-group, .inbox-empty',
    view: view.layout,
  });
  const [saved, save] = usePreference<View[]>('inbox.saved', []);
  const [manual, setManual] = usePreference<string[]>('inbox.order', []);
  const [picked, pick] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [collapsed, fold] = useState<string[]>([]);
  const [error, setError] = useState('');
  const { begin, columnProps, placement, dragging } = useMyTaskDrag(
    user,
    visibleTasks,
    async (task, target) => {
      if (target.status && task.status !== target.status && !(await apply([task], target.status))) return;
      if (target.placement) reorder(task.id, target.placement);
    },
  );
  const key = params.get('filter') as FilterKey;
  const filter: FilterKey = key === 'deadlines' || filters.includes(key) ? key : 'all';
  const today = getTodayStr();
  const dates = deadlineDates(today);
  const date = filter === 'week' ? params.get('date') : null;
  useEffect(() => {
    if (user && !readOnboardingState(user.id).visitedMyTasks)
      updateOnboardingState(user.id, { visitedMyTasks: true });
  }, [user]);
  if (!user) return null;
  if (isLoading) return <WorkspaceSkeleton label="กำลังโหลดงานของฉัน…" />;
  const mine = visibleTasks.filter((t) => participatesInTask(t, user.id));
  const scope = (key: FilterKey) =>
    (key === 'submitted' ? visibleTasks : mine).filter(
      (t) => view.project === 'all' || t.projectId === view.project,
    );
  const userId = user.id;
  function match(t: Task, k: FilterKey) {
    if (k === 'submitted') return submittedBy(t, userId);
    if (k === 'all') return true;
    if (k === 'today') return t.status !== 'completed' && t.dueDate === today;
    if (k === 'deadlines') return t.status !== 'completed' && dates.includes(t.dueDate);
    if (k === 'week') return t.status !== 'completed' && t.dueDate > today && t.dueDate <= addDays(today, 7);
    if (k === 'overdue') return isTaskOverdue(t, today);
    return t.status === k;
  }
  const project = (t: Task) => visibleProjects.find((p) => p.id === t.projectId);
  const label = (k: FilterKey) =>
    k in labels ? labels[k as keyof typeof labels] : getThaiStatusName(k as TaskStatus);
  const choose = (k: FilterKey) => {
    setParams(k === 'all' ? {} : { filter: k });
    pick([]);
    fold([]);
  };
  const order = (t: Task) => (manual.includes(t.id) ? manual.indexOf(t.id) : manual.length);
  const list = scope(filter)
    .filter((t) => match(t, filter) && (!date || t.dueDate === date))
    .sort(
      (a, b) =>
        (view.sort === 'priority'
          ? ranks[a.priority] - ranks[b.priority]
          : view.sort === 'manual'
          ? order(a) - order(b)
          : 0) || a.dueDate.localeCompare(b.dueDate),
    );
  const board = view.layout === 'บอร์ด';
  const table = view.layout === 'ตาราง';
  const byStatus = board || view.group === 'status';
  const groups = new Map<string, Task[]>();
  for (const t of list) {
    const name = byStatus
      ? getThaiStatusName(t.status)
      : view.group === 'project'
      ? [project(t)?.name, t.module].filter(Boolean).join(' · ')
      : view.group === 'none'
      ? 'งานทั้งหมด'
      : periods[
          t.status === 'completed'
            ? 4
            : isTaskOverdue(t, today)
            ? 0
            : t.dueDate === today
            ? 1
            : match(t, 'week')
            ? 2
            : 3
        ];
    groups.set(name, [...(groups.get(name) ?? []), t]);
  }
  const sequence = byStatus
    ? statuses.map(getThaiStatusName)
    : view.group === 'due'
    ? periods
    : [...groups.keys()];
  const editable = (t: Task) => canEditTask(user, t, project(t));
  const allow = (t: Task, s: TaskStatus) =>
    editable(t) && s !== t.status && validateTaskStatusTransition(user, t, s, project(t)).allowed;
  const selected = list.filter((t) => picked.includes(t.id) && editable(t));
  const canDates = user.role !== 'staff';
  async function apply(tasks: Task[], status?: TaskStatus, dueDate?: string) {
    if (busy) return;
    setError('');
    if (dueDate && tasks.some((t) => dueDate < t.startDate)) {
      setError('วันกำหนดส่งต้องไม่น้อยกว่าวันเริ่มต้นของทุกงานที่เลือก');
      return;
    }
    if (!status && !dueDate) return;
    if (
      status &&
      tasks.some(
        (t) =>
          (t.status === 'review' && status === 'in_progress') ||
          (user?.role === 'staff' && status === 'review'),
      )
    ) {
      if (tasks.length === 1) open(tasks[0].id);
      else setError('กรุณาเปิดแต่ละงานเพื่อระบุรายละเอียดการส่งหรือตีกลับ');
      return;
    }
    setBusy(true);
    try {
      for (const t of tasks) {
        const ok = status ? await moveTaskStatus(t.id, status) : await updateTask(t.id, { dueDate });
        if (!ok) {
          setError('ไม่สามารถบันทึก ' + t.title);
          return false;
        }
        pick((ids) => ids.filter((id) => id !== t.id));
      }
      return true;
    } finally {
      setBusy(false);
    }
  }
  function reorder(from: string, { anchorId, edge }: KanbanPlacement) {
    const ids = list.filter((t) => t.id !== from).map((t) => t.id);
    const index = ids.indexOf(anchorId);
    if (index < 0) return;
    ids.splice(index + (edge === 'after' ? 1 : 0), 0, from);
    setManual([...ids, ...manual.filter((id) => !ids.includes(id))]);
    const sameGroup = [...groups.values()].some(
      (tasks) => tasks.some((t) => t.id === from) && tasks.some((t) => t.id === anchorId),
    );
    change({ ...view, sort: 'manual', group: byStatus || sameGroup ? view.group : 'none' });
  }
  function row(t: Task) {
    const can = editable(t);
    const movable = can && user?.role !== 'executive' && !busy;
    const options = statuses.filter((s) => allow(t, s));
    const owner = project(t);
    const late = isTaskOverdue(t, today);
    const canChangeDate = can && canDates;
    const due = formatThaiDateShort(t.dueDate);
    const delay = late ? 'เลยมา ' + (calculateDaysBetween(t.dueDate, today) - 1) + ' วัน' : '';
    const cells = [
      <div className="inbox-task">
        {movable && (
          <span data-grip className="inbox-grip" title="ลากเพื่อเรียงงานหรือวางบนสถานะ">
            <GripVertical size={16} aria-hidden />
          </span>
        )}
        {can ? (
          <input
            type="checkbox"
            aria-label={'เลือก ' + t.title}
            checked={picked.includes(t.id)}
            onChange={(e) => pick(e.target.checked ? [...picked, t.id] : picked.filter((id) => id !== t.id))}
          />
        ) : t.status === 'completed' ? (
          <CircleCheck size={17} className="inbox-done" aria-label="เสร็จแล้ว" />
        ) : (
          <span className="inbox-spacer" />
        )}
        <button data-card-title className="inbox-title" onClick={() => open(t.id)}>
          <strong>{t.title}</strong>
          <small title={[owner?.name, t.module].filter(Boolean).join(' · ')}>
            <i style={{ background: owner?.color }} aria-hidden />
            {[owner?.name, t.module].filter(Boolean).join(' · ')}
          </small>
        </button>
      </div>,
      <span className="inbox-priority" data-priority={t.priority}>
        <Flag size={14} aria-hidden />
        <PriorityBadge priority={t.priority} />
      </span>,
      <div className="inbox-due" data-late={late} title={delay || due}>
        <time dateTime={t.dueDate}>
          {late ? <ClockAlert aria-hidden size={15} /> : <CalendarDays aria-hidden size={15} />}
          {due}
        </time>
        {late && <small>{delay}</small>}
        {canChangeDate && (
          <input
            aria-label={'กำหนดส่งของ ' + t.title}
            type="date"
            min={t.startDate}
            value={t.dueDate}
            disabled={busy}
            onChange={(e) => void apply([t], undefined, e.target.value)}
          />
        )}
      </div>,
      <div className="inbox-status">
        <StatusBadge status={t.status} />
        {options.length > 0 && (
          <>
            <ChevronDown aria-hidden size={13} />
            <select
              aria-label={'สถานะของ ' + t.title}
              value={t.status}
              disabled={busy}
              onChange={(e) => void apply([t], e.target.value as TaskStatus)}
            >
              {[t.status, ...options].map((s) => (
                <option key={s} value={s}>
                  {getThaiStatusName(s)}
                </option>
              ))}
            </select>
          </>
        )}
      </div>,
    ];
    const drag = {
      'data-task-id': t.id,
      'data-selected': selected.includes(t),
      'data-complete': t.status === 'completed',
      'data-movable': movable,
      'data-insert': placement?.anchorId === t.id ? placement.edge : undefined,
      'data-drag-source': dragging === t.id,
      draggable: false,
      onPointerDown: movable ? (event: React.PointerEvent<HTMLElement>) => begin(event, t) : undefined,
    };
    return table ? (
      <tr key={t.id} className="inbox-card" {...drag}>
        {cells.map((cell, i) => (
          <td key={i}>{cell}</td>
        ))}
      </tr>
    ) : (
      <div className="inbox-card inbox-row" key={t.id} {...drag}>
        {cells.map((cell, i) => (
          <div key={i}>{cell}</div>
        ))}
      </div>
    );
  }
  const tabs = (keys: readonly FilterKey[]) =>
    keys.map((k) => {
      const Icon = filterIcons[k];
      const count = scope(k).filter((t) => match(t, k)).length;
      const name = label(k);
      return (
        <button
          key={k}
          data-filter-key={k}
          {...columnProps(statuses.find((s) => s === k))}
          data-tone={k}
          aria-pressed={filter === k}
          aria-label={name + ' (' + count + ')'}
          title={name}
          onClick={() => choose(k)}
        >
          <Icon size={16} aria-hidden />
          <span className="inbox-full">{name}</span>
          <span className="inbox-short">{compactLabels[k]}</span>
          <b>{count}</b>
        </button>
      );
    });
  const reset = () => {
    change(defaults);
    choose('all');
  };
  const filtering = filter !== 'all' || view.project !== 'all';
  return (
    <div
      ref={motion}
      className="inbox"
      data-drag-root data-kanban-board
      data-dragging={!!dragging}
      onDragStart={(e) => e.preventDefault()}
    >
      <div className="inbox-controls" data-drag-toolbar role="group" aria-label="ตัวกรองงานของฉัน">
        <div className="inbox-tabs">
          <div className="inbox-periods">
            {tabs(['all', 'today', filter === 'deadlines' ? 'deadlines' : 'week', 'overdue'])}
          </div>
          <div className="inbox-states">{tabs([...statuses, 'submitted'])}</div>
        </div>
        <div className="inbox-filters">
          <div className="inbox-layout" role="group" aria-label="มุมมองงาน">
            {Object.entries({ รายการ: LayoutList, ตาราง: Table2, บอร์ด: Columns3 }).map(([layout, Icon]) => (
              <button
                key={layout}
                title={layout}
                aria-label={layout}
                aria-pressed={layout === view.layout}
                onClick={() => change({ ...view, layout })}
              >
                <Icon size={17} aria-hidden />
              </button>
            ))}
          </div>
          <label className="inbox-field inbox-project">
            <Folder size={16} aria-hidden />
            <select
              data-filter
              aria-label="กรองตามโปรเจค"
              value={view.project}
              onChange={(e) => {
                change({ ...view, project: e.target.value });
                pick([]);
              }}
            >
              <option value="all">ทุกโปรเจคของฉัน</option>
              {visibleProjects.map((p) => (
                <ProjectOption key={p.id} project={p} />
              ))}
            </select>
            <ChevronDown size={14} aria-hidden />
          </label>
          <label className="inbox-field">
            <Layers3 size={16} aria-hidden />
            <select
              aria-label="จัดกลุ่ม"
              disabled={board}
              value={board ? 'status' : view.group}
              onChange={(e) => change({ ...view, group: e.target.value })}
            >
              <option value="due">กลุ่มวันส่ง</option>
              <option value="status">กลุ่มสถานะ</option>
              <option value="project">กลุ่มโปรเจกต์</option>
              <option value="none">ไม่จัดกลุ่ม</option>
            </select>
            <ChevronDown size={14} aria-hidden />
          </label>
          <label className="inbox-field">
            <ArrowDownWideNarrow size={16} aria-hidden />
            <select
              aria-label="เรียงลำดับ"
              value={view.sort}
              onChange={(e) => change({ ...view, sort: e.target.value })}
            >
              <option value="date">เรียงตามวันส่ง</option>
              <option value="priority">ความสำคัญ</option>
              <option value="manual">เรียงเอง</option>
            </select>
            <ChevronDown size={14} aria-hidden />
          </label>
          <div className="inbox-actions">
            <button
              title="โฟกัสงานที่กำลังทำ"
              aria-label="โฟกัสงานที่กำลังทำ"
              onClick={() => {
                choose('in_progress');
                change({ ...view, group: 'none', layout: 'รายการ' });
              }}
            >
              <Focus size={17} aria-hidden />
              <span>โฟกัสงานที่กำลังทำ</span>
            </button>
            <button
              title="บันทึกมุมมอง"
              aria-label="บันทึกมุมมอง"
              onClick={() =>
                save([
                  ...saved.filter((s) => JSON.stringify(s) !== JSON.stringify({ ...view, filter })),
                  { ...view, filter },
                ])
              }
            >
              <Bookmark size={16} aria-hidden />
              <span>บันทึกมุมมอง</span>
            </button>
          </div>
        </div>
      </div>
      {!!saved.length && (
        <div className="inbox-saved">
          {saved.map((v, i) => (
            <div className="inbox-bookmark" key={i}>
              <button
                onClick={() => {
                  change(v);
                  choose(v.filter);
                }}
              >
                <Bookmark aria-hidden size={14} />
                {v.layout} · {label(v.filter)} ·{' '}
                {visibleProjects.find((p) => p.id === v.project)?.name ?? 'ทุกโปรเจกต์'}
              </button>
              <button aria-label="ลบมุมมอง" onClick={() => save(saved.filter((_, j) => i !== j))}>
                <X size={14} aria-hidden />
              </button>
            </div>
          ))}
        </div>
      )}
      {filtering && (
        <div className="inbox-results">
          <span aria-live="polite">
            {date ? formatThaiDateShort(date) : label(filter)} · {list.length} งาน
          </span>
          <button onClick={reset}>
            <RotateCcw size={14} aria-hidden />
            ล้างตัวกรอง
          </button>
        </div>
      )}
      {!!selected.length && (
        <div className="inbox-bulk">
          <b>เลือก {selected.length} งาน</b>
          <button onClick={() => pick(list.filter(editable).map((t) => t.id))}>เลือกทั้งหมด</button>
          {canDates && (
            <label>
              กำหนดส่ง{' '}
              <input
                type="date"
                disabled={busy}
                onChange={(e) => void apply(selected, undefined, e.target.value)}
              />
            </label>
          )}
          <select
            disabled={busy}
            aria-label="เปลี่ยนสถานะรายการที่เลือก"
            value=""
            onChange={(e) => void apply(selected, e.target.value as TaskStatus)}
          >
            <option value="" disabled>
              เปลี่ยนสถานะ
            </option>
            {statuses
              .filter((s) => selected.every((t) => allow(t, s)))
              .map((s) => (
                <option key={s} value={s}>
                  {getThaiStatusName(s)}
                </option>
              ))}
          </select>
          <button onClick={() => pick([])}>ยกเลิก</button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-rose-700">
          {error}
        </p>
      )}
      {!list.length && (
        <div className="empty-state inbox-empty">
          <ListChecks size={29} aria-hidden />
          {!visibleProjects.length && user.role === 'staff'
            ? 'คุณยังไม่ได้รับเพิ่มเข้าโปรเจคใด กรุณารอหัวหน้างาน'
            : mine.length
            ? 'ไม่มีงานที่ตรงกับตัวกรองที่เลือก'
            : 'ยังไม่มีงานที่ได้รับมอบหมาย'}
          {filtering && mine.length ? (
            <button className="btn-secondary" onClick={reset}>
              ดูงานทั้งหมด
            </button>
          ) : canCreateTask(user) && !!visibleProjects.length ? (
            <button className="btn-secondary" onClick={() => onOpenCreateTask()}>
              สร้างงานใหม่
            </button>
          ) : (
            <Link to="/projects">ดูโปรเจคที่เข้าร่วม</Link>
          )}
        </div>
      )}
      <div className={board ? 'inbox-board' : 'inbox-groups'} data-drag-scroll={board ? '' : undefined}>
        {sequence.map((name, index) => {
          const tasks = groups.get(name) ?? [];
          const column = byStatus ? statuses[index] : undefined;
          const drop = columnProps(column);
          if (!tasks.length && (!byStatus || !list.length)) return null;
          const tone = column
            ? column
            : view.group === 'due'
            ? periodTones[name as keyof typeof periodTones]
            : view.group === 'project'
            ? 'project'
            : 'all';
          const Icon = tone === 'project' ? Folder : tone === 'later' ? CalendarDays : filterIcons[tone];
          return (
            <section key={name} className="inbox-group" data-tone={tone} {...drop}>
              <button
                className="inbox-heading"
                aria-expanded={!collapsed.includes(name)}
                onClick={() =>
                  fold(collapsed.includes(name) ? collapsed.filter((n) => n !== name) : [...collapsed, name])
                }
              >
                <Icon size={17} aria-hidden />
                <span>{name}</span>
                <b>{tasks.length}</b>
                <ChevronDown size={16} aria-hidden />
              </button>
              {!collapsed.includes(name) && (
                <div className="inbox-sheet">
                  {!tasks.length ? (
                    <div className="inbox-drop-empty">
                      {drop['data-drop'] === 'blocked'
                        ? 'ย้ายมาที่นี่ไม่ได้'
                        : drop['data-drop'] === 'available' || drop['data-drop'] === 'over'
                        ? 'วางงานที่นี่'
                        : 'ยังไม่มีงาน'}
                    </div>
                  ) : table ? (
                    <div className="overflow-auto" data-drag-scroll>
                      <table className="w-full text-left">
                        <thead>
                          <tr>
                            <th>งาน</th>
                            <th>ความสำคัญ</th>
                            <th>กำหนดส่ง</th>
                            <th>สถานะ</th>
                          </tr>
                        </thead>
                        <tbody>{tasks.map(row)}</tbody>
                      </table>
                    </div>
                  ) : (
                    tasks.map(row)
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
