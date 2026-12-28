import { usePageMotion } from '../hooks/usePageMotion';
import { useState, type CSSProperties, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus,
  Star,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Pencil,
  Trash2,
  LayoutGrid,
  Table2,
  ListTodo,
  Clock3,
  CircleAlert,
  CircleCheck,
} from 'lucide-react';
import { canCreateProject, canManageProject } from '../domain/rbac';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { Project } from '../types/models';
import { AvatarGroup } from '../components/ui/Badges';
import { ProjectEditAccess } from '../components/ui/ProjectEditAccess';
import { Spinner, WorkspaceSkeleton } from '../components/ui/Loading';
import { Modal } from '../components/ui/Modal';
import { ExcelProjectImportModal } from '../components/modals/ExcelProjectImportModal';
import { exportProjectsToExcel } from '../services/excelProjectExport';
import { usePreference } from '../state/usePreference';
import './projects-overview.css';
import { getTodayStr, isTaskOverdue } from '../domain/dates';
import { useToast } from '../state/ToastContext';

const views = [
  { label: 'กริด', Icon: LayoutGrid },
  { label: 'ตาราง', Icon: Table2 },
];

interface ProjectsOverviewPageProps {
  onOpenCreateProject: () => void;
  onOpenEditProject: (project: Project) => void;
}

