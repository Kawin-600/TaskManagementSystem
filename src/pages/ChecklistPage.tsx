import { useDropZone } from '../components/workspace/useDragPreview';
import { Modal } from '../components/ui/Modal';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BriefcaseBusiness,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  ClipboardCheck,
  Clock3,
  FolderOpen,
  GripVertical,
  House,
  Layers,
  ListChecks,
  ListTodo,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Repeat2,
  Search,
  Square,
  Sun,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { canCreateTask } from '../domain/rbac';
import { addDays, formatThaiDateFull, formatThaiDateShort } from '../domain/dates';
import './checklist.css';

type Step = { id: string; title: string; done: boolean };
type Row = Step & {
  due: string;
  source?: string;
  order?: number;
  repeatDays?: number;
  steps?: Step[];
  canSchedule?: boolean;
  reminders?: string[];
  project?: string;
  module?: string;
  feature?: string;
  status?: string;
  start?: string;
  note?: string;
  ref?: string;
};
type Data = { items: Row[]; notice?: string; channel?: string };
type Convert = (title: string, due: string, onCreated: () => void) => void;
type Load = (op?: string, fields?: Record<string, unknown>) => Promise<boolean>;
type Controls = { load: Load; busy: boolean; channel?: string; onConvert?: Convert };
type Confirmation = {
  row: Row;
} & (
  | { op: 'done' | 'advance' | 'delete' }
  | { op: 'stepRemove' | 'stepCheck'; step: Step }
);
type FocusItem = Pick<Row, 'id' | 'title'>;
type FocusControls = { focus?: FocusItem | null; setFocus: (item: FocusItem | null) => void };
type PersonalControls = Controls & FocusControls & { confirmAction: (action: Confirmation) => void };
const bangkok = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16);
const labelDate = (date: string) => formatThaiDateShort(date.slice(0, 10));

export function ChecklistPage({ onConvert }: { onConvert?: Convert } = {}) {
  const { currentUser } = useAuth();
  if (!currentUser) return null;
  return <Checklist key={currentUser.id} uid={currentUser.id} onConvert={canCreateTask(currentUser) ? onConvert : undefined} />;
}

function FocusTimer({ title, onStop }: { title: string; onStop: () => void }) {
  const [started, setStarted] = useState<number | null>(Date.now);
  const [elapsed, setElapsed] = useState(0);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (started === null) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [started]);
  const seconds = Math.floor((elapsed + (started === null ? 0 : now - started)) / 1000);
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(value => String(value).padStart(2, '0')).join(':');
  const paused = started === null;
  const toggle = () => {
    const at = Date.now();
    if (started === null) {
      setNow(at);
      setStarted(at);
    } else {
      setElapsed(elapsed + at - started);
      setStarted(null);
    }
  };
  return (
    <div className="notebook-timer">
      <Timer size={19} />
      <strong>{title}</strong>
      <span role="timer">{time}</span>
      <button className="notebook-icon" onClick={toggle} aria-label={paused ? 'จับเวลาต่อ' : 'พักเวลา'}>
        {paused ? <Play size={17} /> : <Pause size={17} />}
      </button>
      <button className="notebook-icon" onClick={onStop} aria-label="หยุดจับเวลา" title="หยุดและล้างเวลา">
        <Square size={15} fill="currentColor" />
      </button>
    </div>
  );
}

function Checklist({ uid, onConvert }: { uid: string; onConvert?: Convert }) {
  const [source, setSource] = useState('ส่วนตัว');
  const [focus, setFocus] = useState<FocusItem | null>(null);
  return (
    <div className="notebook">
      <div className="notebook-top">
        <h1 className="page-title">เช็กลิสต์ของฉัน</h1>
        <div className="view-tabs" role="group" aria-label="แหล่งรายการ">
          {['ส่วนตัว', 'งาน', 'รวม'].map((name, i) => (
            <button
              key={name}
              aria-pressed={source === name}
              onClick={() => setSource(name)}
              className={'view-tab ' + (source === name ? 'view-tab-active' : 'view-tab-idle')}
            >
              {i === 0 ? <House size={16} /> : i === 1 ? <BriefcaseBusiness size={16} /> : <Layers size={16} />}
              {name}
            </button>
          ))}
        </div>
      </div>
      {focus && <FocusTimer key={focus.id} title={focus.title} onStop={() => setFocus(null)} />}
      {(source === 'รวม' ? [false, true] : [source === 'งาน']).map((work) => (
        <ChecklistPanel
          key={String(work)}
          uid={uid}
          work={work}
          onConvert={onConvert}
          focus={focus}
          setFocus={setFocus}
        />
      ))}
    </div>
  );
}

