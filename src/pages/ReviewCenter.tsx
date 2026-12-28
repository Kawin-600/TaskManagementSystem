import { usePageMotion } from '../hooks/usePageMotion';
import { useState } from 'react';
import DraftsPage from './DraftsPage';
import { reviewSender } from '../domain/taskReview';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { canApproveOrRejectTask } from '../domain/rbac';
import { formatThaiDateShort } from '../domain/dates';
import { TaskDetailModal } from '../components/modals/TaskDetailModal';
import type { Task } from '../types/models';

function submittedAt(t: Task) {
  const at =
    t.history
      ?.slice()
      .reverse()
      .find((h) => h.changes.includes('status') && h.status === 'review')?.at ??
    t.comments
      .slice()
      .reverse()
      .find((c) => c.text.startsWith('ส่งงานเพื่อตรวจสอบ'))?.createdAt;
  return at ? Date.parse(at) : 0;
}

function Changes({ task }: { task: Task }) {
  const submissions = task.comments.filter((c) => c.text.startsWith('ส่งงานเพื่อตรวจสอบ')).slice(-2);
  if (submissions.length < 2) return null;
  return (
    <details className="surface mb-3 p-3">
      <summary>เทียบผลงานสองครั้งล่าสุด</summary>
      <div className="grid gap-3 py-3 sm:grid-cols-2">
        {submissions.map((c, i) => (
          <div key={c.id} className="break-words">
            <b>{i ? 'ครั้งล่าสุด' : 'ครั้งก่อน'}</b>
            <p className="whitespace-pre-wrap">{c.text.replace(/^ส่งงานเพื่อตรวจสอบ/, '')}</p>
            {c.image && <img src={c.image} alt="ภาพประกอบผลงาน" className="max-h-48" />}
          </div>
        ))}
      </div>
    </details>
  );
}

export function ReviewCenter({ onSaveError }: { onSaveError: (message: string) => void }) {
  const { currentUser } = useAuth();
  const { visibleTasks, visibleProjects, users } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const [selected, select] = useState('');
  const queue = visibleTasks
    .filter((t) => currentUser && canApproveOrRejectTask(currentUser, t))
    .sort((a, b) => submittedAt(a) - submittedAt(b) || a.dueDate.localeCompare(b.dueDate));
  const view = params.get('queue');
  const tab = view === 'tasks' || view === 'jobs' || view === 'sheets' ? view : 'drafts';
  const motion = usePageMotion({ header: ':scope > .view-tabs', fade: ':scope > .grid, :scope > .empty-state', view: tab });
  const active = queue.find((t) => t.id === selected) ?? queue[0];
  return (
    <div ref={motion} className="space-y-4 text-sm">
      <div role="group" aria-label="เลือกรายการรอตรวจ" className="view-tabs w-fit max-sm:grid max-sm:w-full max-sm:grid-cols-2">
        {(['tasks', 'drafts', 'jobs', 'sheets'] as const).map(key => (
          <button
            key={key}
            aria-pressed={tab === key}
            className={'view-tab ' + (tab === key ? 'view-tab-active' : 'view-tab-idle')}
            onClick={() => setParams(key === 'drafts' ? {} : { queue: key })}
          >
            {{ tasks: `งานที่ส่งตรวจ (${queue.length})`, drafts: 'ร่างโครงการ', jobs: 'งานรอผู้รับผิดชอบ', sheets: 'ชีตรออนุมัติ' }[key]}
          </button>
        ))}
      </div>
      {tab !== 'tasks' ? (
        <DraftsPage key={tab} initialTab={tab} onSaveError={onSaveError} />
      ) : !active ? (
        <div className="empty-state">ตรวจงานครบแล้ว</div>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(240px,32%)_minmax(0,1fr)]">
          <ul
            aria-label="คิวงานที่ส่งตรวจ"
            className="surface max-h-60 divide-y overflow-auto lg:max-h-[72dvh]"
          >
            {queue.map((t) => {
              const at = submittedAt(t);
              const sender = reviewSender(t);
              const minutes = Math.max(0, Math.floor((Date.now() - at) / 60000));
              return (
                <li key={t.id}>
                  <button
                    aria-pressed={active.id === t.id}
                    onClick={() => select(t.id)}
                    className="w-full border-l-[3px] border-transparent p-4 text-left aria-pressed:border-indigo-500 hover:bg-slate-50 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-800"
                  >
                    <strong className="block break-words">{t.title}</strong>
                    <span className="block truncate">
                      {users.find((u) => u.id === sender)?.name ?? 'ไม่ระบุผู้ส่ง'} ·{' '}
                      {visibleProjects.find((p) => p.id === t.projectId)?.name}
                    </span>
                    <small className="text-xs text-slate-500">
                      {at
                        ? 'รอ ' + (minutes >= 60 ? Math.floor(minutes / 60) + ' ชม.' : minutes + ' นาที')
                        : 'กำหนดส่ง ' + formatThaiDateShort(t.dueDate)}
                    </small>
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="min-w-0">
            <Changes task={active} />
            <TaskDetailModal
              key={active.id}
              embedded
              taskId={active.id}
              onClose={() => select(queue[(queue.indexOf(active) + 1) % queue.length]?.id ?? '')}
            />
          </div>
        </div>
      )}
    </div>
  );
}
