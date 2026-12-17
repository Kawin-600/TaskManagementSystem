import {DraftError,type Principal} from './draftWeb';
import {createProjectDrafts} from './projectDrafts';
import {createUnassigned} from './unassigned';
import { createHash, randomBytes } from 'node:crypto';
import type { Db } from 'mongodb';
import { STORAGE_KEYS } from '../src/config/appConfig';
import type { User, Project } from '../src/types/models';
import { spreadsheetIdFromUrl } from './googleSheets';
import type { ProposalItem } from './sheetProposals';
import {parseTaskGrid,rowSnapshot,type TaskField} from './sheetGrid';
import type { ChatPlatform } from './mongoChatStore';

type Platform = ChatPlatform;
type Snapshot = Record<string, unknown>;
export type ApprovalBatch = {
  _id:string; key:string; group:string; projectId:string; project:string; sheetId:string;
  created:number; revision:number; items:ProposalItem[]; lock?:string;
  history?:{by:string;at:number;action:string;items:ProposalItem[]}[]; closed?:boolean; approver?:string; approvedAt?:number;
};
export type ApprovalCard = {text:string; buttons:{label:string;data?:string;url?:string}[]};
export type Channel = {
  links:()=>Promise<Map<string,string>>;
  send:(id:string,card:ApprovalCard)=>Promise<void>;
};
type Write = (batch:ApprovalBatch, selected:ProposalItem[], snapshot:Snapshot)=>Promise<{
  written:number[]; message:string; refreshed:boolean;
}>;
export type ApprovalInput = {
  key:string; group:string; projectId:string; project:string; sheetId:string;
  items:ProposalItem[]; requester:string; checkpoint:number;
};
const mainButton={label:'เมนูหลัก',data:'ap:main'};
const approvalsCommand=/^(?:รายการรออนุมัติ|รออนุมัติ|อนุมัติชีต|ชีตรออนุมัติ|ภาพรวมชีต)$/;
const mainCommand=/^(?:เมนู(?:หลัก)?|คำสั่ง|วิธีใช้|\/(?:menu|check)(?:@\w+)?|ap:main)$/i;
type Deps = {
  checklist?:import('./checklist').Checklist;
  db:Db; load:()=>Promise<Snapshot>; projects:(key:string)=>Promise<string[]>;
  remember?:(key:string,uid:string,ids:string[])=>void;invalidate?:(key:string)=>void;
  prepareGroups?:(uid?:string)=>Promise<void>;
  roster?:(key:string)=>Promise<import('./checklistAssignment').Roster|undefined>;
  groupName?:(key:string)=>string;
  draftDeps?:Omit<Parameters<typeof createProjectDrafts>[0],'db'|'load'>;
  now?:()=>number;
};
type Action = {
  id?:string; rev?:number; page?:number; selected?:number[];
  op:'home'|'open'|'choose'|'review'|'delete'|'write'|'edit'|'cancel'|'discard'|'later';
};
type Route = {user:string; until:number; action:Action};
const ttl=30*60_000;
const token=()=>randomBytes(12).toString('hex');
const users=(s:Snapshot)=>(s[STORAGE_KEYS.users] ?? []) as User[];
const projects=(s:Snapshot)=>(s[STORAGE_KEYS.projects] ?? []) as Project[];
const clean=(s:string)=>s.replace(/\s+/g,' ').trim();
const dateLabel=(n:number)=>new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',dateStyle:'medium'}).format(n);
const time=(n:number)=>new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(n);
const status:Record<string,string>={todo:'ยังไม่เริ่ม',in_progress:'กำลังทำ',review:'รอตรวจ',completed:'เสร็จแล้ว'};
const labels:Record<TaskField,string>={title:'ชื่องาน',feature:'ฟีเจอร์',status:'สถานะ',owner:'ผู้รับผิดชอบ',start:'เริ่ม',end:'กำหนดส่ง',note:'หมายเหตุ'};
const value=(field:TaskField,s:string)=>field==='status' ? status[s] ?? s : s || 'ไม่ระบุ';
const states = ['todo','in_progress','review','completed'];