function ChecklistPanel({ uid, work, onConvert, focus, setFocus }: FocusControls & {
  uid: string; work: boolean; onConvert?: Convert;
}) {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Confirmation | null>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(false);
  const [period, setPeriod] = useState('ทั้งหมด');
  const [now, setNow] = useState(bangkok);
  const seq = useRef(0);
  const load: Load = useCallback(
    async (op = work ? 'work' : 'general', fields = {}) => {
      const n = ++seq.current;
      setBusy(true);
      setError('');
      try {
        const res = await fetch('/api/draft-editor/checklist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-TaskFlow': 'checklist' },
          body: JSON.stringify({ uid, op, ...fields }),
        });
        if (res.status === 401) throw Error('กรุณาออกจากระบบแล้วเข้าสู่ระบบด้วยอีเมลอีกครั้ง');
        if (res.status === 409) throw Error('รายการเปลี่ยนไปแล้ว กรุณารีเฟรช');
        if (!res.ok) throw Error('ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง');
        const result: Data = await res.json();
        if (n !== seq.current) return false;
        setData(result);
        setNow(bangkok());
        if (op === 'add') {
          setPeriod('ทั้งหมด');
          setQuery('');
        }
        return true;
      } catch (e) {
        if (n === seq.current) setError(e instanceof Error ? e.message : 'เชื่อมต่อไม่ได้');
        return false;
      } finally {
        if (n === seq.current) setBusy(false);
      }
    },
    [uid, work],
  );
  useEffect(() => {
    void load();
    const timer = setInterval(() => setNow(bangkok()), 60000);
    return () => {
      clearInterval(timer);
      seq.current++;
    };
  }, [load]);
  useEffect(() => {
    if (work || !data || !focus) return;
    const current = data.items.find(row => row.id === focus.id && !row.done);
    if (!current) setFocus(null);
    else if (current.title !== focus.title) setFocus({ id: current.id, title: current.title });
  }, [work, data, focus, setFocus]);
  useEffect(() => {
    const refresh = () => {
      if (!busy && !pending && !document.hidden) void load();
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [busy, load, pending]);

  const rows = data?.items ?? [];
  const today = now.slice(0, 10);
  const tomorrow = addDays(today, 1);
  const monday = addDays(today, -((new Date(today).getUTCDay() + 6) % 7));
  const sunday = addDays(monday, 6);
  const late = (r: Row) => !!r.due && !r.done && r.due < (r.due.length === 10 ? today : now);
  const keyword = query.trim().toLowerCase();
  const matches = keyword
    ? rows.filter((r) =>
        [r.title, r.project, r.module, r.feature, r.source, r.note, r.steps?.map((s) => s.title).join(' ')]
          .join(' ')
          .toLowerCase()
          .includes(keyword),
      )
    : rows;
  const periods = [
    { name: 'ทั้งหมด', Icon: ListTodo, items: matches },
    { name: 'วันนี้', Icon: Sun, items: matches.filter((r) => r.due.startsWith(today)) },
    { name: 'พรุ่งนี้', Icon: CalendarClock, items: matches.filter((r) => r.due.startsWith(tomorrow)) },
    {
      name: 'สัปดาห์นี้',
      Icon: CalendarRange,
      items: matches.filter((r) => {
        const day = r.due.slice(0, 10);
        return day >= monday && day <= sunday;
      }),
    },
    { name: 'เลยกำหนด', Icon: CircleAlert, items: matches.filter(late) },
  ];
  const selected = periods.find((item) => item.name === period) ?? periods[0];
  const filtered = [...selected.items].sort((a, b) => (a.due || 'z').localeCompare(b.due || 'z'));
  const confirmAction = (action: Confirmation) => {
    setError('');
    setPending(action);
  };
  const groups = (done: boolean) => {
    const result = new Map<string, Row[]>();
    for (const row of filtered.filter((r) => r.done === done)) {
      const day = row.due.slice(0, 10);
      const key = work
        ? row.project || 'งาน'
        : done
        ? 'เสร็จแล้ว'
        : late(row)
        ? 'เลยกำหนด'
        : !day
        ? 'ไม่ระบุเวลา'
        : day === today
        ? 'วันนี้'
        : day === tomorrow
        ? 'พรุ่งนี้'
        : labelDate(day);
      if (!result.has(key)) result.set(key, []);
      result.get(key)!.push(row);
    }
    return [...result].map(([name, items]) =>
      work ? (
        <WorkProject key={name} name={name} items={items} late={late} />
      ) : (
        <PersonalGroup
          key={name}
          name={name}
          items={items}
          today={today}
          filtered={!!query.trim()}
          controls={{ load, busy, channel: data?.channel, onConvert, confirmAction, focus, setFocus }}
        />
      ),
    );
  };
  const done = filtered.filter((r) => r.done).length;
  const active = groups(false);
  const percent = filtered.length ? Math.round((done / filtered.length) * 100) : 0;
  const scoped = !!keyword || period !== 'ทั้งหมด';
  const heading = work ? 'งานที่ได้รับมอบหมาย' : 'กิจกรรมส่วนตัว';
  const clearFilters = () => {
    setPeriod('ทั้งหมด');
    setQuery('');
    setSearch(false);
  };

  return (
    <section className="notebook-panel" aria-label={heading} aria-busy={busy}>
      <div className="notebook-head">
        <span className="notebook-emblem">
          {work ? <BriefcaseBusiness size={21} /> : <Sun size={23} />}
        </span>
        <div className="min-w-0 flex-1">
          <h2>{heading}</h2>
          <p>{work ? 'Google Sheets · อ่านอย่างเดียว' : formatThaiDateFull(today)}</p>
        </div>
        {data && (
          <div className="notebook-progress" role="status">
            <span>เสร็จแล้ว {done} จาก {filtered.length} รายการ</span>
            <strong>{percent}%</strong>
            <progress aria-label="ความคืบหน้า" max={Math.max(filtered.length, 1)} value={done} />
          </div>
        )}
        {data && (
          <button
            className="notebook-icon notebook-search-toggle"
            aria-label="ค้นหา"
            aria-expanded={search}
            onClick={() => {
              setSearch(!search);
              setQuery('');
            }}
          >
            {search ? <X size={18} /> : <Search size={17} />}
            <span>ค้นหา</span>
          </button>
        )}
        <button aria-label="รีเฟรช" title="รีเฟรช" disabled={busy} onClick={() => void load()} className="notebook-icon">
          <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
        </button>
      </div>
      {data && (
        <div className="notebook-period" role="group" aria-label="ช่วงเวลา">
          {periods.map(({ name, Icon, items }) => (
            <button
              key={name}
              aria-label={name}
              aria-description={items.length + ' รายการ'}
              aria-pressed={period === name}
              data-late={name === 'เลยกำหนด' && items.length > 0}
              onClick={() => setPeriod(name)}
            >
              <Icon size={17} />
              {name}
              <span>{items.length}</span>
            </button>
          ))}
        </div>
      )}
      <div className="notebook-list">
        {error && !pending && <p role="alert" className="notebook-alert">{error}</p>}
        {data?.notice && <p className="notebook-notice">{data.notice}</p>}
        {!data && busy && (
          <div role="status" aria-label="กำลังโหลดรายการ" className="space-y-4 p-4 animate-pulse">
            {[80, 65, 90].map((width) => (
              <div key={width} className="h-8 rounded bg-slate-100" style={{ width: width + '%' }} />
            ))}
          </div>
        )}
        {data && (
          <>
            {search && (
              <div className="notebook-search">
                <Search size={17} />
                <input
                  type="search"
                  aria-label="ค้นหารายการ"
                  autoFocus
                  placeholder={work ? 'ค้นหางานหรือโปรเจค' : 'ค้นหากิจกรรมหรือรายการย่อย'}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setSearch(false);
                      setQuery('');
                    }
                  }}
                />
              </div>
            )}
            {!work && <NewItem load={load} busy={busy} channel={data.channel} />}
            {!active.length && (
              <div className="notebook-empty">
                {keyword && !done ? <Search /> : done ? <CheckCircle2 /> : <ClipboardCheck />}
                <strong>
                  {keyword && !done ? 'ไม่พบรายการที่ค้นหา'
                    : data.notice ? 'ไม่มีรายการให้แสดง'
                    : scoped && !done ? 'ไม่มีรายการในช่วงนี้'
                    : done ? 'ไม่มีรายการค้าง'
                    : work ? 'ยังไม่มีงานที่ได้รับมอบหมาย' : 'เริ่มเช็กลิสต์ของคุณ'}
                </strong>
                {scoped ? <button onClick={clearFilters}>ล้างตัวกรอง</button>
                  : !work && !done && <p>พิมพ์กิจกรรมด้านบน แล้วกดปุ่มเพิ่มหรือกด Enter</p>}
              </div>
            )}
            {active}
            {done > 0 && (
              <details className="notebook-group" data-tone="done">
                <summary>
                  <CheckCircle2 size={18} />
                  เสร็จแล้ว {done}
                  <ChevronDown size={17} />
                </summary>
                {groups(true)}
              </details>
            )}
          </>
        )}
      </div>
      {pending && (
        <ChecklistConfirmation
          action={pending}
          busy={busy}
          error={error}
          load={async (op, fields) => {
            const saved = await load(op, fields);
            if (saved && op === 'advance' && focus?.id === pending.row.id) setFocus(null);
            return saved;
          }}
          close={() => {
            setPending(null);
            setError('');
          }}
        />
      )}
    </section>
  );
}

