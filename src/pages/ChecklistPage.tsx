import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  BriefcaseBusiness,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock3,
  GripVertical,
  House,
  ListPlus,
  Plus,
  RefreshCw,
  Repeat2,
  Search,
  Square,
  SquareCheck,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { canCreateTask } from '../domain/rbac';
import { addDays, formatThaiDateShort } from '../domain/dates';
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
const bangkok = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16);
const labelDate = (date: string) => formatThaiDateShort(date.slice(0, 10));

export function ChecklistPage({ onConvert }: { onConvert?: Convert } = {}) {
  const { currentUser } = useAuth();
  const [source, setSource] = useState('ส่วนตัว');
  return (
    <div className="notebook mx-auto max-w-4xl space-y-4 pb-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="sr-only">เช็กลิสต์</h1>
        <div className="view-tabs" role="group" aria-label="แหล่งรายการ">
          {['ส่วนตัว', 'งาน', 'รวม'].map((name, i) => (
            <button
              key={name}
              aria-pressed={source === name}
              onClick={() => setSource(name)}
              className={'view-tab ' + (source === name ? 'view-tab-active' : 'view-tab-idle')}
            >
              {i === 0 ? <House size={16} /> : i === 1 ? <BriefcaseBusiness size={16} /> : null}
              {name}
            </button>
          ))}
        </div>
      </div>
      {currentUser &&
        (source === 'รวม' ? [false, true] : [source === 'งาน']).map((work) => (
          <ChecklistPanel
            key={currentUser.id + String(work)}
            uid={currentUser.id}
            work={work}
            onConvert={canCreateTask(currentUser) ? onConvert : undefined}
          />
        ))}
    </div>
  );
}

