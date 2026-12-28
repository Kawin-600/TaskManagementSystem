import { usePageMotion } from '../hooks/usePageMotion';
import { useState } from 'react';
import { reviewSender, submittedBy } from '../domain/taskReview';
import { Link } from 'react-router-dom';
import {
  ArrowUpRight,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CheckCheck,
  Circle,
  CircleCheck,
  CircleDashed,
  CircleDot,
  ClipboardCheck,
  Clock3,
  ClockAlert,
  ListChecks,
  Users,
  FolderKanban,
  Folder,
  ChevronRight,
} from 'lucide-react';
import { canApproveOrRejectTask, canCreateProject, participatesInTask } from '../domain/rbac';
import { addDays, calculateDaysBetween, deadlineDates, formatThaiDateShort, getTodayStr, isTaskOverdue, parseDateStr } from '../domain/dates';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { AvatarCircle, getThaiStatusName } from '../components/ui/Badges';
import { WorkspaceSkeleton } from '../components/ui/Loading';
import { SetupChecklist } from '../components/onboarding/SetupChecklist';
import type { Task, TaskStatus } from '../types/models';
import './dashboard.css';

interface DashboardPageProps {
  onOpenTaskDetail: (taskId: string) => void;
  onOpenCreateTask?: (opts?: { projectId?: string; startDate?: string }) => void;
  onOpenCreateProject?: () => void;
}

const TASK_PREVIEW_LIMIT = 5;
const icons = { todo: Circle, in_progress: CircleDot, review: Clock3, completed: CircleCheck };
const statuses = Object.keys(icons) as TaskStatus[];
const urgency = { urgent: 0, high: 1, medium: 2, low: 3 };
const shortDate = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short' });
const byDue = (a: Task, b: Task) =>
  a.dueDate.localeCompare(b.dueDate) || urgency[a.priority] - urgency[b.priority];

