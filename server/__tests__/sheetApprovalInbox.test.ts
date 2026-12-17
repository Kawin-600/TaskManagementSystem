import {expect,it,vi} from 'vitest';
import type {Db} from 'mongodb';
import {STORAGE_KEYS} from '../../src/config/appConfig';
import {createApprovalInbox,type ApprovalCard,type ApprovalInput} from '../sheetApprovalInbox';

function memoryDb(){
  return {collection(){
    const rows:any[]=[];
    const find=(q:any)=>rows.filter(row=>Object.entries(q).every(([k,v]:[string,any])=>
      typeof v!=='object'?row[k]===v:'$exists'in v?(k in row)===v.$exists:
      '$ne'in v?row[k]!==v.$ne:row[k]<=v.$lte));
    return {
      find(q:any){return {sort(){return this},toArray:()=>structuredClone(find(q))}},
      findOne:(q:any)=>structuredClone(find(q)[0]),
      updateOne(q:any,u:any,opts:any){
        let row=find(q)[0];
        const insert=!row && opts?.upsert;
        if(insert){row={_id:q._id,...structuredClone(u.$setOnInsert)};rows.push(row)}
        if(!row)return {modifiedCount:0};
        Object.assign(row,structuredClone(u.$set));
        for(const k in u.$inc)row[k]+=u.$inc[k];
        for(const k in u.$unset)delete row[k];
        return {modifiedCount:1,upsertedCount:insert?1:0};
      }
    };
  }} as unknown as Db;
}
async function setup(checklist?:import("../checklist").Checklist){
  let now=Date.parse('2026-12-15T10:29:00Z');
  const user={id:'u',name:'Bob',role:'supervisor',excelAlias:'Bob'};
  const project={id:'p',name:'Demo',supervisorId:'u',sourceSheetUrl:'https://docs.google.com/spreadsheets/d/test/edit'};
  const load=vi.fn(async()=>({[STORAGE_KEYS.users]:[user],[STORAGE_KEYS.projects]:[project]}));
  const inbox=createApprovalInbox({db:memoryDb(),load,checklist,projects:async()=>['p'],now:()=>now});
  const cards:ApprovalCard[]=[];
  const channel={links:async()=>new Map([['chat','u']]),send:async(_:string,c:ApprovalCard)=>{cards.push(c)}};
  inbox.register('line',channel);
  inbox.register('telegram',channel);
  const write=vi.fn(async(_,items)=>({written:items.map((i:any)=>i.n),message:'ok',refreshed:true}));
  inbox.bind(write);
  const batch={key:'line:g',group:'Group',projectId:'p',project:'Demo',sheetId:'test',requester:'u',checkpoint:1,
    items:['add','delete'].map((kind,n)=>({n:n+1,change:{kind,title:'task'+n,module:'M',owner:'Bob',status:'todo',snapshot:{owner:'Bob',status:'todo'}},evidence:{speaker:'Ann',quote:'secret'}}))} as unknown as ApprovalInput;
  await inbox.enqueue(batch);
  await inbox.notify(batch.key,'u');
  const last=()=>cards.at(-1)!;
  const say=(text:string)=>inbox.handle('line','chat',text);
  const click=(s:string)=>say(last().buttons.find(b=>b.label.startsWith(s))!.data!);
  return {inbox,write,user,project,load,cards,last,say,click,advance:(m:number)=>{now+=60000*m}};
}
it('preserves unselected items, rejects replay and confirms deletion separately',async()=>{
  const {click,last,say,write}=await setup();
  for(const s of ['ดู 1','เลือกบางรายการ','เลือกข้อ 1','ตรวจ 1 ข้อ'])await click(s);
  const data=last().buttons[0].data!;
  await say(data);
  expect(last().text).toContain('คงเหลือ 1');
  await say(data);
  expect(last().text).toContain('หมดอายุ');
  for(const s of ['รายการทั้งหมด','ดู 1','อนุมัติทั้งหมด','ยืนยัน 1'])await click(s);
  expect(write).toHaveBeenCalledTimes(1);
  expect(last().text).toContain('task1');
  await click('ยืนยันการลบ');
  expect(write).toHaveBeenCalledTimes(2);
});
it('edits only the proposal and invalidates old review buttons',async()=>{
  const {click,last,say,write}=await setup();
  await click('ดู 1');
  const old=last().buttons[0].data!;
  await click('แก้ไขข้อมูล');
  await say('แก้ข้อ 1 กำหนดส่ง 2026-12-20');
  expect(last().text).toContain('2026-12-20');
  await say(old);
  expect(last().text).toContain('หมดอายุ');
  expect(write).not.toHaveBeenCalled();
});
it('checks project access again after acquiring the write lock',async()=>{
  const {click,load,user,project,write}=await setup();
  for(const s of ['ดู 1','อนุมัติทั้งหมด','ยืนยัน 2'])await click(s);
  load.mockResolvedValueOnce(await load()).mockResolvedValueOnce({[STORAGE_KEYS.users]:[user],[STORAGE_KEYS.projects]:[{...project,supervisorId:'other'}]});
  await click('ยืนยันการลบ');
  expect(write).not.toHaveBeenCalled();
});
it('limits project and role visibility',async()=>{
  const {user,project,say,last}=await setup();
  for(const role of ['staff','supervisor','executive']){
    project.supervisorId='other';
    user.role=role;
    await say('รออนุมัติ');
    expect(last().text.includes('Demo')).toBe(role==='executive');
    expect(last().text).not.toContain('secret');
    expect(last().buttons.some(b=>b.label.startsWith('ดู'))).toBe(false);
  }
});
it('sends one daily digest across channels and one snoozed reminder',async()=>{
  const {advance,inbox,cards,click}=await setup();
  await inbox.tick();
  expect(cards).toHaveLength(1);
  advance(1);
  await inbox.tick();await inbox.tick();
  expect(cards).toHaveLength(2);
  await click('เตือนใน');
  advance(29);await inbox.tick();
  expect(cards).toHaveLength(3);
  advance(1);await inbox.tick();await inbox.tick();
  expect(cards).toHaveLength(4);
});
it('uses the same queue for early /plan and a single scheduled run at 17:30 Bangkok',async()=>{
  const {inbox,advance,say,last,write}=await setup();
  const prepare=vi.fn(async()=> 'ok');
  inbox.prepareWith(()=>['line:g'],prepare);
  await say('/plan');
  expect(prepare).toHaveBeenCalledWith('line:g','',['p'],'u');
  const manual=last().text;
  await inbox.tick();
  expect(prepare).toHaveBeenCalledTimes(1);
  advance(1);
  await inbox.tick();await inbox.tick();
  expect(prepare).toHaveBeenCalledTimes(2);
  expect(prepare).toHaveBeenLastCalledWith('line:g','',['p'],undefined);
  expect(last().text).toBe(manual);
  expect(write).not.toHaveBeenCalled();
});