function ChecklistConfirmation({ action, busy, error, load, close }: {
  action: Confirmation;
  busy: boolean;
  error: string;
  load: Load;
  close: () => void;
}) {
  const { row, op } = action;
  const deleting = op === 'delete' || op === 'stepRemove';
  const step = 'step' in action ? action.step : undefined;
  const title = op === 'delete' ? 'ยืนยันการลบรายการ'
    : op === 'stepRemove' ? 'ยืนยันการลบรายการย่อย'
    : op === 'advance' ? 'จบรอบนี้ใช่ไหม'
    : op === 'done' && row.repeatDays ? 'หยุดทำซ้ำใช่ไหม'
    : 'ทำเสร็จแล้วใช่ไหม';
  const message = op === 'delete'
    ? 'รายการนี้และรายการย่อยจะหายจากเช็กลิสต์ของคุณ และจะหยุดแจ้งเตือนรายการนี้'
    : step ? 'รายการย่อยของ “' + row.title + '”'
    : op === 'advance' ? 'ระบบจะเลื่อนไปยังรอบถัดไปตามเวลาที่ตั้งไว้'
    : row.repeatDays ? 'รายการนี้จะย้ายไปที่ “เสร็จแล้ว” และหยุดแจ้งเตือนซ้ำ'
    : 'รายการนี้จะย้ายไปที่ “เสร็จแล้ว”';
  const submit = async () => {
    if (busy) return;
    const { id, due, done, repeatDays } = row;
    const fields = op === 'delete' ? { id, due, done, title: row.title }
      : op === 'advance' ? { id, due, repeatDays }
      : op === 'stepRemove' ? { id, stepId: action.step.id }
      : op === 'stepCheck' ? { id, stepId: action.step.id, done: true, due }
      : { id };
    if (await load(op, fields)) close();
  };
  const Icon = deleting ? Trash2 : CheckCircle2;
  return (
    <Modal isOpen onClose={() => { if (!busy) close(); }} title={title} size="md"
      headerAccent={deleting ? '#e11d48' : '#059669'}>
      <div className="space-y-4 break-words text-sm">
        <div className="space-y-1">
          <p className="text-base font-semibold text-slate-900">{step?.title ?? row.title}</p>
          <p className="text-slate-600">{message}</p>
        </div>
        {error && <p role="alert" className="text-rose-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button autoFocus className="btn-secondary" disabled={busy} onClick={close}>ยกเลิก</button>
          <button
            className={deleting ? 'notebook-confirm-delete' : 'btn-primary'}
            disabled={busy}
            onClick={submit}
          >
            <Icon size={16} />
            {busy ? 'กำลังบันทึก…' : deleting ? 'ยืนยันการลบ' : 'ยืนยัน'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Schedule({ channel, row }: { channel?: string; row?: Row }) {
  const [repeat, setRepeat] = useState(row?.repeatDays ?? 0);
  return (
    <div className="notebook-schedule">
      <input
        type="datetime-local"
        aria-label="วันและเวลาไทย"
        name="due"
        required={!!repeat}
        className="max-w-full min-w-0 border p-2"
        defaultValue={row?.due.includes('T') ? row.due : ''}
      />
      <select
        name="repeatDays"
        aria-label="ทำซ้ำ"
        className="border p-2"
        value={repeat}
        onChange={(e) => setRepeat(Number(e.target.value))}
      >
        <option value={0}>ไม่ทำซ้ำ</option>
        <option value={1}>ทุกวัน</option>
        <option value={7}>ทุกสัปดาห์</option>
      </select>
      <p className="basis-full text-[13px] text-slate-500">
        เวลาไทย ·{' '}
        {channel
          ? 'เตือนส่วนตัวทาง ' + (channel === 'line' ? 'LINE' : 'Telegram')
          : 'ยังไม่มีช่องทางแจ้งเตือน บันทึกไว้ดูในเว็บได้'}
      </p>
    </div>
  );
}

function scheduleFields(form: HTMLFormElement) {
  const fields = new FormData(form);
  return { due: fields.get('due') || '', repeatDays: Number(fields.get('repeatDays')) };
}

function NewItem({ load, busy, channel }: Controls) {
  const [title, setTitle] = useState('');
  const [schedule, setSchedule] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const quickAdd = (event: KeyboardEvent) => {
      if (event.code !== 'KeyA' || !event.shiftKey || event.altKey || event.ctrlKey ||
          event.metaKey || event.isComposing || event.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"], dialog[open]') ||
          (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]'))) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', quickAdd);
    return () => window.removeEventListener('keydown', quickAdd);
  }, []);
  return (
    <form
      className="notebook-new"
      onSubmit={async (e) => {
        e.preventDefault();
        if (title.trim() && !busy && (await load('add', { title, ...scheduleFields(e.currentTarget) }))) {
          setTitle('');
          setSchedule(false);
          input.current?.focus();
        }
      }}
    >
      <div className="notebook-entry">
        <Plus size={19} aria-hidden="true" />
        <input
          ref={input}
          aria-keyshortcuts="Shift+A"
          aria-label="ชื่อกิจกรรม"
          maxLength={160}
          required
          readOnly={busy}
          placeholder="เพิ่มกิจกรรมวันนี้…"
          className="min-w-0 flex-1 p-2"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        {!title && <kbd>Shift + A</kbd>}
        <button
          type="button"
          className="notebook-icon"
          disabled={busy}
          aria-label="ตั้งเวลาแจ้งเตือน"
          title="ตั้งเวลาแจ้งเตือน"
          aria-expanded={schedule}
          onClick={() => setSchedule(!schedule)}
        >
          <Bell size={17} />
          <span>ตั้งเตือน</span>
        </button>
        <button disabled={!title.trim() || busy} className="btn-primary">
          เพิ่ม
        </button>
      </div>
      {schedule && (
        <div className="mt-3">
          <Schedule channel={channel} />
        </div>
      )}
    </form>
  );
}

function WorkProject({ name, items, late }: { name: string; items: Row[]; late: (row: Row) => boolean }) {
  return (
    <section className="notebook-project">
      <div className="notebook-project-heading">
        <FolderOpen size={18} />
        <h3>{name}</h3>
        <span>{items.length}</span>
      </div>
      <ul>
        {items.map((row) => {
          const status = row.done ? 'เสร็จแล้ว' : row.status === 'review' ? 'รอตรวจ'
            : row.status === 'in_progress' ? 'กำลังทำ' : 'รอเริ่ม';
          return (
            <li key={row.id}>
              <div className="notebook-work-title">
                <h4>{row.title}</h4>
                <span data-status={row.done ? 'completed' : row.status}>{status}</span>
              </div>
              <div className="space-y-1 break-words text-sm leading-6 text-slate-700">
                {(row.module || row.feature) && (
                  <dl className="flex flex-wrap gap-x-6 gap-y-1">
                    {row.module && (
                      <div className="min-w-0">
                        <dt className="inline font-semibold">Module </dt>
                        <dd className="inline">{row.module}</dd>
                      </div>
                    )}
                    {row.feature && (
                      <div className="min-w-0">
                        <dt className="inline font-semibold">Feature </dt>
                        <dd className="inline">{row.feature}</dd>
                      </div>
                    )}
                  </dl>
                )}
                {row.reminders?.map((at, i) => (
                  <p key={i} className="flex items-center gap-2 text-sm font-medium text-indigo-700">
                    <Clock3 size={16} /> เตือนส่วนตัว {labelDate(at)} เวลา {at.slice(11, 16)} น.
                  </p>
                ))}
                {row.note && <p className="whitespace-pre-wrap">{row.note}</p>}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px]">
                  {row.ref && <span className="text-slate-500">แถว {row.ref.replace(/^R/, '')}</span>}
                  {row.start && <span>เริ่ม {labelDate(row.start)}</span>}
                  <span className={late(row) ? 'font-medium text-rose-700' : 'text-slate-600'}>
                    {row.due
                      ? (late(row) ? 'เลยกำหนด · ' : 'ครบกำหนด ') + labelDate(row.due)
                      : 'ยังไม่ระบุวันครบกำหนด'}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PersonalGroup({
  name,
  items,
  controls,
  today,
  filtered,
}: {
  name: string;
  items: Row[];
  controls: PersonalControls;
  today: string;
  filtered: boolean;
}) {
  const drag = useDropZone();
  const [expanded, setExpanded] = useState('');
  const { load, busy, confirmAction } = controls;
  const finished = items[0].done;
  const ordered = items.slice().sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
  const sortable = !finished && !filtered && items.length > 1;
  const move = (from: number, to: number) => {
    if (busy || from === to || to < 0 || to >= ordered.length) return;
    const ids = ordered.map((r) => r.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    void load('reorder', { ids });
  };
  const entries = (
    <ul data-drag-root>
      {ordered.map((row, index) => {
        const open = expanded === row.id;
        const advance = !!row.repeatDays && row.canSchedule;
        const toggle = () => setExpanded(open ? '' : row.id);
        const date = row.due.slice(0, 10);
        const marked = drag.target === String(index) && drag.active !== String(index);
        return (
          <li
            key={row.id}
            data-drop-id={index}
            data-expanded={open}
            data-focused={controls.focus?.id === row.id}
            data-dragging={drag.active === String(index)}
            data-drop={marked ? (Number(drag.active) > index ? 'above' : 'below') : undefined}
          >
            <div className="notebook-line">
              {sortable && (
                <button
                  className="notebook-grip"
                  aria-label={'จัดลำดับ ' + row.title}
                  title="ลากภายในกลุ่มหรือใช้ปุ่มลูกศรขึ้นลง"
                  disabled={busy}
                  data-grip
                  {...(!busy && drag.source(String(index), row.title, to => move(index, Number(to))))}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      move(index, index + (e.key === 'ArrowUp' ? -1 : 1));
                    }
                  }}
                  onClick={(e) => {
                    if (e.detail === 0) toggle();
                  }}
                >
                  <GripVertical size={16} />
                </button>
              )}
              {finished ? (
                <CheckCircle2 size={21} className="mx-2 shrink-0 text-emerald-700 motion-safe:animate-fade-up" />
              ) : (
                <button
                  className="notebook-icon notebook-check"
                  disabled={busy}
                  aria-label={'ทำเสร็จ ' + row.title}
                  title={
                    advance
                      ? 'เสร็จรอบนี้และเลื่อนไปรอบถัดไป'
                      : row.repeatDays
                      ? 'ปิดรายการและหยุดเตือนซ้ำ'
                      : 'ทำเสร็จ'
                  }
                  onClick={() => confirmAction({ row, op: advance ? 'advance' : 'done' })}
                >
                  <Square size={20} />
                </button>
              )}
              <button className="notebook-title" aria-expanded={open} onClick={toggle}>
                <span className="min-w-0 flex-1">
                  <span className={finished ? 'text-slate-500 line-through' : 'font-medium'}>
                    {row.title}
                  </span>
                  <span className="notebook-meta">
                    {row.source && row.source !== 'TaskFlow' && <span>{row.source}</span>}
                    {!!row.steps?.length && (
                      <span>
                        <ListChecks size={15} />
                        {row.steps.filter((s) => s.done).length}/{row.steps.length} รายการย่อย
                      </span>
                    )}
                    {!!row.repeatDays && (
                      <span>
                        <Repeat2 size={14} />
                        {row.repeatDays === 7 ? 'ทุกสัปดาห์' : 'ทุกวัน'}
                      </span>
                    )}
                  </span>
                </span>
                {date && (
                  <time dateTime={row.due}>
                    <Clock3 size={14} />
                    <span>
                      {date !== today && labelDate(date)}
                      {row.due.slice(11, 16) ? ' ' + row.due.slice(11, 16) : date === today ? 'วันนี้' : ''}
                    </span>
                  </time>
                )}
                {controls.focus?.id === row.id && <Timer size={17} className="shrink-0" />}
                <ChevronDown
                  size={17}
                  className={'shrink-0 text-slate-500 transition-transform ' + (open ? 'rotate-180' : '')}
                />
              </button>
              {!finished && !controls.focus && (
                <button
                  className="notebook-icon notebook-play"
                  title="จับเวลาเฉพาะในหน้านี้"
                  aria-label={'จับเวลา ' + row.title}
                  onClick={() => controls.setFocus({ id: row.id, title: row.title })}
                >
                  <Play size={16} />
                </button>
              )}
              <button
                className="notebook-icon notebook-delete"
                disabled={busy}
                aria-label={'ลบรายการ ' + row.title}
                title="ลบรายการ"
                onClick={() => confirmAction({ row, op: 'delete' })}
              >
                <Trash2 size={16} />
              </button>
            </div>
            {open && (
              <ItemDetails
                row={row}
                controls={controls}
                onClose={toggle}
                move={sortable ? (delta) => move(index, index + delta) : undefined}
                first={index === 0}
                last={index === ordered.length - 1}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
  return finished ? (
    entries
  ) : (
    <details open className="notebook-group" data-tone={name === 'เลยกำหนด' ? 'late' : name === 'วันนี้' ? 'today' : undefined}>
      <summary>
        {name === 'เลยกำหนด' ? <CircleAlert size={18} />
          : name === 'วันนี้' ? <CalendarCheck size={18} />
          : name === 'ไม่ระบุเวลา' ? <ListTodo size={18} /> : <CalendarDays size={18} />}
        {name}
        <span>{items.length}</span>
        <ChevronDown size={17} />
      </summary>
      {entries}
    </details>
  );
}

function ItemDetails({
  row,
  controls,
  onClose,
  move,
  first,
  last,
}: {
  row: Row;
  controls: PersonalControls;
  onClose: () => void;
  move?: (delta: number) => void;
  first: boolean;
  last: boolean;
}) {
  const { load, busy, channel, onConvert, confirmAction } = controls;
  const [edit, setEdit] = useState<{ previousTitle: string; title: string } | null>(null);
  const [schedule, setSchedule] = useState(false);
  const id = row.id;
  return (
    <div className="notebook-details">
      {row.steps?.map((s) => (
        <div key={s.id} className="flex items-center gap-2">
          <label className="flex min-h-10 min-w-0 flex-1 items-center gap-3">
            <input
              type="checkbox"
              className="h-4 w-4 shrink-0 accent-indigo-600"
              checked={s.done}
              disabled={busy || row.done}
              onChange={() => {
                if (s.done) void load('stepCheck', { id, stepId: s.id, done: false, due: row.due });
                else confirmAction({ row, op: 'stepCheck', step: s });
              }}
            />
            <span className={s.done ? 'text-slate-500 line-through' : ''}>{s.title}</span>
          </label>
          {!row.done && (
            <button
              className="notebook-icon notebook-delete"
              disabled={busy}
              aria-label={'ลบรายการย่อย ' + s.title}
              onClick={() => confirmAction({ row, op: 'stepRemove', step: s })}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      ))}
      {edit ? (
        <form
          className="notebook-rename"
          onSubmit={async (e) => {
            e.preventDefault();
            const title = edit.title.trim();
            if (!busy && title && title !== edit.previousTitle &&
                await load('rename', { id, title, previousTitle: edit.previousTitle })) {
              setEdit(null);
            }
          }}
        >
          <input
            autoFocus
            aria-label="แก้ไขชื่อรายการ"
            required
            maxLength={160}
            value={edit.title}
            readOnly={busy}
            onFocus={(e) => {
              e.currentTarget.select();
              e.currentTarget.form?.scrollIntoView?.({ block: 'nearest' });
            }}
            onChange={(e) => setEdit({ ...edit, title: e.target.value })}
            onKeyDown={(e) => {
              if (!busy && !e.nativeEvent.isComposing && e.key === 'Escape') setEdit(null);
            }}
          />
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => setEdit(null)}>
            ยกเลิก
          </button>
          <button className="btn-primary" disabled={busy || !edit.title.trim() || edit.title.trim() === edit.previousTitle}>
            บันทึกชื่อ
          </button>
        </form>
      ) : (
        <div className="notebook-actions">
          <button
            disabled={busy}
            onClick={() => {
              setSchedule(false);
              setEdit({ title: row.title, previousTitle: row.title });
            }}
          >
            <Pencil size={15} />
            แก้ไขชื่อ
          </button>
          {!row.done && row.canSchedule && (
            <button aria-expanded={schedule} onClick={() => setSchedule(!schedule)}>
              <Bell size={15} />
              ตั้งเวลาแจ้งเตือน
            </button>
          )}
          {!row.done && onConvert && (
            <button
              disabled={busy}
              onClick={() => onConvert(row.title, row.due.slice(0, 10), () => void load('done', { id }))}
            >
              <BriefcaseBusiness size={15} />
              เปลี่ยนเป็นงาน
            </button>
          )}
          {!row.done && move && (
            <div className="ml-auto flex">
              <button disabled={busy || first} aria-label="เลื่อนขึ้น" onClick={() => move(-1)}>
                <ArrowUp size={16} />
              </button>
              <button disabled={busy || last} aria-label="เลื่อนลง" onClick={() => move(1)}>
                <ArrowDown size={16} />
              </button>
            </div>
          )}
        </div>
      )}
      {!row.done && schedule && (
        <form
          className="space-y-2 pt-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!busy && (await load('schedule', { id, ...scheduleFields(e.currentTarget) }))) onClose();
          }}
        >
          <Schedule channel={channel} row={row} />
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary" disabled={busy}>
              บันทึกเวลา
            </button>
            {!!row.repeatDays && (
              <button
                type="button"
                className="text-rose-700"
                disabled={busy}
                onClick={() => confirmAction({ row, op: 'done' })}
              >
                ปิดรายการและหยุดทำซ้ำ
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
