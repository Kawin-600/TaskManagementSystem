import { TaskCollaborators } from './TaskCollaborators';
import { useLayoutEffect, useMemo, useState, type FormEvent } from 'react';
import {
  MessageSquare,
  CalendarDays,
  Send,
  CheckCircle2,
  RotateCcw,
  Trash2,
  Lock,
  AlertCircle,
} from 'lucide-react';
import { calculateDaysBetween, formatThaiDateShort, isTaskOverdue } from '../../domain/dates';
import { tokenizeCommentText } from '../../domain/linkify';
import {
  canApproveOrRejectTask,
  canCommentOnTask,
  canDeleteTask,
  canEditTask,
  canSetTaskPriority,
  getAssignableMembers,
  validateTaskStatusTransition,
} from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { TaskPriority, TaskStatus } from '../../types/models';
import { AvatarCircle, PriorityBadge, StatusBadge } from '../ui/Badges';
import { TaskPanel } from './TaskPanel';
import { TaskExtras } from './TaskExtras';

const statusStyles: Record<TaskStatus, string> = {
  todo: 'border-slate-200 bg-slate-50 text-slate-700',
  in_progress: 'border-amber-200 bg-amber-50 text-amber-900',
  review: 'border-indigo-200 bg-indigo-50 text-indigo-900',
  completed: 'border-emerald-200 bg-emerald-50 text-emerald-900',
};

interface TaskDetailModalProps {
  embedded?: boolean;
  taskId: string | null;
  onNavigate?: (id: string) => void;
  onClose: () => void;
}