export function DashboardPage({ onOpenTaskDetail: open, onOpenCreateProject }: DashboardPageProps) {
  const { currentUser: user } = useAuth();
  const {
    visibleProjects: projects,
    visibleTasks: tasks,
    visibleTeamUsers,
    users,
    isLoading,
  } = useWorkspace();
  const [filter, setFilter] = useState<TaskStatus | null>(null);
  const [day, setDay] = useState(() => getTodayStr());
  const [allReviews, setAllReviews] = useState(false);
  const [ownOnly, setOwnOnly] = useState(false);
  const motion = usePageMotion({
    header: '.dash-greeting',
    cards: '.dash-stat, .dash-panel',
    bars: '.team-bar, .dash-project progress',
  });
  if (!user) return null;
  if (isLoading) return <WorkspaceSkeleton label="กำลังโหลดภาพรวมงาน..." />;
  const today = getTodayStr();
  const mine = tasks.filter((t) => participatesInTask(t, user.id)).sort(byDue);
  const myProjects = projects.filter((p) => p.supervisorId === user.id || p.memberIds.includes(user.id));
  const openTasks = mine.filter((t) => t.status !== 'completed');
  const completion = mine.length ? Math.round((mine.length - openTasks.length) * 100 / mine.length) : 0;
  const overdue = openTasks.filter((t) => isTaskOverdue(t, today));
  const due = openTasks.filter((t) => t.dueDate === today);
  const weekEnd = addDays(today, 7);
  const next = openTasks.filter((t) => t.dueDate > today && t.dueDate <= weekEnd);
  const summaries = [
    {
      id: 'tasks', title: 'งานของฉัน', count: mine.length, icon: ListChecks,
      detail: `เสร็จแล้ว ${mine.length - openTasks.length} งาน`,
      to: '/my-tasks',
    },
    {
      id: 'overdue', title: 'เลยกำหนด', count: overdue.length, icon: ClockAlert,
      detail: overdue.length
        ? `นานสุด ${calculateDaysBetween(overdue[0].dueDate, today) - 1} วัน`
        : 'ไม่มีงานเกินกำหนด',
      to: '/my-tasks?filter=overdue',
    },
    {
      id: 'today', title: 'ครบกำหนดวันนี้', count: due.length, icon: CalendarClock,
      detail: formatThaiDateShort(today),
      to: '/my-tasks?filter=today',
    },
    {
      id: 'week', title: '7 วันถัดไป', count: next.length, icon: CalendarRange,
      detail: `${shortDate.format(parseDateStr(addDays(today, 1)))} – ${shortDate.format(parseDateStr(weekEnd))}`,
      to: '/my-tasks?filter=week',
    },
  ];
  const manager = user.role === 'admin' || user.role === 'supervisor';
  const staff = user.role === 'staff';
  const submitted = tasks.filter((t) => submittedBy(t, user.id));
  const review = tasks.filter((t) => canApproveOrRejectTask(user, t)).sort(byDue);
  const active = filter ?? openTasks[0]?.status ?? (mine.length ? 'completed' : 'todo');
  const shown = mine.filter((t) => t.status === active);
  const dates = deadlineDates(today);
  const deadlines = dates.map(date => ({
    date,
    items: openTasks.filter(task => task.dueDate === date),
  }));
  const upcoming = deadlines.flatMap(({ date, items }) => !day || day === date ? items : []);
  const nextDue = deadlines.find(({ date, items }) => date > today && items.length)?.date;
  const projectsShown = staff || ownOnly ? myProjects : projects;
  const team = visibleTeamUsers
    .map((member) => {
      const open = tasks.filter(t => t.status !== 'completed' && participatesInTask(t, member.id));
      return { member, count: open.length, late: open.filter(t => isTaskOverdue(t, today)).length };
    })
    .sort((a, b) => b.count - a.count);
  const teamMax = team[0]?.count || 1;

  function row(task: Task, checking = false) {
    const Icon = icons[task.status] ?? CircleDashed;
    const project = projects.find(p => p.id === task.projectId);
    const late = isTaskOverdue(task, today);
    return (
      <button key={task.id} data-task-id={task.id} className="dash-row" title={task.title} onClick={() => open(task.id)}>
        <Icon size={18} className={'state-' + task.status} />
        <span className="min-w-0 flex-1">
          <strong className="block truncate">{task.title}</strong>
          <small className="block truncate">
            {project && <i className="project-dot" style={{ background: project.color }} />}
            {checking &&
              (users.find((u) => u.id === reviewSender(task))?.name ?? task.sheetOwner ?? 'ยังไม่มอบหมาย') +
              ' · '}
            {project?.name}
          </small>
        </span>
        <span className={`dash-date ${late ? 'text-rose-700' : ''}`}>
          {late && <span className="dash-late">เลย {calculateDaysBetween(task.dueDate, today) - 1} วัน</span>}
          <time dateTime={task.dueDate}>{task.dueDate === today ? 'วันนี้' : formatThaiDateShort(task.dueDate)}</time>
        </span>
        {checking && <span className="review-action">ตรวจงาน</span>}
      </button>
    );
  }
  return (
    <div ref={motion} className="dash">
      <div className="dash-greeting">
        <div>
          <h1>สวัสดี, {user.name.split(' ')[0]}</h1>
          <p>
            {due.length ? 'วันนี้มีงานครบกำหนด ' + due.length + ' งาน' : 'วันนี้ไม่มีงานครบกำหนด'}
            {manager && (review.length > 0 ? (
              <Link className="review-link" to="/drafts?queue=tasks">
                รอคุณตรวจอีก {review.length} งาน <ArrowUpRight size={14} />
              </Link>
            ) : (
              <Link className="review-link review-done" data-testid="kpi-review" to="/drafts?queue=tasks">
                <CircleCheck size={15} /> ตรวจครบแล้ว <span className="sr-only">รอตรวจ 0 งาน</span>
              </Link>
            ))}
          </p>
        </div>
        <time dateTime={today}>
          <CalendarDays size={16} />
          {parseDateStr(today).toLocaleDateString('th-TH', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </time>
      </div>
      <SetupChecklist
        key={user.id}
        user={user}
        projects={projects}
        tasks={tasks}
        userCount={users.length}
        onCreateProject={onOpenCreateProject}
      />
      <nav className="dash-summary" aria-label="สรุปงานของฉัน">
        {summaries.map(({ id, title, count, icon: Icon, detail, to }) => (
          <Link key={id} data-testid={`kpi-${id}`} className={`dash-stat stat-${id}`} to={to}>
            <span className="stat-title">
              <Icon size={18} aria-hidden />
              {title}
              <ArrowUpRight size={16} aria-hidden />
            </span>
            <span className="stat-value">
              <b className={id === 'overdue' && count ? 'text-rose-700' : undefined}>{count}</b>
              <span className="sr-only">งาน</span>
              <small>{detail}</small>
              {id === 'tasks' && count > 0 && (
                <span className="stat-ring" aria-label={`เสร็จแล้ว ${completion}%`} role="img">
                  <svg viewBox="0 0 40 40" aria-hidden>
                    <circle cx="20" cy="20" r="17" stroke="var(--line)" />
                    <circle data-completion-arc={completion} cx="20" cy="20" r="17" stroke="currentColor" pathLength="100"
                      strokeDasharray={`${completion} 100`} />
                  </svg>
                  {completion}%
                </span>
              )}
            </span>
          </Link>
        ))}
      </nav>
      {manager && review.length > 0 && (
        <section className="dash-panel dash-review" data-testid="kpi-review">
          <h2>
            <ClipboardCheck size={19} /> <span>รอตรวจ</span> <em>{review.length}</em>
            <Link to="/drafts?queue=tasks">
              คิวตรวจงาน <ArrowUpRight size={15} />
            </Link>
          </h2>
          <div className="review-rows">
            {review.slice(0, allReviews ? undefined : 3).map(t => row(t, true))}
          </div>
          {review.length > 3 && (
            <button className="dash-more" aria-expanded={allReviews} onClick={() => setAllReviews(!allReviews)}>
              {allReviews ? 'แสดงน้อยลง' : 'ดูทั้งหมด ' + review.length + ' งาน'}
            </button>
          )}
        </section>
      )}
      <div className="dash-columns">
        <div className="dash-stack">
          <section className="dash-panel dash-tasks">
            <h2>
              <ListChecks size={19} />
              งานของฉัน
              <Link to="/my-tasks">
                ดูทั้งหมด <ArrowUpRight size={15} />
              </Link>
            </h2>
            <div className="dash-tabs" role="group" aria-label="สถานะงานของฉัน">
              {statuses.map(status => {
                const count = mine.filter(t => t.status === status).length;
                const name = getThaiStatusName(status);
                return (
                  <button key={status} aria-label={`${name} (${count})`}
                    aria-pressed={active === status} onClick={() => setFilter(status)}>
                    {name} <span>{count}</span>
                  </button>
                );
              })}
            </div>
            {shown.slice(0, TASK_PREVIEW_LIMIT).map((t) => row(t))}
            {!shown.length && <p className="dash-empty">ไม่มีงานในสถานะนี้</p>}
            {shown.length > TASK_PREVIEW_LIMIT && (
              <Link className="dash-more" to={'/my-tasks?filter=' + active}>
                ดูอีก {shown.length - TASK_PREVIEW_LIMIT} งาน <ChevronRight size={14} />
              </Link>
            )}
            <div className="dash-foot">
              <Link data-testid={!manager ? 'kpi-review' : undefined} to="/my-tasks?filter=submitted">
                <CheckCheck size={16} />
                <span>งานที่ฉันส่งตรวจ</span> {submitted.length}
              </Link>
              <Link to="/checklist">
                เช็กลิสต์ <ArrowUpRight size={14} />
              </Link>
            </div>
          </section>
          {!staff && (
            <section className="dash-panel dash-team">
              <h2>
                <Users size={19} />
                {user.role === 'supervisor' ? 'ภาระงานของทีม' : 'ภาพรวมองค์กร'}
                <Link to="/team">
                  ทีมงาน <ArrowUpRight size={15} />
                </Link>
              </h2>
              <div className="team-key">
                <span>งานที่ยังไม่เสร็จใน {projects.length} โปรเจกต์</span>
                <span><i />ยังไม่เลยกำหนด</span>
                <span><i />เลยกำหนด</span>
              </div>
              {user.role === 'executive' && (
                <p data-testid="org-review" className="mt-3 flex justify-between font-medium">
                  <span>งานรอตรวจทั้งองค์กร</span>
                  {tasks.filter((t) => t.status === 'review').length} งาน
                </p>
              )}
              {team.slice(0, 5).map(({ member, count, late }) => (
                <Link to={'/team?member=' + encodeURIComponent(member.id)} className="dash-progress" key={member.id}>
                  <span className="member-name">
                    <AvatarCircle avatar={member.avatar} color={member.color} size="sm" />
                    <span className="truncate">{member.name}</span>
                  </span>
                  <span className="team-bar" role="img" aria-label={`เลยกำหนด ${late} จาก ${count} งาน`}
                    title={`เลยกำหนด ${late} จาก ${count} งาน`}>
                    <i style={{ width: (count - late) / teamMax * 100 + '%' }} />
                    <i style={{ width: late / teamMax * 100 + '%' }} />
                  </span>
                  <b>{count} งาน</b>
                </Link>
              ))}
              {!team.length && <p className="dash-empty">ยังไม่มีสมาชิกในทีม</p>}
            </section>
          )}
        </div>
        <div className="dash-stack">
          <section className="dash-panel dash-deadlines">
            <h2>
              <CalendarDays size={19} />
              กำหนดส่งของฉัน
              <Link to="/schedule">
                ปฏิทิน <ArrowUpRight size={15} />
              </Link>
            </h2>
            <div className="dash-days">
              {deadlines.map(({ date, items }) => {
                const d = parseDateStr(date);
                const n = items.length;
                return (
                  <button
                    key={date}
                    aria-label={formatThaiDateShort(date) + ' มี ' + n + ' งาน'}
                    aria-current={date === today ? 'date' : undefined}
                    aria-pressed={date === day}
                    onClick={() => setDay(date)}
                  >
                    <span>{['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'][d.getDay()]}</span>
                    <strong>{d.getDate()}</strong>
                    <i>{n > 0 && <span>{n}</span>}</i>
                  </button>
                );
              })}
            </div>
            <div className="dash-period">
              {day ? (day === today ? 'วันนี้ · ' : '') + formatThaiDateShort(day)
                : `${shortDate.format(parseDateStr(today))} – ${shortDate.format(parseDateStr(dates[dates.length - 1]))} · ${upcoming.length} งาน`}
              <button onClick={() => setDay(day ? '' : today)}>{day ? 'ดูทั้งสัปดาห์' : 'กลับมาวันนี้'}</button>
            </div>
            {upcoming.slice(0, 4).map((t) => row(t))}
            {!upcoming.length && (
              <div className="dash-empty">
                <p>{day === today ? 'วันนี้ไม่มีงานครบกำหนด' : 'ไม่มีงานครบกำหนดในช่วงนี้'}</p>
                {day === today && nextDue && (
                  <button className="mt-2 font-medium text-indigo-700 hover:underline" onClick={() => setDay(nextDue)}>
                    ดูวันส่งถัดไป · {formatThaiDateShort(nextDue)} →
                  </button>
                )}
              </div>
            )}
            {upcoming.length > 4 && (
              <Link
                className="dash-more"
                to={'/my-tasks?filter=' + (day === today ? 'today' : day ? 'week&date=' + day : 'deadlines')}
              >
                ดูงานเพิ่มเติม
              </Link>
            )}
          </section>
          <section className="dash-panel dash-projects">
            <h2>
              <FolderKanban size={19} />
              ความคืบหน้าโปรเจกต์
              <Link to="/projects" aria-label="เปิดโปรเจกต์">
                ดูทั้งหมด <ArrowUpRight size={15} />
              </Link>
            </h2>
            {staff ? (
              <Link to="/projects" data-testid="kpi-projects" className="dash-more">
                ของฉัน {myProjects.length} โปรเจกต์
              </Link>
            ) : (
              <button
                data-testid="kpi-projects"
                className="project-scope"
                aria-pressed={ownOnly}
                onClick={() => setOwnOnly(!ownOnly)}
              >
                <span aria-hidden /> เฉพาะของฉัน ({myProjects.length} โปรเจกต์)
              </button>
            )}
            {projectsShown.map((p) => {
              const list = tasks.filter((t) => t.projectId === p.id),
                done = list.filter((t) => t.status === 'completed').length;
              const pct = list.length ? Math.round((done / list.length) * 100) : 0;
              return (
                <Link key={p.id} to={'/projects/' + p.id} className="dash-project">
                  <span className="project-folder" style={{ color: p.color }}>
                    <Folder size={18} aria-hidden />
                  </span>
                  <span className="project-name">{p.name}</span>
                  <b>{pct}%</b>
                  <progress aria-label={p.name} value={pct} max={100} style={{ color: p.color }} />
                  <small>{done}/{list.length} งาน</small>
                </Link>
              );
            })}
            {!projectsShown.length && (
              <div className="dash-empty">
                {!projects.length && staff
                  ? 'กรุณารอหัวหน้างาน (Supervisor) หรือ Admin เพิ่มคุณเข้าโปรเจกต์'
                  : 'ยังไม่มีโปรเจกต์ที่กำลังดำเนินการ'}
                {!projects.length && canCreateProject(user) && onOpenCreateProject && (
                  <button className="btn-secondary mt-3" onClick={onOpenCreateProject}>
                    สร้างโปรเจคแรก
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
