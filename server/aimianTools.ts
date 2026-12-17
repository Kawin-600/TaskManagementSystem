import { isDeepStrictEqual } from 'node:util';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db } from 'mongodb';
import type { Item } from './checklist';
import type { ApprovalInbox } from './sheetApprovalInbox';
import type { createWorkspaceQueue } from './workspaceQueue';
import type { Task, TaskPriority, TaskStatus } from '../src/types/models';
import { canCreateTaskInProject, canEditTask, canSetTaskPriority, getAssignableMembers,
  getVisibleProjects, getVisibleTasks, participatesInTask, validateTaskStatusTransition } from '../src/domain/rbac';

type Field = { description?:string; maxLength?:number; enum?:string[]; format?:string };
type Operation = { operationId:string; summary:string; parameters:{name:string;required:boolean;schema:Field}[];
  requestBody?:{content:{'application/json':{schema:{properties:Record<string,Field>;required?:string[]}}}} };
const paths:Record<string,Record<string,Operation>> =
  JSON.parse(readFileSync(new URL('../docs/aimian/taskflow.openapi.json',import.meta.url),'utf8')).paths;
export const catalog = Object.entries(paths).flatMap(([path,methods])=>Object.entries(methods).map(([method,op])=>{
  const body=op.requestBody?.content['application/json'].schema;
  const fields:Record<string,Field>={...Object.fromEntries(op.parameters.map(p=>[p.name,p.schema])),...body?.properties};
  const required=[...op.parameters.filter(p=>p.required).map(p=>p.name),...body?.required??[]];
  return {name:op.operationId,description:op.summary,method,path,fields,required,body};
}));
export class ToolError extends Error {}
function check(ok:unknown,message='ไม่พบข้อมูลหรือไม่มีสิทธิ์ดำเนินการ'):asserts ok {
  if(!ok) throw new ToolError(message);
}
export const bangkok = (at=Date.now())=>new Date(at+7*3600000).toISOString().slice(0,16);
const validDate=(day:string)=>/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day);
type Values=Record<string,string>;
function validate(name:string,args:unknown){
  const tool=catalog.find(t=>t.name===name);
  check(tool && args && typeof args==='object'&&!Array.isArray(args),'คำสั่งไม่ถูกต้อง');
  const values:Values={};
  for(const [k,v] of Object.entries(args)){
    check(Object.hasOwn(tool.fields,k)&&typeof v==='string'&&v.trim(),'ข้อมูลไม่ถูกต้อง');
    const f=tool.fields[k];
    check(v.length<=(f.maxLength??128)&&(!f.enum||f.enum.includes(v)),'ค่าที่ระบุไม่ถูกต้อง');
    if(f.format==='date')check(validDate(v),'กรุณาระบุวันที่ให้ถูกต้อง');
    values[k]=v.trim();
  }
  check(tool.required.every(k=>values[k]),'กรุณาระบุข้อมูลที่จำเป็นให้ครบ');
  return values;
}
type Deps={run:ReturnType<typeof createWorkspaceQueue>; db:Db; approvals:Pick<ApprovalInbox,'web'>;
  sync:(method:string,task:Task)=>Promise<void>};
export type Actor={uid:string;chat:string};
export type Proposal={name:string;args:Values;preview:string;version:string};
export type Outcome={result:unknown;proposal?:Proposal};
const describe=(t:Task)=>({taskId:t.id,projectId:t.projectId,title:t.title,description:t.description,
  priority:t.priority,status:t.status,dueDate:t.dueDate,assigneeId:t.assigneeId});
const labels:Values={title:'ชื่องาน',priority:'ความสำคัญ',status:'สถานะ',description:'รายละเอียด',dueDate:'กำหนดส่ง'};
const names:Values={todo:'รอดำเนินการ',in_progress:'กำลังทำ',review:'รอตรวจ',completed:'เสร็จแล้ว',low:'ต่ำ',medium:'กลาง',high:'สูง',urgent:'เร่งด่วน'};

