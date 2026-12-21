import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Circle, Rocket, X } from 'lucide-react';
import type { Project, Task, User } from '../../types/models';
import {
  getOnboardingSteps,
  hasSavedNotificationPreferences,
  ONBOARDING_UPDATED_EVENT,
  readOnboardingState,
  updateOnboardingState,
  type OnboardingStorageState,
} from '../../domain/onboarding';

export interface SetupChecklistProps {
  user: User;
  projects: Project[];
  tasks: Task[];
  userCount?: number;
  onCreateProject?: () => void;
}

export function SetupChecklist({
  user,
  projects,
  tasks,
  userCount,
  onCreateProject,
}: SetupChecklistProps) {
  const [storageState, setStorageState] = useState<OnboardingStorageState>(() =>
    readOnboardingState(user.id),
  );

  useEffect(() => {
    setStorageState(readOnboardingState(user.id));

    const handleUpdate = () => {
      setStorageState(readOnboardingState(user.id));
    };

    window.addEventListener(ONBOARDING_UPDATED_EVENT, handleUpdate);
    window.addEventListener('taskflow:telegram-preferences', handleUpdate);
    return () => {
      window.removeEventListener(ONBOARDING_UPDATED_EVENT, handleUpdate);
      window.removeEventListener('taskflow:telegram-preferences', handleUpdate);
    };
  }, [user.id]);

  const notificationsConnected = Boolean(
    storageState.notificationsConnected || hasSavedNotificationPreferences(user.id),
  );

  const steps = getOnboardingSteps(user, projects, tasks, {
    userCount,
    notificationsConnected,
    visitedMyTasks: storageState.visitedMyTasks,
  });

  const [showCompleted, setShowCompleted] = useState(false);
  const pending = steps.filter((step) => !step.done);
  const completedCount = steps.filter((step) => step.done).length;
  const totalCount = steps.length;
  const allDone = totalCount > 0 && completedCount === totalCount;

  if (storageState.dismissed || allDone || totalCount === 0) {
    return null;
  }

  const progressPct = Math.round((completedCount / totalCount) * 100);

  const handleDismiss = () => {
    const next = updateOnboardingState(user.id, { dismissed: true });
    setStorageState(next);
  };

  return (
    <section
      data-testid="setup-checklist"
      aria-label="รายการเริ่มต้นใช้งาน"
      className="surface min-w-0 p-4 md:p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="icon-chip hidden bg-indigo-50 text-indigo-600 sm:inline-flex">
            <Rocket className="h-5 w-5" />
          </span>
          <div>
            <h3 className="text-base font-bold text-slate-800">เริ่มต้นใช้งาน TaskFlow Pro</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              เสร็จแล้ว {completedCount} จาก {totalCount} ขั้นตอน
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 sm:inline">
            {progressPct}%
          </span>
          <button
            type="button"
            onClick={handleDismiss}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
          >
            <X className="h-3.5 w-3.5" />
            <span>ซ่อน</span>
          </button>
        </div>
      </div>

      <div
        role="progressbar"
        aria-label="ความคืบหน้าการเริ่มต้นใช้งาน"
        aria-valuenow={progressPct}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <ul className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {(showCompleted ? steps : pending).map((step) => (
          <li
            key={step.id}
            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition ${
              step.done
                ? 'border-emerald-100 bg-emerald-50/40'
                : step === pending[0]
                ? 'border-indigo-200 bg-indigo-50/60'
                : 'border-slate-100 bg-slate-50/70 hover:border-indigo-200 hover:bg-white'
            }`}
          >
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              {step.done ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <Circle className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
              )}
              <div className="min-w-0">
                <p
                  className={`text-sm font-semibold ${
                    step.done ? 'text-slate-500 line-through' : 'text-slate-800'
                  }`}
                >
                  {step.label}
                </p>
                {step.description && (
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                    {step.description}
                  </p>
                )}
              </div>
            </div>

            {step.done ? (
              <span className="shrink-0 rounded-full bg-emerald-100/80 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                เสร็จแล้ว
              </span>
            ) : step.id === 'create-project' && onCreateProject ? (
              <button
                type="button"
                onClick={onCreateProject}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <span>ดำเนินการ</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : step.href ? (
              <Link
                to={step.href}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
              >
                <span>ดำเนินการ</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      {completedCount > 0 && (
        <button className="mt-2 py-1 text-sm text-slate-600 hover:text-indigo-700" aria-expanded={showCompleted}
          onClick={() => setShowCompleted(!showCompleted)}>
          {showCompleted ? 'ซ่อน' : 'แสดง'}ขั้นตอนที่เสร็จแล้ว ({completedCount})
        </button>
      )}
    </section>
  );
}
