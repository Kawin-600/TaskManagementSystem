import { ProjectOption } from '../ui/ProjectOption';
import { TaskCollaborators } from './TaskCollaborators';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { TaskDates, TaskDescription, TaskOwnerField, TaskPriorityField } from './TaskFields';
import { Check, ChevronDown, FolderKanban, Layers3, RotateCcw, AlertCircle } from 'lucide-react';
import { addDays, getTodayStr } from '../../domain/dates';
import { canCreateTask, canSetTaskPriority, getAssignableMembers } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { TaskPriority } from '../../types/models';
import { Modal } from '../ui/Modal';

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
  const { visibleProjects, users, createTask } = useWorkspace();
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
      headerAccent={selectedProject?.color ?? 'var(--accent)'}
    >
      <form onSubmit={handleSubmit} onChange={() => setFormError(null)} noValidate className="task-editor task-create">
        {restore && (
          <button
            className="task-restore"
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
                }
              } catch {
                setFormError('ไม่สามารถกู้ฉบับร่างได้');
              }
              setRestore(false);
            }}
          >
            <RotateCcw size={15} aria-hidden /> กู้ฉบับร่างล่าสุด
          </button>
        )}
        <div className="task-project-choice">
          <label htmlFor="create-task-project">โปรเจค *</label>
          <div className="task-choice">
            <FolderKanban size={17} color={selectedProject?.color} aria-hidden />
            <select id="create-task-project" value={effectiveProjectId} className="task-input" required
              onChange={event => {
                setProjectId(event.target.value);
                setCollaboratorIds([]);
              }}>
              {visibleProjects.map(p => <ProjectOption key={p.id} project={p} />)}
            </select>
          </div>
        </div>
        <div className="task-create-title">
          <label htmlFor="create-task-title">หัวข้องาน *</label>
          <input id="create-task-title" type="text" value={title} className="task-input" required
            onChange={event => setTitle(event.target.value)} placeholder="เช่น พัฒนาหน้าชำระเงิน" />
        </div>
        <TaskDescription id="create-task-desc" value={description} onChange={setDescription} />
        <div className="task-pair task-assignment">
          <TaskOwnerField id="create-task-assignee" value={effectiveAssigneeId} onChange={setAssigneeId}
            members={assignableMembers} disabled={currentUser.role === 'staff'}
            required={!defaultUnassigned} allowUnassigned={defaultUnassigned && currentUser.role !== 'staff'} />
          <TaskPriorityField id="create-task-priority" value={priority} onChange={setPriority}
            required disabled={!canSetTaskPriority(currentUser)} />
        </div>
        {currentUser.role === 'staff' ? (
          <p className="task-hint">เจ้าหน้าที่สามารถสร้างงานให้ตนเองเท่านั้น</p>
        ) : defaultUnassigned && !effectiveAssigneeId && (
          <p className="task-hint">งานจะอยู่ในคอลัมน์ “ยังไม่มอบหมาย”</p>
        )}
        <TaskDates prefix="create-task" start={startDate} due={dueDate}
          onStart={setStartDate} onDue={setDueDate} />

        <button type="button" className="task-more" aria-expanded={expanded} aria-controls="create-task-options"
          onClick={() => setExpanded(!expanded)}>
          <Layers3 size={16} aria-hidden />
          {currentUser.role !== 'staff' && effectiveAssigneeId && assignableMembers.length > 1
            ? 'ผู้ร่วมงานและหมวดหมู่งาน' : 'หมวดหมู่งาน'}
          <ChevronDown size={16} aria-hidden />
        </button>
        <div id="create-task-options" hidden={!expanded}>
          <TaskCollaborators members={assignableMembers} ownerId={effectiveAssigneeId}
            selected={collaboratorIds} onChange={setCollaboratorIds} />
          <div className="task-pair">
            <div>
              <label htmlFor="create-task-module">Module</label>
              <input id="create-task-module" className="task-input" value={module}
                onChange={event => setModule(event.target.value)} placeholder="เช่น ระบบสมาชิก" />
            </div>
            <div>
              <label htmlFor="create-task-feature">Feature</label>
              <input id="create-task-feature" className="task-input" value={feature}
                onChange={event => setFeature(event.target.value)} placeholder="เช่น สมัครใช้งาน" />
            </div>
          </div>
          <p>ระบบจะสร้าง Milestone ชื่อเดียวกับงานไว้ใน “ยังไม่จัด Phase”</p>
        </div>

        <div className="task-create-footer">
          {formError && <p role="alert" className="task-error"><AlertCircle size={16} aria-hidden />{formError}</p>}
          <button type="button" onClick={onClose} className="btn-secondary">ยกเลิก</button>
          <button type="submit" disabled={creating} aria-busy={creating} className="btn-primary px-5">
            <Check size={16} aria-hidden />{creating ? 'กำลังสร้างงาน…' : 'บันทึกสร้างงาน'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