export function TaskDetailModal({ taskId, onClose, onNavigate, embedded }: TaskDetailModalProps) {
  const { currentUser } = useAuth();
  const {
    visibleTasks,
    visibleProjects,
    visibleMilestones,
    users,
    updateTask,
    approveTask,
    rejectTask,
    deleteTask,
    addComment,
    submitTask,
    saveCollaboratorDetail,
  } = useWorkspace();

  const task = useMemo(
    () => (taskId ? visibleTasks.find((t) => t.id === taskId) ?? null : null),
    [taskId, visibleTasks],
  );
  const project = useMemo(
    () => (task ? visibleProjects.find((p) => p.id === task.projectId) ?? undefined : undefined),
    [task, visibleProjects],
  );

  const [title, setTitle] = useState('');
  const [module, setModule] = useState('');
  const [feature, setFeature] = useState('');
  const [description, setDescription] = useState('');
  const [milestoneId, setMilestoneId] = useState('');
  const [collaboratorIds, setCollaboratorIds] = useState<string[]>([]);
  const [assigneeId, setAssigneeId] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [commentInput, setCommentInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [submissionText, setSubmissionText] = useState('');
  const [submissionLink, setSubmissionLink] = useState('');
  const [submissionImage, setSubmissionImage] = useState('');
  const [imageName, setImageName] = useState('');
  const [showSubmission, setShowSubmission] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [returnReason, setReturnReason] = useState('');
  const [approving, setApproving] = useState(false);
  const [returning, setReturning] = useState(false);
  const [returnImage, setReturnImage] = useState('');
  const [returnImageName, setReturnImageName] = useState('');
  const [readingReturnImage, setReadingReturnImage] = useState(false);
  const [completedTab, setCompletedTab] = useState<'details' | 'history' | 'comments'>('details');

  const taskIdKey = task?.id ?? null;

  useLayoutEffect(() => {
    if (!task) return;
    setTitle(task.title);
    setShowSubmission(false);
    setModule(task.module ?? '');
    setFeature(task.feature ?? '');
    setDescription(task.description);
    setMilestoneId(task.milestoneId ?? '');
    setAssigneeId(task.assigneeId);
    setCollaboratorIds(task.collaboratorIds ?? []);
    setStatus(task.status);
    setPriority(task.priority);
    setStartDate(task.startDate);
    setDueDate(task.dueDate);
    setCommentInput('');
    setFormError(null);
    setConfirmingDelete(false);
    setSubmissionText('');
    setSubmissionLink('');
    setSubmissionImage('');
    setImageName('');
    setReturnReason('');
    setReturning(false);
    setReturnImage('');
    setReturnImageName('');
    setReadingReturnImage(false);
    setCompletedTab('details');
    // Sync form only when switching to a different task, not when comments reload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskIdKey]);

  if (!task || !currentUser) return null;

  const isStaff = currentUser.role === 'staff';
  const editable = canEditTask(currentUser, task, project);
  const statusEditable = editable && currentUser.role !== 'executive';
  const priorityEditable = editable && canSetTaskPriority(currentUser);
  const datesEditable = editable && currentUser.role !== 'staff';
  const canApprove = canApproveOrRejectTask(currentUser, task, project);
  const deletable = canDeleteTask(currentUser, task, project);
  const commentable = canCommentOnTask(currentUser, task, project);
  const isStaffCompletedLock = currentUser.role === 'staff' && task.status === 'completed';
  const assignable = project ? getAssignableMembers(currentUser, project, users) : users;
  const assigneeOptions = assignable.some((u) => u.id === task.assigneeId)
    ? assignable
    : [...assignable, ...users.filter((u) => u.id === task.assigneeId)];
  const projectMilestones = visibleMilestones.filter((milestone) => milestone.projectId === task.projectId);

  const history = task.comments.filter(
    (comment) => comment.text.startsWith('ส่งงานเพื่อตรวจสอบ') || comment.text.startsWith('ส่งกลับแก้ไข\n'),
  );
  const historySection = history.length > 0 && (
    <section className="space-y-3 border-t border-slate-100 pt-5" aria-label="ประวัติการส่งและตรวจงาน">
      <h4 className="flex items-center gap-2 text-sm font-bold text-slate-800 before:h-4 before:w-1 before:rounded-full before:bg-gradient-to-b before:from-indigo-500 before:to-violet-500 before:content-['']">
        ประวัติการส่งและตรวจงาน
      </h4>
      {history.map((comment, index) => {
        const isReturn = comment.text.startsWith('ส่งกลับแก้ไข\n');
        const round = history
          .slice(0, index + 1)
          .filter((item) => item.text.startsWith('ส่งงานเพื่อตรวจสอบ')).length;
        const details = comment.text.replace(isReturn ? /^ส่งกลับแก้ไข\n/ : /^ส่งงานเพื่อตรวจสอบ\n?/, '');
        return (
          <article
            key={comment.id}
            className={`space-y-2 rounded-2xl border p-3.5 shadow-sm ${
              isReturn
                ? 'border-amber-200/80 bg-gradient-to-br from-amber-50 to-orange-50/50'
                : 'border-slate-100 bg-white'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className={isReturn ? 'text-amber-900' : 'text-indigo-900'}>
                {isReturn ? 'ส่งกลับแก้ไข' : 'ส่งงาน'}
                {round > 0 ? ` · รอบที่ ${round}` : ''}
              </strong>
              <time className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] text-slate-500 ring-1 ring-slate-100">
                {comment.createdAt.replace('T', ' ').slice(0, 16)}
              </time>
            </div>
            <p className="text-xs text-slate-600">
              โดย {users.find((user) => user.id === comment.userId)?.name ?? 'ผู้ใช้งาน'}
            </p>
            {details && (
              <p className="whitespace-pre-wrap break-words text-slate-700">
                {tokenizeCommentText(details).map((segment, segmentIndex) =>
                  segment.type === 'link' ? (
                    <a
                      key={segmentIndex}
                      href={segment.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-indigo-600 underline"
                    >
                      {segment.value}
                    </a>
                  ) : (
                    <span key={segmentIndex}>{segment.value}</span>
                  ),
                )}
              </p>
            )}
            {comment.image && (
              <a href={comment.image} target="_blank" rel="noopener noreferrer">
                <img
                  src={comment.image}
                  alt={isReturn ? 'ภาพประกอบคำแนะนำ' : 'ภาพผลงานที่ส่ง'}
                  className="max-h-48 max-w-full rounded-xl object-contain shadow-sm ring-1 ring-slate-200"
                />
              </a>
            )}
          </article>
        );
      })}
    </section>
  );

  const owner = users.find(u => u.id === task.assigneeId);
  const summary = (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-b pb-4 text-sm text-slate-600">
      <StatusBadge status={task.status} />
      <span className="flex min-w-0 items-center gap-2">
        <AvatarCircle avatar={owner?.avatar ?? '?'} color={owner?.color} size="xs" />
        <span className="truncate">{owner?.name ?? 'ยังไม่มอบหมาย'}</span>
      </span>
      {task.dueDate ? (
        <time className={`flex items-center gap-1.5 ${isTaskOverdue(task) ? 'font-medium text-rose-700' : ''}`} dateTime={task.dueDate}>
          <CalendarDays size={15} aria-hidden /> กำหนดส่ง {formatThaiDateShort(task.dueDate)}
        </time>
      ) : <span>กำหนดส่ง · ยังไม่ระบุ</span>}
    </div>
  );
  const extras = (
    <TaskExtras
      key={task.id}
      task={task}
      editable={editable && task.status !== 'review'}
      planning={editable && !isStaff && task.status !== 'review'}
    />
  );
  const panel = { task, onNavigate, onClose, embedded };
  if (task.status === 'in_progress' && showSubmission) {
    const canSubmit =
      commentable && validateTaskStatusTransition(currentUser, task, 'review', project).allowed;
    const feedback = [...task.comments]
      .reverse()
      .find((comment) => comment.text.startsWith('ส่งกลับแก้ไข\n'));
    const lastSubmissionIndex = task.comments.reduce(
      (last, comment, index) => (comment.text.startsWith('ส่งงานเพื่อตรวจสอบ') ? index : last),
      -1,
    );
    const feedbackIndex = feedback ? task.comments.findIndex((comment) => comment.id === feedback.id) : -1;
    const handleImage = (file?: File) => {
      setSubmissionImage('');
      setImageName('');
      setFormError(null);
      if (!file) return;
      if (
        !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) ||
        file.size > 1024 * 1024
      ) {
        setFormError('กรุณาเลือกภาพ JPG, PNG, WebP หรือ GIF ขนาดไม่เกิน 1 MB');
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setSubmissionImage(reader.result);
          setImageName(file.name);
        }
      };
      reader.onerror = () => setFormError('อ่านไฟล์ภาพไม่สำเร็จ กรุณาลองอีกครั้ง');
      reader.readAsDataURL(file);
    };
    const handleSubmit = async (event: FormEvent) => {
      event.preventDefault();
      if (submitting) return;
      if (!submissionText.trim() && !submissionLink.trim() && !submissionImage) {
        setFormError('กรุณาระบุรายละเอียด ลิงก์ หรือแนบภาพอย่างน้อยหนึ่งรายการ');
        return;
      }
      if (submissionLink.trim()) {
        try {
          const url = new URL(submissionLink.trim());
          if (!['http:', 'https:'].includes(url.protocol)) throw new Error();
        } catch {
          setFormError('กรุณาระบุลิงก์ที่ขึ้นต้นด้วย http:// หรือ https://');
          return;
        }
      }
      setFormError(null);
      setSubmitting(true);
      const text = ['ส่งงานเพื่อตรวจสอบ', submissionText.trim(), submissionLink.trim()]
        .filter(Boolean)
        .join('\n');
      if (await submitTask(task.id, text, submissionImage || undefined)) onClose();
      setSubmitting(false);
    };
    return (
      <TaskPanel
        {...panel}
        onBack={() => setShowSubmission(false)}
        title="ส่งงาน"
        subtitle={`${task.title} · ${project?.name ?? ''}`}
      >
        {canSubmit ? (
          <form onSubmit={handleSubmit} className="space-y-5 text-sm">
            <p className="rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50 to-violet-50/60 px-4 py-3 text-indigo-900">
              ส่งผลงานเพื่อให้ผู้รับผิดชอบตรวจสอบ เมื่อส่งแล้วสถานะจะเปลี่ยนเป็นรอตรวจสอบ
            </p>
            {feedback && feedbackIndex > lastSubmissionIndex && (
              <section className="space-y-2 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50 to-orange-50/60 p-4 text-amber-950 shadow-sm">
                <h4 className="font-bold">งานถูกส่งกลับให้แก้ไข</h4>
                <p className="text-xs">
                  โดย {users.find((user) => user.id === feedback.userId)?.name ?? 'ผู้ตรวจ'} ·{' '}
                  {feedback.createdAt.replace('T', ' ').slice(0, 16)}
                </p>
                <p className="whitespace-pre-wrap break-words">
                  {feedback.text.replace(/^ส่งกลับแก้ไข\n/, '')}
                </p>
                {feedback.image && (
                  <a href={feedback.image} target="_blank" rel="noopener noreferrer">
                    <img
                      src={feedback.image}
                      alt="ภาพประกอบคำแนะนำจากผู้ตรวจ"
                      className="max-h-80 max-w-full rounded-xl object-contain shadow-sm ring-1 ring-slate-200"
                    />
                  </a>
                )}
              </section>
            )}
            {formError && (
              <p
                role="alert"
                className="animate-fade-in rounded-xl border border-rose-200/80 bg-gradient-to-r from-rose-50 to-pink-50/60 px-3.5 py-2.5 font-medium text-rose-700 shadow-sm"
              >
                {formError}
              </p>
            )}
            <div>
              <label
                htmlFor="submission-details"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                รายละเอียดผลงาน
              </label>
              <textarea
                id="submission-details"
                rows={4}
                value={submissionText}
                onChange={(e) => setSubmissionText(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                placeholder="อธิบายผลงานที่ส่ง"
              />
            </div>
            <div>
              <label htmlFor="submission-link" className="mb-1.5 block text-xs font-semibold text-slate-700">
                ลิงก์ผลงาน
              </label>
              <input
                id="submission-link"
                type="url"
                value={submissionLink}
                onChange={(e) => setSubmissionLink(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                placeholder="https://..."
              />
            </div>
            <div>
              <label htmlFor="submission-image" className="mb-1.5 block text-xs font-semibold text-slate-700">
                แนบภาพ
              </label>
              <input
                id="submission-image"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(e) => handleImage(e.target.files?.[0])}
                className="block w-full cursor-pointer text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-xl file:border-0 file:bg-indigo-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-indigo-700 file:transition hover:file:bg-indigo-100"
              />
              <p className="mt-1.5 text-xs text-slate-400">JPG, PNG, WebP หรือ GIF ไม่เกิน 1 MB</p>
              {submissionImage && (
                <img
                  src={submissionImage}
                  alt={`ภาพที่แนบ ${imageName}`}
                  className="mt-3 max-h-48 rounded-xl object-contain shadow-sm ring-1 ring-slate-200"
                />
              )}
            </div>
            {historySection}
            <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-5">
              <button type="button" onClick={onClose} className="btn-secondary">
                ปิด
              </button>
              <button type="submit" disabled={submitting} className="btn-primary px-5">
                {submitting ? 'กำลังส่งงาน...' : 'ส่งงาน'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-5 text-sm">
            <p className="rounded-2xl border border-slate-100 bg-slate-50/70 px-4 py-3 text-slate-600">
              ผู้รับผิดชอบงานสามารถส่งผลงานเพื่อตรวจสอบได้จากหน้านี้
            </p>
            {historySection}
          </div>
        )}
      </TaskPanel>
    );
  }

  const handleSave = async (e?: FormEvent) => {
    e?.preventDefault();
    if (submitting) return;
    setFormError(null);
    if (!editable) return;
    if (!title.trim()) {
      setFormError('กรุณาระบุชื่องาน');
      return;
    }
    if (datesEditable && (!startDate || !dueDate)) {
      setFormError('กรุณาระบุวันเริ่มต้นและวันกำหนดส่ง');
      return;
    }
    if (datesEditable && dueDate < startDate) {
      setFormError('วันกำหนดส่งต้องไม่น้อยกว่าวันเริ่มต้น');
      return;
    }
    const prepareSubmission = task.status === 'in_progress' && (!e || (isStaff && status === 'review'));
    const fields = {
      title: title.trim(),
      module: module.trim(),
      feature: feature.trim(),
      description: description.trim(),
      ...(!isStaff && { milestoneId: milestoneId || null, assigneeId, collaboratorIds }),
      ...(statusEditable && !prepareSubmission && { status }),
      ...(priorityEditable && { priority }),
      ...(datesEditable && { startDate, dueDate }),
    };
    setSubmitting(true);
    try {
      if (prepareSubmission) {
        const dirty = Object.entries(fields).some(([key, value]) => {
          const original =
            task[key as keyof typeof task] ??
            (key === 'collaboratorIds' ? [] : key === 'milestoneId' ? null : '');
          return JSON.stringify(original) !== JSON.stringify(value);
        });
        if (dirty && !(await updateTask(task.id, fields))) return;
        setShowSubmission(true);
      } else if (await updateTask(task.id, fields)) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleApprove = async () => {
    if (approving || returning) return;
    setApproving(true);
    try {
      if (await approveTask(task.id)) onClose();
    } finally {
      setApproving(false);
    }
  };

  const handleReject = async () => {
    if (!returnReason.trim()) {
      setFormError('กรุณาระบุสิ่งที่ต้องแก้ไข');
      return;
    }
    setReturning(true);
    const ok = await rejectTask(task.id, returnReason, returnImage || undefined);
    setReturning(false);
    if (ok) onClose();
  };

  const handleDelete = async () => {
    if (submitting) return;
    setSubmitting(true);
    const rows = Array.from(document.querySelectorAll<HTMLElement>('main [data-task-id]'));
    const animations = rows
      .filter(
        (row) =>
          row.dataset.taskId === task.id &&
          typeof row.animate === 'function' &&
          !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      )
      .map((row) =>
        row.animate(
          [
            { opacity: 1, maxHeight: row.offsetHeight + 'px' },
            { opacity: 0, maxHeight: '0px', paddingBlock: '0px' },
          ],
          { duration: 160, easing: 'ease-in', fill: 'forwards' },
        ),
      );
    const ok = await deleteTask(task.id);
    animations.forEach((animation) => animation.cancel());
    setSubmitting(false);
    if (ok) onClose();
  };

  if (task.status === 'review') {
    const submitted = task.comments.filter(
      (comment) => comment.text.startsWith('ส่งงานเพื่อตรวจสอบ\n') || comment.text === 'ส่งงานเพื่อตรวจสอบ',
    );
    const submissions = submitted.length ? submitted : task.comments;
    const handleReturnImage = (file?: File) => {
      setReturnImage('');
      setReturnImageName('');
      setFormError(null);
      if (!file) return;
      if (
        !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type) ||
        file.size > 1024 * 1024
      ) {
        setFormError('กรุณาเลือกภาพ JPG, PNG, WebP หรือ GIF ขนาดไม่เกิน 1 MB');
        return;
      }
      setReadingReturnImage(true);
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setReturnImage(reader.result);
          setReturnImageName(file.name);
        }
        setReadingReturnImage(false);
      };
      reader.onerror = () => {
        setFormError('อ่านไฟล์ภาพไม่สำเร็จ กรุณาลองอีกครั้ง');
        setReadingReturnImage(false);
      };
      reader.readAsDataURL(file);
    };
    return (
      <TaskPanel {...panel} title="ตรวจสอบงาน" subtitle={embedded ? project?.name : `${task.title} · ${project?.name ?? ''}`}>
        {summary}
        <div className="space-y-5 text-sm">
          <section aria-label="ผลงานที่ส่ง" className="space-y-3">
            <h4 className="flex items-center gap-2 text-sm font-bold text-slate-800 before:h-4 before:w-1 before:rounded-full before:bg-gradient-to-b before:from-indigo-500 before:to-violet-500 before:content-['']">
              ผลงานที่ส่ง
            </h4>
            {submissions.length === 0 ? (
              <p className="empty-state">ยังไม่มีรายละเอียดผลงานที่ส่งผ่านหน้าส่งงาน</p>
            ) : (
              submissions
                .slice()
                .reverse()
                .map((comment) => {
                  const author = users.find((user) => user.id === comment.userId);
                  const details = comment.text.replace(/^ส่งงานเพื่อตรวจสอบ\n?/, '');
                  return (
                    <article
                      key={comment.id}
                      className="space-y-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-card"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 text-xs text-slate-500">
                        <span className="font-semibold text-indigo-700">
                          ส่งโดย {author?.name ?? 'ผู้ใช้งาน'}
                        </span>
                        <time>{comment.createdAt.replace('T', ' ').slice(0, 16)}</time>
                      </div>
                      {details && (
                        <p className="whitespace-pre-wrap break-words text-slate-700">
                          {tokenizeCommentText(details).map((segment, index) =>
                            segment.type === 'link' ? (
                              <a
                                key={index}
                                href={segment.href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-indigo-600 underline"
                              >
                                {segment.value}
                              </a>
                            ) : (
                              <span key={index}>{segment.value}</span>
                            ),
                          )}
                        </p>
                      )}
                      {comment.image && (
                        <a href={comment.image} target="_blank" rel="noopener noreferrer">
                          <img
                            src={comment.image}
                            alt="ภาพผลงานที่ส่ง"
                            className="max-h-80 max-w-full rounded-xl object-contain shadow-sm ring-1 ring-slate-200"
                          />
                        </a>
                      )}
                    </article>
                  );
                })
            )}
          </section>
          {historySection}
          {canApprove && (
            <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
              <label htmlFor="return-reason" className="block text-xs font-semibold text-slate-700">
                สิ่งที่ต้องแก้ไข <span className="font-normal text-slate-500">(จำเป็นเมื่อส่งกลับ)</span>
              </label>
              <textarea
                id="return-reason"
                rows={3}
                value={returnReason}
                onChange={(event) => {
                  setReturnReason(event.target.value);
                  setFormError(null);
                }}
                placeholder="ระบุสิ่งที่ต้องแก้ไขให้ชัดเจน"
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
              />
              <div>
                <label htmlFor="return-image" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  ภาพประกอบคำแนะนำ (ไม่บังคับ)
                </label>
                <input
                  id="return-image"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(event) => handleReturnImage(event.target.files?.[0])}
                  className="block w-full cursor-pointer text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-xl file:border-0 file:bg-indigo-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-indigo-700 file:transition hover:file:bg-indigo-100"
                />
                <p className="mt-1.5 text-xs text-slate-400">JPG, PNG, WebP หรือ GIF ไม่เกิน 1 MB</p>
                {returnImage && (
                  <img
                    src={returnImage}
                    alt={`ภาพประกอบที่แนบ ${returnImageName}`}
                    className="mt-3 max-h-48 max-w-full rounded-xl object-contain shadow-sm ring-1 ring-slate-200"
                  />
                )}
              </div>
              {formError && (
                <p
                  role="alert"
                  className="animate-fade-in rounded-xl border border-rose-200/80 bg-rose-50 px-3.5 py-2.5 font-medium text-rose-700"
                >
                  {formError}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={approving || returning || readingReturnImage}
                  onClick={handleReject}
                  className="inline-flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                  {returning ? 'กำลังส่งกลับ...' : 'ส่งกลับแก้ไข'}
                </button>
                <button
                  type="button"
                  disabled={approving || returning}
                  onClick={handleApprove}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-600/25 transition hover:from-emerald-400 hover:to-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {approving ? 'กำลังอนุมัติ…' : 'อนุมัติงาน'}
                </button>
              </div>
            </div>
          )}
          {extras}
        </div>
      </TaskPanel>
    );
  }

  const handleAddComment = async () => {
    if (!commentInput.trim()) return;
    const ok = await addComment(task.id, commentInput);
    if (ok) setCommentInput('');
  };

  const statusField = (
    <div>
      <label htmlFor="edit-task-status" className="mb-1.5 block text-xs font-semibold text-slate-700">
        สถานะ
      </label>
      <select
        id="edit-task-status"
        value={statusEditable ? status : task.status}
        disabled={!statusEditable}
        onChange={(e) => setStatus(e.target.value as TaskStatus)}
        className={`w-full rounded-xl border px-3.5 py-2.5 text-sm font-semibold shadow-sm outline-none transition focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:opacity-80 ${statusStyles[status]}`}
      >
        <option value="todo">รอดำเนินการ</option>
        <option value="in_progress">กำลังทำ</option>
        <option value="review">รอตรวจสอบ (Review)</option>
        {(!isStaff || task.status === 'completed') && <option value="completed">เสร็จสิ้น</option>}
      </select>
    </div>
  );

  const durationDays =
    startDate && dueDate && dueDate >= startDate ? calculateDaysBetween(startDate, dueDate) : 0;

  return (
    <TaskPanel {...panel} title={task.title} subtitle={project?.name}
      onEditTitle={editable ? () => {
        setCompletedTab('details');
        requestAnimationFrame(() => document.getElementById('edit-task-title')?.focus());
      } : undefined}>
      {summary}
      {task.status === 'in_progress' &&
        commentable &&
        validateTaskStatusTransition(currentUser, task, 'review', project).allowed && (
          <button
            type="button"
            className="btn-primary mb-4"
            disabled={submitting}
            onClick={() => void handleSave()}
          >
            ส่งผลงาน
          </button>
        )}
      {extras}
      <div className="space-y-4 text-xs">
        {task.status === 'completed' && (
          <div
            role="tablist"
            aria-label="ข้อมูลงานที่เสร็จสิ้น"
            className="ml-auto flex w-fit gap-1 rounded-xl bg-slate-100/80 p-1 ring-1 ring-slate-200/60"
          >
            <button
              type="button"
              role="tab"
              aria-selected={completedTab === 'details'}
              onClick={() => setCompletedTab('details')}
              className={`rounded-lg px-4 py-2 font-semibold transition ${
                completedTab === 'details'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-500 hover:bg-white/60 hover:text-slate-700'
              }`}
            >
              ข้อมูลงาน
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={completedTab === 'history'}
              onClick={() => setCompletedTab('history')}
              className={`rounded-lg px-4 py-2 font-semibold transition ${
                completedTab === 'history'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-500 hover:bg-white/60 hover:text-slate-700'
              }`}
            >
              ประวัติการทำงาน
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={completedTab === 'comments'}
              onClick={() => setCompletedTab('comments')}
              className={`rounded-lg px-4 py-2 font-semibold transition ${
                completedTab === 'comments'
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-500 hover:bg-white/60 hover:text-slate-700'
              }`}
            >
              ความคิดเห็น
            </button>
          </div>
        )}
        {task.status === 'completed' && completedTab === 'history' && (
          <div role="tabpanel">
            {historySection || <p className="empty-state">ยังไม่มีประวัติการส่งและตรวจงาน</p>}
          </div>
        )}
        {(task.status !== 'completed' || completedTab === 'details') && (
          <>
            {isStaffCompletedLock && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50 to-teal-50/60 px-4 py-3 text-emerald-800">
                <Lock className="h-4 w-4 shrink-0 text-emerald-600" />
                <span>
                  งานนี้ได้รับการอนุมัติเสร็จสิ้นแล้ว หากต้องการแก้ไขโปรดแจ้งหัวหน้างานหรือ Admin
                  เพื่อเปิดงานใหม่
                </span>
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="flex animate-fade-in items-center gap-2.5 rounded-xl border border-rose-200/80 bg-gradient-to-r from-rose-50 to-pink-50/60 px-3.5 py-2.5 text-sm font-medium text-rose-700 shadow-sm"
              >
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSave} noValidate className="space-y-4">
              <section
                aria-label="ข้อมูลงาน"
                className="space-y-3 rounded-2xl border border-slate-100 bg-white p-4 shadow-card"
              >
                <div>
                  <label
                    htmlFor="edit-task-title"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    ชื่องาน *
                  </label>
                  <input
                    id="edit-task-title"
                    type="text"
                    value={title}
                    disabled={!editable}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-task-module"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Module
                  </label>
                  <input
                    id="edit-task-module"
                    value={module}
                    disabled={!editable}
                    onChange={(e) => setModule(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="edit-task-feature"
                    className="mb-1.5 block text-xs font-semibold text-slate-700"
                  >
                    Feature
                  </label>
                  <input
                    id="edit-task-feature"
                    type="text"
                    value={feature}
                    disabled={!editable}
                    onChange={(e) => setFeature(e.target.value)}
                    placeholder="เช่น สมัครใช้งาน หรือ หน้าการเงิน"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                  />
                </div>

                {!isStaff && (
                  <div>
                    <label
                      htmlFor="edit-task-milestone"
                      className="mb-1.5 block text-xs font-semibold text-slate-700"
                    >
                      Milestone (ไม่บังคับ)
                    </label>
                    <select
                      id="edit-task-milestone"
                      value={
                        projectMilestones.some((milestone) => milestone.id === milestoneId) ? milestoneId : ''
                      }
                      disabled={!editable}
                      onChange={(e) => setMilestoneId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                    >
                      <option value="">ไม่เชื่อมกับ Milestone</option>
                      {projectMilestones.map((milestone) => (
                        <option key={milestone.id} value={milestone.id}>
                          {milestone.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </section>

              {isStaff ? (
                <section
                  aria-label="สรุปงาน"
                  className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card"
                >
                  <div className="grid items-center gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_11rem]">
                    <dl className="flex flex-wrap items-center gap-x-6 gap-y-3">
                      <div>
                        <dt className="font-medium text-slate-600">ความสำคัญ</dt>
                        <dd className="mt-1">
                          <PriorityBadge priority={task.priority} />
                        </dd>
                      </div>
                    </dl>
                    {statusField}
                  </div>
                  {!!task.collaboratorIds?.length && (
                    <div className="space-y-1 border-t border-slate-100 bg-slate-50/70 px-4 py-3 leading-relaxed text-slate-600">

                      <p>
                        ผู้ร่วมงาน ·{' '}
                        {users
                          .filter((u) => task.collaboratorIds?.includes(u.id))
                          .map((u) => u.name)
                          .join(', ')}
                      </p>
                    </div>
                  )}
                </section>
              ) : (
                <fieldset className="space-y-3 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 via-white to-violet-50/50 px-4 pb-4">
                  <legend className="rounded-full bg-white px-3 py-0.5 text-sm font-bold text-indigo-900 shadow-sm ring-1 ring-indigo-100">
                    แผนการดำเนินงาน
                  </legend>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <label
                        htmlFor="edit-task-assignee"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        ผู้รับผิดชอบหลัก
                      </label>
                      <select
                        id="edit-task-assignee"
                        value={assigneeId}
                        disabled={!editable || currentUser.role === 'staff'}
                        onChange={(e) => setAssigneeId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                      >
                        <option value="">ยังไม่มอบหมาย</option>
                        {assigneeOptions.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {statusField}

                    <div>
                      <label
                        htmlFor="edit-task-priority"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        ความสำคัญ
                      </label>
                      <select
                        id="edit-task-priority"
                        value={priorityEditable ? priority : task.priority}
                        disabled={!priorityEditable}
                        onChange={(e) => setPriority(e.target.value as TaskPriority)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                      >
                        <option value="low">ต่ำ</option>
                        <option value="medium">ปานกลาง</option>
                        <option value="high">สูง</option>
                        <option value="urgent">ด่วนที่สุด</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="edit-task-start"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        วันเริ่มต้น
                      </label>
                      <input
                        id="edit-task-start"
                        type="date"
                        value={startDate}
                        disabled={!datesEditable}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="edit-task-due"
                        className="mb-1.5 block text-xs font-semibold text-slate-700"
                      >
                        {isTaskOverdue({ dueDate, status }) && (
                          <span className="mr-2 rounded-full bg-rose-100 px-2 py-0.5 text-rose-700 ring-1 ring-rose-200">
                            เลยกำหนด
                          </span>
                        )}
                        วันกำหนดส่ง {durationDays > 0 ? `(${durationDays} วัน)` : ''}
                      </label>
                      <input
                        id="edit-task-due"
                        type="date"
                        value={dueDate}
                        disabled={!datesEditable}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                      />
                    </div>
                  </div>

                  <TaskCollaborators
                    members={assignable}
                    ownerId={assigneeId}
                    selected={collaboratorIds}
                    onChange={setCollaboratorIds}
                  />
                </fieldset>
              )}

              <div>
                <label htmlFor="edit-task-desc" className="mb-1.5 block text-xs font-semibold text-slate-700">
                  เพิ่มเติม
                </label>
                <textarea
                  id="edit-task-desc"
                  rows={2}
                  value={description}
                  disabled={!editable}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
                />
              </div>

              {canApprove && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200/80 bg-gradient-to-r from-amber-50 to-orange-50/60 p-4 shadow-sm">
                  <div>
                    <p className="font-bold text-amber-900">งานนี้อยู่ระหว่างรอการอนุมัติ</p>
                    <p className="text-[11px] text-amber-700">ตรวจสอบผลงานและเลือกการอนุมัติได้ทันที</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleApprove}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 px-3.5 py-2 font-semibold text-white shadow-md shadow-emerald-600/25 transition hover:from-emerald-400 hover:to-teal-500"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>อนุมัติงาน</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleReject}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 px-3.5 py-2 font-semibold text-white shadow-md shadow-rose-600/25 transition hover:from-rose-400 hover:to-pink-500"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>ส่งกลับแก้ไข</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Footer Save / Delete */}
              {(!isStaff || editable) && (
                <div className="flex items-center justify-between border-t border-slate-100 pt-5">
                  {deletable ? (
                    confirmingDelete ? (
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-rose-600">
                          ยืนยันลบงานนี้?
                          {task.milestoneId && ' Milestone ที่เชื่อมอยู่จะถูกลบไปพร้อมกัน'}
                        </span>
                        <button
                          type="button"
                          onClick={handleDelete}
                          className="rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 px-3 py-1.5 font-semibold text-white shadow-sm shadow-rose-600/25 transition hover:from-rose-400 hover:to-pink-500"
                        >
                          ลบเลย
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmingDelete(false)}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-slate-50"
                        >
                          ยกเลิก
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 font-semibold text-rose-600 transition hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>ลบงานนี้</span>
                      </button>
                    )
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-2">
                    {!isStaff && (
                      <button type="button" onClick={onClose} className="btn-secondary">
                        ปิด
                      </button>
                    )}
                    {editable && (
                      <button type="submit" disabled={submitting} aria-busy={submitting} className="btn-primary px-5">
                        {submitting ? 'กำลังบันทึก…' : 'บันทึกการแก้ไข'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </form>

            {/* Comments Section */}
            {!!task.collaboratorIds?.length && (
              <section className="space-y-3 border-t border-slate-100 pt-5">
                <h4 className="flex items-center gap-2 text-sm font-bold text-slate-800 before:h-4 before:w-1 before:rounded-full before:bg-gradient-to-b before:from-indigo-500 before:to-violet-500 before:content-['']">
                  รายละเอียดเพิ่มเติมของผู้ร่วมงาน
                </h4>
                {task.collaboratorIds.map((id) => {
                  const detail = task.collaboratorDetails?.[id] ?? '';
                  const name = users.find((user) => user.id === id)?.name ?? id;
                  return id === currentUser.id && task.status !== 'completed' ? (
                    <form
                      key={task.id + id}
                      className="space-y-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const value = new FormData(event.currentTarget).get('detail');
                        if (typeof value === 'string') void saveCollaboratorDetail(task.id, value);
                      }}
                    >
                      <label
                        htmlFor="collaborator-detail"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        รายละเอียดเพิ่มเติมของฉัน
                      </label>
                      <textarea
                        id="collaborator-detail"
                        name="detail"
                        defaultValue={detail}
                        rows={3}
                        placeholder="ระบุส่วนที่รับผิดชอบและความคืบหน้า"
                        className="block w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                      />
                      <button type="submit" className="btn-primary px-5">
                        บันทึกรายละเอียดของฉัน
                      </button>
                    </form>
                  ) : (
                    <div key={id} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5">
                      <p className="font-semibold text-slate-800">{name}</p>
                      <p className="mt-1 whitespace-pre-wrap break-words text-slate-600">
                        {detail || 'ยังไม่ได้ระบุรายละเอียด'}
                      </p>
                    </div>
                  );
                })}
              </section>
            )}
          </>
        )}
        {(task.status !== 'completed' || completedTab !== 'history') && (
          <div className="space-y-3 border-t border-slate-100 pt-5">
            <h4 className="flex items-center gap-2 text-sm font-bold text-slate-800">
              <span
                aria-hidden="true"
                className="icon-chip h-7 w-7 rounded-lg bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100"
              >
                <MessageSquare className="h-4 w-4" />
              </span>
              <span>ความคิดเห็น</span>
            </h4>

            <div className="max-h-64 space-y-3 overflow-y-auto rounded-2xl border border-slate-100 bg-gradient-to-b from-slate-50/80 to-slate-50/30 p-3">
              {task.comments.length === 0 ? (
                <p className="py-6 text-center text-slate-400">ยังไม่มีความคิดเห็น</p>
              ) : (
                task.comments.map((comment) => {
                  const author = users.find((u) => u.id === comment.userId);
                  const segments = tokenizeCommentText(comment.text);
                  return (
                    <div
                      key={comment.id}
                      className="animate-fade-up space-y-1.5 rounded-2xl rounded-tl-md border border-slate-100 bg-white p-3 shadow-sm"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <AvatarCircle avatar={author?.avatar ?? '?'} color={author?.color} size="xs" />
                          <span className="font-semibold text-slate-800">{author?.name ?? 'ผู้ใช้งาน'}</span>
                        </div>
                        <span className="text-[10px] font-medium text-slate-400">
                          {comment.createdAt.replace('T', ' ').slice(0, 16)}
                        </span>
                      </div>
                      <p className="break-words pl-7 leading-relaxed text-slate-700">
                        {segments.map((seg, idx) =>
                          seg.type === 'link' ? (
                            <a
                              key={idx}
                              href={seg.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-medium text-indigo-600 underline hover:text-indigo-800"
                            >
                              {seg.value}
                            </a>
                          ) : (
                            <span key={idx}>{seg.value}</span>
                          ),
                        )}
                      </p>
                      {comment.image && (
                        <a href={comment.image} target="_blank" rel="noopener noreferrer">
                          <img
                            src={comment.image}
                            alt="ภาพประกอบการส่งงาน"
                            className="ml-7 mt-2 max-h-48 max-w-full rounded-xl object-contain shadow-sm ring-1 ring-slate-200"
                          />
                        </a>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {commentable && /@[^@]*$/.test(commentInput) && (
              <div className="flex flex-wrap gap-2">
                {assignable
                  .filter(
                    (u) =>
                      u.id !== currentUser.id &&
                      u.name.toLowerCase().includes(commentInput.split('@').pop()!.toLowerCase()),
                  )
                  .slice(0, 6)
                  .map((u) => (
                    <button
                      key={u.id}
                      className="btn-secondary"
                      onClick={() =>
                        setCommentInput(
                          commentInput.slice(0, commentInput.lastIndexOf('@')) + '@' + u.name + ' ',
                        )
                      }
                    >
                      @{u.name}
                    </button>
                  ))}
              </div>
            )}
            {commentable && (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddComment();
                    }
                  }}
                  placeholder="พิมพ์ข้อความหรือวางลิงก์ส่งงาน (https://...)..."
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100"
                />
                <button type="button" onClick={handleAddComment} className="btn-primary py-2.5">
                  <Send className="h-3.5 w-3.5" />
                  <span>ส่ง</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </TaskPanel>
  );
}
