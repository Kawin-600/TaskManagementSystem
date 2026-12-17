import {expect,it} from 'vitest';
import type {Db} from 'mongodb';
import {STORAGE_KEYS} from '../../src/config/appConfig';
import {createApprovalInbox,type ApprovalCard} from '../sheetApprovalInbox';

function setup(){
  let t=Date.parse('2026-12-15T10:29:00Z');
  const tasks:any[]=['รายงาน','ติดต่อบัญชี'].map((title,i)=>({_id:String(i),scope:'telegram:g',group:true,chat:'g',
    platform:'telegram',done:false,createdAt:t,title,due:i?'':'2026-12-15T18:30'}));
  const tables=new Map<string,any[]>([['checklist',tasks]]);
  function match(row:any,q:any):boolean{
    return Object.entries(q).every(([k,v]:[string,any])=>k==='$or'?v.some((part:any)=>match(row,part)):
      typeof v!=='object'?row[k]===v:'$exists'in v?(k in row)===v.$exists:'$ne'in v?row[k]!==v.$ne:row[k]<=v.$lte);
  }
  const db={collection(name:string){
    if(!tables.has(name))tables.set(name,[]);
    const table=tables.get(name)!;
    const find=(q:any)=>table.filter(row=>match(row,q));
    return {
      find(q:any){return {limit(){return this;},sort(){return this;},toArray:()=>structuredClone(find(q))}},
      findOne:(q:any)=>structuredClone(find(q)[0]),
      updateOne(q:any,u:any,options:any){
        let row=find(q)[0];
        if(!row&&options?.upsert){row={_id:q._id};table.push(row)}
        if(!row)return {modifiedCount:0};
        Object.assign(row,u.$set);return {modifiedCount:1};
      },
      updateMany(q:any,u:any){
        const subset=find(q);for(const row of subset)Object.assign(row,u.$set);
        return {modifiedCount:subset.length};
      }
    };
  }} as unknown as Db;
  const users=[{id:'a',name:'เอ',role:'supervisor'},{id:'b',name:'กวิน',role:'staff'},{id:'c',name:'บี',role:'supervisor'}];
  const group={name:'Ontest',members:[{name:'Kawin',id:'2'}],projectIds:['p']};
  const project={id:'p',name:'Demo',supervisorId:'a',memberIds:['b']};
  const inbox=createApprovalInbox({db,now:()=>t,projects:async()=>['p'],roster:async()=>group,
    load:async()=>({[STORAGE_KEYS.users]:users,[STORAGE_KEYS.projects]:[project]})});
  const sent:{id:string;card:ApprovalCard}[]=[];
  const links=new Map([['1','a'],['2','b'],['3','c']]);
  for(const platform of ['line','telegram'] as const)inbox.register(platform,{links:async()=>links,send:async(id,card)=>{sent.push({id,card})}});
  const say=(text:string,id='1')=>inbox.handle('line',id,text);
  const last=()=>sent.at(-1)!.card;
  return {project,users,tasks,inbox,sent,links,say,last,advance:(minutes:number)=>{t+=minutes*60000}};
}
it('shows personal and unassigned work, privately assigns and keeps original numbering',async()=>{
  const {say,tasks,sent}=setup();
  await say('/plan');
  expect(sent.some(s=>s.card.text.includes('งานของฉัน'))).toBe(true);
  expect(sent.some(s=>s.card.text.includes('Ontest'))).toBe(true);
  await say('ข้อ 1 ให้กวิน');
  expect(tasks[0].owner).toBe('b');
  expect(sent.filter(s=>s.id==='2')).toHaveLength(1);
  expect(tasks[0].next).toBe(Date.parse('2026-12-15T11:30Z'));
  await say('ข้อ 2 ฉันทำเอง');
  expect(tasks[1].owner).toBe('a');
});
it('rejects another supervisor, revoked rights, stale buttons and already claimed tasks',async()=>{
  const {say,tasks,last,project}=setup();
  await say('งานรอผู้รับผิดชอบ','3');
  expect(last().text).not.toContain('Ontest');
  await say('งานรอผู้รับผิดชอบ');
  const old=last().buttons[1].data!;
  await say('งานรอผู้รับผิดชอบ');
  await say(old);
  expect(last().text).toContain('หมดอายุ');
  tasks[0].owner='b';
  await say('ข้อ 1 ฉันทำเอง');
  expect(tasks[0].owner).toBe('b');
  project.supervisorId='c';
  await say('ข้อ 2 ฉันทำเอง');
  expect(tasks[1].owner).toBeUndefined();
});
it('checks the names and revalidates the whole cancellation before applying it',async()=>{
  const {say,tasks,last,links}=setup();
  await say('งานรอผู้รับผิดชอบ');
  links.delete('2');
  await say('ข้อ 1 ให้กวิน');
  expect(tasks[0].owner).toBeUndefined();
  await say('แก้ข้อ 1 ชื่องาน เอกสาร');
  await say('แก้ข้อ 1 กำหนดส่ง 2026-12-20 13:00');
  expect(tasks[0]).toMatchObject({title:'เอกสาร',due:'2026-12-20T13:00'});
  await say('ยกเลิกทั้งหมด');
  expect(tasks.every(i=>!i.done)).toBe(true);
  tasks[1].owner='b';
  await say(last().buttons[0].data!);
  expect(tasks.every(i=>!i.done)).toBe(true);
  await say('งานรอผู้รับผิดชอบ');
  await say('ยกเลิกข้อ 1');
  await say(last().buttons[0].data!);
  expect(tasks[0].cancelled).toBe(true);
  expect(tasks[1].done).toBe(false);
});
it('privately sends at 17:30, 30 minutes before due and once after 24 hours',async()=>{
  const {advance,inbox,sent}=setup();
  await inbox.tick();
  expect(sent).toHaveLength(0);
  for(const delta of [1,30,1409]){
    advance(delta);await inbox.tick();await inbox.tick();
  }
  expect(sent.map(s=>s.id)).toEqual(['1','1','1']);
  expect(sent[1].card.text).toContain('รายงาน');
  expect(sent[1].card.text).not.toContain('ติดต่อบัญชี');
  expect(sent[2].card.text).toContain('ติดต่อบัญชี');
});