function ChecklistPanel({ uid, work, onConvert }: { uid: string; work: boolean; onConvert?: Convert }) {
  const [data, setData] = useState<Data>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
    const refresh = () => {
      if (!busy && !document.hidden) void load();
    };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [busy, load]);

  const rows = data?.items ?? [];
  const today = now.slice(0, 10);
  const tomorrow = addDays(today, 1);
  const monday = addDays(today, -((new Date(today).getUTCDay() + 6) % 7));
  const sunday = addDays(monday, 6);
  const late = (r: Row) => !!r.due && !r.done && r.due < (r.due.length === 10 ? today : now);
  const overdue = rows.filter(late).length;
  const filtered = rows
    .filter((r) => {
      const day = r.due.slice(0, 10);
      const inPeriod =
        period === 'ทั้งหมด' ||
        (period === 'วันนี้' && day === today) ||
        (period === 'พรุ่งนี้' && day === tomorrow) ||
        (period === 'สัปดาห์นี้' && day >= monday && day <= sunday) ||
        (period === 'เลยกำหนด' && late(r));
      return (
        inPeriod &&
        [r.title, r.project, r.module, r.feature, r.source, r.note, r.steps?.map((s) => s.title).join(' ')]
          .join(' ')
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      );
    })
    .sort((a, b) => (a.due || 'z').localeCompare(b.due || 'z'));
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
          controls={{ load, busy, channel: data?.channel, onConvert }}
        />
      ),
    );
  };
  const done = filtered.filter((r) => r.done).length;
  const active = groups(false);
  return (
    <section className="surface" aria-busy={busy}>
      <div className="notebook-head">
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-base">{work ? 'งานที่ได้รับมอบหมาย' : 'กิจกรรมส่วนตัว'}</h2>
          <p className="text-slate-500 text-[13px]">
            {work ? 'Google Sheets · อ่านอย่างเดียว' : labelDate(today)}
          </p>
        </div>
        {data && (
          <div role="status" className="min-w-24 text-[13px] font-medium tabular-nums text-slate-600">
            เสร็จแล้ว {done} จาก {filtered.length}
            <div className="mt-1 h-1.5 rounded bg-slate-100">
              <div
                className="h-full rounded bg-emerald-600 transition-all"
                style={{ width: (filtered.length ? (100 * done) / filtered.length : 0) + '%' }}
              />
            </div>
          </div>
        )}
        <button aria-label="รีเฟรช" disabled={busy} onClick={() => void load()} className="notebook-icon">
          <RefreshCw size={17} className={busy ? 'animate-spin' : ''} />
        </button>
      </div>
      {error && (
        <p role="alert" className="bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </p>
      )}
      {data?.notice && <p className="bg-amber-50 p-4 text-sm text-amber-700">{data.notice}</p>}
      {!data && busy && (
        <div role="status" aria-label="กำลังโหลดรายการ" className="space-y-4 p-4 animate-pulse">
          {[80, 65, 90].map((width) => (
            <div key={width} className="h-8 rounded bg-slate-100" style={{ width: width + '%' }} />
          ))}
        </div>
      )}
      {data && (
        <>
          <div className="notebook-period">
            {['วันนี้', 'พรุ่งนี้', 'สัปดาห์นี้', 'ทั้งหมด'].map((name) => (
              <button key={name} aria-pressed={period === name} onClick={() => setPeriod(name)}>
                {name}
              </button>
            ))}
            {(overdue > 0 || period === 'เลยกำหนด') && (
              <button
                className="text-rose-700"
                aria-pressed={period === 'เลยกำหนด'}
                onClick={() => setPeriod('เลยกำหนด')}
              >
                เลยกำหนด {overdue}
              </button>
            )}
            <button
              className="notebook-icon ml-auto"
              aria-label="ค้นหา"
              aria-expanded={search}
              onClick={() => {
                setSearch(!search);
                setQuery('');
              }}
            >
              <Search size={17} />
            </button>
          </div>
          {search && (
            <div className="px-4 pt-3">
              <input
                type="search"
                aria-label="ค้นหารายการ"
                autoFocus
                placeholder={work ? 'ค้นหางานหรือโครงการ' : 'ค้นหากิจกรรม'}
                className="w-full border p-2 text-sm"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
          {!work && <NewItem load={load} busy={busy} channel={data.channel} />}
          {!active.length && (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
              <CheckCircle2 size={19} />
              {query && !done
                ? 'ไม่พบรายการที่ค้นหา'
                : data.notice
                ? 'ไม่มีรายการให้แสดง'
                : 'ไม่มีรายการค้าง'}
            </div>
          )}
          {active}
          {done > 0 && (
            <details className="notebook-group border-t">
              <summary className="text-emerald-700">
                <ChevronDown size={17} />
                เสร็จแล้ว {done}
              </summary>
              {groups(true)}
            </details>
          )}
        </>
      )}
    </section>
  );
}

function Schedule({ channel, row }: { channel?: string; row?: Row }) {
  const [repeat, setRepeat] = useState(row?.repeatDays ?? 0);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <input
        type="datetime-local"
        aria-label="วันและเวลาไทย"
        name="due"
        required={!!repeat}
        className="max-w-full min-w-0 border p-2"
        defaultValue={row?.due}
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
  return (
    <form
      className="p-3 sm:px-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (title.trim() && !busy && (await load('add', { title, ...scheduleFields(e.currentTarget) }))) {
          setTitle('');
          setSchedule(false);
          input.current?.focus();
        }
      }}
    >
      <div className="flex items-center gap-1">
        <Plus aria-hidden size={19} className="shrink-0 text-indigo-600" />
        <input
          ref={input}
          aria-label="ชื่อกิจกรรม"
          maxLength={160}
          required
          readOnly={busy}
          placeholder="เพิ่มรายการใหม่…"
          className="min-w-0 flex-1 p-2"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <button
          type="button"
          className="notebook-icon"
          disabled={busy}
          aria-label="ตั้งเวลาแจ้งเตือน"
          title="ตั้งเวลาแจ้งเตือน"
          aria-expanded={schedule}
          onClick={() => setSchedule(!schedule)}
        >
          <Bell size={18} />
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
    <section className="border-t px-4 py-4 sm:px-6">
      <h2 className="break-words text-lg font-semibold">{name}</h2>
      <ul className="divide-y">
        {items.map((row) => {
          const [status, tone] = row.done
            ? ['เสร็จแล้ว', 'bg-emerald-50 text-emerald-700']
            : row.status === 'review'
            ? ['รอตรวจ', 'bg-amber-50 text-amber-700']
            : row.status === 'in_progress'
            ? ['กำลังทำ', 'bg-indigo-50 text-indigo-700']
            : ['รอเริ่ม', 'bg-slate-100 text-slate-600'];
          const Icon = row.done ? SquareCheck : Square;
          return (
            <li key={row.id} className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-2 gap-y-1 py-4">
              <Icon
                aria-hidden
                size={22}
                className={row.done ? 'mt-1 text-emerald-700' : 'mt-1 text-slate-500'}
              />
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 break-words font-medium text-[15px]">{row.title}</h3>
                <div className="flex items-center gap-2 text-[13px]">
                  {row.ref && <span className="text-slate-500">แถว {row.ref.replace(/^R/, '')}</span>}
                  <span className={'rounded-md px-2.5 py-1 font-medium ' + tone}>{status}</span>
                </div>
              </div>
              <div className="col-start-2 space-y-1 break-words text-sm leading-6 text-slate-700">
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
  controls: Controls;
  today: string;
  filtered: boolean;
}) {
  const [drag, setDrag] = useState<{ from: number; to: number }>();
  const [expanded, setExpanded] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const { load, busy } = controls;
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
    <ul ref={list} className="divide-y">
      {ordered.map((row, index) => {
        const open = expanded === row.id;
        const advance = !!row.repeatDays && row.canSchedule;
        const toggle = () => setExpanded(open ? '' : row.id);
        const date = row.due.slice(0, 10);
        const marked = drag?.to === index && drag.from !== index;
        return (
          <li
            key={row.id}
            data-dragging={drag?.from === index}
            data-drop={marked ? (drag.from > index ? 'above' : 'below') : undefined}
          >
            <div className="notebook-line">
              {sortable && (
                <button
                  className="notebook-grip"
                  aria-label={'จัดลำดับ ' + row.title}
                  title="ลากภายในกลุ่มหรือใช้ปุ่มลูกศรขึ้นลง"
                  disabled={busy}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || !e.isPrimary) return;
                    e.currentTarget.focus({ preventScroll: true });
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setDrag({ from: index, to: index });
                  }}
                  onPointerMove={(e) => {
                    if (!drag || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
                    const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('li');
                    if (!target || !list.current || target.parentElement !== list.current) return;
                    const to = Array.from(list.current.children).indexOf(target);
                    if (to !== drag.to) setDrag({ ...drag, to });
                  }}
                  onPointerUp={() => {
                    if (drag) move(drag.from, drag.to);
                    setDrag(undefined);
                  }}
                  onLostPointerCapture={() => setDrag(undefined)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setDrag(undefined);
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
                  className="notebook-icon"
                  disabled={busy}
                  aria-label={'ทำเสร็จ ' + row.title}
                  title={
                    advance
                      ? 'เสร็จรอบนี้และเลื่อนไปรอบถัดไป'
                      : row.repeatDays
                      ? 'ปิดรายการและหยุดเตือนซ้ำ'
                      : 'ทำเสร็จ'
                  }
                  onClick={() =>
                    void (advance
                      ? load('advance', { id: row.id, due: row.due, repeatDays: row.repeatDays })
                      : load('done', { id: row.id }))
                  }
                >
                  <Circle size={21} />
                </button>
              )}
              <button className="notebook-title" aria-expanded={open} onClick={toggle}>
                <span className="min-w-0 flex-1">
                  <span className={finished ? 'text-slate-500 line-through' : 'font-medium'}>
                    {row.title}
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[13px] text-slate-500">
                    {row.source && <span>{row.source}</span>}
                    {!!row.steps?.length && (
                      <span>
                        {row.steps.filter((s) => s.done).length}/{row.steps.length} รายการย่อย
                      </span>
                    )}
                    {!!row.repeatDays && (
                      <span className="inline-flex items-center gap-1">
                        <Repeat2 size={14} />
                        {row.repeatDays === 7 ? 'ทุกสัปดาห์' : 'ทุกวัน'}
                      </span>
                    )}
                  </span>
                </span>
                {date && (
                  <time
                    dateTime={row.due}
                    className={name === 'เลยกำหนด' ? 'text-rose-700' : 'text-slate-600'}
                  >
                    {date !== today && <span className="block">{labelDate(date)}</span>}
                    {row.due.slice(11, 16) || (date === today ? 'วันนี้' : '')}
                  </time>
                )}
                <ChevronDown
                  size={17}
                  className={'shrink-0 text-slate-500 transition-transform ' + (open ? 'rotate-180' : '')}
                />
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
    <details open className="notebook-group border-t">
      <summary className={name === 'เลยกำหนด' ? 'text-rose-700' : ''}>
        <ChevronDown size={17} />
        {name}
        <span className="text-[13px] font-normal text-slate-500">{items.length}</span>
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
  controls: Controls;
  onClose: () => void;
  move?: (delta: number) => void;
  first: boolean;
  last: boolean;
}) {
  const { load, busy, channel, onConvert } = controls;
  const [step, setStep] = useState('');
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
              onChange={() => void load('stepCheck', { id, stepId: s.id, done: !s.done, due: row.due })}
            />
            <span className={s.done ? 'text-slate-500 line-through' : ''}>{s.title}</span>
          </label>
          {!row.done && (
            <button
              className="notebook-icon"
              disabled={busy}
              aria-label={'ลบรายการย่อย ' + s.title}
              onClick={() => void load('stepRemove', { id, stepId: s.id })}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      ))}
      {row.done && !row.steps?.length && <p className="text-slate-500">ไม่มีรายการย่อย</p>}
      {!row.done && (
        <>
          {(row.steps?.length ?? 0) < 100 && (
            <form
              className="flex items-center gap-1"
              onSubmit={async (e) => {
                e.preventDefault();
                if (step.trim() && !busy && (await load('stepAdd', { id, title: step }))) setStep('');
              }}
            >
              <ListPlus size={18} className="shrink-0 text-slate-500" />
              <input
                aria-label="ชื่อรายการย่อย"
                className="min-w-0 flex-1 p-2"
                required
                maxLength={160}
                placeholder="เพิ่มรายการย่อย…"
                value={step}
                readOnly={busy}
                onChange={(e) => setStep(e.target.value)}
              />
              <button className="notebook-icon" aria-label="เพิ่มรายการย่อย" disabled={busy || !step.trim()}>
                <Plus size={18} />
              </button>
            </form>
          )}
          <div className="notebook-actions">
            {row.canSchedule && (
              <button aria-expanded={schedule} onClick={() => setSchedule(!schedule)}>
                <Bell size={15} />
                ตั้งเวลาแจ้งเตือน
              </button>
            )}
            {onConvert && (
              <button
                disabled={busy}
                onClick={() => onConvert(row.title, row.due.slice(0, 10), () => void load('done', { id }))}
              >
                <BriefcaseBusiness size={15} />
                เปลี่ยนเป็นงาน
              </button>
            )}
            {move && (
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
          {schedule && (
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
                    onClick={() => void load('done', { id })}
                  >
                    ปิดรายการและหยุดทำซ้ำ
                  </button>
                )}
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
