import { useEffect, useRef, useState } from 'react';
import { Bell, Settings2, X } from 'lucide-react';
import { useAuth } from '../../state/AuthContext';
import { useWorkspace } from '../../state/WorkspaceContext';
import { usePreference } from '../../state/usePreference';
import { canApproveOrRejectTask, participatesInTask } from '../../domain/rbac';
import { addDays, getTodayStr, formatThaiDateShort } from '../../domain/dates';
import { getThaiStatusName } from '../ui/Badges';

const kinds = {
  assigned: 'มอบหมายงาน',
  due: 'ใกล้ครบกำหนด',
  review: 'รอคุณตรวจ',
  result: 'ผลการตรวจ',
  mention: 'กล่าวถึงฉัน',
};
type Kind = keyof typeof kinds;
interface Notice {
  key: string;
  id: string;
  kind: Kind;
  title: string;
  date: string;
  detail: string;
}

export function NotificationCenter({ openTask }: { openTask: (id: string) => void }) {
  const { currentUser: user } = useAuth();
  const { visibleTasks } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('ทั้งหมด');
  const [settings, setSettings] = useState(false);
  const [read, setRead] = usePreference<string[]>('notices.read', []);
  const [hidden, setHidden] = usePreference<Kind[]>('notices.hidden', []);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: Event) {
      if (!container.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  if (!user) return null;
  const today = getTodayStr();
  const notices: Notice[] = [];
  for (const task of visibleTasks) {
    function add(kind: Kind, at: string, detail: string, unique = at) {
      if (!hidden.includes(kind))
        notices.push({
          id: task.id,
          key: [task.id, kind, unique].join(':'),
          kind,
          title: task.title,
          date: at,
          detail,
        });
    }
    const history = task.history ?? [];
    const status = [...history].reverse().find((e) => e.changes.includes('status'))?.at;
    if (participatesInTask(task, user.id)) {
      const assigned = [...history]
        .reverse()
        .find((e) => e.changes.some((k) => k === 'assigneeId' || k === 'collaboratorIds'));
      add('assigned', assigned?.at ?? task.createdAt, getThaiStatusName(task.status));
      if (task.status !== 'completed' && task.dueDate >= today && task.dueDate <= addDays(today, 2))
        add('due', today, 'ครบกำหนด ' + formatThaiDateShort(task.dueDate), task.dueDate);
      if (task.status === 'completed' && status) add('result', status, 'อนุมัติแล้ว');
      for (const c of task.comments)
        if (c.text.startsWith('ส่งกลับแก้ไข')) add('result', c.createdAt, 'ส่งกลับแก้ไข', c.id);
    }
    if (canApproveOrRejectTask(user, task)) add('review', status ?? task.createdAt, 'ตรวจผลงาน');
    for (const c of task.comments)
      if (c.userId !== user.id && c.text.includes('@' + user.name)) add('mention', c.createdAt, c.text, c.id);
  }
  notices.sort((a, b) => b.date.localeCompare(a.date));
  const unread = notices.filter((n) => !read.includes(n.key));
  const shown =
    filter === 'ยังไม่ได้อ่าน'
      ? unread
      : filter === 'กล่าวถึงฉัน'
      ? notices.filter((n) => n.kind === 'mention')
      : notices;
  return (
    <div className="relative" ref={container}>
      <button
        ref={trigger}
        aria-label="การแจ้งเตือน"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="relative grid h-10 w-10 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"
      >
        <Bell size={19} />
        {unread.length > 0 && (
          <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-indigo-600 ring-2 ring-white" />
        )}
      </button>
      {open && (
        <section
          aria-label="กล่องแจ้งเตือน"
          className="menu-panel fixed inset-0 z-50 flex flex-col whitespace-normal p-4 text-sm max-sm:!rounded-none sm:absolute sm:inset-auto sm:right-0 sm:top-12 sm:max-h-[75dvh] sm:w-96 sm:rounded-xl sm:border"
        >
          <div className="flex items-center gap-3">
            <strong className="mr-auto text-base">การแจ้งเตือน</strong>
            <button className="text-indigo-700" onClick={() => setRead(notices.map((n) => n.key))}>
              อ่านทั้งหมด
            </button>
            <button aria-label="ตั้งค่าประเภทแจ้งเตือน" onClick={() => setSettings(!settings)}>
              <Settings2 size={18} />
            </button>
            <button aria-label="ปิดการแจ้งเตือน" onClick={() => setOpen(false)}>
              <X size={18} />
            </button>
          </div>
          {settings && (
            <div className="my-2 grid grid-cols-2 gap-2">
              {(Object.keys(kinds) as Kind[]).map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={!hidden.includes(k)}
                    onChange={() =>
                      setHidden(hidden.includes(k) ? hidden.filter((i) => i !== k) : [...hidden, k])
                    }
                  />{' '}
                  {kinds[k]}
                </label>
              ))}
            </div>
          )}
          <div className="my-3 flex gap-3">
            {['ทั้งหมด', 'ยังไม่ได้อ่าน', 'กล่าวถึงฉัน'].map((f) => (
              <button
                className={f === filter ? 'font-semibold text-indigo-700' : 'text-slate-500'}
                key={f}
                onClick={() => setFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="min-h-0 overflow-y-auto">
            {!shown.length && <p className="py-6 text-center">ไม่มีการแจ้งเตือน</p>}
            {shown.map((n, i) => {
              const date = n.date.slice(0, 10);
              return (
                <div key={n.key}>
                  {date !== shown[i - 1]?.date.slice(0, 10) && (
                    <h3 className="bg-slate-50 p-2 text-xs">
                      {date === today
                        ? 'วันนี้'
                        : date === addDays(today, -1)
                        ? 'เมื่อวาน'
                        : formatThaiDateShort(date)}
                    </h3>
                  )}
                  <button
                    className="block w-full border-b border-slate-100 p-3 text-left hover:bg-slate-50"
                    onClick={() => {
                      setRead((prev) => [...new Set([...prev, n.key])]);
                      setOpen(false);
                      openTask(n.id);
                    }}
                  >
                    <span className="flex items-center gap-2 text-xs text-slate-500">
                      {!read.includes(n.key) && <span className="h-2 w-2 rounded-full bg-indigo-500" aria-label="ยังไม่อ่าน" />}
                      {kinds[n.kind]}
                      {n.date.includes('T') && <time className="ml-auto" dateTime={n.date}>{n.date.slice(11, 16)}</time>}
                    </span>
                    <strong className="my-0.5 block truncate font-semibold">{n.title}</strong>
                    <span className="block truncate text-xs text-slate-500">{n.detail}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
