import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Link2,
  Maximize2,
  Minimize2,
  Pencil,
  Star,
  X,
} from 'lucide-react';
import { usePreference } from '../../state/usePreference';
import { useWorkspace } from '../../state/WorkspaceContext';
import { useAuth } from '../../state/AuthContext';
import { canCreateTask } from '../../domain/rbac';
import type { Task } from '../../types/models';
import './task-panel.css';

type Props = {
  task: Task;
  title: string;
  subtitle?: string;
  onEditTitle?: () => void;
  children: ReactNode;
  onClose: () => void;
  onNavigate?: (id: string) => void;
  onBack?: () => void;
  embedded?: boolean;
};
export function TaskPanel({ task, title, subtitle, onEditTitle, children, onClose, onNavigate, onBack, embedded }: Props) {
  const { visibleTasks, createTask } = useWorkspace();
  const { currentUser } = useAuth();
  const [width, resize] = usePreference('task-panel.width', 560);
  const [templates, setTemplates] = usePreference<string[]>('task.templates', []);
  const [full, setFull] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copy, setCopy] = useState('');
  const frame = useRef<HTMLDivElement>(null);
  const grip = useRef<number | null>(null);
  const template = templates.includes(task.id);
  const tasks = visibleTasks.filter((t) => t.projectId === task.projectId);
  const index = tasks.findIndex((t) => t.id === task.id);
  const clamp = (n: number) => Math.min(1100, Math.max(400, n));
  const go = (i: number) => {
    if (tasks[i]) onNavigate?.(tasks[i].id);
  };
  useEffect(() => {
    const prev = document.activeElement;
    frame.current?.focus({ preventScroll: true });
    return () => {
      if (prev instanceof HTMLElement) prev.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    setCopy('');
    frame.current?.querySelector('.task-panel-content')?.scrollTo?.(0, 0);
  }, [task.id, title]);
  async function copyLink() {
    const url = new URL('/projects/' + encodeURIComponent(task.projectId), location.origin);
    url.searchParams.set('task', task.id);
    try {
      await navigator.clipboard.writeText(url.href);
      setCopy('done');
    } catch {
      setCopy(url.href);
    }
  }
  async function duplicate() {
    setBusy(true);
    const {
      title,
      description,
      projectId,
      assigneeId,
      collaboratorIds,
      priority,
      startDate,
      dueDate,
      module,
      feature,
      checklist,
      customFields,
      estimate,
    } = task;
    const saved = await createTask({
      title: title + ' (สำเนา)',
      description,
      projectId,
      assigneeId,
      collaboratorIds,
      priority,
      startDate,
      dueDate,
      module,
      feature,
      checklist: checklist?.map((c) => ({ ...c, done: false })),
      customFields,
      estimate,
    });
    setBusy(false);
    if (saved) onNavigate?.(saved.id);
  }
  const Size = full ? Minimize2 : Maximize2;
  if (embedded)
    return (
      <section className="surface min-w-0 p-4">
        <h2 className="text-lg font-semibold">{task.title}</h2>
        <p className="mb-4 text-sm text-slate-500">{subtitle}</p>
        {children}
      </section>
    );
  return createPortal(
    <div
      className="task-scrim"
      data-testid="modal-backdrop"
      onClick={(e) => {
        if (e.currentTarget === e.target) onClose();
      }}
    >
      <div
        className="task-panel"
        ref={frame}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{ width: full ? '100%' : clamp(width) }}
        onKeyDown={(e) => {
          if (e.defaultPrevented || e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
            return;
          }
          if (e.key === 'Tab') {
            const items = e.currentTarget.querySelectorAll<HTMLElement>(
              'button:enabled,input:enabled,select:enabled,textarea:enabled,a[href],[tabindex="0"]',
            );
            const visible = Array.from(items).filter((el) => el.getClientRects().length > 0);
            const first = visible[0],
              last = visible[visible.length - 1];
            if (e.shiftKey && (e.target === first || e.target === frame.current)) {
              e.preventDefault();
              last?.focus();
            } else if (!e.shiftKey && e.target === last) {
              e.preventDefault();
              first?.focus();
            }
          }
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            const form = (e.target as HTMLElement).closest('form');
            if (form) {
              e.preventDefault();
              form.requestSubmit();
            }
          }
          if (
            (e.target as HTMLElement).closest('input,select,textarea,[contenteditable=true]') ||
            e.ctrlKey ||
            e.altKey ||
            e.metaKey
          )
            return;
          if (e.key === 'j') go(index + 1);
          if (e.key === 'k') go(index - 1);
        }}
      >
        {!full && (
          <div
            role="separator"
            aria-orientation="vertical"
            tabIndex={0}
            aria-label="ปรับความกว้างรายละเอียดงาน"
            aria-valuenow={width}
            aria-valuemin={400}
            aria-valuemax={1100}
            className="task-panel-grip"
            onPointerDown={(e) => {
              if (!e.button) {
                e.currentTarget.setPointerCapture(e.pointerId);
                grip.current = e.clientX + width;
              }
            }}
            onPointerMove={(e) => {
              if (grip.current !== null && e.currentTarget.hasPointerCapture(e.pointerId))
                resize(clamp(Math.round(grip.current - e.clientX)));
            }}
            onLostPointerCapture={() => (grip.current = null)}
            onKeyDown={(e) => {
              if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
                e.preventDefault();
                resize(clamp(width + (e.key === 'ArrowLeft' ? 16 : -16)));
              }
            }}
          />
        )}
        <div className="panel-tools">
          {onBack && (
            <button aria-label="กลับไปข้อมูลงาน" onClick={onBack}>
              <ArrowLeft />
            </button>
          )}
          {onNavigate && (
            <>
              <button aria-label="งานก่อนหน้า" disabled={index <= 0} onClick={() => go(index - 1)}>
                <ChevronLeft />
              </button>
              <button
                aria-label="งานถัดไป"
                disabled={index >= tasks.length - 1}
                onClick={() => go(index + 1)}
              >
                <ChevronRight />
              </button>
            </>
          )}
          <span className="flex-1" />
          {currentUser && canCreateTask(currentUser) && (
            <>
              <button
                title="เก็บเป็นแม่แบบงาน"
                aria-pressed={template}
                onClick={() =>
                  setTemplates(template ? templates.filter((id) => id !== task.id) : [...templates, task.id])
                }
              >
                <Star fill={template ? 'currentColor' : 'none'} />
              </button>
              <button title="ทำสำเนางาน" disabled={busy} onClick={() => void duplicate()}>
                <Copy />
              </button>
            </>
          )}
          <button title="คัดลอกลิงก์งาน" onClick={() => void copyLink()}>
            {copy === 'done' ? <Check /> : <Link2 />}
          </button>
          <button aria-label={full ? 'ย่อแผง' : 'เต็มหน้าจอ'} onClick={() => setFull(!full)}>
            <Size />
          </button>
          <button aria-label="ปิดหน้าต่าง" onClick={onClose}>
            <X />
          </button>
        </div>
        {copy && copy !== 'done' && (
          <input aria-label="ลิงก์งาน" value={copy} readOnly onFocus={(e) => e.target.select()} />
        )}
        <div className="task-panel-content">
          <h2 className="break-words text-xl font-semibold">
            {onEditTitle ? (
              <button type="button" className="max-w-full text-left hover:text-indigo-700"
                title="แก้ไขชื่องาน" onClick={onEditTitle}>
                {title} <Pencil size={15} aria-hidden className="inline text-slate-500" />
              </button>
            ) : title}
          </h2>
          <p className="mb-4 break-words text-sm text-slate-500">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
