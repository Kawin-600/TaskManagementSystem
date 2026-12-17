import { useCallback, useEffect, useRef, useState } from 'react';
import { BriefcaseBusiness, Check, CheckCircle2, Circle, Clock3, House, Square, SquareCheck, Plus, RefreshCw, Search } from 'lucide-react';
import { useAuth } from '../state/AuthContext';

type Row = { reminders?:string[]; id:string; title:string; due:string; done:boolean; source?:string; project?:string; module?:string; feature?:string; status?:string; start?:string; note?:string; ref?:string };
type Data = {items:Row[]; notice?:string; channel?:string};
const bangkok = () => new Date(Date.now()+7*3600000).toISOString().slice(0,16);
const labelDate = (date:string) => new Date(date.slice(0,10)+'T00:00:00+07:00')
  .toLocaleDateString('th-TH',{day:'numeric',month:'short',year:'2-digit',timeZone:'Asia/Bangkok'});

export function ChecklistPage(){
  const {currentUser}=useAuth();
  const [work,setWork]=useState(false);
  const [all,setAll]=useState(false);
  return <div className="mx-auto max-w-4xl space-y-5 pb-16 text-slate-800">
    <div className="grid grid-cols-3 gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1.5 sm:max-w-md">
      <button aria-pressed={all} className={'rounded-xl text-sm font-semibold '+(all?'bg-white text-indigo-700 shadow-sm':'text-slate-500')} onClick={()=>setAll(true)}>ทั้งหมด</button>
      {[House,BriefcaseBusiness].map((Icon,i)=><button key={i} aria-pressed={!all&&work===!!i} onClick={()=>{setAll(false);setWork(!!i);}}
        className={'flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold '+(!all&&work===!!i?'bg-white text-indigo-700 shadow-sm':'text-slate-500')}>
        <Icon size={18}/>{i?'งาน':'ทั่วไป'}
      </button>)}
    </div>
    {currentUser && (all?[false,true]:[work]).map(w=><ChecklistPanel key={currentUser.id+String(w)} uid={currentUser.id} work={w}/>)}
  </div>;
}

