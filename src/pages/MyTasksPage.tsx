import { useEffect, useState } from 'react';
import { submittedBy } from '../domain/taskReview';
import { Link, useSearchParams } from 'react-router-dom';
import { Filter, GripVertical, Bookmark, RotateCcw } from 'lucide-react';
import { canCreateTask, canEditTask, participatesInTask, validateTaskStatusTransition } from '../domain/rbac';
import { addDays, formatThaiDateShort, getTodayStr, isTaskOverdue } from '../domain/dates';
import { readOnboardingState, updateOnboardingState } from '../domain/onboarding';
import { useWorkspace } from '../state/WorkspaceContext';
import { useAuth } from '../state/AuthContext';
import { usePreference } from '../state/usePreference';
import { getThaiStatusName, PriorityBadge, StatusBadge } from '../components/ui/Badges';
import type { Task, TaskStatus } from '../types/models';
import { WorkspaceSkeleton } from '../components/ui/Loading';
import './inbox.css';

const ranks = { urgent: 0, high: 1, medium: 2, low: 3 };
const statuses: TaskStatus[] = ['todo', 'in_progress', 'review', 'completed'];
const filters = [
  'all',
  'today',
  'in_progress',
  'overdue',
  'todo',
  'review',
  'completed',
  'week',
  'submitted',
] as const;
const labels = {
  all: 'ทั้งหมด',
  today: 'วันนี้',
  week: '7 วันถัดไป',
  overdue: 'เลยกำหนด',
  submitted: 'งานที่ฉันส่งตรวจ',
};
type FilterKey = (typeof filters)[number];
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
  const [saved, save] = usePreference<View[]>('inbox.saved', []);
  const [manual, setManual] = usePreference<string[]>('inbox.order', []);
  const [picked, pick] = useState<string[]>([]);
  const [panel, setPanel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [collapsed, fold] = useState<string[]>([]);
  const [error, setError] = useState('');
  const key = params.get('filter') as FilterKey;
  const filter: FilterKey = filters.includes(key) ? key : 'all';
  const today = getTodayStr();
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
  const groups = new Map<string, Task[]>();
  const periods = ['เลยกำหนด', 'วันนี้', '7 วันถัดไป', 'ภายหลัง', 'เสร็จสิ้น'];
  for (const t of list) {
    const name =
      board || view.group === 'status'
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
  const sequence =
    board || view.group === 'status'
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
          break;
        }
        pick((ids) => ids.filter((id) => id !== t.id));
      }
    } finally {
      setBusy(false);
    }
  }
  function reorder(from: string, to: string) {
    if (from === to || !list.some((t) => t.id === from)) return;
    const ids = list.map((t) => t.id);
    const index = ids.indexOf(to);
    ids.splice(ids.indexOf(from), 1);
    ids.splice(index, 0, from);
    setManual([...ids, ...manual.filter((id) => !ids.includes(id))]);
    change({ ...view, sort: 'manual', group: board ? view.group : 'none' });
  }
  function row(t: Task) {
    const can = editable(t);
    const options = statuses.filter((s) => allow(t, s));
    const cells = [
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <GripVertical aria-hidden size={15} className="shrink-0 cursor-grab text-slate-400" />
        {can && (
          <input
            type="checkbox"
            aria-label={'เลือก ' + t.title}
            checked={picked.includes(t.id)}
            onChange={(e) => pick(e.target.checked ? [...picked, t.id] : picked.filter((id) => id !== t.id))}
          />
        )}
        <button className="min-w-0 flex-1 text-left hover:text-indigo-600" onClick={() => open(t.id)}>
          <strong className="block break-words font-medium">{t.title}</strong>
          <small className="block truncate text-xs text-slate-500">
            {[project(t)?.name, t.module].filter(Boolean).join(' · ')}
          </small>
        </button>
      </div>,
      <PriorityBadge priority={t.priority} />,
      can && canDates ? (
        <input
          aria-label={'กำหนดส่งของ ' + t.title}
          type="date"
          min={t.startDate}
          value={t.dueDate}
          disabled={busy}
          onChange={(e) => void apply([t], undefined, e.target.value)}
        />
      ) : (
        <time className={isTaskOverdue(t, today) ? 'text-rose-700' : ''}>
          {formatThaiDateShort(t.dueDate)}
        </time>
      ),
      options.length ? (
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
      ) : (
        <StatusBadge status={t.status} />
      ),
    ];
    const drag = {
      'data-task-id': t.id,
      draggable: true,
      onDragStart: (e: React.DragEvent) => e.dataTransfer.setData('application/taskflow-mine', t.id),
      onDragOver: (e: React.DragEvent) => e.preventDefault(),
      onDrop: (e: React.DragEvent) => reorder(e.dataTransfer.getData('application/taskflow-mine'), t.id),
    };
    return table ? (
      <tr key={t.id} {...drag}>
        {cells.map((cell, i) => (
          <td key={i}>{cell}</td>
        ))}
      </tr>
    ) : (
      <div className="inbox-row" key={t.id} {...drag}>
        {cells.map((cell, i) => (
          <div key={i}>{cell}</div>
        ))}
      </div>
    );
  }
  const tabs = (keys: readonly FilterKey[]) =>
    keys.map((k) => (
      <button
        key={k}
        aria-pressed={filter === k}
        className={'view-tab ' + (filter === k ? 'view-tab-active' : 'view-tab-idle')}
        onClick={() => choose(k)}
      >
        {label(k)} ({scope(k).filter((t) => match(t, k)).length})
      </button>
    ));
  return (
    <div className="inbox space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="view-tabs">{tabs(filters.slice(0, 4))}</div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="view-tabs">
            {['รายการ', 'ตาราง', 'บอร์ด'].map((layout) => (
              <button
                key={layout}
                aria-pressed={layout === view.layout}
                className={'view-tab ' + (layout === view.layout ? 'view-tab-active' : 'view-tab-idle')}
                onClick={() => change({ ...view, layout })}
              >
                {layout}
              </button>
            ))}
          </div>
          <button
            data-filter
            className="btn-secondary"
            aria-expanded={panel}
            onClick={() => setPanel(!panel)}
          >
            <Filter size={15} /> ตัวกรอง<span className="sr-only">กรองเพิ่มเติม</span>{' '}
            {Number(view.project !== 'all') + Number(filter !== 'all') || ''}
          </button>
        </div>
      </div>
      {panel && (
        <div
          className="inbox-filters surface flex flex-wrap gap-3 p-3"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setPanel(false);
          }}
        >
          <div className="view-tabs">{tabs(filters.slice(4))}</div>
          <select
            aria-label="กรองตามโปรเจค"
            value={view.project}
            onChange={(e) => {
              change({ ...view, project: e.target.value });
              pick([]);
            }}
          >
            <option value="all">ทุกโปรเจคของฉัน</option>
            {visibleProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="จัดกลุ่ม"
            disabled={board}
            value={board ? 'status' : view.group}
            onChange={(e) => change({ ...view, group: e.target.value })}
          >
            <option value="due">กลุ่มกำหนดส่ง</option>
            <option value="status">กลุ่มสถานะ</option>
            <option value="project">กลุ่มโปรเจกต์</option>
            <option value="none">ไม่จัดกลุ่ม</option>
          </select>
          <select
            aria-label="เรียงลำดับ"
            value={view.sort}
            onChange={(e) => change({ ...view, sort: e.target.value })}
          >
            <option value="date">เรียงตามกำหนดส่ง</option>
            <option value="priority">เรียงตามความสำคัญ</option>
            <option value="manual">เรียงเอง</option>
          </select>
          <button
            className="btn-secondary"
            onClick={() => {
              choose('in_progress');
              change({ ...view, group: 'none', layout: 'รายการ' });
              setPanel(false);
            }}
          >
            โฟกัสงานที่กำลังทำ
          </button>
          <button
            className="btn-secondary"
            onClick={() =>
              save([
                ...saved.filter((s) => JSON.stringify(s) !== JSON.stringify({ ...view, filter })),
                { ...view, filter },
              ])
            }
          >
            <Bookmark size={15} />
            บันทึกมุมมอง
          </button>
          <button className="btn-primary" onClick={() => setPanel(false)}>
            เสร็จสิ้น
          </button>
        </div>
      )}
      {!!saved.length && (
        <div className="flex flex-wrap gap-2">
          {saved.map((v, i) => (
            <div className="flex gap-2 rounded-lg border px-2 py-1" key={i}>
              <button
                onClick={() => {
                  change(v);
                  choose(v.filter);
                }}
              >
                {v.layout} · {label(v.filter)} ·{' '}
                {visibleProjects.find((p) => p.id === v.project)?.name ?? 'ทุกโปรเจกต์'}
              </button>
              <button aria-label="ลบมุมมอง" onClick={() => save(saved.filter((_, j) => i !== j))}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      {(filter !== 'all' || view.project !== 'all') && (
        <button
          className="flex items-center gap-2 text-indigo-700"
          onClick={() => {
            change(defaults);
            choose('all');
          }}
        >
          <RotateCcw size={14} />
          {date ? formatThaiDateShort(date) : label(filter)} · ล้างตัวกรอง
        </button>
      )}
      {!!selected.length && (
        <div className="flex flex-wrap items-center gap-3">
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
        <div className="empty-state">
          {!visibleProjects.length && user.role === 'staff'
            ? 'คุณยังไม่ได้รับเพิ่มเข้าโปรเจคใด กรุณารอหัวหน้างาน'
            : mine.length
            ? 'ไม่มีงานที่ตรงกับตัวกรองที่เลือก'
            : 'ยังไม่มีงานที่ได้รับมอบหมาย'}
          {canCreateTask(user) && !!visibleProjects.length ? (
            <button className="btn-secondary" onClick={() => onOpenCreateTask()}>
              สร้างงานใหม่
            </button>
          ) : (
            <Link to="/projects">ดูโปรเจคที่เข้าร่วม</Link>
          )}
        </div>
      )}
      <div className={board ? 'inbox-board' : 'space-y-4'}>
        {sequence.map((name) => {
          const tasks = groups.get(name);
          if (!tasks) return null;
          return (
            <section key={name} className="surface overflow-hidden">
              <button
                className="w-full p-3 text-left font-semibold"
                aria-expanded={!collapsed.includes(name)}
                onClick={() =>
                  fold(collapsed.includes(name) ? collapsed.filter((n) => n !== name) : [...collapsed, name])
                }
              >
                {collapsed.includes(name) ? '▸' : '▾'} {name} · {tasks.length}
              </button>
              {!collapsed.includes(name) &&
                (table ? (
                  <div className="overflow-auto">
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
                ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