it.each(['line','telegram','facebook'] as const)('opens only the linked account list from %s and returns home',async platform=>{
  const checklist=vi.fn(async(m:Parameters<import('../checklist').Checklist>[0])=>{
    expect(m.group).toBe(false);
    expect(await m.link()).toBe('u');
    await m.respond!('รายการของฉัน');
    return true;
  }) as unknown as import('../checklist').Checklist;
  const {user,inbox,write}=await setup(checklist);
  const cards:ApprovalCard[]=[];
  inbox.register(platform,{links:async()=>new Map([['chat','u']]),send:async(_,c)=>{cards.push(c)}});
  const say=(input:string)=>inbox.handle(platform,'chat',input);
  const last=()=>cards.at(-1)!;
  user.role='staff';
  await say('เมนู');
  expect(last().buttons.map(b=>b.label)).toEqual(['ทั่วไป','งานในชีต']);
  expect(last().text).not.toContain('รออนุมัติ');
  await say(last().buttons[0].data!);
  expect(checklist).toHaveBeenCalledWith(expect.objectContaining({text:'/list ทั่วไป'}));
  await say(last().buttons[0].data!);
  await say(last().buttons[1].data!);
  expect(checklist).toHaveBeenCalledWith(expect.objectContaining({text:'/list งาน'}));
  await say('ap:main:sheet');
  expect(last().text).toContain('ไม่มีสิทธิ์');
  expect(write).not.toHaveBeenCalled();
});
it('shows pending counts without running plan and rechecks executive access',async()=>{
  const {inbox,user,write,last,say,click}=await setup();
  const prepare=vi.fn(async()=> 'ok');
  inbox.prepareWith(()=>['line:g'],prepare);
  await say('/menu');
  expect(last().text).toContain('ชีตรออนุมัติ · 2 รายการ');
  await click('ชีตรออนุมัติ');
  expect(last().text).toContain('Demo');
  user.role='executive';
  await say('เมนู');
  expect(last().buttons.map(b=>b.label)).toEqual(['ภาพรวมชีต']);
  await click('ภาพรวมชีต');
  expect(last().text).toContain('ดูภาพรวมเท่านั้น');
  expect(prepare).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});

it('drops the long approval command while keeping the sheet queue available',async()=>{
  const {say,cards,last}=await setup();
  const count=cards.length;
  expect(await say('ดูรายการรออนุมัติ')).toBe(false);
  expect(cards).toHaveLength(count);
  expect(await say('ชีตรออนุมัติ')).toBe(true);
  expect(last().text).toContain('Demo');
});

it('shares the web queue, isolates deletions and rejects stale and ticket requests',async()=>{
  const {inbox,write}=await setup();
  const list={op:'sheetQueue'};
  await expect(inbox.web({uid:'u',id:'ticket'},list)).rejects.toThrow();
  const {sheets:[b]}=await inbox.web({uid:'u'},list) as {sheets:{id:string;revision:number}[]};
  const request={op:'sheetDecision',id:b.id,revision:b.revision,selected:[1,2],action:'approve'};
  await expect(inbox.web({uid:'u'},request)).rejects.toThrow();
  request.selected=[1];
  await inbox.web({uid:'u'},request);
  await expect(inbox.web({uid:'u'},request)).rejects.toThrow();
  expect(write).toHaveBeenCalledTimes(1);
});
