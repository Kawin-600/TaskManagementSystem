import { TaskCollaborators } from './TaskCollaborators';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Clock, AlertCircle } from 'lucide-react';
import { addDays, calculateDaysBetween, getTodayStr } from '../../domain/dates';
import { canCreateTask, canSetTaskPriority, getAssignableMembers } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { TaskPriority } from '../../types/models';
import { Modal } from '../ui/Modal';
import { usePreference } from '../../state/usePreference';

interface CreateTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultProjectId?: string;
  defaultStartDate?: string;
  defaultTitle?: string;
  defaultDueDate?: string;
  onCreated?: () => void;
  defaultUnassigned?: boolean;
}

export function CreateTaskModal({
  isOpen,
  onClose,
  defaultProjectId,
  defaultStartDate,
  defaultTitle,
  defaultDueDate,
  onCreated,
  defaultUnassigned = false,
}: CreateTaskModalProps) {
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks, users, createTask } = useWorkspace();
  const [templates] = usePreference<string[]>('task.templates', []);
  const [template, setTemplate] = useState('');
  const source = visibleTasks.find((t) => t.id === template && templates.includes(t.id));
  const draftKey =
    'taskflow.draft.' +
    currentUser?.id +
    '.' +
    (defaultProjectId ?? '') +
    '.' +
    Boolean(defaultUnassigned) +
    (defaultTitle ? '.checklist.' + defaultTitle : '');
  const [restore, setRestore] = useState(false);

  const [projectId, setProjectId] = useState(defaultProjectId ?? '');
  const [title, setTitle] = useState('');
  const [module, setModule] = useState('');
  const [feature, setFeature] = useState('');
  const [description, setDescription] = useState('');
  const [collaboratorIds, setCollaboratorIds] = useState<string[]>([]);
  const [assigneeId, setAssigneeId] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [startDate, setStartDate] = useState(defaultStartDate || getTodayStr());
  const [dueDate, setDueDate] = useState(addDays(defaultStartDate || getTodayStr(), 4));
  const [formError, setFormError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const baseStart =
      defaultStartDate || (defaultDueDate && defaultDueDate < getTodayStr() ? defaultDueDate : getTodayStr());
    setProjectId(defaultProjectId ?? '');
    setTitle(defaultTitle ?? '');
    setExpanded(false);
    setTemplate('');
    try {
      setRestore(!!sessionStorage.getItem(draftKey));
    } catch {
      setRestore(false);
    }
    setModule('');
    setFeature('');
    setDescription('');
    setAssigneeId('');
    setCollaboratorIds([]);
    setPriority('medium');
    setStartDate(baseStart);
    setDueDate(defaultDueDate || addDays(baseStart, 4));
    setFormError(null);
  }, [isOpen, defaultProjectId, defaultStartDate, defaultUnassigned, defaultTitle, defaultDueDate, draftKey]);

  useEffect(() => {
    if (!isOpen || !currentUser || !title.trim()) return;
    const timer = setTimeout(() => {
      try {
        sessionStorage.setItem(
          draftKey,
          JSON.stringify({
            title,
            description,
            module,
            feature,
            priority,
            projectId,
            assigneeId,
            startDate,
            dueDate,
            collaboratorIds,
            template,
          }),
        );
        setRestore(false);
      } catch {
        /* Storage is optional. */
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [
    isOpen,
    currentUser,
    draftKey,
    title,
    description,
    module,
    feature,
    priority,
    projectId,
    assigneeId,
    startDate,
    dueDate,
    collaboratorIds,
    template,
  ]);

  const effectiveProjectId =
    projectId && visibleProjects.some((p) => p.id === projectId) ? projectId : visibleProjects[0]?.id ?? '';

  const selectedProject = useMemo(
    () => visibleProjects.find((p) => p.id === effectiveProjectId),
    [visibleProjects, effectiveProjectId],
  );

  const assignableMembers = useMemo(() => {
    if (!currentUser || !selectedProject) return [];
    return getAssignableMembers(currentUser, selectedProject, users);
  }, [currentUser, selectedProject, users]);

  const effectiveAssigneeId =
    currentUser?.role === 'staff'
      ? currentUser.id
      : assignableMembers.some((u) => u.id === assigneeId)
      ? assigneeId
      : defaultUnassigned
      ? ''
      : assignableMembers[0]?.id ?? '';

  if (!currentUser || !canCreateTask(currentUser)) return null;

  const isInvalidDates = Boolean(startDate && dueDate && dueDate < startDate);
  const durationDays = isInvalidDates ? 0 : calculateDaysBetween(startDate, dueDate);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setFormError(null);

    if (!title.trim()) {
      setFormError('กรุณาระบุหัวข้องาน');
      return;
    }
    if (!effectiveProjectId) {
      setFormError('กรุณาเลือกโปรเจค');
      return;
    }
    if (!startDate || !dueDate) {
      setFormError('กรุณาระบุวันเริ่มต้นและวันกำหนดส่ง');
      return;
    }
    if (dueDate < startDate) {
      setFormError('วันกำหนดส่งต้องไม่น้อยกว่าวันเริ่มต้น');
      return;
    }

    setCreating(true);
    const created = await createTask({
      ...(source && {
        checklist: source.checklist?.map((c) => ({ ...c, done: false })),
        customFields: source.customFields,
        estimate: source.estimate,
      }),
      projectId: effectiveProjectId,
      title: title.trim(),
      module: module.trim(),
      feature: feature.trim(),
      description: description.trim(),
      assigneeId: effectiveAssigneeId,
      collaboratorIds,
      priority,
      startDate,
      dueDate,
    });
    setCreating(false);
    if (created) {
      try {
        sessionStorage.removeItem(draftKey);
      } catch {
        /* Storage is optional. */
      }
      setTitle('');
      onCreated?.();
      onClose();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="สร้างงานใหม่"
      subtitle="กำหนดรายละเอียด ผู้รับผิดชอบ และระยะเวลาดำเนินงาน"
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5 text-xs">
        {restore && (
          <button
            className="btn-secondary"
            type="button"
            onClick={() => {
              try {
                const draft = JSON.parse(sessionStorage.getItem(draftKey) ?? 'null');
                if (draft) {
                  setTitle(draft.title);
                  setExpanded(true);
                  setDescription(draft.description);
                  setModule(draft.module);
                  setFeature(draft.feature);
                  setPriority(draft.priority);
                  setProjectId(draft.projectId);
                  setAssigneeId(draft.assigneeId);
                  setStartDate(draft.startDate);
                  setDueDate(draft.dueDate);
                  setCollaboratorIds(draft.collaboratorIds);
                  setTemplate(draft.template);
                }
              } catch {
                setFormError('ไม่สามารถกู้ฉบับร่างได้');
              }
              setRestore(false);
            }}
          >
            กู้ฉบับร่างล่าสุด
          </button>
        )}
        {templates.length > 0 && (
          <select
            aria-label="แม่แบบงาน"
            className="w-full border p-2"
            value={template}
            onChange={(e) => {
              const t = visibleTasks.find((t) => t.id === e.target.value);
              setTemplate(e.target.value);
              if (t) {
                setTitle(t.title);
                setExpanded(true);
                setDescription(t.description);
                setPriority(t.priority);
                setModule(t.module ?? '');
                setFeature(t.feature ?? '');
              }
            }}
          >
            <option value="">เลือกแม่แบบงาน</option>
            {visibleTasks
              .filter((t) => templates.includes(t.id))
              .map((t) => (
                <option value={t.id} key={t.id}>
                  {t.title}
                </option>
              ))}
          </select>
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

        <div>
          <label htmlFor="create-task-project" className="mb-1.5 block text-xs font-semibold text-slate-700">
            โปรเจค *
          </label>
          <select
            id="create-task-project"
            value={effectiveProjectId}
            onChange={(e) => {
              setProjectId(e.target.value);
              setCollaboratorIds([]);
            }}
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
          >
            {visibleProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="create-task-title" className="mb-1.5 block text-xs font-semibold text-slate-700">
            หัวข้องาน *
          </label>
          <input
            id="create-task-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="เช่น พัฒนาหน้าชำระเงิน"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
          />
        </div>


        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="create-task-assignee"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              {defaultUnassigned ? 'ผู้รับผิดชอบหลัก' : 'ผู้รับผิดชอบหลัก *'}
            </label>
            <select
              id="create-task-assignee"
              value={effectiveAssigneeId}
              disabled={currentUser.role === 'staff'}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
            >
              {defaultUnassigned && currentUser.role !== 'staff' && <option value="">ยังไม่มอบหมาย</option>}
              {assignableMembers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            {defaultUnassigned && (
              <p className="mt-1.5 text-[11px] text-slate-400">งานจะถูกสร้างไว้ในคอลัมน์ “ยังไม่มอบหมาย”</p>
            )}
            {currentUser.role === 'staff' && (
              <p className="mt-1.5 text-[11px] text-slate-400">เจ้าหน้าที่สามารถสร้างงานให้ตนเองเท่านั้น</p>
            )}
          </div>

          <div>
            <label
              htmlFor="create-task-priority"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              ความสำคัญ *
            </label>
            <select
              id="create-task-priority"
              disabled={!canSetTaskPriority(currentUser)}
              value={priority}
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


        <div className="space-y-3 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/80 via-white to-violet-50/60 p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="create-task-start"
                className="mb-1.5 block text-xs font-semibold text-indigo-900"
              >
                วันเริ่มต้น (Start Date) *
              </label>
              <input
                id="create-task-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50"
              />
            </div>
            <div>
              <label htmlFor="create-task-due" className="mb-1.5 block text-xs font-semibold text-indigo-900">
                วันกำหนดส่ง (Due Date) *
              </label>
              <input
                id="create-task-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-xl border border-indigo-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50"
              />
            </div>
          </div>

          <div className="flex items-center justify-between border-t border-indigo-100/80 pt-3 text-xs font-semibold text-indigo-700">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              สรุประยะเวลาทำงาน:
            </span>
            {isInvalidDates ? (
              <span className="rounded-full bg-gradient-to-r from-rose-500 to-pink-500 px-3 py-1 text-[11px] font-semibold text-white shadow-sm shadow-rose-500/30">
                วันกำหนดส่งต้องไม่น้อยกว่าวันเริ่มต้น
              </span>
            ) : (
              <span className="rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-1 text-[11px] font-semibold text-white shadow-sm shadow-indigo-500/30">
                {durationDays} วัน
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          className="btn-secondary"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'ซ่อนรายละเอียดเพิ่มเติม' : 'เพิ่มรายละเอียดและผู้ร่วมงาน'}
        </button>
        <div className={expanded ? 'space-y-4' : 'hidden'}>
          <div>
            <label htmlFor="create-task-module" className="mb-1.5 block text-xs font-semibold text-slate-700">
              Module
            </label>
            <input
              id="create-task-module"
              value={module}
              onChange={(e) => setModule(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
            />
          </div>

          <div>
            <label
              htmlFor="create-task-feature"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              Feature
            </label>
            <input
              id="create-task-feature"
              type="text"
              value={feature}
              onChange={(e) => setFeature(e.target.value)}
              placeholder="เช่น สมัครใช้งาน หรือ หน้าการเงิน"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
            />
          </div>

          <p className="rounded-xl border border-indigo-100 bg-gradient-to-r from-indigo-50 to-violet-50/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-indigo-800">
            เมื่อสร้างงาน ระบบจะสร้าง Milestone ชื่อเดียวกันและวางไว้ใน “ยังไม่จัด Phase” เพื่อให้ย้ายไป Phase
            ที่ต้องการได้ทันที
          </p>

          <div>
            <label htmlFor="create-task-desc" className="mb-1.5 block text-xs font-semibold text-slate-700">
              เพิ่มเติม
            </label>
            <textarea
              id="create-task-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="อธิบายรายละเอียดขอบเขตงาน..."
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
            />
          </div>
        </div>
        <div className={expanded ? '' : 'hidden'}>
          <TaskCollaborators
            members={assignableMembers}
            ownerId={effectiveAssigneeId}
            selected={collaboratorIds}
            onChange={setCollaboratorIds}
          />
        </div>
        <div className="sticky -bottom-5 flex justify-end gap-2.5 border-t border-slate-100 bg-white py-3 sm:-bottom-6">
          <button type="button" onClick={onClose} className="btn-secondary">
            ยกเลิก
          </button>
          <button type="submit" disabled={creating} aria-busy={creating} className="btn-primary px-5">
            {creating ? 'กำลังสร้างงาน…' : 'บันทึกสร้างงาน'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
