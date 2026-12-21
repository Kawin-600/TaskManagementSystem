import { NotificationCenter } from './NotificationCenter';
import { Link } from 'react-router-dom';
import { participatesInTask } from '../../domain/rbac';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Menu, PanelLeftOpen, Search, Plus, Clock, AlertTriangle, Folder, CheckCircle2 } from 'lucide-react';
import { formatThaiDateShort, getTodayStr, isTaskOverdue } from '../../domain/dates';
import { canCreateTask, canAccessAdmin, canManageUsers } from '../../domain/rbac';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';

interface TopbarProps {
  hasSubPanelRoute: boolean;
  isSubPanelCollapsed: boolean;
  onExpandSubPanel: () => void;
  onOpenMobileDrawer: () => void;
  onOpenProjectDrawer?: () => void;
  onOpenCreateTask: (opts?: { projectId?: string; startDate?: string }) => void;
  onOpenTaskDetail: (taskId: string) => void;
}

export function Topbar({
  hasSubPanelRoute,
  isSubPanelCollapsed,
  onExpandSubPanel,
  onOpenMobileDrawer,
  onOpenProjectDrawer,
  onOpenCreateTask,
  onOpenTaskDetail,
}: TopbarProps) {
  const { currentUser } = useAuth();
  const { visibleProjects, visibleTasks, users } = useWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (mobileSearch) searchInput.current?.focus();
  }, [mobileSearch]);
  const searchRef = useRef<HTMLDivElement>(null);
  const reviewRef = useRef<HTMLDivElement>(null);

  const todayStr = getTodayStr();

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        searchRef.current &&
        !searchRef.current.contains(e.target as Node) &&
        !searchButton.current?.contains(e.target as Node)
      ) {
        setSearchFocused(false);
        setMobileSearch(false);
      }
      if (reviewRef.current && !reviewRef.current.contains(e.target as Node)) {
        setReviewOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const path = location.pathname;
  const titles: Record<string, string> = {
    '/': 'แดชบอร์ดภาพรวม',
    '/drafts': 'โครงการรอตรวจ',
    '/checklist': 'เช็กลิสต์',
    '/my-tasks': 'งานของฉัน',
    '/projects': 'โปรเจคทั้งหมด',
    '/team': 'ทีมงานและภาระงาน',
    '/schedule': 'ปฏิทินและไทม์ไลน์',
    '/settings/telegram': 'บัญชีและการแจ้งเตือน',
    '/admin/users': currentUser && canManageUsers(currentUser) ? 'จัดการผู้ใช้งาน' : 'ไม่มีสิทธิ์เข้าถึง',
    '/admin/rbac':
      currentUser && canAccessAdmin(currentUser)
        ? 'ตารางสิทธิ์การใช้งาน (RBAC Matrix)'
        : 'ไม่มีสิทธิ์เข้าถึง',
    '/admin/telegram': 'ตั้งค่าบอต',
    '/admin/invites': 'คำเชิญ',
  };
  const [help, setHelp] = useState(false);
  useEffect(() => {
    function shortcuts(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        document.querySelector('[role="dialog"],dialog[open]')
      )
        return;
      if (e.key === 'Escape') {
        setReviewOpen(false);
        setHelp(false);
        return;
      }
      if ((e.target as HTMLElement)?.closest('input, textarea, select, [contenteditable=true]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchFocused(true);
        setMobileSearch(true);
        searchInput.current?.focus();
        return;
      }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === '?') setHelp((v) => !v);
      if (e.key.toLowerCase() === 'c' && currentUser && canCreateTask(currentUser) && visibleProjects.length)
        onOpenCreateTask({ projectId: path.startsWith('/projects/') ? path.split('/')[2] : undefined });
      if (e.key.toLowerCase() === 'f') {
        const filter = document.querySelector<HTMLElement>('main [data-filter], main select');
        filter?.focus();
        if (filter?.tagName === 'BUTTON') filter.click();
      }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [path, currentUser, onOpenCreateTask, visibleProjects.length]);

  const searchResults = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return { projects: [], tasks: [] };
    return {
      projects: visibleProjects.filter((p) => p.name.toLowerCase().includes(trimmed)).slice(0, 4),
      tasks: visibleTasks.filter((t) => t.title.toLowerCase().includes(trimmed)).slice(0, 6),
    };
  }, [query, visibleProjects, visibleTasks]);

  if (!currentUser) return null;

  const isManager =
    currentUser.role === 'admin' || currentUser.role === 'supervisor' || currentUser.role === 'executive';
  const reviewTasks = visibleTasks.filter((t) => t.status === 'review');
  const myOverdueCount = visibleTasks.filter(
    (t) => participatesInTask(t, currentUser.id) && isTaskOverdue(t, todayStr),
  ).length;

  const currentProjectId = location.pathname.startsWith('/projects/')
    ? location.pathname.replace('/projects/', '')
    : undefined;

  const title = currentProjectId
    ? visibleProjects.find((p) => p.id === currentProjectId)?.name
    : titles[path];
  const commands = [
    { label: 'งานของฉัน', go: () => navigate('/my-tasks') },
    { label: 'โปรเจคทั้งหมด', go: () => navigate('/projects') },
    { label: 'เปิดปฏิทิน', go: () => navigate('/schedule') },
    { label: 'ดูเช็กลิสต์', go: () => navigate('/checklist') },
    { label: 'แป้นพิมพ์ลัด', go: () => setHelp(true) },
    ...(canCreateTask(currentUser) && visibleProjects.length
      ? [{ label: 'สร้างงาน', go: () => onOpenCreateTask({ projectId: currentProjectId }) }]
      : []),
  ].filter((c) => c.label.includes(query.trim()));
  return (
    <header className="relative z-20 flex h-16 shrink-0 lg:h-16 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:gap-3 md:px-6">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          aria-label="เปิดเมนูนำทาง"
          aria-haspopup="dialog"
          onClick={onOpenMobileDrawer}
          className="shrink-0 rounded-lg border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-100 lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        {onOpenProjectDrawer && (
          <button
            type="button"
            aria-label="เปิดรายการโปรเจค"
            aria-haspopup="dialog"
            onClick={onOpenProjectDrawer}
            className="shrink-0 rounded-lg border border-slate-200 p-2.5 text-slate-600 hover:bg-slate-100 lg:hidden"
          >
            <Folder className="h-4 w-4" />
          </button>
        )}

        {hasSubPanelRoute && isSubPanelCollapsed && (
          <button
            type="button"
            aria-label="แสดงแผงย่อย"
            title="แสดงแผงย่อย"
            onClick={onExpandSubPanel}
            className="hidden shrink-0 rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:bg-slate-100 lg:inline-flex"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        )}

        <div className="flex min-w-0 items-center gap-3">
          {currentProjectId && (
            <Link className="hidden shrink-0 text-sm text-slate-500 sm:block" to="/projects">
              โปรเจค /
            </Link>
          )}
          <h2 className="truncate text-base font-semibold text-slate-900">{title ?? 'TaskFlow Pro'}</h2>
        </div>
      </div>

      <div className="topbar-actions flex shrink-0 items-center gap-2 whitespace-nowrap sm:gap-3">
        {/* Quick Search */}
        <button
          type="button"
          ref={searchButton}
          aria-label="ค้นหางานหรือโปรเจค"
          aria-expanded={mobileSearch}
          className="grid h-10 w-10 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 lg:hidden"
          onClick={() => {
            setReviewOpen(false);
            setMobileSearch(!mobileSearch);
          }}
        >
          <Search size={18} />
        </button>
        <div
          ref={searchRef}
          className={`topbar-search lg:relative lg:block ${
            mobileSearch ? 'max-lg:absolute max-lg:inset-x-3 max-lg:top-full' : 'hidden'
          }`}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input,button'));
              const index = items.indexOf(event.target as HTMLElement);
              const step = event.key === 'ArrowDown' ? 1 : -1;
              event.preventDefault();
              items[(index + step + items.length) % items.length]?.focus();
            }
            if (event.key === 'Enter' && event.target === searchInput.current && query.trim()) {
              event.preventDefault();
              event.currentTarget.querySelector<HTMLButtonElement>('button')?.click();
            }
            if (event.key === 'Escape') {
              setQuery('');
              setSearchFocused(false);
              setMobileSearch(false);
              if (mobileSearch) searchButton.current?.focus();
              if (document.activeElement === searchInput.current) searchInput.current?.blur();
            }
          }}
          onBlur={(event) => {
            if (
              !event.currentTarget.contains(event.relatedTarget) &&
              event.relatedTarget !== searchButton.current
            ) {
              setMobileSearch(false);
              setSearchFocused(false);
            }
          }}
        >
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchInput}
            aria-label="ค้นหางานหรือโปรเจค"
            type="search"
            value={query}
            onFocus={() => setSearchFocused(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchFocused(true);
            }}
            placeholder="ค้นหางานหรือโปรเจค..."
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 text-[13px] text-slate-800 placeholder:text-slate-500 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100"
          />

          {!searchFocused && !query && (
            <kbd className="pointer-events-none absolute right-2 top-2 hidden rounded border bg-white px-1 text-xs text-slate-500 xl:block">
              Ctrl K
            </kbd>
          )}
          {searchFocused && (
            <div className="absolute right-0 top-11 z-50 max-h-[calc(100dvh-8rem)] w-full lg:w-80 animate-scale-in overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl">
              {commands.map((c) => (
                <button
                  key={c.label}
                  className="block w-full p-2.5 text-left text-sm text-slate-700 hover:bg-indigo-50"
                  onClick={() => {
                    setMobileSearch(false);
                    setSearchFocused(false);
                    setQuery('');
                    c.go();
                  }}
                >
                  {c.label}
                </button>
              ))}
              {!commands.length && searchResults.projects.length === 0 && searchResults.tasks.length === 0 ? (
                <p className="p-4 text-center text-sm text-slate-600">ไม่พบงานหรือโปรเจคที่ตรงกัน</p>
              ) : (
                <div className="max-h-[min(20rem,55dvh)] divide-y divide-slate-100 overflow-y-auto p-2">
                  {searchResults.projects.length > 0 && (
                    <div className="pb-1.5">
                      <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">โปรเจค</p>
                      {searchResults.projects.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setQuery('');
                            setSearchFocused(false);
                            setMobileSearch(false);
                            navigate(`/projects/${p.id}`);
                          }}
                          className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Folder className="h-3.5 w-3.5 shrink-0" style={{ color: p.color }} />
                          <span className="truncate">{p.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  {searchResults.tasks.length > 0 && (
                    <div className="pt-1.5">
                      <p className="px-2 py-1 text-[10px] font-bold uppercase text-slate-400">งาน</p>
                      {searchResults.tasks.map((t) => {
                        const prj = visibleProjects.find((p) => p.id === t.projectId);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => {
                              setQuery('');
                              setSearchFocused(false);
                              setMobileSearch(false);
                              onOpenTaskDetail(t.id);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-slate-100"
                          >
                            <span className="truncate font-medium text-slate-700">{t.title}</span>
                            <span className="shrink-0 text-[10px] text-slate-400">
                              {prj?.name.slice(0, 14)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <NotificationCenter openTask={onOpenTaskDetail} />
        {help && (
          <div className="absolute right-3 top-full rounded-xl border bg-white p-4 text-sm shadow-xl">
            <button className="float-right" onClick={() => setHelp(false)}>
              ปิด
            </button>
            <strong>แป้นพิมพ์ลัด</strong>
            <p>Ctrl + K ค้นหาและสั่งงาน</p>
            <p>C สร้างงาน · F ตัวกรอง</p>
            <p>J / K ไปงานถัดไป / ก่อนหน้า</p>
            <p>Ctrl + Enter บันทึก · Esc ปิด</p>
            <p>? เปิดคู่มือ</p>
          </div>
        )}

        {/* Attention Indicator Pill */}
        {isManager ? (
          <div ref={reviewRef} className="sm:relative">
            <button
              type="button"
              onClick={() => setReviewOpen((prev) => !prev)}
              className={`flex min-h-10 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                reviewTasks.length > 0
                  ? 'border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100'
                  : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>
                <span className="max-sm:sr-only">รอตรวจ </span>
                {reviewTasks.length}
              </span>
            </button>

            {reviewOpen && (
              <div
                data-testid="review-queue-popover"
                className="absolute right-3 top-full z-50 w-80 max-w-[calc(100vw-1.5rem)] animate-scale-in overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:right-0 sm:top-12"
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-amber-50/70 px-4 py-2.5">
                  <span className="text-xs font-bold text-amber-900">
                    งานรอตรวจสอบทั้งหมด ({reviewTasks.length})
                  </span>
                </div>
                {reviewTasks.length === 0 ? (
                  <div className="flex flex-col items-center gap-1.5 p-6 text-center text-xs text-slate-400">
                    <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                    <span>ไม่มีงานค้างรอตรวจสอบ</span>
                  </div>
                ) : (
                  <div className="max-h-[min(18rem,60dvh)] divide-y divide-slate-100 overflow-y-auto">
                    {reviewTasks.map((task) => {
                      const prj = visibleProjects.find((p) => p.id === task.projectId);
                      const assignee = users.find((u) => u.id === task.assigneeId);
                      return (
                        <button
                          key={task.id}
                          type="button"
                          onClick={() => {
                            setReviewOpen(false);
                            onOpenTaskDetail(task.id);
                          }}
                          className="flex w-full flex-col gap-1 px-4 py-3 text-left transition hover:bg-slate-50"
                        >
                          <span className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: prj?.color ?? '#6366f1' }}
                            />
                            {prj?.name}
                          </span>
                          <span className="text-xs font-semibold text-slate-800">{task.title}</span>
                          <span className="text-[11px] text-slate-500">
                            {assignee?.name ?? '-'} · กำหนดส่ง {formatThaiDateShort(task.dueDate)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          myOverdueCount > 0 && (
            <button
              type="button"
              onClick={() => navigate('/my-tasks?filter=overdue')}
              className="flex min-h-10 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>
                <span className="max-sm:sr-only">เลยกำหนด </span>
                {myOverdueCount}
              </span>
            </button>
          )
        )}

        {/* Quick Create Task Button */}
        {canCreateTask(currentUser) && (
          <button
            type="button"
            aria-label="สร้างงาน"
            disabled={visibleProjects.length === 0}
            onClick={() => onOpenCreateTask({ projectId: currentProjectId })}
            className="btn-primary hidden px-3 sm:px-4 lg:inline-flex"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="max-sm:sr-only">สร้างงาน</span>
          </button>
        )}
      </div>
    </header>
  );
}
