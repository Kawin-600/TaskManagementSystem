import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Star, Download, FileSpreadsheet, FolderOpen } from 'lucide-react';
import { canCreateProject, canManageProject } from '../domain/rbac';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { Project } from '../types/models';
import { AvatarGroup } from '../components/ui/Badges';
import { Spinner, WorkspaceSkeleton } from '../components/ui/Loading';
import { Modal } from '../components/ui/Modal';
import { ExcelProjectImportModal } from '../components/modals/ExcelProjectImportModal';
import { exportProjectsToExcel } from '../services/excelProjectExport';
import { usePreference } from '../state/usePreference';
import './inbox.css';
import { getTodayStr, formatThaiDateShort, isTaskOverdue } from '../domain/dates';
import { useToast } from '../state/ToastContext';

interface ProjectsOverviewPageProps {
  onOpenCreateProject: () => void;
  onOpenEditProject: (project: Project) => void;
}

export function ProjectsOverviewPage({ onOpenCreateProject, onOpenEditProject }: ProjectsOverviewPageProps) {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const [layout, setLayout] = usePreference('projects.layout', 'กริด');
  const [pins, setPins] = usePreference<string[]>('favorites', []);
  const [templates, setTemplates] = usePreference<string[]>('project.templates', []);
  const [copy, setCopy] = useState<Project | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState('');
  const {
    visibleProjects,
    visibleTasks,
    users,
    deleteProject,
    isLoading,
    createProject,
    updateProject,
    visibleMilestones,
  } = useWorkspace();
  const { showToast } = useToast();
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  if (!currentUser) return null;
  if (isLoading) return <WorkspaceSkeleton label="กำลังโหลดโปรเจค..." />;

  const today = getTodayStr();
  const todayTime = Date.parse(`${today}T00:00:00Z`);
  const isArchived = (project: Project) =>
    project.archived ??
    Boolean(
      project.completedSince && todayTime - Date.parse(`${project.completedSince}T00:00:00Z`) >= 7 * 86400000,
    );
  void now;
  const archivedProjects = visibleProjects.filter(isArchived);
  const displayedProjects = visibleProjects
    .filter((project) => isArchived(project) === showCompleted)
    .sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)));
  const clone = (p: Project) => {
    setName(p.name + ' (สำเนา)');
    setCopy(p);
    setMenu('');
  };

  const handleConfirmDelete = async () => {
    if (!deletingProject) return;
    await deleteProject(deletingProject.id);
    setDeletingProject(null);
  };

  const handleExport = async () => {
    if (visibleProjects.length === 0 || isExporting) return;
    setIsExporting(true);
    try {
      await exportProjectsToExcel(
        visibleProjects,
        visibleTasks,
        users,
        `TaskFlow-projects-${getTodayStr()}.xlsx`,
      );
      showToast(
        `ส่งออก ${visibleProjects.length} โปรเจค และ ${visibleTasks.length} งานเรียบร้อยแล้ว`,
        'success',
      );
    } catch {
      showToast('ส่งออกไฟล์ Excel ไม่สำเร็จ', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="portfolio space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="view-tabs">
          {['กริด', 'ตาราง', 'พอร์ตโฟลิโอ'].map((v) => (
            <button
              key={v}
              className={'view-tab ' + (layout === v ? 'view-tab-active' : 'view-tab-idle')}
              aria-pressed={layout === v}
              onClick={() => setLayout(v)}
            >
              {v}
            </button>
          ))}
        </div>
        {canCreateProject(currentUser) && (
          <div className="flex flex-wrap items-center gap-2">
            <details className="relative">
              <summary className="btn-secondary">เพิ่มเติม</summary>
              <div className="absolute left-0 top-11 z-10 grid min-w-44 gap-2 rounded-xl border bg-white p-2 shadow-lg">
                {visibleProjects
                  .filter((p) => templates.includes(p.id) && canManageProject(currentUser, p))
                  .map((p) => (
                    <button key={p.id} className="btn-secondary" onClick={() => clone(p)}>
                      ใช้แม่แบบ {p.name}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={visibleProjects.length === 0 || isExporting}
                  className="btn-secondary px-3 text-[13px]"
                >
                  {isExporting ? <Spinner /> : <Download className="h-4 w-4" />}
                  <span>{isExporting ? 'กำลังส่งออก...' : 'ส่งออก Excel'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsImportOpen(true)}
                  className="btn-secondary px-3 text-[13px]"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>นำเข้า Excel</span>
                </button>
              </div>
            </details>
            <button type="button" onClick={onOpenCreateProject} className="btn-primary text-[13px]">
              <Plus className="h-4 w-4" />
              <span>สร้างโปรเจคใหม่</span>
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="ประเภทโปรเจค">
        <div className="view-tabs bg-slate-200/70 max-sm:grid max-sm:w-full">
          <button
            type="button"
            onClick={() => setShowCompleted(false)}
            aria-pressed={!showCompleted}
            className={`view-tab ${!showCompleted ? 'view-tab-active' : 'view-tab-idle'}`}
          >
            โปรเจคปัจจุบัน ({visibleProjects.length - archivedProjects.length})
          </button>
          <button
            type="button"
            onClick={() => setShowCompleted(true)}
            aria-pressed={showCompleted}
            className={`view-tab ${showCompleted ? 'view-tab-active' : 'view-tab-idle'}`}
          >
            คลังและโปรเจกต์ที่เสร็จแล้ว ({archivedProjects.length})
          </button>
        </div>
      </div>

      {displayedProjects.length === 0 ? (
        <div className="empty-state py-16">
          <FolderOpen className="h-10 w-10 text-slate-300" />
          {showCompleted ? (
            <>
              <p className="font-semibold text-slate-600">ยังไม่มีโปรเจคที่ดำเนินการเรียบร้อยแล้ว</p>
              <p className="max-w-md text-xs text-slate-500">
                โปรเจคที่ทุกงานเสร็จสิ้นครบเกิน 7 วันจะถูกย้ายมาเก็บไว้ในหน้านี้โดยอัตโนมัติ
              </p>
              <button
                type="button"
                onClick={() => setShowCompleted(false)}
                className="btn-secondary mt-2 text-xs"
              >
                กลับไปดูโปรเจคปัจจุบัน
              </button>
            </>
          ) : canCreateProject(currentUser) ? (
            <>
              <p className="font-semibold text-slate-600">ยังไม่มีโปรเจคปัจจุบันในระบบ</p>
              <p className="max-w-md text-xs text-slate-500">
                สร้างโปรเจคแรกหรือนำเข้าข้อมูลจากไฟล์ Excel เพื่อเริ่มจัดการงานและติดตามความคืบหน้าของทีม
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <button type="button" onClick={onOpenCreateProject} className="btn-primary text-xs">
                  <Plus className="h-4 w-4" />
                  <span>สร้างโปรเจคแรก</span>
                </button>
                <button type="button" onClick={() => setIsImportOpen(true)} className="btn-secondary text-xs">
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>นำเข้า Excel</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold text-slate-600">ยังไม่มีโปรเจคปัจจุบันที่คุณมีสิทธิ์เข้าถึง</p>
              <p className="max-w-md text-xs text-slate-500">
                กรุณารอหัวหน้างาน (Supervisor) หรือ Admin เพิ่มคุณเป็นสมาชิกในโปรเจคก่อน
                จึงจะสามารถเข้าดูและทำงานในโปรเจคได้
              </p>
            </>
          )}
        </div>
      ) : (
        <div
          className={
            layout === 'กริด' ? 'grid gap-4 md:grid-cols-2 xl:grid-cols-3' : 'surface overflow-x-auto'
          }
        >
          {layout !== 'กริด' && (
            <div className="flex min-w-[700px] justify-between border-b p-3 text-xs font-semibold text-slate-500">
              <span>โปรเจกต์และความคืบหน้า</span>
              <span>{layout === 'พอร์ตโฟลิโอ' ? 'กำหนดส่งถัดไป' : 'ภาระงาน'}</span>
              <span>ทีมและการจัดการ</span>
            </div>
          )}
          {displayedProjects.map((p) => {
            const tasks = visibleTasks.filter((t) => t.projectId === p.id);
            const pending = tasks
              .filter((t) => t.status !== 'completed')
              .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
            const late = pending.filter((t) => isTaskOverdue(t, today)).length;
            const review = tasks.filter((t) => t.status === 'review').length;
            const pct = tasks.length ? Math.round(((tasks.length - pending.length) * 100) / tasks.length) : 0;
            const milestones = visibleMilestones
              .filter((m) => m.projectId === p.id && m.progress < 100)
              .sort((a, b) => a.endDate.localeCompare(b.endDate));
            const members = users.filter((u) => p.memberIds.includes(u.id));
            const pin = pins.includes(p.id);
            const template = templates.includes(p.id);
            const grid = layout === 'กริด';
            const manageable = canManageProject(currentUser, p);
            const url = '/projects/' + p.id;
            const planned = tasks.filter((t) => t.dueDate <= today).length;
            return (
              <article
                key={p.id}
                onClick={(e) => {
                  if (!(e.target as Element).closest('a,button')) navigate(url);
                }}
                onContextMenu={(e) => {
                  if (manageable) {
                    e.preventDefault();
                    setMenu(p.id);
                  }
                }}
                className={
                  'group cursor-pointer gap-4 p-4 hover:bg-slate-50 ' +
                  (grid
                    ? 'project-card surface flex flex-col max-sm:gap-3'
                    : 'grid min-w-[700px] grid-cols-[2fr_2fr_1fr_auto] items-center border-b')
                }
              >
                <div className="min-w-0">
                  <Link to={url} className="flex items-center gap-2 break-words font-semibold">
                    <span className="relative grid h-9 w-9 shrink-0 place-items-center" style={{ color: p.color }}>
                      <span className="absolute inset-0 rounded-xl bg-current opacity-10" />
                      <FolderOpen size={20} aria-hidden />
                    </span>
                    <span className="min-w-0">{p.name}</span>
                  </Link>
                  {grid && (
                    <p className="mt-2 line-clamp-2 min-h-10 text-sm text-slate-500 max-sm:hidden">{p.description}</p>
                  )}
                  <div className="mt-3 flex items-center gap-3 text-sm font-semibold tabular-nums">
                    <progress className="h-1.5 min-w-0 flex-1" aria-label={`ความคืบหน้า ${p.name}`} style={{ color: p.color }} value={pct} max={100} />
                    {pct}%
                  </div>
                </div>
                <div className="space-y-1 text-[13px]">
                  <p>
                    {tasks.length ? `เสร็จแล้ว ${tasks.length - pending.length} จาก ${tasks.length} งาน` : 'ยังไม่มีงาน'} {review > 0 && ' · รอตรวจ ' + review}{' '}
                    {late > 0 && <strong className="text-rose-700"> · เลยกำหนด {late}</strong>}
                  </p>
                  {layout === 'พอร์ตโฟลิโอ' && (
                    <>
                      <p>
                        {late ? 'เสี่ยงล่าช้า' : 'ไม่มีงานล่าช้า'} · กำหนดส่ง{' '}
                        {formatThaiDateShort(pending[0]?.dueDate ?? '')}
                      </p>
                      <p>
                        ตามแผน {planned} · เสร็จจริง {tasks.length - pending.length} งาน
                      </p>
                      {milestones[0] && (
                        <p>
                          จุดหมายถัดไป {milestones[0].title} · {formatThaiDateShort(milestones[0].endDate)}
                        </p>
                      )}
                    </>
                  )}
                </div>
                <div className={grid ? 'mt-auto flex items-center gap-2 border-t pt-3' : 'contents'}>
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-slate-500">
                  <AvatarGroup members={members} />
                  <span>
                    {members.length} คน · หัวหน้า {users.find((u) => u.id === p.supervisorId)?.name ?? '—'}
                  </span>
                </div>
                <div className="flex items-center justify-end gap-1">
                  <button
                    className={`rounded-lg p-2 hover:bg-indigo-50 ${pin ? 'text-amber-600' : 'text-slate-500'}`}
                    aria-label={'ปักหมุด ' + p.name}
                    aria-pressed={pin}
                    onClick={() => setPins(pin ? pins.filter((id) => id !== p.id) : [p.id, ...pins])}
                  >
                    <Star size={17} fill={pin ? 'currentColor' : 'none'} />
                  </button>
                  {manageable && (
                    <button
                      aria-label={'จัดการ ' + p.name}
                      aria-expanded={menu === p.id}
                      className="rounded-lg border px-3 py-1"
                      onClick={() => setMenu(menu === p.id ? '' : p.id)}
                    >
                      •••
                    </button>
                  )}
                </div>
                </div>
                {manageable && menu === p.id && (
                  <div className="col-span-full flex flex-wrap gap-3 border-t pt-3 text-[13px]">
                    <button title="แก้ไขโปรเจค" onClick={() => onOpenEditProject(p)}>
                      แก้ไข
                    </button>
                    <button onClick={() => clone(p)}>ทำสำเนา</button>
                    <button
                      onClick={() =>
                        setTemplates(template ? templates.filter((id) => id !== p.id) : [p.id, ...templates])
                      }
                    >
                      {template ? 'เลิกใช้เป็นแม่แบบ' : 'ใช้เป็นแม่แบบ'}
                    </button>
                    <button onClick={() => void updateProject(p.id, { archived: !showCompleted })}>
                      {showCompleted ? 'นำออกจากคลัง' : 'เก็บเข้าคลัง'}
                    </button>
                    <button title="ลบโปรเจค" className="text-rose-700" onClick={() => setDeletingProject(p)}>
                      ลบโปรเจกต์
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <Modal isOpen={!!copy} size="md" title="สร้างจากโปรเจกต์" onClose={() => setCopy(null)}>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!copy || !name.trim() || busy) return;
            setBusy(true);
            const result = await createProject({
              name,
              description: copy.description,
              color: copy.color,
              supervisorId: copy.supervisorId,
              memberIds: copy.memberIds,
              copyFrom: copy.id,
            });
            setBusy(false);
            if (result) {
              setCopy(null);
              navigate('/projects/' + result.id);
            }
          }}
        >
          <p>คัดลอกทีม โครงสร้าง และรายการงาน เริ่มงานใหม่ที่รอดำเนินการโดยไม่มีประวัติเดิม</p>
          <input
            aria-label="ชื่อโปรเจกต์ใหม่"
            className="rounded-lg border p-3"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className="btn-primary"
            disabled={busy || !name.trim() || visibleProjects.some((p) => p.name === name.trim())}
          >
            สร้างโปรเจกต์
          </button>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(deletingProject)}
        onClose={() => setDeletingProject(null)}
        title="ยืนยันการลบโปรเจค"
        size="md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600">
            คุณแน่ใจหรือไม่ว่าต้องการลบโปรเจค{' '}
            <strong className="text-slate-900">{deletingProject?.name}</strong> พร้อมงานทั้งหมดภายในโปรเจคนี้?
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDeletingProject(null)} className="btn-secondary text-xs">
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 px-4 py-2 font-semibold text-white shadow-md shadow-rose-600/25 transition hover:from-rose-500 hover:to-pink-500"
            >
              ลบโปรเจค
            </button>
          </div>
        </div>
      </Modal>

      <ExcelProjectImportModal isOpen={isImportOpen} onClose={() => setIsImportOpen(false)} />
    </div>
  );
}