function ChecklistPanel({uid,work}:{uid:string;work:boolean}){
  const [data,setData]=useState<Data>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [query,setQuery]=useState('');
  const [period,setPeriod]=useState(0);
  const [finished,setFinished]=useState(false);
  const [title,setTitle]=useState('');
  const [due,setDue]=useState('');
  const [now,setNow]=useState(bangkok);
  const seq=useRef(0);
  const load=useCallback(async(op=work?'work':'general',fields:Record<string,string>={})=>{
    const n=++seq.current;
    setBusy(true);
    setError('');
    try{
      const res=await fetch('/api/draft-editor/checklist',{method:'POST',headers:{'Content-Type':'application/json','X-TaskFlow':'checklist'},
        body:JSON.stringify({uid,op,...fields})});
      if(res.status===401)throw Error('กรุณาออกจากระบบแล้วเข้าสู่ระบบด้วยอีเมลอีกครั้ง');
      if(res.status===409)throw Error('รายการเปลี่ยนไปแล้ว กรุณารีเฟรช');
      if(!res.ok)throw Error('ทำรายการไม่สำเร็จ กรุณาลองอีกครั้ง');
      const result:Data=await res.json();
      if(n!==seq.current)return;
      setData(result);
      setNow(bangkok());
      if(op==='add'){setTitle('');setDue('');setFinished(false);setPeriod(0);setQuery('');}
    }catch(e){
      if(n===seq.current)setError(e instanceof Error?e.message:'เชื่อมต่อไม่ได้');
    }finally{if(n===seq.current)setBusy(false);}
  },[uid,work]);
  useEffect(()=>{
    void load();
    const timer=setInterval(()=>setNow(bangkok()),60000);
    return ()=>{clearInterval(timer);seq.current++;};
  },[load]);
  useEffect(()=>{
    const refresh=()=>{if(!busy&&!document.hidden)void load();};
    window.addEventListener('focus',refresh);
    return ()=>window.removeEventListener('focus',refresh);
  },[busy,load]);
  const rows=data?.items??[];
  const done=rows.filter(r=>r.done).length;
  const today=now.slice(0,10);
  const late=(r:Row)=>!!r.due&&!r.done&&r.due<(r.due.length===10?today:now);
  const groups=new Map<string,Row[]>();
  for(const r of rows.filter(r=>r.done===finished && (!period|| (period===3?late(r):r.due.startsWith(period===1?today:new Date(Date.parse(today)+86400000).toISOString().slice(0,10)))) && [r.title,r.project,r.module,r.feature,r.source,r.note].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>(a.due||'z').localeCompare(b.due||'z'))){
    const key=work?r.project||'งาน':finished?'เสร็จแล้ว':late(r)?'เลยกำหนด':!r.due?'ไม่ระบุเวลา':r.due.startsWith(today)?'วันนี้':'วันถัดไป';
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key)!.push(r);
  }
  return <section className="space-y-4" aria-busy={busy}>
    <div className={work?'rounded-2xl border bg-white px-5 py-4 text-slate-800':'rounded-3xl bg-gradient-to-br from-indigo-950 to-indigo-700 p-5 text-white shadow-sm sm:p-7'}>
      <div className="flex items-start justify-between">
        <div><p className={work?'text-xs text-teal-800':'text-xs text-white/80'}>{work?'Google Sheets · อ่านอย่างเดียว':'กิจกรรมส่วนตัว · '+labelDate(today)}</p>
          <h1 className={work?'mt-1 text-lg font-semibold':'mt-2 text-2xl font-semibold'}>{work?'งานที่ได้รับมอบหมาย':'รายการของฉัน'}</h1></div>
        <button aria-label="รีเฟรช" disabled={busy} onClick={()=>void load()} className={'rounded-full p-3 '+(work?'bg-slate-50 hover:bg-slate-100':'bg-white/15 hover:bg-white/25')}>
          <RefreshCw size={17} className={busy?'animate-spin':''}/></button>
      </div>
      {data&&<><div className={'mb-2 flex justify-between text-sm '+(work?'mt-2':'mt-6')}><span>เสร็จแล้ว {done} จาก {rows.length}</span><span>เลยกำหนด {rows.filter(late).length}</span></div>
        <div className={work?'h-1.5 overflow-hidden rounded-full bg-slate-100':'h-2 overflow-hidden rounded-full bg-white/20'}><div className={'h-full rounded-full transition-all '+(work?'bg-teal-600':'bg-teal-200')} style={{width:(rows.length?100*done/rows.length:0)+'%'}}/></div></>}
    </div>
    {!finished&&<div className="flex flex-wrap gap-2">{['ทุกวัน','วันนี้','พรุ่งนี้','เกินกำหนด'].map((name,index)=><button key={name} aria-pressed={period===index} onClick={()=>setPeriod(index)} className={'rounded-full px-3 py-2 text-sm '+(period===index?'bg-indigo-700 text-white':'bg-white text-slate-600')}>{name}</button>)}</div>}
    {error&&<p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">{error}</p>}
    {data?.notice&&<p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">{data.notice}</p>}
    {!data&&busy&&<p role="status">กำลังโหลดรายการ…</p>}
    {data&&!work&&<form className="rounded-2xl border bg-white p-4" onSubmit={e=>{e.preventDefault();if(title.trim()&&!busy)void load('add',{title,due});}}>
      <div className="flex flex-wrap gap-2">
        <input aria-label="ชื่อกิจกรรม" maxLength={160} required disabled={busy} className="min-w-0 basis-full rounded-xl bg-slate-50 px-3 py-3 sm:flex-1" placeholder="เพิ่มกิจกรรม เช่น ไปหาหมอ" value={title} onChange={e=>setTitle(e.target.value)}/>
        <input type="datetime-local" aria-label="วันและเวลาไทย" disabled={busy} className="min-w-0 flex-1 rounded-xl border p-2 text-sm sm:flex-none" value={due} onChange={e=>setDue(e.target.value)}/>
        <button disabled={!title.trim()||busy} className="flex items-center gap-1 rounded-xl bg-indigo-600 px-4 py-3 text-sm text-white disabled:opacity-50"><Plus size={17}/> เพิ่ม</button>
      </div>
      <p className="mt-3 text-xs text-slate-500">เวลาไทย · {data.channel?'เมื่อระบุเวลาจะเตือนส่วนตัวทาง '+(data.channel==='line'?'LINE':'Telegram'):'ยังไม่มีช่องทางแจ้งเตือน บันทึกไว้ดูในเว็บได้'}</p>
    </form>}
    {data&&<div className="overflow-hidden rounded-2xl border bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
        <div className="flex gap-1">{['ค้างอยู่','เสร็จแล้ว'].map((s,i)=><button key={s} aria-pressed={finished===!!i} onClick={()=>setFinished(!!i)} className={'rounded-lg px-3 py-2 text-sm '+(finished===!!i?'bg-indigo-50 font-semibold text-indigo-700':'text-slate-500')}>{s} {i?done:rows.length-done}</button>)}</div>
        <label className="flex w-full items-center gap-2 rounded-xl border px-3 py-2 sm:w-60"><Search size={16} className="text-slate-400"/><input type="search" aria-label="ค้นหารายการ" placeholder={work?'ค้นหางานหรือโครงการ':'ค้นหากิจกรรม'} className="min-w-0 flex-1 text-sm" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      </div>
      {!groups.size&&<div className="p-10 text-center text-sm text-slate-500"><CheckCircle2 className="mx-auto mb-3 text-slate-300" size={36}/>{query?'ไม่พบรายการที่ค้นหา':data.notice?'ไม่มีรายการให้แสดง':finished?'ยังไม่มีรายการที่เสร็จแล้ว':'ไม่มีรายการค้าง'}</div>}
      {[...groups].map(([key,items])=>work
        ? <WorkProject key={key} name={key} items={items} late={late}/>
        : <div key={key}>
        <h2 className={'bg-slate-50 px-5 py-3 text-sm font-semibold '+(key==='เลยกำหนด'?'text-rose-600':'text-slate-600')}>{key} · {items.length}</h2>
        <ul className="divide-y">{items.map(r=><li key={r.id} className="flex items-center gap-3 px-4 py-4">
          {r.done?<CheckCircle2 className="shrink-0 text-emerald-600"/>:
            <button disabled={busy} aria-label={'ทำเสร็จ '+r.title} className="group relative flex h-10 w-10 shrink-0 items-center justify-center text-slate-300 hover:text-emerald-600" onClick={()=>void load('done',{id:r.id})}><Circle/><Check className="absolute hidden group-hover:block" size={15}/></button>}
          <div className="min-w-0 flex-1 break-words"><p className={r.done?'text-slate-500 line-through':'font-medium'}>{r.title}</p>
            <p className="mt-1 text-xs text-slate-500">{r.source}</p></div>
          <div className="shrink-0 text-right text-xs">
            <span className={'inline-flex items-center gap-1 '+(late(r)?'text-rose-600':'text-slate-500')}><Clock3 size={13}/>{r.due?[r.due.startsWith(today)?'วันนี้':labelDate(r.due),r.due.slice(11,16)||'· ไม่ระบุเวลา'].join(' '):'ไม่ระบุเวลา'}</span>
          </div>
        </li>)}</ul>
      </div>)}
    </div>}
  </section>;
}

function WorkProject({name,items,late}:{name:string;items:Row[];late:(row:Row)=>boolean}){
  return <section className="border-b border-slate-200 px-3 py-7 last:border-0 sm:px-10 sm:py-12">
    <h2 className="mb-6 break-words text-center text-2xl font-bold leading-snug text-neutral-800 sm:mb-10 sm:text-4xl">{name}</h2>
    <ul className="divide-y divide-stone-200 rounded-lg border border-stone-200 bg-stone-50/80 px-4 sm:px-10">
      {items.map(row=>{
        const [status,tone]=row.done?['เสร็จแล้ว','bg-emerald-100 text-emerald-900']:
          row.status==='review'?['รอตรวจ','bg-purple-100 text-purple-900']:
          row.status==='in_progress'?['กำลังทำ','bg-sky-100 text-sky-900']:['รอเริ่ม','bg-amber-100 text-amber-900'];
        const Icon=row.done?SquareCheck:Square;
        return <li key={row.id} className="grid grid-cols-[22px_minmax(0,1fr)] gap-x-2 gap-y-3 py-6 sm:py-9">
          <Icon aria-hidden size={22} className={row.done?'mt-1 text-emerald-700':'mt-1 text-neutral-700'}/>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 break-words text-lg font-semibold leading-7 text-cyan-950 sm:text-xl">{row.title}</h3>
            <div className="flex items-center gap-2 text-xs">
              {row.ref&&<span className="text-stone-500">แถว {row.ref.replace(/^R/,'')}</span>}
              <span className={'rounded-md px-2.5 py-1 font-medium '+tone}>{status}</span>
            </div>
          </div>
          <div className="col-start-2 space-y-3 break-words text-sm leading-6 text-stone-700">
            {(row.module||row.feature)&&<dl className="flex flex-wrap gap-x-6 gap-y-1">
              {row.module&&<div className="min-w-0"><dt className="inline font-semibold">Module </dt><dd className="inline">{row.module}</dd></div>}
              {row.feature&&<div className="min-w-0"><dt className="inline font-semibold">Feature </dt><dd className="inline">{row.feature}</dd></div>}
            </dl>}
            {row.reminders?.map((at,i)=><p key={i} className="flex items-center gap-2 text-sm font-medium text-indigo-700">
              <Clock3 size={16}/> เตือนส่วนตัว {labelDate(at)} เวลา {at.slice(11,16)} น.
            </p>)}
            {row.note&&<p className="whitespace-pre-wrap">{row.note}</p>}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
              {row.start&&<span>เริ่ม {labelDate(row.start)}</span>}
              <span className={late(row)?'font-medium text-rose-700':'text-stone-600'}>
                {row.due?(late(row)?'เลยกำหนด · ':'ครบกำหนด ')+labelDate(row.due):'ยังไม่ระบุวันครบกำหนด'}
              </span>
            </div>
          </div>
        </li>;
      })}
    </ul>
  </section>;
}
