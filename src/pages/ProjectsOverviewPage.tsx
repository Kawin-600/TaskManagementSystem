import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, ArrowRight, Trash2, Pencil, Clock, Download, FileSpreadsheet, FolderOpen } from 'lucide-react';
import { canCreateProject, canManageProject } from '../domain/rbac';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { Project } from '../types/models';
import { AvatarGroup } from '../components/ui/Badges';
import { Spinner, WorkspaceSkeleton } from '../components/ui/Loading';
import { Modal } from '../components/ui/Modal';
import { ExcelProjectImportModal } from '../components/modals/ExcelProjectImportModal';
import { exportProjectsToExcel } from '../services/excelProjectExport';
import { getTodayStr } from '../domain/dates';
import { useToast } from '../state/ToastContext';

interface ProjectsOverviewPageProps {
  onOpenCreateProject: () => void;
  onOpenEditProject: (project: Project) => void;
}

export function ProjectsOverviewPage({
  onOpenCreateProject,
  onOpenEditProject,
}: ProjectsOverviewPageProps) {
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks, users, deleteProject, isLoading } = useWorkspace();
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
  const isArchived = (project: Project) => Boolean(project.completedSince &&
    (todayTime - Date.parse(`${project.completedSince}T00:00:00Z`) >= 7 * 86400000));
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
    <div className="space-y-4">
      <div className="surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="page-title">
              โปรเจคทั้งหมด ({visibleProjects.length})
            </h3>
            <p className="page-subtitle leading-relaxed">
              คลิกที่โปรเจคเพื่อเข้าสู่พื้นที่ทำงาน Kanban / List / Timeline / Calendar
            </p>
          </div>

          {canCreateProject(currentUser) && (
            <div className="flex flex-wrap gap-2">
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
              <button
                type="button"
                onClick={onOpenCreateProject}
                className="btn-primary text-[13px]"
              >
                <Plus className="h-4 w-4" />
                <span>สร้างโปรเจคใหม่</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-label="ประเภทโปรเจค">
        <div className="view-tabs bg-slate-200/70 max-sm:grid max-sm:w-full">
          <button type="button" onClick={() => setShowCompleted(false)} aria-pressed={!showCompleted} className={`view-tab ${!showCompleted ? 'view-tab-active' : 'view-tab-idle'}`}>
            โปรเจคปัจจุบัน ({visibleProjects.length - archivedProjects.length})
          </button>
          <button type="button" onClick={() => setShowCompleted(true)} aria-pressed={showCompleted} className={`view-tab ${showCompleted ? 'view-tab-active' : 'view-tab-idle'}`}>
            โปรเจคที่ดำเนินการเรียบร้อยแล้ว ({archivedProjects.length})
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
                <button
                  type="button"
                  onClick={onOpenCreateProject}
                  className="btn-primary text-xs"
                >
                  <Plus className="h-4 w-4" />
                  <span>สร้างโปรเจคแรก</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsImportOpen(true)}
                  className="btn-secondary text-xs"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>นำเข้า Excel</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold text-slate-600">ยังไม่มีโปรเจคปัจจุบันที่คุณมีสิทธิ์เข้าถึง</p>
              <p className="max-w-md text-xs text-slate-500">
                กรุณารอหัวหน้างาน (Supervisor) หรือ Admin เพิ่มคุณเป็นสมาชิกในโปรเจคก่อน จึงจะสามารถเข้าดูและทำงานในโปรเจคได้
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4">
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
                className="surface surface-hover project-card relative flex flex-col overflow-hidden"
                onPointerMove={event => {
                  if (event.pointerType !== 'mouse') return;
                  const card = event.currentTarget;
                  const bounds = card.getBoundingClientRect();
                  card.style.setProperty('--spot-x', `${event.clientX - bounds.left}px`);
                  card.style.setProperty('--spot-y', `${event.clientY - bounds.top}px`);
                }}
              >
                <div className="h-1.5" style={{ backgroundColor: project.color }} />

                <div className="flex flex-1 flex-col justify-between space-y-4 p-5">
                  <div>
                    <div className="mb-1.5 flex items-start justify-between gap-2">
                      <Link
                        to={`/projects/${project.id}`}
                        className="min-w-0 break-words text-base font-semibold leading-relaxed text-slate-900 transition hover:text-indigo-600"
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
                    <p className="line-clamp-2 break-words font-body text-sm leading-relaxed text-slate-600">
                      {project.description || 'ไม่มีคำอธิบายเพิ่มเติม'}
                    </p>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between text-xs font-medium">
                      <span className="text-slate-500">ความคืบหน้า</span>
                      <span className="font-bold text-slate-800">{pct}%</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: project.color }}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-600">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <AvatarGroup members={members} />
                      <span className="break-words">
                        หัวหน้า:{' '}
                        <strong className="font-semibold text-slate-700">
                          {supervisor ? supervisor.name.split(' ')[0] : '-'}
                        </strong>
                      </span>
                    </div>
                    <span className="shrink-0 font-medium text-slate-600">{prjTasks.length} งาน</span>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-5 py-3">
                  <Link
                    to={`/projects/${project.id}`}
                    className="group/link inline-flex items-center gap-1.5 rounded-lg px-2 py-2 -ml-2 text-[13px] font-semibold text-indigo-700 transition hover:bg-indigo-50 hover:text-indigo-800"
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

      <ExcelProjectImportModal isOpen={isImportOpen} onClose={() => setIsImportOpen(false)} />
    </div>
  );
}
