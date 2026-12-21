import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, Star } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { canApproveOrRejectTask, canManageProject } from '../../domain/rbac';
import { usePreference } from '../../state/usePreference';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';

export function ProjectTree({ close }: { close?: () => void }) {
  const { currentUser: user } = useAuth();
  const { visibleProjects: projects, visibleTasks, updateProject } = useWorkspace();
  const [pins, setPins] = usePreference<string[]>('favorites', []);
  const [recent, setRecent] = usePreference<string[]>('recent', []);
  const [menu, setMenu] = useState('');
  const last = useRef('');
  const path = useLocation().pathname;
  const id = path.split('/')[1] === 'projects' ? path.split('/')[2] : undefined;
  useEffect(() => {
    if (id && id !== last.current && projects.some((p) => p.id === id)) {
      last.current = id;
      setRecent((old) => [id, ...old.filter((x) => x !== id)].slice(0, 5));
    }
  }, [id, projects, setRecent]);
  if (!user) return null;
  const reviews = new Map<string, number>();
  for (const task of visibleTasks) {
    if (canApproveOrRejectTask(user, task)) {
      reviews.set(task.projectId, (reviews.get(task.projectId) ?? 0) + 1);
    }
  }
  const activeProjects = projects.filter((p) => !p.archived);
  const visible = (pid: string) => activeProjects.some((p) => p.id === pid);
  const pin = (pid: string) =>
    setPins((prev) => (prev.includes(pid) ? prev.filter((x) => x !== pid) : [pid, ...prev]));
  function items(ids: string[], group: string) {
    return ids.map((pid) => {
      const p = projects.find((x) => x.id === pid);
      if (!p || p.archived || !user) return null;
      const key = group + pid;
      return (
        <div
          key={pid}
          draggable={group === 'pin'}
          onDragStart={(e) => e.dataTransfer.setData('application/taskflow-pin', pid)}
          onDragOver={(e) => {
            if (group === 'pin') e.preventDefault();
          }}
          onDrop={(e) => {
            const from = e.dataTransfer.getData('application/taskflow-pin');
            if (group !== 'pin' || !pins.includes(from) || from === pid) return;
            const sorted = pins.filter((x) => x !== from);
            sorted.splice(pins.indexOf(pid), 0, from);
            setPins(sorted);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu(key);
          }}
        >
          <div className="tree-row" data-active={pid === id}>
            <Link
              aria-current={pid === id ? 'page' : undefined}
              onClick={close}
              to={'/projects/' + pid}
              title={p.name}
            >
              {group === 'pin' ? <Star size={12} /> : <i style={{ background: p.color }} />}
              <span className="line-clamp-2 break-words">{p.name}</span>
              {reviews.has(pid) && (
                <span className="ml-auto shrink-0 rounded-full bg-amber-100 px-1.5 text-xs font-semibold text-amber-800">
                  <span className="sr-only">รอตรวจ </span>
                  {reviews.get(pid)}
                </span>
              )}
            </Link>
            <button
              aria-label={'ตัวเลือก ' + p.name}
              aria-expanded={menu === key}
              onClick={() => setMenu(menu === key ? '' : key)}
            >
              <MoreHorizontal size={15} />
            </button>
          </div>
          {menu === key && (
            <div className="tree-options">
              <button
                onClick={() => {
                  pin(pid);
                  setMenu('');
                }}
              >
                {pins.includes(pid) ? 'เลิกปักหมุด' : 'ปักหมุด'}
              </button>
              {canManageProject(user, p) && (
                <button
                  onClick={() => {
                    void updateProject(pid, { archived: true });
                    setMenu('');
                  }}
                >
                  เก็บเข้าคลัง
                </button>
              )}
            </div>
          )}
        </div>
      );
    });
  }
  return (
    <div className="project-tree">
      {activeProjects.length ? (
        items(
          activeProjects.map((p) => p.id),
          'all',
        )
      ) : (
        <p className="px-3 py-2 text-xs text-slate-500">ยังไม่มีโปรเจคที่เข้าร่วม</p>
      )}
      {pins.some(visible) && (
        <details open>
          <summary>รายการโปรด</summary>
          {items(pins, 'pin')}
        </details>
      )}
      {recent.some(visible) && (
        <details>
          <summary>เปิดล่าสุด</summary>
          {items(recent, 'recent')}
        </details>
      )}
    </div>
  );
}