export function ProjectsOverviewPage({ onOpenCreateProject, onOpenEditProject }: ProjectsOverviewPageProps) {
  const { currentUser } = useAuth();
  const navigate = useNavigate();
  const [savedLayout, setLayout] = usePreference('projects.layout', 'กริด');
  const layout = savedLayout === 'ตาราง' ? 'ตาราง' : 'กริด';
  const [pins, setPins] = usePreference<string[]>('favorites', []);
  const { visibleProjects, visibleTasks, users, deleteProject, isLoading } = useWorkspace();
  const { showToast } = useToast();
  const [deletingProject, setDeletingProject] = useState<Project | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const motion = usePageMotion({
    header: '.projects-toolbar',
    cards: '.project-card, .empty-state',
    fade: '.projects-table',
    bars: '.project-progress progress',
    view: layout,
  });

  if (!currentUser) return null;
  if (isLoading) return <WorkspaceSkeleton label="กำลังโหลดโปรเจค..." />;

  const today = getTodayStr();
  const displayedProjects = [...visibleProjects].sort(
    (a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)),
  );

  const handleConfirmDelete = async () => {
    if (!deletingProject || isDeleting) return;
    setIsDeleting(true);
    try {
      if (await deleteProject(deletingProject.id)) setDeletingProject(null);
    } finally {
      setIsDeleting(false);
    }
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

  const grid = layout === 'กริด';
  const items = displayedProjects.map((p) => {
    const tasks = visibleTasks.filter((task) => task.projectId === p.id);
    const pending = tasks.filter((task) => task.status !== 'completed');
    const completed = tasks.length - pending.length;
    const late = pending.filter((task) => isTaskOverdue(task, today)).length;
    const review = pending.filter((task) => task.status === 'review').length;
    const pct = tasks.length ? Math.round((completed * 100) / tasks.length) : 0;
    const members = users.filter((user) => p.memberIds.includes(user.id));
    const lead = users.find((user) => user.id === p.supervisorId);
    const pin = pins.includes(p.id);
    const manageable = canManageProject(currentUser, p);
    const url = '/projects/' + p.id;
    const openProject = (event: MouseEvent<HTMLElement>) => {
      if (!(event.target as Element).closest('a, button')) navigate(url);
    };
    const identity = (
      <Link to={url} className="project-identity">
        <span className="project-folder" style={{ color: p.color }}>
          <FolderOpen size={grid ? 26 : 20} aria-hidden />
        </span>
        <span>{p.name}</span>
      </Link>
    );
    const progress = (
      <div className="project-progress">
        <div>
          <span>{tasks.length ? `เสร็จแล้ว ${completed} จาก ${tasks.length} งาน` : 'ยังไม่มีงาน'}</span>
          <strong>{pct}%</strong>
        </div>
        <progress aria-label={`ความคืบหน้า ${p.name}`} style={{ color: p.color }} value={pct} max={100} />
      </div>
    );
    const workload = (
      <div className="project-workload">
        {pending.length > 0 && <span>คงเหลือ {pending.length} งาน</span>}
        {review > 0 && (
          <span className="project-review">
            <Clock3 size={14} aria-hidden />
            รอตรวจ {review}
          </span>
        )}
        {late > 0 && (
          <span className="project-late">
            <CircleAlert size={14} aria-hidden />
            เลยกำหนด {late}
          </span>
        )}
        {!pending.length &&
          (tasks.length ? (
            <span className="project-done">
              <CircleCheck size={14} aria-hidden />
              เสร็จครบทุกงาน
            </span>
          ) : (
            <span>ยังไม่เริ่ม</span>
          ))}
      </div>
    );
    const team = (
      <div className="project-team">
        <span>
          หัวหน้า <b>{lead?.name ?? '—'}</b>
        </span>
        <span>
          <AvatarGroup members={members} limit={3} />
          {members.length} คน
        </span>
      </div>
    );
    const pinButton = (
      <button
        type="button"
        className="project-pin"
        title={pin ? 'เลิกปักหมุด' : 'ปักหมุด'}
        aria-label={'ปักหมุด ' + p.name}
        aria-pressed={pin}
        onClick={() => setPins(pin ? pins.filter((id) => id !== p.id) : [p.id, ...pins])}
      >
        <Star size={18} fill={pin ? 'currentColor' : 'none'} aria-hidden />
      </button>
    );
    const management = manageable ? (
      <>
        <button
          type="button"
          title="แก้ไขโปรเจค"
          className="project-edit"
          aria-label={'แก้ไขโปรเจค ' + p.name}
          onClick={() => onOpenEditProject(p)}
        >
          <Pencil size={16} aria-hidden />
          แก้ไขโปรเจค
        </button>
        <button
          type="button"
          title="ลบโปรเจค"
          aria-label={'ลบโปรเจค ' + p.name}
          className="project-delete"
          onClick={() => setDeletingProject(p)}
        >
          <Trash2 size={16} aria-hidden />
          {grid && 'ลบ'}
        </button>
      </>
    ) : <ProjectEditAccess role={currentUser.role} projectName={p.name} />;

    if (grid) {
      return (
        <article
          key={p.id}
          className="project-card surface"
          onClick={openProject}
          style={{ '--project-color': p.color } as CSSProperties}
        >
          <div className="project-card-head">
            <div className="project-card-title">
              {identity}
              {pinButton}
            </div>
            {p.description && <p className="line-clamp-2">{p.description}</p>}
          </div>
          <div className="project-card-body">
            {progress}
            <dl className="project-stats">
              <div>
                <dt>
                  <ListTodo size={16} aria-hidden />
                  คงเหลือ
                </dt>
                <dd>{pending.length}</dd>
              </div>
              <div className={review ? 'project-review' : undefined}>
                <dt>
                  <Clock3 size={16} aria-hidden />
                  รอตรวจ
                </dt>
                <dd>{review}</dd>
              </div>
              <div className={late ? 'project-late' : undefined}>
                <dt>
                  <CircleAlert size={16} aria-hidden />
                  เลยกำหนด
                </dt>
                <dd>{late}</dd>
              </div>
            </dl>
          </div>
          <div className="project-card-footer">
            {team}
            <div className="project-actions">{management}</div>
          </div>
        </article>
      );
    }

    return (
      <tr key={p.id} onClick={openProject}>
        <th scope="row">{identity}</th>
        <td>{progress}</td>
        <td>{workload}</td>
        <td>{team}</td>
        <td>
          <div className="project-actions">
            {pinButton}
            {management}
          </div>
        </td>
      </tr>
    );
  });

  return (
    <div ref={motion} className="project-overview-page">
      <div className="projects-toolbar">
        <div className="view-tabs" role="group" aria-label="มุมมองโปรเจค">
          {views.map(({ label, Icon }) => (
            <button
              type="button"
              key={label}
              className={'view-tab ' + (layout === label ? 'view-tab-active' : 'view-tab-idle')}
              aria-pressed={layout === label}
              onClick={() => setLayout(label)}
            >
              <Icon size={16} aria-hidden />
              {label}
            </button>
          ))}
        </div>
        {canCreateProject(currentUser) && (
          <div className="projects-tools">
            <button
              type="button"
              onClick={handleExport}
              disabled={!visibleProjects.length || isExporting}
              aria-busy={isExporting}
              className="btn-secondary"
            >
              {isExporting ? <Spinner /> : <Download size={16} aria-hidden />}
              {isExporting ? 'กำลังส่งออก…' : 'ส่งออก Excel'}
            </button>
            <button type="button" onClick={() => setIsImportOpen(true)} className="btn-secondary">
              <FileSpreadsheet size={16} aria-hidden />
              นำเข้า Excel
            </button>
            <button type="button" onClick={onOpenCreateProject} className="btn-primary">
              <Plus size={17} aria-hidden />
              สร้างโปรเจคใหม่
            </button>
          </div>
        )}
      </div>

      {displayedProjects.length === 0 ? (
        <div className="empty-state py-16">
          <FolderOpen className="h-10 w-10 text-slate-300" />
          {canCreateProject(currentUser) ? (
            <>
              <p className="font-semibold text-slate-600">ยังไม่มีโปรเจคในระบบ</p>
              <p className="max-w-md text-xs text-slate-500">
                สร้างโปรเจคแรกหรือนำเข้าข้อมูลจากไฟล์ Excel เพื่อเริ่มจัดการงานและติดตามความคืบหน้าของทีม
              </p>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <button type="button" onClick={onOpenCreateProject} className="btn-primary text-xs">
                  <Plus className="h-4 w-4" />
                  <span>สร้างโปรเจคแรก</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="font-semibold text-slate-600">ยังไม่มีโปรเจคที่คุณมีสิทธิ์เข้าถึง</p>
              <p className="max-w-md text-xs text-slate-500">
                กรุณารอหัวหน้างาน (Supervisor) หรือ Admin เพิ่มคุณเป็นสมาชิกในโปรเจคก่อน
                จึงจะสามารถเข้าดูและทำงานในโปรเจคได้
              </p>
            </>
          )}
        </div>
      ) : grid ? (
        <div className="projects-grid">{items}</div>
      ) : (
        <div className="projects-table surface">
          <table aria-label="ตารางโปรเจค">
            <thead>
              <tr>
                <th scope="col">โปรเจค</th>
                <th scope="col">ความคืบหน้า</th>
                <th scope="col">ภาระงาน</th>
                <th scope="col">ทีม</th>
                <th scope="col">จัดการ</th>
              </tr>
            </thead>
            <tbody>{items}</tbody>
          </table>
        </div>
      )}

      <Modal
        isOpen={Boolean(deletingProject)}
        onClose={() => {
          if (!isDeleting) setDeletingProject(null);
        }}
        headerAccent="#dc2626"
        title="ยืนยันการลบโปรเจค"
        size="md"
      >
        <div className="space-y-4 text-sm">
          <p className="text-slate-600">
            คุณแน่ใจหรือไม่ว่าต้องการลบโปรเจค{' '}
            <strong className="text-slate-900">{deletingProject?.name}</strong> พร้อมงานทั้งหมดภายในโปรเจคนี้?
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isDeleting}
              onClick={() => setDeletingProject(null)}
              className="btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              disabled={isDeleting}
              aria-busy={isDeleting}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              <Trash2 size={16} aria-hidden />
              {isDeleting ? 'กำลังลบ…' : 'ลบโปรเจค'}
            </button>
          </div>
        </div>
      </Modal>

      <ExcelProjectImportModal isOpen={isImportOpen} onClose={() => setIsImportOpen(false)} />
    </div>
  );
}