it('notifies only the current project lead once for completed group work',async()=>{
  const {tasks,inbox,sent}=setup();
  Object.assign(tasks[0],{done:true,notifyLead:true,owner:'b'});
  Object.assign(tasks[1],{done:true,notifyLead:true,owner:'b',group:false});
  await inbox.tick();await inbox.tick();
  expect(sent.map(s=>s.id)).toEqual(['1']);
  expect(sent[0].card.text).toBe('✅ แจ้งงานเสร็จ\n\nOntest\nกวิน\n1. รายงาน 2026-12-15 17:29');
  expect(sent[0].card.text).not.toContain('ติดต่อบัญชี');
});

it('shows the group and owner once above consecutive Bangkok completion times',async()=>{
  const {tasks,inbox,sent}=setup();
  for(const item of tasks)Object.assign(item,{done:true,notifyLead:true,owner:'b',completedAt:Date.parse('2026-12-15T08:41Z')});
  await inbox.tick();
  expect(sent[0].card.text).toBe('✅ แจ้งงานเสร็จ\n\nOntest\nกวิน\n1. รายงาน 2026-12-15 15:41\n2. ติดต่อบัญชี 2026-12-15 15:41');
});

it('uses a single Thai menu name and retires the aliases',async()=>{
  const {say,last}=setup();
  for(const name of ['งานว่าง','งานไม่มีคนรับ','งานที่ยังไม่มีผู้รับผิดชอบ'])expect(await say(name)).toBe(false);
  await say('เมนู');
  expect(last().buttons.filter(b=>b.data==='ap:job:menu').map(b=>b.label)).toEqual(['งานรอผู้รับผิดชอบ']);
  await say('ap:job:menu');
  expect(last().text).toContain('งานรอผู้รับผิดชอบ');
});
it('limits web assignments to eligible members, and rejects stale or draft-only sessions',async()=>{
  const {inbox,tasks,sent,links}=setup();
  const list={op:'jobs'};
  await expect(inbox.web({uid:'a',id:'d'},list)).rejects.toThrow('เข้าสู่ระบบ');
  await expect(inbox.web({uid:'b'},list)).rejects.toThrow('ไม่มีสิทธิ์');
  expect(await inbox.web({uid:'c'},list)).toEqual({jobs:[]});
  const response=await inbox.web({uid:'a'},list) as {jobs:{id:string;title:string;due:string;choices:{id:string}[]}[]};
  expect(response.jobs).toHaveLength(2);
  const row=response.jobs[0];
  expect(row.choices.map(c=>c.id)).toEqual(['a','b']);
  expect(row.choices[0]).not.toHaveProperty('recipient');
  const request={op:'assignJob',id:row.id,title:row.title,due:row.due,owner:'b'};
  links.delete('2');
  await expect(inbox.web({uid:'a'},request)).rejects.toThrow('สิทธิ์');
  links.set('2','b');
  await inbox.web({uid:'a'},request);
  expect(tasks[0].owner).toBe('b');
  expect(sent.map(s=>s.id)).toEqual(['2']);
  await expect(inbox.web({uid:'a'},request)).rejects.toThrow('มีผู้รับแล้ว');
});
