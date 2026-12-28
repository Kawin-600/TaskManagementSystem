import { usePageMotion } from '../hooks/usePageMotion';
import { ProjectOption } from '../components/ui/ProjectOption';
import { ArrowDownWideNarrow, CalendarDays, Check, ChevronRight, Clock3, FolderClosed, ListChecks, UserRoundMinus, Users, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { canEditTask, getAssignableMembers, participatesInTask } from '../domain/rbac';
import { addDays, formatThaiDateShort, getTodayStr, isTaskOverdue } from '../domain/dates';
import { useWorkspace } from '../state/WorkspaceContext';
import { useAuth } from '../state/AuthContext';
import { AvatarCircle, StatusBadge } from '../components/ui/Badges';
import './team-workload.css';

const statusLabels = {
  todo: 'รอเริ่ม', doing: 'กำลังทำ', review: 'รอตรวจ', done: 'เสร็จ', late: 'เลยกำหนด', open: 'งานค้าง',
} as const;
const taskFilters = { all: 'ทุกงาน', soon: 'ใกล้ครบกำหนด', late: 'เลยกำหนด' } as const;

export function TeamWorkloadPage({ onOpenTaskDetail }: { onOpenTaskDetail?: (id: string) => void }) {
  const { visibleTasks, visibleProjects, visibleTeamUsers, updateTask } = useWorkspace();
  const { currentUser } = useAuth();
  const [params, setParams] = useSearchParams();
  const [project, setProject] = useState('');
  const [period, setPeriod] = useState(0);
  const [sort, setSort] = useState<'open' | 'late' | 'hours'>('open');
  const motion = usePageMotion({
    header: '.team-filters, .team-heading',
    fade: '.member-row',
    bars: '.workload-track',
    view: sort,
  });
  const [mode, setMode] = useState<keyof typeof taskFilters>('all');
  const taskPanel = useRef<HTMLElement>(null);
  if (!currentUser) return null;
  const today = getTodayStr();
  const soonEnd = addDays(today, 7);
  const periodEnd = addDays(today, period - 1);
  const tasks = visibleTasks.filter(
    (t) =>
      (!project || t.projectId === project) &&
      (!period || (t.dueDate >= today && t.dueDate <= periodEnd)),
  );
  const stats = visibleTeamUsers
    .filter(
      (u) =>
        !project ||
        visibleProjects.some(
          (p) => p.id === project && (p.supervisorId === u.id || p.memberIds.includes(u.id)),
        ),
    )
    .map((user) => {
      const list = tasks.filter((t) => participatesInTask(t, user.id));
      const count = (s: string) => list.filter((t) => t.status === s).length;
      const open = list.filter((t) => t.status !== 'completed');
      return {
        user,
        list,
        open: open.length,
        done: count('completed'),
        todo: count('todo'),
        doing: count('in_progress'),
        review: count('review'),
        late: list.filter((t) => isTaskOverdue(t, today)).length,
        hours: open.reduce((sum, t) => sum + (t.estimate || 0), 0),
      };
    })
    .sort((a, b) => b[sort] - a[sort]);
  const max = Math.max(...stats.map((s) => s[sort]), 1);
  const memberId = params.get('member');
  const selected = stats.find((s) => s.user.id === memberId);
  const unassigned = tasks.filter(t => !t.assigneeId);
  const source = memberId === 'unassigned' ? unassigned : selected?.list ?? tasks;
  const groups = {
    all: source,
    soon: source.filter(t => t.status !== 'completed' && t.dueDate >= today && t.dueDate <= soonEnd),
    late: source.filter(t => isTaskOverdue(t, today)),
  };
  const list = [...groups[mode]].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const columns = ['todo', 'doing', 'review', 'done', sort === 'late' ? 'open' : 'late'] as const;
  const projects = new Map(visibleProjects.map(p => [p.id, p]));
  const people = new Map(visibleTeamUsers.map(user => [user.id, user]));

  function selectMember(id: string) {
    const clear = memberId === id;
    setParams(clear ? {} : { member: id });
    setMode('all');
    const panel = taskPanel.current;
    if (!clear && panel && panel.getBoundingClientRect().top > window.innerHeight - 200) {
      panel.focus({ preventScroll: true });
      panel.scrollIntoView({ block: 'start' });
    }
  }

  return (
    <div ref={motion} className="team-workload">
      <div className="team-filters">
        <label className="team-field">
          <FolderClosed size={16} aria-hidden />
          <select aria-label="กรองโปรเจกต์" data-filter value={project} onChange={event => {
            setProject(event.target.value);
            setParams({});
          }}>
            <option value="">ทุกโปรเจกต์</option>
            {visibleProjects.map(p => <ProjectOption key={p.id} project={p} />)}
          </select>
        </label>
        <label className="team-field">
          <CalendarDays size={16} aria-hidden />
          <select aria-label="ช่วงเวลาภาระงาน" value={period} onChange={event => setPeriod(+event.target.value)}>
            <option value={0}>ทุกกำหนดส่ง</option>
            <option value={7}>ครบกำหนดใน 7 วัน</option>
            <option value={30}>ครบกำหนดใน 30 วัน</option>
          </select>
        </label>
        <button type="button" className="team-unassigned" aria-pressed={memberId === 'unassigned'}
          onClick={() => selectMember('unassigned')}>
          <UserRoundMinus size={16} aria-hidden /> ยังไม่มอบหมาย <b>{unassigned.length}</b>
        </button>
      </div>

      <section className="surface" aria-labelledby="team-load-heading">
        <div className="team-heading">
          <h2 id="team-load-heading"><Users size={19} aria-hidden />ภาระงานรายคน <span>{stats.length} คน</span></h2>
          <label className="team-field">
            <ArrowDownWideNarrow size={16} aria-hidden />
            <select aria-label="เรียงตาม" value={sort} onChange={event => setSort(event.target.value as typeof sort)}>
              <option value="open">งานที่ยังไม่เสร็จ</option>
              <option value="late">งานเลยกำหนด</option>
              <option value="hours">ชั่วโมงประมาณการ</option>
            </select>
          </label>
        </div>
        <div className="member-grid member-head" aria-hidden>
          <span>สมาชิก</span>
          <span>{sort === 'hours' ? 'ชั่วโมงประมาณการ' : statusLabels[sort]}</span>
          {columns.map(key => <span key={key}><i data-stage={key} />{statusLabels[key]}</span>)}
        </div>
        {stats.map(s => {
          const active = memberId === s.user.id;
          return (
            <button type="button" key={s.user.id} data-testid={'team-card-' + s.user.id}
              className="member-grid member-row" aria-pressed={active}
              aria-controls="team-task-list" onClick={() => selectMember(s.user.id)}>
              <span className="workload-person">
                <AvatarCircle avatar={s.user.avatar} color={s.user.color} />
                <span className="min-w-0">
                  <span className="block truncate" title={s.user.name}>{s.user.name}</span>
                  <span className="person-total">รับทั้งหมด <span data-testid="total-tasks">{s.list.length} งาน</span></span>
                </span>
              </span>
              <span className="workload-measure">
                <span className="workload-track" aria-hidden>
                  {sort === 'open' ? (['todo', 'doing', 'review'] as const).map(key => (
                    <i key={key} data-stage={key} style={{ width: s[key] / max * 100 + '%' }} />
                  )) : <i data-stage={sort} style={{ width: s[sort] / max * 100 + '%' }} />}
                </span>
                <strong>
                  <span className="measure-label">{sort === 'hours' ? 'ประมาณ' : statusLabels[sort]}</span>
                  {s[sort]}{sort === 'hours' && ' ชม.'}
                </strong>
              </span>
              {columns.map(key => (
                <span key={key} className="workload-cell">
                  <span><i data-stage={key} />{statusLabels[key]}</span>
                  <b data-count={key} data-zero={!s[key]}>{s[key]}</b>
                </span>
              ))}
              {active ? <Check size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
            </button>
          );
        })}
        {!stats.length ? <p className="empty-state">ยังไม่มีข้อมูลสมาชิกในขอบเขตโปรเจคของคุณ</p> : (
          <p className="team-explanation">
            แถบเทียบกับค่าสูงสุดในทีม นับงานทั้งที่รับผิดชอบและร่วมทำ
            {sort === 'hours' ? ' รวมเฉพาะงานค้างที่ระบุชั่วโมง' : ' งานค้างรวมงานเลยกำหนดแล้ว'}
          </p>
        )}
      </section>

      <section className="surface team-tasks" id="team-task-list" aria-labelledby="team-task-heading" tabIndex={-1} ref={taskPanel}>
        <div className="team-heading">
          <div className="team-task-title">
            <h2 id="team-task-heading">
              <ListChecks size={20} aria-hidden />
              {memberId === 'unassigned' ? 'งานที่ยังไม่มอบหมาย' : selected ? 'งานของ ' + selected.user.name : 'งานของทีม'}
            </h2>
            {memberId && <button type="button" onClick={() => setParams({})}><X size={14} aria-hidden />ดูทั้งทีม</button>}
          </div>
          <div role="group" aria-label="แสดงรายการงาน" className="team-modes">
            {(Object.keys(taskFilters) as (keyof typeof taskFilters)[]).map(key => (
              <button type="button" key={key} aria-pressed={mode === key} onClick={() => setMode(key)}>
                {taskFilters[key]} <b>{groups[key].length}</b>
              </button>
            ))}
          </div>
        </div>
        <div className="team-task-grid team-task-head" aria-hidden>
          <span>งานและโปรเจกต์</span><span>สถานะ</span><span>กำหนดส่ง</span><span>ผู้รับผิดชอบ</span>
        </div>
        {list.map(t => {
          const p = projects.get(t.projectId);
          const owner = people.get(t.assigneeId);
          const canAssign = p && currentUser.role !== 'staff' && canEditTask(currentUser, t, p);
          const overdue = isTaskOverdue(t, today);
          return (
            <div className="team-task-grid team-task-row" key={t.id}>
              <button type="button" className="team-task-link" onClick={() => onOpenTaskDetail?.(t.id)}>
                <span>{t.title}</span>
                {p && <small><i style={{ backgroundColor: p.color }} />{p.name}</small>}
              </button>
              <span className="team-task-status"><StatusBadge status={t.status} /></span>
              <time dateTime={t.dueDate} data-overdue={overdue}>
                {overdue ? <Clock3 size={14} aria-label="เลยกำหนด" /> : <CalendarDays size={14} aria-hidden />}
                {formatThaiDateShort(t.dueDate)}
              </time>
              <span className="team-owner">
                {owner && <AvatarCircle avatar={owner.avatar} color={owner.color} size="sm" />}
                {canAssign ? (
                  <select aria-label={'ผู้รับงาน ' + t.title} value={t.assigneeId}
                    onChange={event => void updateTask(t.id, { assigneeId: event.target.value })}>
                    <option value="" disabled>เลือกผู้รับงาน</option>
                    {getAssignableMembers(currentUser, p, visibleTeamUsers).map(user => (
                      <option key={user.id} value={user.id} label={user.name}>มอบหมายให้ {user.name}</option>
                    ))}
                  </select>
                ) : <span className="truncate">{owner?.name ?? (t.assigneeId ? 'มีผู้รับงานแล้ว' : 'ยังไม่มอบหมาย')}</span>}
              </span>
            </div>
          );
        })}
        {!list.length && <p className="empty-state">ไม่มีงานในกลุ่มนี้</p>}
      </section>
    </div>
  );
}