export function describeApproval(item:ProposalItem) {
  const c=item.change;
  const lines=[item.n+'. '+({add:'🆕 เพิ่ม',update:'✏️ แก้ไข',delete:'🗑 ลบ'})[c.kind]+' · '+c.title,
    'โมดูล '+c.module+(c.kind==='add'?'':' · '+c.ref)];
  if(c.kind==='update') {
    for (const f of Object.keys(c.changes) as TaskField[]) {
      lines.push(labels[f]+'  '+value(f,c.old[f]??'')+' → '+value(f,c.changes[f]??''));
    }
    if(!c.changes.owner && c.snapshot.owner) lines.push('👤 '+c.snapshot.owner);
  } else {
    const fields=c.kind==='add'?c:c.snapshot;
    lines.push('👤 '+fields.owner+' · '+value('status',fields.status));
    if(fields.start || fields.end) lines.push('📅 '+(fields.start||'–')+' → '+(fields.end||'–'));
    if(fields.feature) lines.push('ฟีเจอร์ '+fields.feature);
    if(fields.note) lines.push(fields.note);
    if(c.kind==='add'&&c.detail) lines.push('แผนงานละเอียด · '+c.detail);
  }
  lines.push('💬 '+item.evidence.speaker+' “'+item.evidence.quote+'”');
  return lines.join('\n');
}

export function access(user:User|undefined, project:Project|undefined, batch:ApprovalBatch) {
  if(!user || !project || project.id!==batch.projectId || project.name!==batch.project ||
     spreadsheetIdFromUrl(project.sourceSheetUrl||'')!==batch.sheetId) return 'none';
  if(user.role==='admin' || (user.role==='supervisor' && project.supervisorId===user.id)) return 'write';
  return user.role==='executive'?'overview':'none';
}

export function editItem(item:ProposalItem,text:string, aliases:string[]):ProposalItem|null {
  const m=/^แก้(?:ข้อ)?\s*(\d+)\s+(?:เปลี่ยน\s*)?(ชื่อ(?:งาน)?|ผู้รับผิดชอบ|สถานะ|กำหนดส่ง|เริ่ม|หมายเหตุ)(?:\s*เป็น\s*|\s+)(.+)$/.exec(text);
  if(!m || Number(m[1])!==item.n || item.change.kind==='delete') return null;
  const field=Object.entries(labels).find(([,v])=>v===m[2])?.[0] as TaskField || 'title';
  let v=clean(m[3]);
  if(!v || v.length>300) return null;
  if(field==='status') {
    v=states.find(k=>status[k]===v || k===v) || '';
    if(!v) return null;
  }
  if(field==='owner' && !aliases.includes(v)) return null;
  if(field==='start'||field==='end') {
    const d=Date.parse(v+'T00:00:00Z');
    if(!Number.isFinite(d)||new Date(d).toISOString().slice(0,10)!==v) return null;
  }
  const copy=structuredClone(item);
  const c=copy.change;
  if(c.kind==='add') Object.assign(c,{[field]:v});
  if(c.kind==='update') {
    c.old[field]=c.snapshot[field];
    c.changes[field]=v;
    if(v===c.snapshot[field]) return null;
  }
  if(c.kind==='delete') return null;
  const dates=c.kind==='add'?c:{...c.snapshot,...c.changes};
  if(dates.start && dates.end && dates.start>dates.end) return null;
  return copy;
}

