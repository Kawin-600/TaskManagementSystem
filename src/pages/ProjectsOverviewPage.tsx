import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, ArrowRight, Trash2, Pencil, Clock, Download, FileSpreadsheet } from 'lucide-react';
import { canCreateProject, canManageProject } from '../domain/rbac';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { Project } from '../types/models';
import { AvatarCircle } from '../components/ui/Badges';
import { Modal } from '../components/ui/Modal';
import { ExcelProjectImportModal } from '../components/modals/ExcelProjectImportModal';
import { exportProjectsToExcel } from '../services/excelProjectExport';
import { getTodayStr } from '../domain/dates';
import { useToast } from '../state/ToastContext';
import { readGoogleSheetLinks } from '../services/googleSheetLinks';

interface ProjectsOverviewPageProps {
  onOpenCreateProject: () => void;
  onOpenEditProject: (project: Project) => void;
}

export function ProjectsOverviewPage({
  onOpenCreateProject,
  onOpenEditProject,
}: ProjectsOverviewPageProps) {
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks, users, deleteProject } = useWorkspace();
  const { showToast } = useToast();
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [automaticImport, setAutomaticImport] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);
  const [previewCompleted, setPreviewCompleted] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!currentUser || !canCreateProject(currentUser)) return;
    const check = () => {
      if (!readGoogleSheetLinks().some((item) => item.synced && item.selected) || isImportOpen) return;
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
      const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
      const today = `${get('year')}-${get('month')}-${get('day')}`;
      if (Number(get('hour')) < 7 || localStorage.getItem('taskflow.googleSheetPreviewDate') === today) return;
      setAutomaticImport(true);
      setIsImportOpen(true);
    };
    check();
    const timer = window.setInterval(check, 60000);
    return () => window.clearInterval(timer);
  }, [currentUser, isImportOpen]);

  if (!currentUser) return null;

  const today = getTodayStr();
  const todayTime = Date.parse(`${today}T00:00:00Z`);
  const isArchived = (project: Project) => Boolean(project.completedSince &&
    (previewCompleted || todayTime - Date.parse(`${project.completedSince}T00:00:00Z`) >= 7 * 86400000));
  void now;
  const archivedProjects = visibleProjects.filter(isArchived);
  const displayedProjects = visibleProjects.filter((project) => isArchived(project) === showCompleted);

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
      showToast(`ส่งออก ${visibleProjects.length} โปรเจค และ ${visibleTasks.length} งานเรียบร้อยแล้ว`, 'success');
    } catch {
      showToast('ส่งออกไฟล์ Excel ไม่สำเร็จ', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="page-hero">
        <div className="relative z-10 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-xl font-bold tracking-tight md:text-2xl">
              โปรเจคทั้งหมด ({visibleProjects.length})
            </h3>
            <p className="mt-1 text-sm text-indigo-100/90">
              คลิกที่โปรเจคเพื่อเข้าสู่พื้นที่ทำงาน Kanban / List / Timeline / Calendar
            </p>
          </div>

          {canCreateProject(currentUser) && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExport}
                disabled={visibleProjects.length === 0 || isExporting}
                className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2 text-xs font-semibold text-white ring-1 ring-white/30 backdrop-blur transition hover:bg-white/25 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                <span>{isExporting ? 'กำลังส่งออก...' : 'ส่งออก Excel'}</span>
              </button>
              <button
                type="button"
                onClick={() => { setAutomaticImport(false); setIsImportOpen(true); }}
                className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2 text-xs font-semibold text-white ring-1 ring-white/30 backdrop-blur transition hover:bg-white/25"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>นำเข้า Excel</span>
              </button>
              <button
                type="button"
                onClick={onOpenCreateProject}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-xs font-semibold text-indigo-700 shadow-lg shadow-indigo-900/20 transition hover:-translate-y-0.5 hover:shadow-xl"
              >
                <Plus className="h-4 w-4" />
                <span>สร้างโปรเจคใหม่</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="ประเภทโปรเจค">
        <div className="inline-flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          <button type="button" onClick={() => setShowCompleted(false)} aria-pressed={!showCompleted} className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${!showCompleted ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            โปรเจคปัจจุบัน ({visibleProjects.length - archivedProjects.length})
          </button>
          <button type="button" onClick={() => setShowCompleted(true)} aria-pressed={showCompleted} className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${showCompleted ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            โปรเจคที่ดำเนินการเรียบร้อยแล้ว ({archivedProjects.length})
          </button>
        </div>
        <button type="button" onClick={() => { setPreviewCompleted((value) => !value); setShowCompleted(true); }} aria-pressed={previewCompleted} className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100">
          {previewCompleted ? 'ปิดโหมดทดลอง' : 'ทดลองแสดงโปรเจคที่เสร็จแล้ว'}
        </button>
      </div>
      {previewCompleted && <p className="rounded-xl border border-amber-200/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-700">โหมดทดลอง: แสดงโปรเจคที่งานเสร็จครบแล้วโดยไม่ต้องรอ 7 วัน ข้อมูลจริงไม่เปลี่ยนแปลง</p>}

      {displayedProjects.length === 0 ? (
        <div className="empty-state py-16">
          {showCompleted ? 'ยังไม่มีโปรเจคที่ดำเนินการเรียบร้อยแล้ว' : 'ยังไม่มีโปรเจคปัจจุบันที่คุณมีสิทธิ์เข้าถึง'}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {displayedProjects.map((project) => {
            const prjTasks = visibleTasks.filter((t) => t.projectId === project.id);
            const doneTasks = prjTasks.filter((t) => t.status === 'completed').length;
            const reviewCount = prjTasks.filter((t) => t.status === 'review').length;
            const pct = prjTasks.length > 0 ? Math.round((doneTasks / prjTasks.length) * 100) : 0;
            const supervisor = users.find((u) => u.id === project.supervisorId);
            const members = users.filter((u) => project.memberIds.includes(u.id));
            const manageable = canManageProject(currentUser, project);

            return (
              <div
                key={project.id}
                className="surface surface-hover group relative flex flex-col overflow-hidden"
              >
                <div className="h-1.5" style={{ backgroundColor: project.color }} />
                <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full opacity-10 blur-2xl transition group-hover:opacity-20" style={{ backgroundColor: project.color }} />

                <div className="flex flex-1 flex-col justify-between space-y-4 p-5">
                  <div>
                    <div className="mb-1.5 flex items-start justify-between gap-2">
                      <Link
                        to={`/projects/${project.id}`}
                        className="text-base font-bold leading-snug tracking-tight text-slate-800 transition hover:text-indigo-600"
                      >
                        {project.name}
                      </Link>
                      {reviewCount > 0 && (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 ring-1 ring-amber-200">
                          <Clock className="h-3 w-3" />
                          รอตรวจ {reviewCount}
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-slate-500">
                      {project.description || 'ไม่มีคำอธิบายเพิ่มเติม'}
                    </p>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs font-medium">
                      <span className="text-slate-500">ความคืบหน้า</span>
                      <span className="font-bold text-slate-800">{pct}%</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 shadow-inner">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: project.color }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500">
                    <div className="flex items-center gap-2">
                      <div className="flex -space-x-1.5">
                        {members.slice(0, 4).map((m) => (
                          <span key={m.id} className="rounded-full ring-2 ring-white">
                            <AvatarCircle avatar={m.avatar} color={m.color} size="xs" />
                          </span>
                        ))}
                      </div>
                      <span className="text-[11px]">
                        หัวหน้า:{' '}
                        <strong className="font-semibold text-slate-700">
                          {supervisor ? supervisor.name.split(' ')[0] : '-'}
                        </strong>
                      </span>
                    </div>
                    <span className="font-medium text-slate-400">{prjTasks.length} งาน</span>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-5 py-3">
                  <Link
                    to={`/projects/${project.id}`}
                    className="group/link inline-flex items-center gap-1.5 rounded-lg px-2 py-1 -ml-2 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50 hover:text-indigo-800"
                  >
                    <span>เข้าสู่ Workspace</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>

                  {manageable && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="แก้ไขโปรเจค"
                        onClick={() => onOpenEditProject(project)}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-indigo-600 hover:shadow-sm"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="ลบโปรเจค"
                        onClick={() => setDeletingProject(project)}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-rose-600 hover:shadow-sm"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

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
            <button
              type="button"
              onClick={() => setDeletingProject(null)}
              className="btn-secondary text-xs"
            >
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

      <ExcelProjectImportModal isOpen={isImportOpen} automatic={automaticImport} onSyncSuccess={() => {
        const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
        const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
        localStorage.setItem('taskflow.googleSheetPreviewDate', `${get('year')}-${get('month')}-${get('day')}`);
      }} onClose={() => setIsImportOpen(false)} />
    </div>
  );
}
