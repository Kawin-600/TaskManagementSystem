import { useDropZone } from '../components/workspace/useDragPreview';
import { useLayoutEffect, useEffect, useRef, useState } from 'react';
import {
  UserRoundPlus,
  ChevronRight,
  ChevronDown,
  Plus,
  Search,
  Trash2,
  Undo2,
  Redo2,
  Check,
  Folder,
  GripVertical,
  Pencil,
  X,
  RotateCcw,
  ArrowRight,
  ClipboardList,
  CalendarDays,
  Cloud,
  AlertCircle,
} from 'lucide-react';
import './drafts.css';

type Row = {
  id: string;
  module: string;
  feature: string;
  title: string;
  owner?: string;
  date: string;
  due: string;
  start: string;
  note: string;
  detail: string;
  status: string;
  removed: boolean;
};
type Entry = { id: string; name: string; group: string; created: string; count: number };
type Model = {
  id: string;
  rev: number;
  group: string;
  name: string;
  originalName: string;
  quote: string;
  created: string;
  baseline: string;
  rows: Row[];
  original: Row[];
  members: { id: string; name: string }[];
  projects: { id: string; name: string; url: string }[];
};
type Form = Pick<Model, 'rows' | 'name'>;
type Review = { message: string; confirm: string; success: boolean };
const statuses: Record<string, string> = {
  todo: 'ยังไม่เริ่ม',
  in_progress: 'กำลังทำ',
  review: 'รอตรวจ',
  completed: 'เสร็จแล้ว',
};
const empty = (module: string, feature: string): Row => ({
  id: 'new-' + crypto.randomUUID(),
  module,
  feature,
  title: '',
  start: '',
  date: '',
  due: '',
  status: 'todo',
  note: '',
  detail: '',
  removed: false,
});
function demo(): Model {
  const rows = [
    ['เข้าสู่ระบบ', 'ยืนยันตัวตน', 'เข้าสู่ระบบด้วยรหัสผ่าน', 'a'],
    ['จัดการหลังบ้าน', 'ฐานข้อมูล', 'สร้างตารางห้องประชุม', 'b'],
    ['จัดการหลังบ้าน', 'เชื่อมต่อข้อมูล', 'API ตรวจสอบห้องว่าง', ''],
    ['จัดการสิทธิ์', 'ระดับผู้ใช้งาน', 'ผู้ใช้ทั่วไป', 'a'],
    ['จัดการสิทธิ์', 'ระดับผู้ใช้งาน', 'เจ้าหน้าที่', 'a'],
    ['จัดการสิทธิ์', 'ระดับผู้ใช้งาน', 'ผู้บริหาร', 'b'],
  ].map(([m, f, title, owner], i) => ({
    ...empty(m, f),
    title,
    owner,
    id: String(i),
    status: i ? 'todo' : 'in_progress',
  }));
  return {
    id: 'demo',
    rev: 0,
    group: 'ทีมตัวอย่าง',
    quote: 'แบ่งงานจองห้องประชุมเป็น 3 ส่วน',
    name: 'ระบบจองห้องประชุม',
    originalName: 'ระบบจองห้องประชุม',
    created: '',
    baseline: '',
    members: [
      { id: 'a', name: 'กวิน' },
      { id: 'b', name: 'นิว' },
    ],
    projects: [{ id: 'p', name: 'ชีตตัวอย่าง', url: '' }],
    rows,
    original: rows,
  };
}
const secret = location.pathname === '/drafts' ? location.hash.slice(1) : '';
export const isDirectDraft = location.pathname === '/drafts' &&
  !!(secret || (sessionStorage.getItem('tf-web-draft') && sessionStorage.getItem('tf-draft-id')));
if (secret) history.replaceState(history.state, '', location.pathname);
async function api<T>(body: object): Promise<T> {
  const key = isDirectDraft && sessionStorage.getItem('tf-web-draft');
  const response = await fetch('/api/draft-editor', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-TaskFlow': 'draft',
      ...(key ? { Authorization: 'Bearer ' + key } : {}),
    },
    body: JSON.stringify(body),
  });
  if (response.status === 401 || response.status === 403) {
    sessionStorage.removeItem('tf-web-draft');
    throw Error('สิทธิ์หมดอายุ กรุณาเปิดลิงก์ใหม่จากแชตส่วนตัว หรือเข้าสู่ระบบ TaskFlow อีกครั้ง');
  }
  const data = await response.json();
  if (!response.ok) throw Error(data.error || 'โหลดข้อมูลไม่สำเร็จ');
  return data;
}
let exchange: Promise<string> | undefined;
async function session() {
  if (!isDirectDraft) return null;
  if (secret)
    return (exchange ??= api<{ id: string; key: string }>({ op: 'exchange', ticket: secret }).then(
      ({ id, key }) => {
        sessionStorage.setItem('tf-web-draft', key);
        sessionStorage.setItem('tf-draft-id', id);
        return id;
      },
    ));
  return sessionStorage.getItem('tf-web-draft') ? sessionStorage.getItem('tf-draft-id') : null;
}
type PendingJob = {
  id: string; title: string; group: string; due: string; day?: string;
  module?: string; feature?: string; sheetReview: boolean;
  choices: { id: string; name: string; alias?: string }[];
};

type DraftTab = 'drafts' | 'jobs' | 'sheets';
type DraftProps = { onSaveError?: (message: string) => void };