export function createApprovalInbox(deps:Deps) {
  const now=deps.now??Date.now;
  const batches=deps.db.collection<ApprovalBatch>('sheet_approvals');
  const notices=deps.db.collection<{_id:string; day?:string; later?:number;platform?:Platform;chat?:string}>('sheet_approval_notices');
  const channels=new Map<Platform,Channel>();
  const jobs=deps.roster?createUnassigned({...deps,roster:deps.roster,
    reviewOwner:deps.draftDeps?async(item,p,user,uid,group)=>{
      const id=spreadsheetIdFromUrl(p.sourceSheetUrl??'');
      if(!id)throw Error('sheet not linked');
      const rows=parseTaskGrid(await deps.draftDeps!.sheets.readTaskSheet(id)).rows.filter(r=>
        r.project===p.name&&r.title===item.title&&r.owner==='รอหัวหน้าตรวจ');
      if(rows.length!==1)throw Error('row changed');
      const r=rows[0];
      await enqueue({key:item.scope,group,projectId:p.id,project:p.name,sheetId:id,requester:uid,checkpoint:now(),
        items:[{n:1,spreadsheetId:id,evidence:{speaker:'หัวหน้า',quote:'มอบหมายให้ '+user.name},change:{
          kind:'update',project:p.name,module:r.module,title:r.title,ref:r.ref,snapshot:rowSnapshot(r),
          old:{owner:r.owner},changes:{owner:user.excelAlias!.trim()}}}]});
    }:undefined},channels):undefined;
  const projectDrafts=deps.draftDeps?createProjectDrafts({...deps.draftDeps,db:deps.db,load:deps.load},channels,enqueue):undefined;
  const routes=new Map<string,Route>();
  const edits=new Map<string,Route>();
  let write:Write|undefined;
  type Prepare=(key:string,name:string,ids:string[],uid?:string)=>Promise<string>;
  let prepare:((uid?:string)=>Promise<void>)|undefined;
  const runs=deps.db.collection<{_id:string;day:string}>('sheet_plan_runs');
  const stale='รายการเปลี่ยนไปหรือปุ่มหมดอายุแล้ว กรุณาเปิดรายการล่าสุด';
  const home:Action={op:'home'};
  const active={closed:{$ne:true}};
  const rowKey=(b:ApprovalBatch)=>b.project+' · '+(b.group || b.key.split(':')[0]);
  async function enqueue(input:ApprovalInput) {
    const {key,group,projectId,project,sheetId,items,checkpoint}=input;
    if(!items.length) return;
    const _id=createHash('sha256').update(JSON.stringify([key,projectId,sheetId,checkpoint,items.map(i=>i.change)])).digest('hex');
    const result=await batches.updateOne({_id},{$setOnInsert:{
      key,group,projectId,project,sheetId,created:now(),revision:1,items:items.map((i,n)=>({...i,n:n+1})),
    }},{upsert:true});
    return !!result.upsertedCount;
  }
  async function notify(key:string,requester:string) {
      const [platform,chat]=key.split(':');
      const channel=channels.get(platform as Platform);
      if(channel && chat && platform!=='facebook') {

        const recipients=await channel.links().catch(()=>new Map<string,string>());
        const id=[...recipients].find(([,u])=>u===requester)?.[0];
        if(id) {
          await jobs?.handle(platform as Platform,id,'','group',requester).catch(()=>{});
          await handle(platform as Platform,id,'ap:main:sheet',requester).catch(()=>{});
        }
      }
  }

  async function visible(user:User,snapshot:Snapshot) {
    const pending=await batches.find(active).sort({created:1}).toArray();
    const visible:ApprovalBatch[]=[];
    const connected=new Map<string,string[]>();
    for(const b of pending) {
      if(access(user,projects(snapshot).find(p=>p.id===b.projectId),b)==='none') continue;
      if(!connected.has(b.key)) connected.set(b.key,await deps.projects(b.key));
      if(connected.get(b.key)!.includes(b.projectId)) visible.push(b);
    }
    return visible;
  }

  async function handle(platform:Platform,chat:string,input:string,scheduledUser?:string):Promise<boolean> {
    const channel=channels.get(platform);
    if(!channel) return false;
    const scope=platform+':'+chat;
    const text=input.trim();
    const plan=/^\/plan(?:@\w+)?$/i.test(text);
    const menu=plan||approvalsCommand.test(text)||text==='ap:main:sheet';
    const main=mainCommand.test(text);
    const list=['ทั่วไป','ap:main:personal'].includes(text)?'/list ทั่วไป':
      ['งานในชีต','ap:main:work'].includes(text)?'/list งาน':undefined;
    if(!scheduledUser&&(main||list||menu||/^(?:ap:pd:list|ap:job:menu|งานรอผู้รับผิดชอบ|โครงการรอตรวจ|\/?list(?:\s+(?:ทั่วไป|งาน))?)$/i.test(text))){
      edits.delete(scope);
      projectDrafts?.leave(scope);
      jobs?.leave(scope);
    }
    if(main||list){
      const uid=(await channel.links()).get(chat);
      const send=async(text:string,buttons:ApprovalCard['buttons']=[])=>{
        await channel.send(chat,{text,buttons});
        return true;
      };
      if(!uid)return send('กรุณาเชื่อมบัญชี TaskFlow ก่อน แล้วพิมพ์ “เมนู”');
      const state=await deps.load();
      const actor=users(state).find(u=>u.id===uid);
      if(!actor)return send('ไม่พบบัญชี TaskFlow กรุณาเชื่อมบัญชีอีกครั้ง');
      if(list){
        if(!deps.checklist)return send('Checklist ยังไม่พร้อมใช้งาน',[mainButton]);
        const pages:string[]=[];
        await deps.checklist({platform,chat,group:false,text:list,speaker:actor.name,
          link:async()=>uid,respond:async message=>{pages.push(message);return true;}});
        return send(pages.join('\n\n')||'ไม่มีรายการค้าง',[mainButton]);
      }
      const buttons:ApprovalCard['buttons']=[];
      const lines=['📋 เมนูของฉัน'];
      if(deps.checklist){
        lines.push('ทั่วไป · กิจกรรมและการเตือนส่วนตัว','งานในชีต · งานที่ฉันรับผิดชอบ');
        buttons.push({label:'ทั่วไป',data:'ap:main:personal'},{label:'งานในชีต',data:'ap:main:work'});
      }
      const manager=actor.role==='admin'||actor.role==='supervisor';
      if(manager||actor.role==='executive'){
        const [queue,drafts,unassigned]=await Promise.all([
          visible(actor,state),manager&&projectDrafts?projectDrafts.visible(actor):[],
          manager&&jobs?jobs.count(uid):0,
        ]);
        const changes=queue.reduce((sum,b)=>sum+b.items.length,0);
        lines.push('',manager?'📌 รายการที่ต้องตรวจ':'📊 ภาพรวม · ดูอย่างเดียว');
        if(manager&&projectDrafts){
          lines.push('โครงการรอตรวจ · '+drafts.length+' ฉบับร่าง');
          buttons.push(projectDrafts.menuButton);
        }
        lines.push('ชีตรออนุมัติ · '+changes+' รายการ');
        buttons.push({label:manager?'ชีตรออนุมัติ':'ภาพรวมชีต',data:'ap:main:sheet'});
        if(manager&&jobs){
          lines.push('งานรอผู้รับผิดชอบ · '+unassigned+' รายการ');
          buttons.push({label:'งานรอผู้รับผิดชอบ',data:'ap:job:menu'});
        }
      }
      if(platform!=='facebook')lines.push('','ตั้งเตือนได้เลย เช่น “พรุ่งนี้เตือนส่งรายงาน 7 โมง”');
      return send(lines.join('\n'),buttons);
    }
    if(!menu&&projectDrafts&&await projectDrafts.handle(platform,chat,text))return true;
    const edit=edits.get(scope);
    const editing=!!edit && /^แก้/.test(text);
    if(jobs && !menu && !editing && await jobs.handle(platform,chat,text))return true;
    if(!menu && !text.startsWith('ap:') && !editing) return false;
    const uid=(await channel.links()).get(chat);
    if(scheduledUser && uid!==scheduledUser) return false;
    const reply=async(message:string,buttons:ApprovalCard['buttons']=[])=>{
      await channel.send(chat,{text:message,buttons});return true;
    };
    if(plan && !uid) return false;
    if(!uid) return reply('กรุณาเชื่อมบัญชี TaskFlow ก่อน');
    const snapshot=await deps.load();
    const user=users(snapshot).find(u=>u.id===uid);
    if(!user || !['admin','supervisor','executive'].includes(user.role)) {
      if(plan && user && jobs)return jobs.handle(platform,chat,text,'plan',uid);
      if(plan) return false;
      return scheduledUser ? false : reply('บัญชีนี้ไม่มีสิทธิ์เปิดคิวอนุมัติชีต');
    }
    const button=(label:string,action:Action)=>{
      const data='ap:'+token();
      routes.set(scope+':'+data,{user:uid,until:now()+ttl,action});
      return {label,data};
    };
    const back=()=>button('รายการทั้งหมด',home);
    const refresh=()=>reply(stale,[back()]);
    const routeKey=scope+':'+text;
    const route=editing ? edit : routes.get(routeKey);
    if(!menu && (!route || route.user!==uid || route.until<=now())) return refresh();
    if(!menu && !editing) routes.delete(routeKey);
    const a=menu?home:route!.action;
    if(!editing) edits.delete(scope);
    if(plan && user.role!=='executive') {
      await deps.prepareGroups?.(uid);
      await prepare?.(uid);
    }
    if(plan && jobs)await jobs.handle(platform,chat,text,'plan',uid);
    const pending=await visible(user,plan?await deps.load():snapshot);
    const openJobs={label:'งานรอผู้รับผิดชอบ',data:'ap:job:menu'};
    const proposals=(plan||scheduledUser)&&projectDrafts&&a.op==='home'&&user.role!=='executive'?await projectDrafts.visible(user):[];
    if(!pending.length&&proposals.length){
      return reply('📂 โครงการรอตรวจ '+proposals.length+' รายการ\n'+proposals.slice(0,5).map(d=>'• '+d.name).join('\n'),
        [projectDrafts!.menuButton,openJobs]);
    }
    if(!pending.length) return scheduledUser ? false : reply('✅ ไม่มีรายการ Google Sheets รออนุมัติที่คุณดูได้',
      plan&&jobs&&user.role!=='executive'?[openJobs]:[]);
    if(a.op==='later') {
      await notices.updateOne({_id:uid},{$set:{later:now()+1800000,platform,chat}},{upsert:true});
      return reply('🔔 จะเตือนอีกครั้งเวลา '+time(now()+1800000)+' น.',[back()]);
    }
    if(a.op==='home') {
      const total=pending.reduce((n,b)=>n+b.items.length,0);
      const lines=['📊 Google Sheets รออนุมัติ',dateLabel(now()),total+' รายการ · '+new Set(pending.map(b=>b.projectId)).size+' โครงการ'];
      const page=a.page??0;
      const buttons:ApprovalCard['buttons']=[];
      const overview=user.role==='executive';
      for(const b of pending.slice(page,page+5)) {
        const count=(kind:string)=>b.items.filter(i=>i.change.kind===kind).length;
        const number=buttons.length+1;
        lines.push('',(overview?'📁 ':number+'. ')+(overview?b.project:rowKey(b)),
          'เพิ่ม '+count('add')+'   แก้ไข '+count('update')+'   ลบ '+count('delete'));
        if(!overview) buttons.push(button('ดู '+number+' · '+b.project.slice(0,10),{op:'open',id:b._id,rev:b.revision}));
      }
      if(page>0) buttons.push(button('ก่อนหน้า',{op:'home',page:page-5}));
      if(page+5<pending.length) buttons.push(button('ถัดไป',{op:'home',page:page+5}));
      if(!overview&&platform!=='facebook') buttons.push(button('เตือนใน 30 นาที',{op:'later'}));
      if(proposals.length){
        lines.push('','📂 โครงการรอตรวจ '+proposals.length+' รายการ');
        buttons.push(projectDrafts!.menuButton);
      }
      if(!overview&&jobs&&(plan||scheduledUser))buttons.push(openJobs);
      if(overview) lines.push('','ดูภาพรวมเท่านั้น');
      return reply(lines.join('\n'),buttons);
    }
    const b=pending.find(p=>p._id===a.id);
    if(!b || b.revision!==a.rev || b.lock || user.role==='executive') return refresh();
    const items=b.items;
    const base={id:b._id,rev:b.revision};
    const page=a.page??0;
    const selected=a.selected??[];
    const title='📁 '+b.project+'\n📍 '+(b.key.startsWith('line:')?'LINE':'Telegram')+' · '+b.group+' · '+dateLabel(b.created)+' '+time(b.created)+' น.';
    const open:Action={...base,op:'open'};
    const goBack=()=>button('ย้อนกลับ',open);
    if(a.op==='open'||a.op==='choose') {
      const choose=a.op==='choose';
      const shown=items.slice(page,page+3);
      const buttons:ApprovalCard['buttons']=[];
      const lines=[title,choose?'เลือกแล้ว '+selected.length+' จาก '+items.length+' รายการ':'รอตรวจ '+items.length+' รายการ'];
      for(const item of shown) {
        const checked=selected.includes(item.n);
        lines.push('',(choose?(checked?'☑️ ':'⬜ '):'')+describeApproval(item));
        if(choose) buttons.push(button((checked?'เอาออก ':'เลือกข้อ ')+item.n,{...a,selected:checked?selected.filter(n=>n!==item.n):[...selected,item.n]}));
      }
      if(page) buttons.push(button('ก่อนหน้า',{...a,page:page-3}));
      if(page+3<items.length) buttons.push(button('ถัดไป',{...a,page:page+3}));
      if(choose) {
        if(selected.length) buttons.push(button('ตรวจ '+selected.length+' ข้อ',{...a,op:'review'}));
        buttons.push(goBack());
      } else {
        buttons.push(button('อนุมัติทั้งหมด',{...base,op:'review',selected:items.map(i=>i.n)}),
          button('เลือกบางรายการ',{...base,op:'choose'}),button('แก้ไขข้อมูล',{...base,op:'edit'}),
          button('ยกเลิกข้อเสนอ',{...base,op:'cancel'}),back());
      }
      return reply(lines.join('\n'),buttons);
    }
    if(a.op==='edit') {
      if(!editing) {
        edits.set(scope,{user:uid,until:now()+ttl,action:a});
        const n=items.find(i=>i.change.kind!=='delete')?.n;
        if(!n) { edits.delete(scope); return reply('รายการลบแก้ไขไม่ได้ เลือกเฉพาะรายการที่ต้องการอนุมัติได้',[goBack()]); }
        return reply('✏️ แก้ข้อเสนอก่อนเขียนชีต\nตัวอย่าง “แก้ข้อ '+n+' สถานะ เสร็จแล้ว”\nพิมพ์เลขข้อและเลือกฟิลด์ ชื่องาน ผู้รับผิดชอบ สถานะ เริ่ม กำหนดส่ง หรือหมายเหตุ\nวันที่ใช้ YYYY-MM-DD และผู้รับผิดชอบใช้ชื่อในชีต',[goBack()]);
      }
      const n=Number(/^แก้(?:ข้อ)?\s*(\d+)/.exec(text)?.[1]);
      const item=items.find(i=>i.n===n);
      const replacement=item && editItem(item,text,users(snapshot).map(u=>u.excelAlias||'').filter(Boolean));
      if(!replacement) return reply('แก้ไขไม่ได้ ตรวจเลขข้อ ชื่อในชีต หรือรูปแบบวันที่ แล้วลองใหม่',[goBack()]);
      const result=await batches.updateOne({_id:b._id,revision:a.rev,lock:{$exists:false},...active},
        {$set:{items:items.map(i=>i===item?replacement:i)},$inc:{revision:1}});
      edits.delete(scope);
      if(!result.modifiedCount) return refresh();
      return reply('✏️ แก้ข้อเสนอแล้ว ยังไม่เขียนชีต\n\n'+describeApproval(replacement),
        [button('ตรวจอีกครั้ง',{...open,rev:b.revision+1})]);
    }
    if(a.op==='cancel') return reply('ยกเลิกข้อเสนอที่เหลือของ '+b.project+' โดยไม่แก้ไขชีตหรือ Checklist ใช่ไหม?',
      [button('ยืนยันยกเลิก',{...a,op:'discard'}),goBack()]);
    const chosen=items.filter(i=>selected.includes(i.n));
    const deletions=chosen.filter(i=>i.change.kind==='delete');
    if(a.op==='review') {
      if(!chosen.length) return refresh();
      return reply([title,'ตรวจสอบก่อนบันทึก',...chosen.map(describeApproval)].join('\n\n'),
        [button('ยืนยัน '+chosen.length+' รายการ',{...a,op:deletions.length?'delete':'write'}),goBack()]);
    }
    if(a.op==='delete') {
      return reply('⚠️ ยืนยันการลบงานออกจาก Google Sheets\n'+deletions.map(i=>i.n+'. '+i.change.title).join('\n')+
        '\nจะบันทึกทุกข้อที่เลือกพร้อมกัน',[button('ยืนยันการลบ',{...a,op:'write'}),goBack()]);
    }
    if(a.op==='discard') {
      const result=await batches.updateOne({_id:b._id,revision:a.rev,lock:{$exists:false},...active},
        {$set:{closed:true,approver:uid},$inc:{revision:1}});
      return result.modifiedCount ? reply('ยกเลิกข้อเสนอแล้ว ไม่มีการแก้ไขชีต',[back()]) : refresh();
    }
    if(a.op!=='write'||!write||!chosen.length) return refresh();
    const lock=token();
    const acquired=await batches.updateOne({_id:b._id,revision:a.rev,lock:{$exists:false},...active},{$set:{lock}});
    if(!acquired.modifiedCount) return refresh();
    let result:Awaited<ReturnType<Write>>;
    try {
      const fresh=await deps.load();
      const current=users(fresh).find(u=>u.id===uid);
      if((await channel.links()).get(chat)!==uid ||
        access(current,projects(fresh).find(p=>p.id===b.projectId),b)!=='write' ||
        !(await deps.projects(b.key)).includes(b.projectId)) return refresh();
      result=await write(b,chosen,fresh);
      const left=items.filter(i=>!result.written.includes(i.n));
      await batches.updateOne({_id:b._id,lock},{$set:{items:left,closed:!left.length,approver:uid,approvedAt:now()},
        $push:{history:{by:uid,at:now(),action:'approve',items:chosen.filter(i=>result.written.includes(i.n))}},
        $inc:{revision:1},$unset:{lock:''}});
    } finally {
      await batches.updateOne({_id:b._id,lock},{$unset:{lock:''}});
    }
    const url='https://docs.google.com/spreadsheets/d/'+b.sheetId+'/edit';
    return reply(['📁 '+b.project,result.message,'คงเหลือ '+(items.length-result.written.length)+' รายการ',
      'ผู้ตรวจ '+user.name+' · '+time(now())+' น.',...(result.written.length?[result.refreshed?'ซิงก์ TaskFlow แล้ว':'รอซิงก์ TaskFlow']:[])].join('\n'),
      [{label:'เปิด Google Sheets',url},back()]);
  }

  async function tick() {
    const t=now();
    projectDrafts?.prune();
    for(const cache of [routes,edits]) for(const [k,v] of cache) if(v.until<=t) cache.delete(k);
    const local=new Date(t+7*3600000).toISOString();
    const day=local.slice(0,10);
    const daily=local.slice(11,16)>='17:30' && local.slice(11,16)<'17:40';
    const firstDaily=daily&&!!prepare&&(await runs.findOne({_id:'daily'}))?.day!==day;
    if(firstDaily)await deps.prepareGroups?.();
    await jobs?.tick().catch(()=>console.warn('Unassigned task check failed'));
    for(const note of await notices.find({later:{$lte:t}}).toArray()) {
      if(!note.platform || !note.chat) continue;
      try { await handle(note.platform,note.chat,'ap:main:sheet',note._id); }
      catch { continue; }
      await notices.updateOne({_id:note._id,later:note.later},{$unset:{later:'',platform:'',chat:''}});
    }
    if(!daily) return;
    if(prepare && firstDaily) {
      await prepare();
      await runs.updateOne({_id:'daily'},{$set:{day}},{upsert:true});
    }
    if(!await batches.findOne(active)&&!await projectDrafts?.hasPending()) return;
    const snapshot=await deps.load();
    const reached=new Set<string>();
    for(const [platform,channel] of channels) {
      // Messenger is response-only. Never send an unsolicited message there.
      if(platform==='facebook') continue;
      for(const [chat,uid] of await channel.links()) {
        if(reached.has(uid) || !users(snapshot).some(u=>u.id===uid && u.role!=='staff')) continue;
        if((await notices.findOne({_id:uid}))?.day===day) continue;
        try {
          if(await handle(platform,chat,'ap:main:sheet',uid)) {
            reached.add(uid);
            await notices.updateOne({_id:uid},{$set:{day}},{upsert:true});
          }
        } catch { console.warn('Could not send private approval digest'); }
      }
    }
  }
  return {
    async privateChannel(uid:string){
      for(const platform of ['line','telegram'] as const){
        const links=await channels.get(platform)?.links();
        const chat=links && [...links].find(([id,user])=>user===uid && (platform==='line'?/^U[a-f0-9]{32}$/:/^[1-9]\d*$/).test(id))?.[0];
        if(chat)return {platform,chat};
      }
    },
    async web(principal:Principal,body:Record<string,unknown>){
      if(body.op==='sheetQueue'||body.op==='sheetDecision'){
        if(principal.id||principal.linked)throw new DraftError('กรุณาเข้าสู่ระบบ TaskFlow');
        const snapshot=await deps.load();
        const uid=principal.uid;
        const user=users(snapshot).find(u=>u.id===uid);
        if(!user||!['admin','supervisor'].includes(user.role))throw new DraftError('ไม่มีสิทธิ์ตรวจชีต');
        const rows=(await visible(user,snapshot)).filter(b=>access(user,projects(snapshot).find(p=>p.id===b.projectId),b)==='write');
        if(body.op==='sheetQueue')return {sheets:rows.map(b=>({id:b._id,projectId:b.projectId,revision:b.revision,name:rowKey(b),
          items:b.items.map(i=>({n:i.n,text:describeApproval(i),remove:i.change.kind==='delete'}))}))};
        const b=rows.find(row=>row._id===body.id&&row.revision===body.revision);
        const selected=body.selected;
        if(!b||!Array.isArray(selected)||!selected.length)throw new DraftError(stale);
        const chosen=b.items.filter(i=>selected.includes(i.n));
        if(body.action==='edit'){
          if(chosen.length!==1||selected.length!==1||typeof body.field!=='string'||typeof body.value!=='string'||
            !['ชื่องาน','ผู้รับผิดชอบ','สถานะ','เริ่ม','กำหนดส่ง','หมายเหตุ'].includes(body.field))throw new DraftError(stale);
          const item=chosen[0];
          const replacement=editItem(item,'แก้ข้อ '+item.n+' '+body.field+' '+body.value,users(snapshot).map(u=>u.excelAlias||'').filter(Boolean));
          if(!replacement)throw new DraftError('แก้ไขไม่ได้ ตรวจชื่อผู้รับผิดชอบ สถานะ และวันที่');
          const saved=await batches.updateOne({_id:b._id,revision:b.revision,lock:{$exists:false},...active},
            {$set:{items:b.items.map(i=>i===item?replacement:i)},$inc:{revision:1}});
          if(!saved.modifiedCount)throw new DraftError(stale);
          return {message:'แก้ไขข้อเสนอแล้ว รออนุมัติก่อนเขียนชีต'};
        }
        const reject=body.action==='reject';
        if(chosen.length!==selected.length||(!reject&&chosen.some(i=>body.action!==(i.change.kind==='delete'?'delete':'approve'))))
          throw new DraftError('กรุณายืนยันรายการลบแยกจากรายการอื่น');
        const lock=token();
        const acquired=await batches.updateOne({_id:b._id,revision:b.revision,lock:{$exists:false},...active},{$set:{lock}});
        if(!acquired.modifiedCount)throw new DraftError(stale);
        try{
          const fresh=await deps.load();
          if(access(users(fresh).find(u=>u.id===uid),projects(fresh).find(p=>p.id===b.projectId),b)!=='write'||
            !(await deps.projects(b.key)).includes(b.projectId))throw new DraftError(stale);
          if(!reject&&!write)throw new DraftError('ยังไม่ได้เชื่อม Google Sheets');
          const result=reject?{written:selected,message:'ปฏิเสธรายการแล้ว'}:await write!(b,chosen,fresh);
          const left=b.items.filter(i=>!result.written.includes(i.n));
          await batches.updateOne({_id:b._id,lock},{$set:{items:left,closed:!left.length,approver:uid,approvedAt:now()},
            $push:{history:{by:uid,at:now(),action:reject?'reject':'approve',items:chosen.filter(i=>result.written.includes(i.n))}},
            $inc:{revision:1},$unset:{lock:''}});
          return {message:result.message,updatedRows:result.written.length};
        }finally{await batches.updateOne({_id:b._id,lock},{$unset:{lock:''}});}
      }
      if(body.op==='jobs'||body.op==='assignJob'){
        if(principal.id||principal.linked||!jobs)throw new DraftError('กรุณาเข้าสู่ระบบ TaskFlow เพื่อจัดการงานรอผู้รับผิดชอบ');
        return jobs.web(principal.uid,body);
      }
      if(!projectDrafts)throw new DraftError('ยังไม่ได้เชื่อม Google Sheets');
      return projectDrafts.web(principal,body);
    },
    enqueue,notify,tick,
    prepareWith(keys:()=>string[],run:Prepare) {
      prepare=async uid=>{
        for(const key of keys()) {
          try {
            const ids=await deps.projects(key);
            if(ids.length) await run(key,deps.groupName?.(key)??'',ids,uid);
          } catch { console.warn('Could not prepare a group sheet plan'); }
        }
      };
    },
    bind(writer:Write){write=writer;},
    register(platform:Platform,channel:Channel){
      channels.set(platform,{
        links:()=>channel.links(),
        send:(id,card)=>{
          const navigation=deps.checklist&&card.buttons.length<11&&!card.text.startsWith('กรุณาเชื่อมบัญชี')&&!card.text.startsWith('ไม่พบบัญชี')&&!card.buttons.some(b=>b.data?.startsWith('ap:main'));
          return channel.send(id,navigation?{...card,buttons:[...card.buttons,mainButton]}:card);
        },
      });
    },
    async handle(platform:Platform,chat:string,input:string) {
      try { return await handle(platform,chat,input); }
      catch {
        await channels.get(platform)?.send(chat,{text:'ยังตรวจสอบผลไม่ได้ เปิดรายการรออนุมัติอีกครั้งก่อนลองใหม่',buttons:[]}).catch(()=>{});
        return true;
      }
    },
  };
}

export type ApprovalInbox=ReturnType<typeof createApprovalInbox>;

// Split long reviews before the platform limits. Only the final message carries actions.
export function approvalPages(card:ApprovalCard,max=1700) {
  const pages:ApprovalCard[]=[];
  let text=card.text;
  while(text.length>max) {
    let cut=text.lastIndexOf('\n',max);
    if(cut<1) cut=max;
    if(/[\uD800-\uDBFF]/.test(text[cut-1])) cut--;
    pages.push({text:text.slice(0,cut),buttons:[]});
    text=text.slice(cut).trimStart();
  }
  if(text) pages.push({text,buttons:card.buttons});
  return pages;
}
