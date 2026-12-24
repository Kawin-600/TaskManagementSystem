import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { AlertCircle, Pipette } from 'lucide-react';
import { PROJECT_COLORS } from '../../config/appConfig';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { Project } from '../../types/models';
import { AvatarCircle, RoleBadge } from '../ui/Badges';
import { Modal } from '../ui/Modal';

// Arrange the editor by hue without changing the import palette's rotation.
const [indigo, emerald, rose, violet, cyan, amber] = PROJECT_COLORS;
const EDITOR_COLORS = [
  rose, '#f97316', amber, '#84cc16', emerald, '#14b8a6', cyan, '#3b82f6', indigo, violet, '#d946ef', '#64748b',
  '#be123c', '#c2410c', '#a16207', '#4d7c0f', '#047857', '#0f766e', '#0e7490', '#1d4ed8', '#3730a3', '#6d28d9', '#a21caf', '#1e293b',
];

function parseHex(value: string) {
  const digits = value.trim().replace(/^#/, '');
  return /^[0-9a-f]{6}$/i.test(digits) ? `#${digits.toLowerCase()}` : null;
}

interface ProjectFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  project?: Project | null;
  onSaved?: (project: Project) => void;
}

export function ProjectFormModal({ isOpen, onClose, project, onSaved }: ProjectFormModalProps) {
  const { currentUser } = useAuth();
  const { users, createProject, updateProject } = useWorkspace();

  const eligibleSupervisors = users.filter(
    (u) => u.role === 'admin' || u.role === 'supervisor' || u.role === 'executive',
  );

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [colorInput, setColorInput] = useState<string>(PROJECT_COLORS[0]);
  const hexField = useRef<HTMLInputElement>(null);
  const color = parseHex(colorInput);
  const savedColor = colorInput === project?.color ? project.color : color;
  const previewColor = color ?? (project && parseHex(project.color)) ?? PROJECT_COLORS[0];
  const [supervisorId, setSupervisorId] = useState('');
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  useLayoutEffect(() => {
    if (!isOpen || !currentUser) return;
    setFormError(null);
    if (project) {
      setName(project.name);
      setDescription(project.description);
      setColorInput(project.color);
      setSupervisorId(project.supervisorId);
      setMemberIds(Array.from(new Set([project.supervisorId, ...project.memberIds])));
    } else {
      const defaultSup =
        currentUser.role === 'supervisor' || currentUser.role === 'admin' || currentUser.role === 'executive'
          ? currentUser.id
          : eligibleSupervisors[0]?.id ?? '';
      setName('');
      setDescription('');
      setColorInput(PROJECT_COLORS[0]);
      setSupervisorId(defaultSup);
      setMemberIds(defaultSup ? [defaultSup] : []);
    }
  }, [isOpen, project, currentUser]);

  if (!currentUser) return null;

  const fallbackSupervisorId =
    project?.supervisorId ??
    (currentUser.role === 'supervisor' || currentUser.role === 'admin' || currentUser.role === 'executive'
      ? currentUser.id
      : eligibleSupervisors[0]?.id ?? '');
  const effectiveSupervisorId = supervisorId || fallbackSupervisorId;

  const handleSupervisorChange = (nextSupId: string) => {
    setSupervisorId(nextSupId);
    setMemberIds((prev) => Array.from(new Set([nextSupId, ...prev])));
  };

  const toggleMember = (userId: string) => {
    if (userId === effectiveSupervisorId) return;
    setMemberIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!name.trim()) {
      setFormError('กรุณาระบุชื่อโปรเจค');
      return;
    }

    if (savedColor === null) {
      hexField.current?.focus();
      return;
    }

    const payload = {
      name: name.trim(),
      description: description.trim(),
      color: savedColor,
      supervisorId: effectiveSupervisorId,
      memberIds: Array.from(new Set([effectiveSupervisorId, ...memberIds])),
    };

    const saved = project
      ? await updateProject(project.id, payload)
      : await createProject(payload);

    if (saved) {
      onSaved?.(saved);
      onClose();
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={project ? 'แก้ไขข้อมูลโปรเจค' : 'สร้างโปรเจคใหม่'}
      headerAccent={previewColor}
      subtitle="กำหนดชื่อ หัวหน้าผู้ดูแล สีประจำโปรเจค และสมาชิกที่เข้าถึงได้"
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
          <label htmlFor="prj-name" className="mb-1.5 block text-xs font-semibold text-slate-700">
            ชื่อโปรเจค *
          </label>
          <input
            id="prj-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="เช่น พัฒนาระบบ ERP คลังสินค้า"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
          />
        </div>

        <div>
          <label htmlFor="prj-desc" className="mb-1.5 block text-xs font-semibold text-slate-700">
            คำอธิบายรายละเอียดโปรเจค
          </label>
          <textarea
            id="prj-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="ระบุเป้าหมายและขอบเขตโปรเจค..."
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
          />
        </div>

        <div>
          <label htmlFor="prj-supervisor" className="mb-1.5 block text-xs font-semibold text-slate-700">
            หัวหน้าผู้ดูแลโปรเจค *
          </label>
          <select
            id="prj-supervisor"
            value={effectiveSupervisorId}
            disabled={currentUser.role === 'supervisor' && !project}
            onChange={(e) => handleSupervisorChange(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-800 shadow-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 disabled:shadow-none"
          >
            {eligibleSupervisors.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="min-w-0">
          <legend className="mb-2 text-xs font-semibold text-slate-700">ธีมสีประจำโปรเจค</legend>
          <div className="grid grid-cols-6 justify-items-center gap-y-2.5 sm:grid-cols-12">
            {EDITOR_COLORS.map((hex) => (
              <input
                key={hex}
                type="radio"
                name="project-theme"
                value={hex}
                checked={color === hex}
                aria-label={`เลือกสี ${hex}`}
                title={hex}
                onChange={() => setColorInput(hex)}
                style={{ backgroundColor: hex }}
                className="theme-swatch"
              />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="relative flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-2.5 font-semibold text-slate-700 focus-within:ring-2 focus-within:ring-indigo-500">
              <span aria-hidden="true" className="h-5 w-5 rounded-md ring-1 ring-inset ring-black/15" style={{ backgroundColor: previewColor }} />
              เลือกสีเอง
              <Pipette aria-hidden="true" size={15} />
              <input
                type="color"
                value={previewColor}
                onChange={(e) => setColorInput(e.target.value)}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              />
            </label>
            <input
              ref={hexField}
              aria-label="รหัสสี HEX"
              aria-invalid={savedColor === null}
              aria-describedby={savedColor === null ? 'prj-color-error' : undefined}
              value={colorInput}
              onChange={(e) => setColorInput(e.target.value)}
              onBlur={() => { if (color && colorInput !== project?.color) setColorInput(color); }}
              placeholder="#4f46e5"
              spellCheck={false}
              className="h-10 w-24 border border-slate-200 bg-white px-2.5 font-mono text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 aria-invalid:border-rose-500"
            />
          </div>
          {savedColor === null && (
            <p id="prj-color-error" className="mt-1.5 text-rose-700">กรอกรหัสสี HEX 6 หลัก เช่น #4f46e5</p>
          )}
        </fieldset>

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-slate-700">
            สมาชิกในโปรเจค (Member-Scoped)
          </span>
          <div className="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-100 bg-slate-50/70">
            {users.map((u) => {
              const isSupervisor = u.id === effectiveSupervisorId;
              const checked = isSupervisor || memberIds.includes(u.id);
              return (
                <label
                  key={u.id}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-2.5 transition-colors hover:bg-white has-[:checked]:bg-indigo-50"
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isSupervisor}
                      onChange={() => toggleMember(u.id)}
                      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-indigo-600 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                    />
                    <AvatarCircle avatar={u.avatar} color={u.color} size="xs" />
                    <span className="font-medium text-slate-800">{u.name}</span>
                  </span>
                  <span className="flex items-center gap-1.5">
                    {isSupervisor && (
                      <span className="rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
                        หัวหน้าโปรเจค
                      </span>
                    )}
                    <RoleBadge role={u.role} />
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-5">
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary"
          >
            ยกเลิก
          </button>
          <button
            type="submit"
            className="btn-primary px-5"
          >
            {project ? 'บันทึกการแก้ไข' : 'บันทึกโปรเจค'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