export default function DraftsPage({ onSaveError, initialTab }: DraftProps & { initialTab?: DraftTab }) {
  const [tab, setTab] = useState<DraftTab>(initialTab ?? 'drafts');
  type Sheet={id:string;name:string;revision:number;items:{n:number;text:string;remove:boolean}[]};
  const [sheets,setSheets]=useState<Sheet[]>([]);
  async function decide(sheet:Sheet,selected:number[],action:'reject'|'approve'|'delete'|'edit',edit?:{field:string;value:string}){
    const label=action==='delete'?'ลบออกจาก Google Sheets':action==='reject'?'ปฏิเสธ':'บันทึกลง Google Sheets';
    if(assigning||action!=='edit'&&!window.confirm([label,sheet.name,...sheet.items.filter(i=>selected.includes(i.n)).map(i=>i.text)].join('\n\n')))return;
    setAssigning(true);
    try{
      const result=await api<{message:string}>({op:'sheetDecision',action,...edit,id:sheet.id,revision:sheet.revision,selected});
      setResult(result.message);
      await load(undefined,'sheets');
    }catch(e){setError((e as Error).message);}finally{setAssigning(false);}
  }
  const [jobs, setJobs] = useState<PendingJob[]>([]);
  const [assigning,setAssigning] = useState(false);
  const [model, setModel] = useState<Model | null>(null);
  const [list, setList] = useState<Entry[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [result, setResult] = useState('');
  const [direct, setDirect] = useState(isDirectDraft);
  async function assign(job: PendingJob, owner: string) {
    if(assigning || !owner)return;
    setAssigning(true);
    setResult('');
    setError('');
    try {
      const {message} = await api<{message:string}>({op:'assignJob',id:job.id,title:job.title,due:job.due,owner});
      setJobs(old=>old.filter(row=>row.id!==job.id));
      setResult(message);
    } catch(e) {
      setError((e as Error).message);
    } finally {
      setAssigning(false);
    }
  }
  async function load(id?: string, view = tab) {
    setTab(view);
    setLoading(true);
    setError('');
    setModel(null);
    try {
      const selected = await session();
      setDirect(!!selected);
      if (selected || id) setModel(await api<Model>({ op: 'load', id: selected || id }));
      else if(view==='sheets')setSheets((await api<{sheets:Sheet[]}>({op:'sheetQueue'})).sheets);
      else if (view==='jobs') setJobs((await api<{jobs:PendingJob[]}>({op:'jobs'})).jobs);
      else setList((await api<{ drafts: Entry[] }>({ op: 'list' })).drafts);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    if (location.search === '?demo' && !isDirectDraft) {
      setModel(demo());
      setLoading(false);
    } else void load();
  }, []);
  return (
    <div className={isDirectDraft ? 'draft-shell' : 'draft-shell draft-embedded'}>
      {isDirectDraft && <header><div className="draft-width"><strong>TaskFlow Pro</strong>
        <ChevronRight size={16} /> โครงการรอตรวจ</div></header>}
      {loading ? (
        <div role="status" className="draft-width draft-content">
          <span className="sr-only">กำลังโหลดรายการ…</span>
          {[1, 2, 3].map(id => <div key={id} className="mb-3 h-16 animate-pulse rounded-xl bg-slate-100" />)}
        </div>
      ) : model ? (
        <Editor
          model={model}
          direct={direct}
          onSaveError={onSaveError}
          close={(message) => {
            setModel(null);
            setResult(message);
            if (!direct) void load();
          }}
        />
      ) : (
        <div className="draft-width draft-content">
          {!direct && <>
            <div className="draft-line">
              {initialTab ? <span className="text-sm text-slate-500">{!error && `${tab === 'sheets' ? sheets.length : tab === 'jobs' ? jobs.length : list.length} รายการ`}</span> : <h1>รายการรอตรวจ</h1>}
              <button disabled={assigning} onClick={() => {setResult('');void load();}}>โหลดใหม่</button>
            </div>
            {!initialTab && <div className="review-switch" role="group" aria-label="เลือกรายการรอตรวจ">
              {(['drafts','jobs','sheets'] as const).map(view=>(
                <button key={view} disabled={assigning} aria-pressed={tab===view}
                  onClick={()=>{if(view!==tab){setResult('');void load(undefined,view);}}}>
                  {view==='sheets'?<ClipboardList/>:view==='drafts'?<Folder/>:<UserRoundPlus/>}
                  {view==='sheets'?'ชีตรออนุมัติ':view==='drafts'?'โครงการรอตรวจ':'งานรอผู้รับผิดชอบ'}
                  {view===tab&&!error&&<b>{view==='sheets'?sheets.length:view==='drafts'?list.length:jobs.length}</b>}
                </button>
              ))}
            </div>}
          </>}
          {result && <div role="status" className="draft-alert success">{result}</div>}
          {error && <div role="alert" className="draft-alert">{error}</div>}
          {!direct&&!error&&tab==='sheets'&&<>
            {!sheets.length&&<div className="draft-empty">ไม่มีชีตรออนุมัติ</div>}
            {sheets.map(sheet=><section key={sheet.id} className="mb-4 rounded-xl border bg-white p-4">
              <h2>{sheet.name}</h2>
              {sheet.items.map(item=><div key={item.n} className="border-b py-3">
                <p className="whitespace-pre-line break-words">{item.text}</p>
                {!item.remove&&<details><summary>แก้ไขข้อเสนอ</summary>
                  <form className="flex flex-wrap gap-2 py-2" onSubmit={event=>{
                    event.preventDefault();
                    const data=new FormData(event.currentTarget);
                    void decide(sheet,[item.n],'edit',{field:String(data.get('field')),value:String(data.get('value'))});
                  }}>
                    <select name="field" aria-label="ข้อมูลที่แก้ไข">{['ชื่องาน','ผู้รับผิดชอบ','สถานะ','เริ่ม','กำหนดส่ง','หมายเหตุ'].map(f=><option key={f}>{f}</option>)}</select>
                    <input name="value" required maxLength={300} aria-label="ค่าใหม่" placeholder="ค่าใหม่" />
                    <button disabled={assigning}>บันทึกข้อเสนอ</button>
                    <small>ใช้ชื่อในชีต วันที่ YYYY-MM-DD หรือสถานะ ยังไม่เริ่ม / กำลังทำ / รอตรวจ / เสร็จแล้ว</small>
                  </form></details>}
                <button disabled={assigning} onClick={()=>decide(sheet,[item.n],item.remove?'delete':'approve')}>{item.remove?'ยืนยันการลบ':'อนุมัติ'}</button>
                <button disabled={assigning} onClick={()=>decide(sheet,[item.n],'reject')}>ปฏิเสธ</button>
              </div>)}
              {sheet.items.filter(i=>!i.remove).length>1&&<button disabled={assigning} onClick={()=>decide(sheet,sheet.items.filter(i=>!i.remove).map(i=>i.n),'approve')}>อนุมัติทั้งหมด ยกเว้นรายการลบ</button>}
            </section>)}
          </>}
          {!direct && !error && tab==='jobs' && <>
            {jobs.map(job=><AssignmentRow key={job.id} job={job} busy={assigning} assign={assign}/>)}
            {!jobs.length&&<div className="draft-empty">
              <UserRoundPlus size={40}/><h2>ไม่มีงานรอผู้รับผิดชอบ</h2>
              <p>งานที่ยังไม่ได้มอบหมายในกลุ่มที่คุณดูแลจะแสดงที่นี่</p>
            </div>}
          </>}
          {!direct && !error && tab==='drafts' && (
            <>
              {list.map((d) => (
                <button key={d.id} className="draft-entry" onClick={() => void load(d.id)}>
                  <Folder />
                  <span>
                    <b>{d.name}</b>
                    <small>
                      {d.group} · {d.created}
                    </small>
                  </span>
                  <span className="ml-auto">{d.count} งาน</span>
                  <ChevronRight />
                </button>
              ))}
              {!list.length && (
                <div className="draft-empty">
                  <ClipboardList size={40} />
                  <h2>ยังไม่มีโครงการรอตรวจ</h2>
                  <p>เมื่อกลุ่มสรุปงานใหม่ด้วย /plan ฉบับร่างที่คุณดูแลจะปรากฏที่นี่</p>
                </div>
              )}
            </>
          )}
          {!direct && tab==='drafts' && (
            <button className="mt-4"  onClick={() => setModel(demo())}>
              ลองแก้ไขโครงการตัวอย่าง <ArrowRight size={15} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function AssignmentRow({job,busy,assign}:{job:PendingJob;busy:boolean;assign:(job:PendingJob,owner:string)=>Promise<void>}){
  const [owner,setOwner]=useState('');
  const [confirm,setConfirm]=useState(false);
  const person=job.choices.find(c=>c.id===owner);
  return <article className="assignment-row">
    <div>
      <small>{job.group}</small>
      <h2>{job.title}</h2>
      {(job.module||job.feature)&&<p>{[job.module,job.feature].filter(Boolean).join(' / ')}</p>}
      <small>กำหนดส่ง {job.due.replace('T',' ')||[job.day,'ไม่ระบุเวลา'].filter(Boolean).join(' · ')}</small>
      {job.sheetReview&&<p>การเปลี่ยนผู้รับในชีตต้องผ่านการอนุมัติอีกครั้ง</p>}
    </div>
    {job.choices.length===0?<p>ยังไม่มีบัญชีที่เชื่อมกับกลุ่มและรับงานนี้ได้</p>:
      <div className="assignment-controls">
        {confirm&&person?<>
          <span>มอบหมายให้ <strong>{person.name}</strong> และแจ้งทางแชตส่วนตัว?</span>
          <button disabled={busy} onClick={()=>setConfirm(false)}>ย้อนกลับ</button>
          <button className="primary" disabled={busy} onClick={()=>void assign(job,owner)}>ยืนยัน</button>
        </>:<>
          <select aria-label={'ผู้รับงาน '+job.title} disabled={busy} value={owner} onChange={e=>setOwner(e.target.value)}>
            <option value="">เลือกผู้รับผิดชอบ</option>
            {job.choices.map(c=><option value={c.id} key={c.id}>{c.name}{c.alias?' · '+c.alias:''}</option>)}
          </select>
          <button className="primary" disabled={!person||busy} onClick={()=>setConfirm(true)}>มอบหมาย</button>
        </>}
      </div>}
  </article>;
}

const equal = (x: Row, y: Row) => (Object.keys(y) as (keyof Row)[]).every((k) => (x[k] ?? '') === (y[k] ?? ''));
function Editor({ model, direct, close, onSaveError }: DraftProps & { model: Model; direct: boolean; close: (message: string) => void }) {
  const drag = useDropZone();
  const actions = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const footer = actions.current;
    const shell = footer?.closest<HTMLElement>('.app-shell');
    const pane = footer?.closest('main');
    if (!footer || !shell || !pane) return;
    // Keep the launcher above the sticky actions on desktop. Phones have a dedicated navigation slot.
    const desktop = window.matchMedia?.('(min-width: 1024px)');
    const measure = () => {
      if (desktop && !desktop.matches) {
        shell.style.removeProperty('--action-clearance');
        return;
      }
      // The page entrance animates the footer, so measure its resting edge from the scroll container.
      const inset = parseFloat(getComputedStyle(pane).paddingBottom) || 0;
      const bottom = pane.getBoundingClientRect().bottom - inset;
      const offset = window.innerHeight - bottom + footer.getBoundingClientRect().height + 16;
      shell.style.setProperty('--action-clearance', Math.min(offset, window.innerHeight - 68) + 'px');
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(footer);
    observer?.observe(pane);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      shell.style.removeProperty('--action-clearance');
    };
  }, []);
  const example = model.id === 'demo';
  const [form, setForm] = useState<Form>({ name: model.name, rows: model.rows });
  const { name, rows } = form;
  const undo = useRef<Form[]>([]),
    redo = useRef<Form[]>([]);
  const rev = useRef(model.rev),
    last = useRef(form),
    current = useRef(form);
  const sending = useRef<Promise<void> | null>(null);
  const [save, setSave] = useState('บันทึกแล้ว');
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all'),
    [owner, setOwner] = useState(''),
    [status, setStatus] = useState(''),
    [q, setQ] = useState('');
  const [collapsed, collapse] = useState<string[]>([]);
  const [selected, select] = useState<string[]>([]);
  const [edit, setEdit] = useState<Row | null>(null);
  const [batch, setBatch] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(
    model.projects.find((p) => p.name === model.name)?.id || model.projects[0]?.id || '',
  );
  const [existing, setExisting] = useState(model.projects.some((p) => p.name === model.name));
  const [cancel, setCancel] = useState(false);
  function change(next: Form, record = true) {
    if (busy) return;
    if (record) {
      undo.current = [...undo.current.slice(-49), form];
      redo.current = [];
    }
    setForm(next);
    current.current = next;
    setSave('รอบันทึก');
    setError('');
  }
  function moveHistory(back: boolean) {
    const from = back ? undo : redo,
      to = back ? redo : undo;
    const prev = from.current.pop();
    if (prev) {
      to.current.push(form);
      change(prev, false);
      select([]);
    }
  }
  async function flush() {
    if (example) {
      last.current = current.current;
      setSave('โหมดทดลอง');
      return;
    }
    if (sending.current) return sending.current;
    const run = async () => {
      while (last.current !== current.current) {
        const snapshot = current.current;
        setSave('กำลังบันทึก…');
        const data = await api<{ rev: number }>({
          op: 'save',
          id: model.id,
          baseline: model.baseline,
          rev: rev.current,
          ...snapshot,
        });
        rev.current = data.rev;
        last.current = snapshot;
      }
      setSave('บันทึกแล้ว');
    };
    sending.current = run().finally(() => {
      sending.current = null;
    });
    return sending.current;
  }
  // SPA navigation does not fire beforeunload. Flush the debounce on route exit.
  useEffect(() => () => {
    if (!example && last.current !== current.current) {
      void flush().catch(error => onSaveError?.(error.message || 'บันทึกฉบับร่างไม่สำเร็จ'));
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(
      () =>
        void flush().catch((e) => {
          setSave('ยังไม่บันทึก');
          setError(e.message);
        }),
      600,
    );
    const guard = (e: BeforeUnloadEvent) => {
      if (!example && last.current !== current.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', guard);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('beforeunload', guard);
    };
  }, [form]);
  const original = new Map(model.original.map((r) => [r.id, r]));
  const kind = (r: Row) =>
    r.removed ? 'removed' : !original.has(r.id) ? 'added' : !equal(r, original.get(r.id)!) ? 'updated' : 'same';
  const active = rows.filter((r) => !r.removed);
  const issue=(r:Row)=>[
    !r.title.trim()&&'เติมชื่องาน',!r.module.trim()&&'ระบุ Module',!r.feature.trim()&&'ระบุ Feature',
    (!r.owner||!model.members.some(m=>m.id===r.owner))&&'เลือกผู้รับงาน',
    r.date&&r.start&&r.start>r.date&&'วันเริ่มอยู่หลังวันส่ง',
  ].filter(Boolean).join(' · ');
  const invalid=(r:Row)=>Boolean(issue(r));
  const missing = active.filter(invalid);
  const modules = [...new Set(rows.map((r) => r.module))];
  const features = (m: string) => [...new Set(rows.filter((r) => r.module === m).map((r) => r.feature))];
  const toggle = (k: string) =>
    collapse(collapsed.includes(k) ? collapsed.filter((x) => x !== k) : [...collapsed, k]);
  const matches = (r: Row) =>
    (!q || [r.module, r.feature, r.title, r.note, r.detail].join(' ').toLowerCase().includes(q.toLowerCase())) &&
    (!owner || (r.owner || '-') === owner) &&
    (!status || r.status === status) &&
    (filter === 'all' || (filter === 'missing' ? !r.removed && invalid(r) : kind(r) === filter));
  const filtered = rows.filter(matches);
  function reset() {
    setQ('');
    setOwner('');
    setStatus('');
    setFilter('all');
    collapse([]);
  }
  function nextIssue(){
    reset();
    requestAnimationFrame(()=>{
      const row=document.querySelector<HTMLElement>('.draft-row[data-check="true"]');
      row?.scrollIntoView({block:'center'});
      (row?.querySelector<HTMLElement>('select[data-unassigned="true"]')??row?.querySelector<HTMLElement>('button[data-edit-task]'))?.focus({preventScroll:true});
    });
  }
  function patch(ids: string[], fields: Partial<Row>) {
    change({ ...form, rows: rows.map((r) => (ids.includes(r.id) ? { ...r, ...fields } : r)) });
    select([]);
  }
  function rename(field: 'module' | 'feature' | 'name', value: string, ids: string[] = []) {
    const updated = window.prompt('แก้ชื่อ ' + (field === 'name' ? 'โครงการ' : field), value)?.trim();
    if (!updated || updated === value) return;
    if (field === 'name') change({ ...form, name: updated });
    else patch(ids, { [field]: updated });
    reset();
  }
  function removeGroup(items: Row[]) {
    const ids = items.filter((r) => !r.removed).map((r) => r.id);
    if (ids.length && window.confirm('นำ ' + ids.length + ' งานออกจากฉบับร่าง? ยังคืนกลับได้ก่อนยืนยัน'))
      patch(ids, { removed: true });
  }
  function openEdit(row: Row, multi = false) {
    setBatch(multi);
    setEdit(row);
  }
  function commit() {
    if (!edit) return;
    if (batch) {
      change({
        ...form,
        rows: rows.map((r) =>
          selected.includes(r.id) && !r.removed
            ? {
                ...r,
                ...(edit.owner ? { owner: edit.owner } : {}),
                ...(edit.status ? { status: edit.status } : {}),
                ...(edit.start ? { start: edit.start } : {}),
                ...(edit.date ? { date: edit.date, due: edit.due } : {}),
              }
            : r,
        ),
      });
      select([]);
    } else {
      const normalized = {
        ...edit,
        module: edit.module.trim(),
        feature: edit.feature.trim(),
        title: edit.title.trim(),
      };
      change({
        ...form,
        rows: rows.some((r) => r.id === edit.id)
          ? rows.map((r) => (r.id === edit.id ? normalized : r))
          : [...rows, normalized],
      });
    }
    setEdit(null);
    reset();
  }
  async function request(op: 'review' | 'cancel' | 'confirm') {
    setBusy(true);
    setError('');
    try {
      await flush();
      if (example) {
        if (op === 'confirm') {
          close('สิ้นสุดการทดลอง ไม่มีการเปลี่ยนแปลงข้อมูลจริง');
          return;
        }
        setReview({
          message:
            op === 'cancel'
              ? 'ยกเลิกการทดลอง?'
              : active.map((r) => r.module + ' / ' + r.feature + ' / ' + r.title).join('\n'),
          confirm: 'demo',
          success: false,
        });
        return;
      }
      const result = await api<Review>({
        op,
        id: model.id,
        baseline: model.baseline,
        rev: rev.current,
        existing,
        target,
        confirm: review?.confirm,
      });
      if (result.success) close(result.message);
      else setReview(result);
    } catch (e) {
      setError((e as Error).message);
      setReview(null);
    } finally {
      setBusy(false);
    }
  }
  const person = (id?: string) => model.members.find((m) => m.id === id)?.name || 'รอผู้รับงาน';
  const options = model.members.map((m) => (
    <option key={m.id} value={m.id}>
      {m.name}
    </option>
  ));
  const statusOptions = Object.entries(statuses).map(([v, t]) => (
    <option key={v} value={v}>
      {t}
    </option>
  ));
  const counts = [
    ['all', 'ทั้งหมด', rows.length],
    ['added', 'เพิ่มใหม่', rows.filter((r) => kind(r) === 'added').length],
    ['updated', 'แก้แล้ว', rows.filter((r) => kind(r) === 'updated').length],
    ['removed', 'นำออก', rows.filter((r) => r.removed).length],
    ['missing', 'ต้องตรวจ', missing.length],
  ] as const;
  const action = (text: string, icon: JSX.Element, fn: () => void) => (
    <button className="draft-icon" title={text} aria-label={text} onClick={fn}>
      {icon}
    </button>
  );
  return (
    <div data-drag-root className="draft-width draft-content">
      {!direct && (
        <button
          className="draft-link"
          onClick={() =>
            void flush()
              .then(() => close(''))
              .catch((e) => setError(e.message))
          }
        >
          ← โครงการรอตรวจ
        </button>
      )}
      {example && <div className="draft-alert">โหมดทดลอง · ข้อมูลตัวอย่างเท่านั้น ไม่มีการเขียนชีตหรือบันทึกงานจริง</div>}
      <div className="draft-line">
        <h1>{name}</h1>
        {action('แก้ชื่อโครงการ', <Pencil />, () => rename('name', name))}
        <span className="draft-pill">รออนุมัติ</span>
      </div>
      <div className="draft-meta">
        {model.group}　·　{model.quote}
      </div>
      <section className="draft-ready" data-ready={missing.length===0}>
        <div>
          <strong aria-live="polite">{!active.length?'เริ่มด้วยการเพิ่มงาน':missing.length?'ตรวจอีก '+missing.length+' งาน':'ข้อมูลครบ พร้อมตรวจทาน'}</strong>
          <span>ข้อมูลครบ {active.length-missing.length} จาก {active.length} งาน</span>
          <progress aria-label="งานที่ข้อมูลครบ" value={active.length-missing.length} max={active.length||1}/>
        </div>
        {missing.length>0&&<button onClick={nextIssue}>ไปที่งานที่ต้องตรวจ <ArrowRight/></button>}
      </section>
      <section className="draft-stats">
        {counts.map(([k, t, n]) => (
          <button
            key={k}
            data-kind={k}
            aria-pressed={filter === k}
            onClick={() => {
              reset();
              setFilter(filter === k ? 'all' : k);
            }}
          >
            <span>{t}</span>
            <strong>{n}</strong>
          </button>
        ))}
      </section>
      <div className="draft-tools">
        <label>
          <Search size={17} />
          <input placeholder="ค้นหา Module, Feature หรืองาน" value={q} onChange={(e) => {setQ(e.target.value);collapse([]);}} />
        </label>
        <select aria-label="กรองผู้รับงาน" value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">ทุกคน</option>
          <option value="-">รอผู้รับงาน</option>
          {options}
        </select>
        <select aria-label="กรองสถานะ" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">ทุกสถานะ</option>
          {statusOptions}
        </select>
        <button onClick={() => collapse(collapsed.length ? [] : modules)}>
          {collapsed.length ? 'ขยายทั้งหมด' : 'ย่อทั้งหมด'}
        </button>
        <button className="primary" onClick={() => openEdit(empty('', ''))}>
          <Plus /> เพิ่ม Module
        </button>
      </div>
      <div className="draft-guide">
        <span>กดชื่องานเพื่อแก้รายละเอียด · ติ๊กช่องเพื่อแก้หลายงาน</span>
        {(q||owner||status||filter!=='all')&&<button className="draft-link" onClick={reset}>ล้างตัวกรอง</button>}
      </div>
      {selected.length > 0 && (
        <div className="draft-line selection">
          เลือก {selected.length} งาน{' '}
          <button onClick={() => openEdit({ ...empty('', ''), status: '' }, true)}>แก้หลายงาน</button>
          <button onClick={() => removeGroup(rows.filter((r) => selected.includes(r.id)))}>นำออก</button>
          <button onClick={() => select([])}>เลิกเลือก</button>
        </div>
      )}
      {!filtered.length && filter==='missing'&&!missing.length?<div className="draft-empty">ตรวจครบแล้ว <button onClick={reset}>ดูงานทั้งหมด</button></div>:!filtered.length && (
        <div className="draft-empty">
          ไม่พบงานที่ตรงกับตัวกรอง<button onClick={reset}>ดูทั้งหมด</button>
        </div>
      )}
      {modules.map((m) => {
        const group = rows.filter((r) => r.module === m);
        if (!group.some(matches)) return null;
        return (
          <section className="draft-module" key={m}>
            <div className="draft-line mod-head">
              <button className="draft-link" onClick={() => toggle(m)}>
                {collapsed.includes(m) ? <ChevronRight /> : <ChevronDown />}
                <Folder />
                {m}
              </button>
              <small>{group.filter((r) => !r.removed).length} งาน</small>
              {group.some(r=>!r.removed&&invalid(r))&&<small className="draft-issue">ต้องตรวจ {group.filter(r=>!r.removed&&invalid(r)).length}</small>}
              {action('แก้ชื่อ Module', <Pencil />, () =>
                rename(
                  'module',
                  m,
                  group.map((r) => r.id),
                ),
              )}
              {action('ลบ Module', <Trash2 />, () => removeGroup(group))}
              <button className="ml-auto" onClick={() => openEdit(empty(m, ''))}>
                <Plus /> Feature
              </button>
            </div>
            {!collapsed.includes(m) &&
              features(m).map((f) => {
                const items = group.filter((r) => r.feature === f),
                  key = JSON.stringify([m, f]);
                if (!items.some(matches)) return null;
                return (
                  <div
                    key={key}
                    className="draft-feature"
                    data-drop-id={key}
                    data-drag-over={drag.target === key}
                  >
                    <div className="draft-line feature-head">
                      <button className="draft-link" onClick={() => toggle(key)}>
                        {collapsed.includes(key) ? <ChevronRight /> : <ChevronDown />}
                        {f || 'ยังไม่ระบุ Feature'}
                      </button>
                      {action('แก้ชื่อ Feature', <Pencil />, () =>
                        rename(
                          'feature',
                          f,
                          items.map((r) => r.id),
                        ),
                      )}
                      {action('ลบ Feature', <Trash2 />, () => removeGroup(items))}
                      <button className="draft-link ml-auto" onClick={() => openEdit(empty(m, f))}>
                        <Plus /> เพิ่มงาน
                      </button>
                    </div>
                    {!collapsed.includes(key) &&
                      items.filter(matches).map((r) => (
                        <div
                          className="draft-row"
                          key={r.id}
                          data-kind={kind(r)}
                          data-check={!r.removed&&invalid(r)}
                          {...(!r.removed && drag.source(r.id, r.title || 'ยังไม่มีชื่องาน', to => {
                            if (to === key || !active.some(item => item.id === r.id)) return;
                            const [module, feature] = JSON.parse(to);
                            patch([r.id], { module, feature });
                          }))}
                        >
                          <div className="draft-line">
                            {!r.removed && <span data-grip className="drag-grip" title="ลากไปยัง Feature อื่น"><GripVertical size={15} /></span>}
                            <input
                              type="checkbox"
                              aria-label={'เลือก ' + r.title}
                              disabled={r.removed}
                              checked={selected.includes(r.id)}
                              onChange={(e) =>
                                select(
                                  e.target.checked ? [...selected, r.id] : selected.filter((id) => id !== r.id),
                                )
                              }
                            />
                            <button data-card-title data-edit-task disabled={r.removed} className="draft-link task-title" onClick={() => openEdit(r)}>
                              <span>{r.title||'ยังไม่มีชื่องาน'}</span>
                              {invalid(r) && !r.removed && <span className="draft-issue"><AlertCircle/>{issue(r)}</span>}
                            </button>
                          </div>
                          <select
                            disabled={r.removed}
                            data-unassigned={!r.owner||!model.members.some(m=>m.id===r.owner)}
                            aria-label={'ผู้รับงาน ' + r.title}
                            value={r.owner || ''}
                            onChange={(e) => patch([r.id], { owner: e.target.value })}
                          >
                            <option value="">เลือกผู้รับงาน</option>
                            {options}
                          </select>
                          <select
                            disabled={r.removed}
                            className={'draft-status ' + r.status}
                            aria-label={'สถานะ ' + r.title}
                            value={r.status}
                            onChange={(e) => patch([r.id], { status: e.target.value })}
                          >
                            {statusOptions}
                          </select>
                          <button disabled={r.removed} className="draft-link" onClick={() => {
                            openEdit(r);
                            requestAnimationFrame(()=>document.getElementById('draft-deadline')?.focus());
                          }}>
                            <CalendarDays />
                            {r.date ? r.date.split('-').reverse().join('/') + ' ' + r.due.slice(11) : 'กำหนดวันส่ง'}
                          </button>
                          {action(
                            r.removed ? 'คืนงาน' : 'นำออกจากร่าง',
                            r.removed ? <RotateCcw /> : <Trash2 />,
                            () => patch([r.id], { removed: !r.removed }),
                          )}
                        </div>
                      ))}
                  </div>
                );
              })}
          </section>
        );
      })}
      <footer ref={actions}>
        <div className="draft-width">
          {error && (
            <div role="alert" className="draft-alert">
              {error} <button onClick={() => location.reload()}>โหลดใหม่</button>
            </div>
          )}
          <div className="draft-line">
            <span className="draft-saved">
              <Cloud size={16} />
              {example ? 'โหมดทดลอง' : save}
            </span>
            <button disabled={!undo.current.length} aria-label="ย้อนกลับ" onClick={() => moveHistory(true)}>
              <Undo2 />
            </button>
            <button disabled={!redo.current.length} aria-label="ทำซ้ำ" onClick={() => moveHistory(false)}>
              <Redo2 />
            </button>
            <button
              className="draft-link danger"
              disabled={busy}
              onClick={() => {
                setCancel(true);
                void request('cancel');
              }}
            >
              ยกเลิกร่าง
            </button>
            <button
              className="primary ml-auto"
              disabled={busy || !active.length}
              onClick={() => {
                if (missing.length) {
                  nextIssue();
                  return;
                }
                setCancel(false);
                setReview({ message: '', success: false, confirm: '' });
              }}
            >
              {missing.length?'ตรวจงานที่เหลือ ('+missing.length+')':'ตรวจสอบก่อนบันทึก'} <ArrowRight />
            </button>
          </div>
        </div>
      </footer>
      {edit && (
        <div className="draft-shade">
          <form
            className="draft-drawer"
            onSubmit={(event) => {
              event.preventDefault();
              commit();
            }}
          >
            <div className="draft-line">
              <h2>
                {batch
                  ? 'แก้ไข ' + selected.length + ' งาน'
                  : rows.some((r) => r.id === edit.id)
                    ? 'แก้ไขงาน'
                    : 'เพิ่มงาน'}
              </h2>
              <button type="button" className="ml-auto" onClick={() => setEdit(null)}>
                <X />
              </button>
            </div>
            {batch ? (
              <small>เปลี่ยนเฉพาะช่องที่กรอก</small>
            ) : (
              <>
                <label>
                  Module
                  <input
                    required
                    list="modules"
                    maxLength={120}
                    value={edit.module}
                    onChange={(e) => setEdit({ ...edit, module: e.target.value })}
                  />
                </label>
                <datalist id="modules">
                  {modules.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </datalist>
                <label>
                  Feature
                  <input
                    required
                    list="features"
                    maxLength={120}
                    value={edit.feature}
                    onChange={(e) => setEdit({ ...edit, feature: e.target.value })}
                  />
                </label>
                <datalist id="features">
                  {features(edit.module).map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </datalist>
                <label>
                  ชื่องาน
                  <input
                    required
                    maxLength={120}
                    value={edit.title}
                    onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                  />
                </label>
              </>
            )}
            <label>
              ผู้รับงาน
              <select value={edit.owner || ''} onChange={(e) => setEdit({ ...edit, owner: e.target.value })}>
                <option value="">{batch ? 'คงเดิม' : 'รอผู้รับงาน'}</option>
                {options}
              </select>
            </label>
            <label>
              สถานะ
              <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                {batch && <option value="">คงเดิม</option>}
                {statusOptions}
              </select>
            </label>
            <label>
              วันที่เริ่ม
              <input
                type="date"
                value={edit.start}
                max={edit.date || undefined}
                onChange={(e) => setEdit({ ...edit, start: e.target.value })}
              />
            </label>
            <label>
              วันครบกำหนด
              <input id="draft-deadline"
                type="date"
                min={edit.start || undefined}
                value={edit.date}
                onChange={(e) =>
                  setEdit({
                    ...edit,
                    date: e.target.value,
                    due: e.target.value && edit.due ? e.target.value + edit.due.slice(10) : '',
                  })
                }
              />
            </label>
            <label>
              เวลาแจ้งเตือนตามเวลาไทย
              <input
                type="time"
                disabled={!edit.date}
                value={edit.due.slice(11)}
                onChange={(e) => setEdit({ ...edit, due: e.target.value ? edit.date + 'T' + e.target.value : '' })}
              />
            </label>
            {!batch && (
              <label>
                เพิ่มเติม
                <textarea
                  maxLength={1500}
                  value={edit.note}
                  onChange={(e) => setEdit({ ...edit, note: e.target.value })}
                />
              </label>
            )}
            {!batch && (
              <label>
                แผนงานละเอียด
                <textarea
                  maxLength={3000}
                  value={edit.detail}
                  onChange={(e) => setEdit({ ...edit, detail: e.target.value })}
                />
              </label>
            )}
            <button
              className="primary"
              disabled={!batch && (!edit.title.trim() || !edit.feature.trim() || !edit.module.trim())}
            >
              <Check />
              บันทึกลงร่าง
            </button>
          </form>
        </div>
      )}
      {review && (
        <div className="draft-shade">
          <div className="draft-drawer review" role="dialog" aria-label="ตรวจสอบก่อนบันทึก">
            <h2>{cancel ? 'ยกเลิกฉบับร่าง' : 'ตรวจสอบก่อนบันทึก'}</h2>
            <b>{name}</b>
            {!cancel && !review.confirm && (
              <>
                <p>
                  ส่ง {active.length} งาน · นำออกจากร่าง {rows.length - active.length} งาน
                </p>
                {rows.map((r) => (
                  <div className="draft-review-row" data-kind={kind(r)} key={r.id}>
                    <small>
                      {r.module} / {r.feature}
                    </small>
                    <b>
                      {r.title} {r.removed ? ' · นำออก' : ''}
                    </b>
                    {!r.removed && (
                      <>
                        <span>
                          {person(r.owner)} · {statuses[r.status]}
                        </span>
                        <small>
                          {r.start || 'เริ่มตามวันที่สร้าง'} → {r.date || 'ตามวันเริ่ม'} {r.due.slice(11)}
                        </small>
                        {r.note && <p>{r.note}</p>}
                        {r.detail && <p>{r.detail}</p>}
                      </>
                    )}
                    {kind(r) === 'updated' && (
                      <small>
                        เดิม · {original.get(r.id)!.title} · {person(original.get(r.id)!.owner)} ·{' '}
                        {statuses[original.get(r.id)!.status]} {original.get(r.id)!.due}
                      </small>
                    )}
                  </div>
                ))}
                <small>การนำออกมีผลเฉพาะฉบับร่าง งานเดิมใน Checklist และชีตยังอยู่</small>
                <label>
                  วิธีบันทึก
                  <select
                    value={existing ? 'existing' : 'new'}
                    onChange={(e) => setExisting(e.target.value === 'existing')}
                  >
                    <option value="new">สร้างโครงการใหม่ในชีตเดิม</option>
                    <option value="existing">ส่งงานเพิ่มในโครงการเดิมเข้าคิวอนุมัติ</option>
                  </select>
                </label>
                <label>
                  {existing ? 'โครงการปลายทาง' : 'ใช้ชีตเดียวกับโครงการ'}
                  <select value={target} onChange={(e) => setTarget(e.target.value)}>
                    {model.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <small>{model.projects.find((p) => p.id === target)?.url}</small>
              </>
            )}
            {review.message && <p className="whitespace-pre-wrap">{review.message}</p>}
            <div className="draft-line">
              <button disabled={busy} onClick={() => setReview(null)}>
                กลับไปแก้ไข
              </button>
              <button
                className={cancel ? 'danger' : 'primary'}
                disabled={busy}
                onClick={() => void request(review.confirm ? 'confirm' : 'review')}
              >
                {busy
                  ? 'กำลังตรวจสอบ…'
                  : !review.confirm
                    ? 'ตรวจปลายทาง'
                    : cancel
                      ? 'ยืนยันยกเลิก'
                      : example
                        ? 'จบการทดลอง'
                        : existing
                          ? 'ยืนยันส่งเข้าคิว'
                          : 'ยืนยันและบันทึก'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
