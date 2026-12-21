import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Archive, ChevronDown, Folder, FolderOpen, MoreHorizontal, Pin, PinOff } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { canApproveOrRejectTask, canManageProject } from '../../domain/rbac';
import { usePreference } from '../../state/usePreference';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { Project } from '../../types/models';

export function ProjectTree({ close }: { close?: () => void }) {
  const { currentUser: user } = useAuth();
  const { visibleProjects: projects, visibleTasks, updateProject } = useWorkspace();
  const [pins, setPins] = usePreference<string[]>('favorites', []);
  const [menu, setMenu] = useState('');
  const openRow = useRef<HTMLDivElement>(null);
  const path = useLocation().pathname;
  const id = path.split('/')[2];

  useEffect(() => {
    if (!menu) return;
    function dismiss(event: Event) {
      if (!openRow.current?.contains(event.target as Node)) setMenu('');
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [menu]);

  if (!user) return null;
  const reviews = new Map<string, number>();
  for (const task of visibleTasks) {
    if (canApproveOrRejectTask(user, task)) {
      reviews.set(task.projectId, (reviews.get(task.projectId) ?? 0) + 1);
    }
  }
  const active = projects.filter((p) => !p.archived);
  const byId = new Map(active.map((p) => [p.id, p]));
  const pinned = pins.map((pid) => byId.get(pid)).filter((p): p is Project => !!p);
  const others = active.filter((p) => !pins.includes(p.id));

  function group(items: Project[], isPinned: boolean) {
    if (!items.length || !user) return null;
    return (
      <details open>
        <summary>
          {isPinned && <Pin size={14} aria-hidden />}
          {isPinned ? 'ปักหมุดไว้' : pinned.length ? 'โปรเจคอื่น' : 'รายการโปรเจค'}
          <ChevronDown className="tree-chevron" size={15} aria-hidden />
        </summary>
        {items.map((p) => {
          const pid = p.id;
          const isOpen = menu === pid;
          const Icon = pid === id ? FolderOpen : Folder;
          return (
            <div
              key={pid}
              ref={isOpen ? openRow : undefined}
              draggable={isPinned}
              onDragStart={(e) => {
                if (isPinned) e.dataTransfer.setData('application/taskflow-pin', pid);
              }}
              onDragOver={(e) => {
                if (isPinned) e.preventDefault();
              }}
              onDrop={(e) => {
                const from = e.dataTransfer.getData('application/taskflow-pin');
                if (!isPinned || !pins.includes(from) || from === pid) return;
                e.preventDefault();
                const sorted = pins.filter((x) => x !== from);
                sorted.splice(pins.indexOf(pid), 0, from);
                setPins(sorted);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu(pid);
              }}
              onKeyDown={(e) => {
                if (isOpen && e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.querySelector('button')?.focus();
                  setMenu('');
                }
              }}
            >
              <div className="tree-row" data-active={pid === id}>
                <Link
                  aria-current={pid === id ? 'page' : undefined}
                  onClick={() => {
                    setMenu('');
                    close?.();
                  }}
                  to={'/projects/' + pid}
                  title={p.name}
                >
                  <span className="tree-folder" style={{ '--project-color': p.color } as CSSProperties}>
                    <Icon size={17} aria-hidden />
                  </span>
                  <span className="line-clamp-2 break-words">{p.name}</span>
                  {reviews.has(pid) && (
                    <span className="tree-reviews" title={'รอตรวจ ' + reviews.get(pid) + ' งาน'}>
                      <span className="sr-only">รอตรวจ </span>
                      {reviews.get(pid)}
                    </span>
                  )}
                </Link>
                <button
                  className="tree-more"
                  aria-label={'ตัวเลือก ' + p.name}
                  aria-expanded={isOpen}
                  onClick={() => setMenu(isOpen ? '' : pid)}
                >
                  <MoreHorizontal size={17} />
                </button>
              </div>
              {isOpen && (
                <div className="tree-options">
                  <button
                    onClick={() => {
                      setPins((prev) => (isPinned ? prev.filter((x) => x !== pid) : [pid, ...prev]));
                      setMenu('');
                    }}
                  >
                    {isPinned ? <PinOff size={15} /> : <Pin size={15} />}
                    {isPinned ? 'เลิกปักหมุด' : 'ปักหมุด'}
                  </button>
                  {canManageProject(user, p) && (
                    <button
                      onClick={() => {
                        void updateProject(pid, { archived: true });
                        setMenu('');
                      }}
                    >
                      <Archive size={15} />
                      เก็บเข้าคลัง
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </details>
    );
  }

  return (
    <div className="project-tree">
      {group(pinned, true)}
      {group(others, false)}
      {!active.length && <p className="px-3 py-4 text-sm text-slate-500">ยังไม่มีโปรเจคที่เข้าร่วม</p>}
    </div>
  );
}
