import { ProjectOption } from '../components/ui/ProjectOption';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { canEditTask, getAssignableMembers, participatesInTask } from '../domain/rbac';
import { addDays, formatThaiDateShort, getTodayStr, isTaskOverdue } from '../domain/dates';
import { useWorkspace } from '../state/WorkspaceContext';
import { useAuth } from '../state/AuthContext';
import { AvatarCircle, getThaiStatusName } from '../components/ui/Badges';
import type { Task } from '../types/models';
import './inbox.css';

export function TeamWorkloadPage({ onOpenTaskDetail }: { onOpenTaskDetail?: (id: string) => void }) {
  const { visibleTasks, visibleProjects, visibleTeamUsers, updateTask } = useWorkspace();
  const { currentUser } = useAuth();
  const [params, setParams] = useSearchParams();
  const [project, setProject] = useState('');
  const [period, setPeriod] = useState(0);
  const [sort, setSort] = useState<'open' | 'late' | 'hours'>('open');
  const [mode, setMode] = useState('all');
  if (!currentUser) return null;
  const today = getTodayStr();
  const soon = (t: Task) => t.status !== 'completed' && t.dueDate >= today && t.dueDate <= addDays(today, 7);
  const tasks = visibleTasks.filter(
    (t) =>
      (!project || t.projectId === project) &&
      (!period || (t.dueDate >= today && t.dueDate <= addDays(today, period - 1))),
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
  const source = memberId === 'unassigned' ? tasks.filter((t) => !t.assigneeId) : selected?.list ?? tasks;
  const list = source
    .filter((t) => (mode === 'soon' ? soon(t) : mode === 'late' ? isTaskOverdue(t, today) : true))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return (
    <div className="workload space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="กรองโปรเจกต์"
          data-filter
          value={project}
          onChange={(e) => {
            setProject(e.target.value);
            setParams({});
          }}
        >
          <option value="">ทุกโปรเจกต์</option>
          {visibleProjects.map((p) => (
            <ProjectOption key={p.id} project={p} />
          ))}
        </select>
        <select aria-label="ช่วงเวลาภาระงาน" value={period} onChange={(e) => setPeriod(+e.target.value)}>
          <option value={0}>ทุกกำหนดส่ง</option>
          <option value={7}>ครบกำหนดใน 7 วัน</option>
          <option value={30}>ครบกำหนดใน 30 วัน</option>
        </select>
        <select aria-label="เรียงตาม" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="open">งานที่ยังไม่เสร็จ</option>
          <option value="late">งานเลยกำหนด</option>
          <option value="hours">ชั่วโมงประมาณการ</option>
        </select>
        <button
          className="btn-secondary ml-auto"
          onClick={() => {
            setParams({ member: 'unassigned' });
            setMode('all');
          }}
        >
          ยังไม่มอบหมาย ({tasks.filter((t) => !t.assigneeId).length})
        </button>
      </div>
      <div className="surface overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              {[
                'สมาชิก',
                sort === 'hours' ? 'ชั่วโมง' : sort === 'late' ? 'เลยกำหนด' : 'งานค้าง',
                'รับทั้งหมด',
                'รอเริ่ม',
                'กำลังทำ',
                'รอตรวจ',
                'เสร็จ',
                'ล่าช้า',
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stats.map((s) => (
              <tr
                key={s.user.id}
                data-testid={'team-card-' + s.user.id}
                className={memberId === s.user.id ? 'bg-indigo-50' : ''}
              >
                <td>
                  <button
                    aria-pressed={memberId === s.user.id}
                    className="flex items-center gap-2 text-left hover:underline aria-pressed:font-semibold aria-pressed:text-indigo-700"
                    onClick={() => {
                      setParams(memberId === s.user.id ? {} : { member: s.user.id });
                      setMode('all');
                    }}
                  >
                    <AvatarCircle avatar={s.user.avatar} color={s.user.color} size="sm" />
                    <span className="max-w-[32vw] truncate">{s.user.name}</span>
                  </button>
                </td>
                <td>
                  {sort === 'open' ? (
                    <span className="mr-2 inline-flex h-2 w-14 overflow-hidden rounded-full bg-slate-100 sm:w-24 lg:w-32"
                      role="img" aria-label={`รอเริ่ม ${s.todo} กำลังทำ ${s.doing} รอตรวจ ${s.review}`}>
                      <span className="bg-slate-400" style={{ width: s.todo / max * 100 + '%' }} />
                      <span className="bg-indigo-500" style={{ width: s.doing / max * 100 + '%' }} />
                      <span className="bg-amber-500" style={{ width: s.review / max * 100 + '%' }} />
                    </span>
                  ) : <progress className="mr-2 h-2 w-14 sm:w-24 lg:w-32" max={max} value={s[sort]} />}
                  {s[sort]}
                </td>
                <td data-testid="total-tasks">{s.list.length} งาน</td>
                <td>{s.todo}</td>
                <td>{s.doing}</td>
                <td>{s.review}</td>
                <td>{s.done}</td>
                <td className={s.late ? 'font-semibold text-rose-700' : ''}>{s.late}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!stats.length && <p className="empty-state">ยังไม่มีข้อมูลสมาชิกในขอบเขตโปรเจคของคุณ</p>}
      </div>
      <p className="text-xs text-slate-500">
        แถบเปรียบเทียบกับค่าสูงสุดในทีม · นับทั้งผู้รับผิดชอบและผู้ร่วมงาน งานล่าช้ารวมอยู่ในงานค้างแล้ว{' '}
        {sort === 'hours' && ' · รวมชั่วโมงเฉพาะงานค้างที่ระบุค่าประมาณ'}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="section-title">
          {memberId === 'unassigned'
            ? 'งานที่ยังไม่มอบหมาย'
            : selected
            ? 'งานของ ' + selected.user.name
            : 'งานของทีม'}{' '}
          ({list.length})
        </h3>
        {memberId && <button onClick={() => setParams({})}>ดูทั้งทีม</button>}
        <select value={mode} aria-label="แสดงรายการงาน" onChange={(e) => setMode(e.target.value)}>
          <option value="all">ทุกงาน</option>
          <option value="soon">ใกล้ครบกำหนด</option>
          <option value="late">เลยกำหนด</option>
        </select>
      </div>
      <div className="surface divide-y">
        {list.map((t) => {
          const p = visibleProjects.find((pr) => pr.id === t.projectId);
          return (
            <div className="flex flex-wrap items-center gap-3 p-3" key={t.id}>
              <button
                className="min-w-[45%] flex-1 text-left hover:text-indigo-700"
                onClick={() => onOpenTaskDetail?.(t.id)}
              >
                {t.title}
                <small className="block text-slate-500">
                  {p?.name} · {getThaiStatusName(t.status)}
                </small>
              </button>
              <time className={isTaskOverdue(t, today) ? 'text-rose-700' : ''}>
                {formatThaiDateShort(t.dueDate)}
              </time>
              {p && currentUser.role !== 'staff' && canEditTask(currentUser, t, p) && (
                <select
                  aria-label={'ผู้รับงาน ' + t.title}
                  value={t.assigneeId}
                  onChange={(e) => void updateTask(t.id, { assigneeId: e.target.value })}
                >
                  <option value="" disabled>
                    เลือกผู้รับงาน
                  </option>
                  {getAssignableMembers(currentUser, p, visibleTeamUsers).map((u) => (
                    <option key={u.id} value={u.id}>
                      มอบหมายให้ {u.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          );
        })}
        {!list.length && <p className="empty-state">ไม่มีงานในกลุ่มนี้</p>}
      </div>
    </div>
  );
}
