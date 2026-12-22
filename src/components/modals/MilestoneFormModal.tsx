import { ProjectOption } from '../ui/ProjectOption';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AlertCircle, Trash2 } from 'lucide-react';
import { Spinner } from '../ui/Loading';
import { addDays, getTodayStr } from '../../domain/dates';
import { canManageMilestones } from '../../domain/rbac';
import { getPhaseCount } from '../../domain/roadmap';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { Milestone } from '../../types/models';
import { Modal } from '../ui/Modal';

interface MilestoneFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  milestone?: Milestone | null;
  defaultProjectId?: string;
  /** Phase to preselect when adding; defaults to a new last phase. */
  defaultPhase?: number;
}

const FIELD_CLASS =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none';

export function MilestoneFormModal({
  isOpen,
  onClose,
  milestone,
  defaultProjectId,
  defaultPhase,
}: MilestoneFormModalProps) {
  const { currentUser } = useAuth();
  const {
    visibleProjects,
    visibleMilestones,
    visibleTasks,
    users,
    createMilestone,
    updateMilestone,
    deleteMilestone,
  } = useWorkspace();
  const datesFromTasks = Boolean(milestone && visibleTasks.some((task) => task.milestoneId === milestone.id));

  const phaseCountOf = (pid: string) =>
    getPhaseCount(visibleMilestones.filter((m) => m.projectId === pid));

  const manageableProjects = useMemo(
    () =>
      currentUser ? visibleProjects.filter((p) => canManageMilestones(currentUser, p)) : [],
    [currentUser, visibleProjects],
  );

  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [phase, setPhase] = useState<number | null>(1);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setIsSaving(false);
    if (milestone) {
      setProjectId(milestone.projectId);
      setTitle(milestone.title);
      setOwnerId(milestone.ownerId);
      setStartDate(milestone.startDate);
      setEndDate(milestone.endDate);
      setPhase(milestone.phase);
    } else {
      const initialProject =
        manageableProjects.find((p) => p.id === defaultProjectId) ?? manageableProjects[0];
      const today = getTodayStr();
      setProjectId(initialProject?.id ?? '');
      setTitle('');
      setOwnerId(initialProject?.supervisorId ?? '');
      setStartDate(today);
      setEndDate(addDays(today, 13));
      const nextPhase = initialProject ? phaseCountOf(initialProject.id) + 1 : 1;
      setPhase(defaultPhase && defaultPhase <= nextPhase ? defaultPhase : nextPhase);
    }
    // Reset only when the modal opens or targets a different milestone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, milestone]);

  if (!currentUser) return null;

  const project = visibleProjects.find((p) => p.id === projectId);
  const ownerOptions = project
    ? users.filter((u) => u.id === project.supervisorId || project.memberIds.includes(u.id))
    : [];

  const existingPhaseCount = projectId ? phaseCountOf(projectId) : 0;
  const phaseOptions = Array.from(
    { length: Math.max(existingPhaseCount + 1, phase ?? 1) },
    (_unused, index) => index + 1,
  );

  const handleProjectChange = (nextProjectId: string) => {
    setProjectId(nextProjectId);
    const next = manageableProjects.find((p) => p.id === nextProjectId);
    const stillValid =
      next && (next.supervisorId === ownerId || next.memberIds.includes(ownerId));
    if (!stillValid) setOwnerId(next?.supervisorId ?? '');
    setPhase(phaseCountOf(nextProjectId) + 1);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!projectId) {
      setFormError('กรุณาเลือกโปรเจค');
      return;
    }
    if (!title.trim()) {
      setFormError('กรุณาระบุชื่อ Milestone');
      return;
    }
    if (!ownerId) {
      setFormError('กรุณาเลือกผู้ดูแล');
      return;
    }
    if (!startDate || !endDate) {
      setFormError('กรุณาระบุวันเริ่มต้นและวันสิ้นสุด');
      return;
    }
    if (endDate < startDate) {
      setFormError('วันสิ้นสุดต้องไม่ก่อนวันเริ่มต้น');
      return;
    }

    setIsSaving(true);
    const payload = {
      title: title.trim(),
      ownerId,
      startDate,
      endDate,
      phase,
    };
    const saved = milestone
      ? await updateMilestone(milestone.id, payload)
      : await createMilestone({ projectId, ...payload, progress: 0 });
    setIsSaving(false);
    if (saved) onClose();
  };

  const handleDelete = async () => {
    if (!milestone) return;
    if (!window.confirm('ยืนยันลบ Milestone นี้และ Task ที่เชื่อมอยู่ทั้งหมดหรือไม่?')) return;
    const ok = await deleteMilestone(milestone.id);
    if (ok) onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title={milestone ? 'แก้ไข Milestone' : 'เพิ่ม Milestone ใหม่'}
      subtitle="กำหนดเฟสงาน ผู้ดูแล และช่วงเวลาของโปรเจค"
      headerAccent={project?.color}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5 text-xs">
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
          <label htmlFor="ms-project" className="mb-1.5 block text-xs font-semibold text-slate-700">
            โปรเจค *
          </label>
          <select
            id="ms-project"
            value={projectId}
            disabled={Boolean(milestone)}
            onChange={(e) => handleProjectChange(e.target.value)}
            className={FIELD_CLASS}
          >
            {milestone && project && !manageableProjects.some((p) => p.id === project.id) && (
              <option value={project.id}>{project.name}</option>
            )}
            {manageableProjects.map((p) => (
              <ProjectOption key={p.id} project={p} />
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="ms-title" className="mb-1.5 block text-xs font-semibold text-slate-700">
            ชื่อ Milestone *
          </label>
          <input
            id="ms-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="เช่น ทดสอบระบบ UAT และเปิดใช้งานจริง"
            className={FIELD_CLASS}
          />
        </div>

        <div>
          <label htmlFor="ms-phase" className="mb-1.5 block text-xs font-semibold text-slate-700">
            Phase
          </label>
          <select
            id="ms-phase"
            value={phase ?? ''}
            onChange={(e) => setPhase(e.target.value ? Number(e.target.value) : null)}
            className={FIELD_CLASS}
          >
            <option value="">ยังไม่จัด Phase</option>
            {phaseOptions.map((n) => (
              <option key={n} value={n}>
                {n > existingPhaseCount ? `Phase ${n} (เปิดใหม่)` : `Phase ${n}`}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="ms-owner" className="mb-1.5 block text-xs font-semibold text-slate-700">
            ผู้ดูแล *
          </label>
          <select
            id="ms-owner"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            className={FIELD_CLASS}
          >
            {ownerOptions.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ms-start" className="mb-1.5 block text-xs font-semibold text-slate-700">
              วันเริ่มต้น *
            </label>
            <input
              id="ms-start"
              type="date"
              value={startDate}
              disabled={datesFromTasks}
              onChange={(e) => setStartDate(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>
          <div>
            <label htmlFor="ms-end" className="mb-1.5 block text-xs font-semibold text-slate-700">
              วันสิ้นสุด *
            </label>
            <input
              id="ms-end"
              type="date"
              value={endDate}
              disabled={datesFromTasks}
              min={startDate || undefined}
              onChange={(e) => setEndDate(e.target.value)}
              className={FIELD_CLASS}
            />
          </div>
        </div>
        {datesFromTasks && <p className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-3.5 py-2.5 text-xs text-indigo-700">วันที่คำนวณจากช่วงวันของ Task ที่เชื่อมกับ Milestone นี้</p>}

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-5">
          {milestone ? (
            <button
              type="button"
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 rounded-xl border border-transparent px-3 py-2 text-sm font-semibold text-rose-600 transition hover:border-rose-200 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              ลบ Milestone
            </button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="btn-primary px-5"
            >
              {isSaving && <Spinner />}
              {milestone ? 'บันทึกการแก้ไข' : 'เพิ่ม Milestone'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