export function createTaskTools({run,db,approvals,sync}:Deps){
  const records=db.collection<Item>('checklist');
  async function sheets(uid:string,projectId:string){
    const queue=await approvals.web({uid},{op:'sheetQueue'}) as {sheets:{id:string;projectId:string;revision:number;items:{n:number;text:string;remove:boolean}[]}[]};
    return queue.sheets.filter(s=>s.projectId===projectId&&s.items.length&&!s.items.some(i=>i.remove));
  }
  async function execute(actor:Actor,name:string,input:unknown,approved?:Proposal):Promise<Outcome>{
    const a=validate(name,input);
    const {uid,chat}=actor;
    const today=bangkok().slice(0,10);
    function stage(preview:string,source:unknown):Outcome|undefined{
      check(preview.length<4200,'ข้อมูลยาวเกินไป กรุณาแบ่งคำสั่ง');
      const proposal={name,args:a,preview,version:JSON.stringify(source)};
      if(!approved)return {proposal,result:{pending:true}};
      check(approved.name===name&&approved.preview===preview&&approved.version===proposal.version&&
        isDeepStrictEqual(approved.args,a),'ข้อมูลเปลี่ยนแล้ว กรุณาสั่งใหม่');
    }
    // Keep network calls and sheet approvals outside the workspace queue.
    const out=await run<Outcome & {saved?:Task}>(async repo=>{
      const {users,projects,tasks}=await repo.loadAll();
      const user=users.find(u=>u.id===uid);
      check(user);
      const visible=getVisibleProjects(user,projects);
      const mine=getVisibleTasks(user,projects,tasks);
      const members=(p:typeof projects[number])=>getAssignableMembers(user,p,users).map(m=>({id:m.id,name:m.name}));
      if(name==='list_projects')return {result:{total:visible.length,projects:visible.map(p=>({projectId:p.id,name:p.name,members:members(p)}))}};
      if(name==='get_checklist'||name==='create_reminder')return {result:null};
      const task=mine.find(t=>t.id===a.taskId);
      if(a.taskId)check(task);
      const p=visible.find(p=>p.id===(task?.projectId??a.projectId));
      if(a.projectId||task)check(p);
      const rows=mine.filter(t=>!p||t.projectId===p.id);
      const owner=(t:Task)=>users.find(u=>u.id===t.assigneeId)?.name||t.sheetOwner||'';
      if(['search_tasks','get_my_tasks','get_overdue_tasks'].includes(name)){
        const match=(s:string|undefined,q:string)=>!q||!!s?.toLowerCase().includes(q.toLowerCase());
        const found=rows.filter(t=>(name!=='get_my_tasks'||participatesInTask(t,uid))&&
          (name!=='get_overdue_tasks'||(t.dueDate&&t.dueDate<today&&t.status!=='completed'))&&
          (!a.status||t.status===a.status)&&match(owner(t),a.owner)&&match(t.module,a.module)&&
          match([t.title,t.module,t.feature,t.description].join(' '),a.query)).sort((x,y)=>x.dueDate.localeCompare(y.dueDate));
        return {result:{total:found.length,tasks:found.slice(0,30).map(t=>({...describe(t),owner:owner(t)}))}};
      }
      check(p);
      if(name==='summarize_project'||name==='update_sheet'){
        const done=rows.filter(t=>t.status==='completed').length;
        return {result:{projectId:p.id,summary:p.name+' เสร็จ '+done+' จาก '+rows.length+' งาน ค้าง '+(rows.length-done)+' งาน',project:p.name,role:user.role}};
      }
      if(name==='get_task'&&task)return {result:{...describe(task),owner:owner(task),members:members(p)}};
      if(a.priority)check(canSetTaskPriority(user));
      if(name==='create_task'){
        check(canCreateTaskInProject(user,p));
        check(a.dueDate>=today,'กำหนดส่งต้องไม่ก่อนวันนี้');
        const assignee=members(p).find(m=>m.id===(a.assigneeId||p.supervisorId));
        check(assignee,'ไม่พบผู้รับผิดชอบในโครงการ');
        const pending=stage(['สร้างงานใน '+p.name,a.title,'ผู้รับผิดชอบ '+assignee.name,'กำหนดส่ง '+a.dueDate,
          'ความสำคัญ '+names[a.priority||'medium'],a.description].filter(Boolean).join('\n'),[p.id,assignee.id,today]);
        if(pending)return pending;
        const saved=await repo.createTask({projectId:p.id,title:a.title,description:a.description||'',assigneeId:assignee.id,
          priority:(a.priority||'medium') as TaskPriority,startDate:today,dueDate:a.dueDate});
        return {saved,result:describe(saved)};
      }
      check(task&&canEditTask(user,task,p));
      const {taskId,...patch}=a;
      let changes:string;
      if(name==='assign_task'){
        const person=members(p).find(m=>m.id===a.assigneeId);
        check(person&&canCreateTaskInProject(user,p));
        check(!task.collaboratorIds?.includes(person.id),'ผู้รับผิดชอบซ้ำกับผู้ร่วมงาน');
        changes='มอบหมายให้ '+person.name+' ('+person.id+')';
      }else{
        check(name==='update_task'&&Object.keys(patch).length,'ระบุส่วนที่ต้องการแก้ไข');
        if(a.status){
          const decision=validateTaskStatusTransition(user,task,a.status as TaskStatus,p);
          check(decision.allowed,decision.reason);
        }
        if(a.dueDate)check(a.dueDate>=task.startDate,'กำหนดส่งต้องไม่ก่อนวันเริ่ม');
        changes=Object.entries(patch).map(([k,v])=>labels[k]+' '+(['status','priority'].includes(k)?names[v]:v)).join('\n');
      }
      const pending=stage('แก้งาน '+task.title+' ใน '+p.name+' ('+task.id+')\n'+changes,describe(task));
      if(pending)return pending;
      const saved=await repo.updateTask(taskId,patch);
      return {saved,result:describe(saved)};
    });
    if(out.saved)await sync(name==='create_task'?'createTask':'updateTask',out.saved);
    if(name==='get_checklist'){
      const items=(await records.find({owner:uid,cancelled:{$ne:true},work:{$exists:false}}).sort({createdAt:-1}).limit(50).toArray())
        .map(i=>({id:i._id,title:i.title,due:i.due,completed:!!i.done}));
      return {result:{items,total:items.length}};
    }
    if(name==='create_reminder'){
      const next=Date.parse(a.remindAt);
      check(validDate(a.remindAt.slice(0,10))&&/T\d\d:\d\d(:\d\d)?(Z|[+-]\d\d:\d\d)$/.test(a.remindAt)&&next>Date.now()&&a.title.length<=160,'กรุณาระบุเวลาในอนาคตและชื่อไม่เกิน 160 ตัวอักษร');
      const due=bangkok(next);
      const pending=stage('ตั้งเตือน '+a.title+'\n'+due.replace('T',' ')+' เวลาไทย',next);
      if(pending)return pending;
      const reminderId=randomBytes(12).toString('hex');
      await records.insertOne({_id:reminderId,owner:uid,platform:'line',chat,group:false,scope:'line:'+chat,
        title:a.title,due,next,createdAt:Date.now(),done:false,fromWeb:true});
      return {result:{reminderId}};
    }
    if(name==='summarize_project'||name==='update_sheet'){
      const {role,project,...summary}=out.result as Record<string,string>;
      const queue=['admin','supervisor'].includes(role)?await sheets(uid,a.projectId):[];
      if(name==='summarize_project')return {result:{...summary,proposals:queue.map(s=>({proposalId:s.id,items:s.items.map(i=>i.text)}))}};
      const batch=queue.find(s=>s.id===a.proposalId);
      check(batch,'ไม่พบข้อเสนอที่อนุญาตให้เขียน หรือมีรายการลบ กรุณาตรวจใน TaskFlow');
      const pending=stage('อนุมัติแก้ชีต '+project+'\n'+batch.items.map(i=>i.text).join('\n'),batch);
      if(pending)return pending;
      return {result:await approvals.web({uid},{op:'sheetDecision',id:batch.id,revision:batch.revision,action:'approve',selected:batch.items.map(i=>i.n)})};
    }
    return {result:out.result,proposal:out.proposal};
  }
  return {execute};
}
