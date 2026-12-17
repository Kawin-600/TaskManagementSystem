// @vitest-environment node
import {applySheetRequests} from './helpers/applySheetRequests';
import {it,expect,vi} from 'vitest';
import type {Db} from 'mongodb';
import {STORAGE_KEYS as K} from '../../src/config/appConfig';
import {createWorkspaceQueue} from '../workspaceQueue';
import {createApprovalInbox,type ApprovalCard} from '../sheetApprovalInbox';
import {proposedProject,projectPreview} from '../projectDrafts';
import type {Checklist,Item} from '../checklist';
import type {SheetGrid} from '../googleSheets';

const key='line:room';
const quote='เราจะทำระบบจองห้องประชุมกัน';
const turns=[{sender:'m',text:quote,at:'2026-12-15T12:00'}];
const raw={name:'ระบบจองห้องประชุม',quote,source:1,tasks:[{title:'ทำ API',module:'Booking',feature:'การจอง'}]};
async function setup(multi=false,projectName='Existing',webOrigin?:string){
  const item:Item={_id:'work',title:'ทำ API',scope:key,group:true,platform:'line',chat:'room',done:false,owner:'u',due:'2026-12-16T11:00'};
  const tables=new Map<string,any[]>([['checklist',[item]]]);
  const data=structuredClone(raw);
  if(multi){
    const tasks=['user password','database','api'].map((title,i)=>({...item,_id:String(i),title,owner:i?undefined:'u'}));
    for(const task of tasks.slice(1))Reflect.deleteProperty(task,'owner');
    tables.set('checklist',tasks);
    data.tasks=tasks.map((t,i)=>({module:i?'การจัดการหลังบ้าน':'Login',title:t.title,feature:t.title}));
  }
  const db={collection(name:string){
    if(!tables.has(name))tables.set(name,[]);
    const rows=tables.get(name)!;
    const find=(q:any)=>rows.filter(row=>Object.entries(q).every(([k,v]:[string,any])=>
      typeof v!=='object'?row[k]===v:'$exists'in v?(k in row)===v.$exists:
      '$in'in v?v.$in.includes(row[k]):'$ne'in v?row[k]!==v.$ne:row[k]<=v.$lte));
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
  const actor={id:'u',name:'Bob',excelAlias:'Bob',role:'supervisor',avatar:'',email:'a@example.test',color:'blue'};
  const project={id:'p',name:projectName,supervisorId:'u',sourceSheetUrl:'https://docs.google.com/spreadsheets/d/test/edit',color:'blue',description:'',memberIds:['u','k']};
  let state:Record<string,unknown>={[K.users]:[actor,{...actor,id:'k',name:'กวิน ขจรบุญ',role:'staff',excelAlias:'K'}],[K.projects]:[project],[K.tasks]:[],[K.milestones]:[]};
  const load=async()=>structuredClone(state);
  const run=createWorkspaceQueue({load,save:async s=>{state=s}});
  let hooks!:Parameters<Checklist['drafts']>[0];
  const attach=vi.fn();
  const checklist={drafts:(h:typeof hooks)=>{hooks=h},groupName:()=> 'Ontest',projects:async()=>['p'],roster:async()=>({projectIds:['p'],members:[{id:'chat',name:'Bob'},{id:'line-k',name:'KawinxD'}]}),attach} as unknown as Checklist;
  const grid:SheetGrid={sheetId:22,title:'Plan',spreadsheetId:'test',merges:[],values:[
    ['ประเภท','Module','Feature','Task','Owner','Status','Start','End','เพิ่มเติม'],
    ['Existing','Login','','Login page','Bob','Todo']]};
  const batchUpdate=vi.fn(async(id:string,requests:any[])=>{
    expect(id).toBe('test');
    Object.assign(grid,applySheetRequests(grid,requests));
  });
  const sheets={readTaskSheet:async()=>structuredClone(grid),clientEmail:'',batchUpdate};
  const inbox=createApprovalInbox({db,load,projects:checklist.projects,draftDeps:{checklist,run,sheets,webOrigin}});
  const cards:ApprovalCard[]=[];
  inbox.register('line',{links:async()=>new Map([['chat','u'],['line-k','k']]),send:async(_,card)=>{cards.push(card)}});
  const say=(text:string)=>inbox.handle('line','chat',text);
  const last=()=>cards.at(-1)!;
  const click=async(label:string)=>{
    const button=last().buttons.find(b=>b.label.startsWith(label));
    expect(button,last().text).toBeDefined();
    await say(button!.data!);
  };
  await hooks.capture(key,data,turns,tables.get('checklist')!);
  await hooks.capture(key,data,turns,tables.get('checklist')!);
  await say('/plan');
  expect(last().text).toContain('โครงการรอตรวจ 1');
  await click('โครงการรอตรวจ');await click('ดู 1');
  return {web:inbox.web!,id:tables.get('project_drafts')![0]._id,actor,project,item,load,attach,grid,batchUpdate,say,click,last,tables};
}
it('only uses evidence and checklist rows that exist',async()=>{
  const {item}=await setup();
  expect(proposedProject({...raw,quote:'invented'},turns,[item])).toBeUndefined();
  expect(proposedProject(raw,turns,[])).toBeUndefined();
});
it('renames, confirms once, verifies existing file and imports the project',async()=>{
  const {load,attach,grid,batchUpdate,say,click,last}=await setup();
  await click('ชื่อโครงการ');await say('เปลี่ยนชื่อโครงการ จองห้อง');
  await click('ตรวจอีกครั้ง');await click('ยืนยันฉบับร่าง');await click('เลือก 1');
  expect(batchUpdate).not.toHaveBeenCalled();
  expect(last().text).toMatch(/ประเภท · จองห้อง.*Module · Booking.*Feature · การจอง.*1\. Task · ทำ API/s);
  const data=last().buttons[0].data!;
  await say(data);
  expect(last().text).toContain('ซิงก์ TaskFlow แล้ว');
  await say(data);
  expect(batchUpdate).toHaveBeenCalledTimes(1);
  expect(grid.values[1][0]).toBe('Existing');
  expect(grid.values[2].slice(0,6)).toEqual(['จองห้อง','Booking','การจอง','ทำ API','Bob','Todo']);
  const state=await load();
  expect(state[K.projects]).toHaveLength(2);
  expect(state[K.tasks]).toMatchObject([{title:'ทำ API',assigneeId:'u'}]);
  expect(attach).toHaveBeenCalledOnce();
});
it.each(['revoked','changed','duplicate','unassigned'])('prevents writing a %s draft',async mode=>{
  const {actor,grid,batchUpdate,click,item}=await setup();
  await click('ยืนยันฉบับร่าง');await click('เลือก 1');
  if(mode==='revoked')actor.role='staff';
  if(mode==='changed')item.title='another task';
  if(mode==='unassigned')delete item.owner;
  if(mode==='duplicate')grid.values.push([raw.name,'Web','','Page']);
  await click('ยืนยันสร้าง');
  expect(batchUpdate).not.toHaveBeenCalled();
});
it('queues an existing project for ordinary sheet review without writing',async()=>{
  const {tables,click,batchUpdate}=await setup();
  await click('ยืนยันฉบับร่าง');await click('เลือกโครงการเดิม');await click('เลือก 1');await click('ยืนยันส่ง');
  expect(tables.get('sheet_approvals')).toMatchObject([{projectId:'p',items:[{change:{project:'Existing'}}]}]);
  expect(batchUpdate).not.toHaveBeenCalled();
});
it('checklist only does not write or create a project',async()=>{
  const {click,item,load,batchUpdate}=await setup();
  await click('ยกเลิกฉบับร่าง');await click('ยืนยันยกเลิก');
  expect(item.done).toBe(false);
  expect((await load())[K.projects]).toHaveLength(1);
  expect(batchUpdate).not.toHaveBeenCalled();
});
it('retries a failed group link without appending the same project twice',async()=>{
  const {click,attach,last,batchUpdate}=await setup();
  attach.mockRejectedValueOnce(new Error('offline'));
  await click('ยืนยันฉบับร่าง');await click('เลือก 1');await click('ยืนยันสร้าง');
  expect(last().text).toContain('เชื่อมกลุ่มไม่สำเร็จ');
  await click('เชื่อมกลุ่มอีกครั้ง');
  expect(attach).toHaveBeenCalledTimes(2);
  expect(batchUpdate).toHaveBeenCalledOnce();
});
it('checks the written rows before syncing and can resume if the write timed out',async()=>{
  const {click,say,load,batchUpdate,last}=await setup();
  const write=batchUpdate.getMockImplementation()!;
  batchUpdate.mockImplementationOnce(async(...args)=>{await write(...args);throw Error('timeout')});
  await click('ยืนยันฉบับร่าง');await click('เลือก 1');await click('ยืนยันสร้าง');
  expect((await load())[K.projects]).toHaveLength(1);
  await say('โครงการรอตรวจ');await click('ดู 1');await click('ยืนยันฉบับร่าง');await click('เลือก 1');await click('ยืนยันสร้าง');
  expect(last().text).toContain('ซิงก์ TaskFlow แล้ว');
  expect(batchUpdate).toHaveBeenCalledOnce();
});

it('shows repeated hierarchy labels once, without losing task order',()=>{
  const text=projectPreview('ระบบจองห้องประชุม',['ผู้ใช้ทั่วไป','เจ้าหน้าที่','ผู้บริหาร'].map(title=>({
    module:'การจัดการสิทธิ์',feature:'ระดับผู้ใช้งาน',title,detail:'รอหัวหน้าตรวจ'})));
  expect(text.match(/Module ·/g)).toHaveLength(1);
  expect(text.match(/Feature ·/g)).toHaveLength(1);
  expect(text.match(/Task ·/g)).toHaveLength(3);
  expect(text).toContain('3. Task · ผู้บริหาร');
});

it('previews a module assignee by unique first name and assigns only the two reviewed tasks once',async()=>{
  const {say,last,tables,batchUpdate}=await setup(true);
  const items=tables.get('checklist')!;
  expect(last().text).toContain('Feature · ฐานข้อมูล');
  expect(last().text).toContain('Feature · เชื่อมต่อข้อมูล');
  await say('Module · การจัดการหลังบ้าน กวินรับผิดชอบ');
  expect(last().text).toContain('database · รอผู้รับงาน → กวิน ขจรบุญ');
  expect(last().text).not.toContain('user password');
  expect(items[1].owner).toBeUndefined();
  const confirm=last().buttons[0].data!;
  await say(confirm);
  expect(items.map(i=>i.owner)).toEqual(['u','k','k']);
  expect(last().text).toContain('📁 Module · การจัดการหลังบ้าน');
  await say(confirm);
  expect(last().text).toContain('หมดอายุ');
  expect(batchUpdate).not.toHaveBeenCalled();
});
it('groups two tasks by a manually corrected feature and blocks a stale assignment',async()=>{
  const {say,last,tables,click}=await setup(true);
  await say('Task 2,3 อยู่ใน Feature บริการข้อมูล');
  expect(last().text.match(/Feature · บริการข้อมูล/g)).toHaveLength(1);
  await say('Module การจัดการหลังบ้าน กวินรับผิดชอบ');
  tables.get('checklist')![2].owner='u';
  await click('ยืนยันมอบหมาย');
  expect(last().text).toContain('ข้อมูลเปลี่ยน');
  expect(tables.get('checklist')![1].owner).toBeUndefined();
});

import {suggestFeatures} from '../projectEditing';
it('asks for missing feature names only and preserves explicit names',async()=>{
  const rows=[{title:'อ่าน QR',feature:'อ่าน QR',module:'ชำระเงิน'},{title:'ตัดยอด',feature:'บัญชี',module:'ชำระเงิน'}];
  const ai=vi.fn(async()=>JSON.stringify({features:[{n:1,feature:'รับชำระผ่าน QR'},{n:2,feature:'ห้ามเปลี่ยน'}]}));
  expect(await suggestFeatures(rows,ai)).toEqual(['รับชำระผ่าน QR','บัญชี']);
  expect(await suggestFeatures([rows[1]],ai)).toEqual(['บัญชี']);
  expect(ai).toHaveBeenCalledOnce();
});

it('shows one owner footer per module, with numbers for mixed deadlines or owners',()=>{
  const rows=['API','Database','Cache'].map(title=>({title,module:'หลังบ้าน',feature:title,detail:'กวิน · ไม่ระบุเวลา'}));
  const text=projectPreview('Demo',rows);
  expect(text.match(/👤/g)).toHaveLength(1);
  expect(text.endsWith('👤 กวิน · ไม่ระบุเวลา')).toBe(true);
  rows[1].detail='รอผู้รับงาน · 10:00';
  const mixed=projectPreview('Demo',rows);
  expect(mixed).toContain('ข้อ 1, 3 · กวิน');
  expect(mixed).toContain('ข้อ 2 · รอผู้รับงาน');
});
it.each(['โครงการรอตรวจ','📂 โครงการ รอ\u200bตรวจ','ขอดูโครงการที่รอตรวจหน่อยค่ะ'])('routes %s to the actual private draft list',async command=>{
  const {say,last}=await setup();
  expect(await say(command)).toBe(true);
  expect(last().text).toContain('📂 โครงการรอตรวจ 1 รายการ');
  expect(last().text).toContain('ระบบจองห้องประชุม');
  expect(last().buttons[0].data).toMatch(/^ap:pd:/);
});
it('keeps a same-name draft visible and requires explicit confirmation to queue its additions',async()=>{
  const {click,last,tables,batchUpdate}=await setup(false,raw.name);
  expect(last().text).toContain('มีโครงการชื่อนี้แล้ว');
  expect(tables.get('project_drafts')).toHaveLength(1);
  await click('ยืนยันฉบับร่าง');
  expect(last().text).toContain('เพิ่มงานในโครงการใด');
  await click('เลือก 1');
  expect(tables.get('sheet_approvals')).toHaveLength(0);
  await click('ยืนยันส่ง');
  expect(tables.get('sheet_approvals')).toMatchObject([{projectId:'p'}]);
  expect(batchUpdate).not.toHaveBeenCalled();
});

it('edits a web draft without a temporary Google file, commits only the reviewed revision and blocks replay',async()=>{
  const {web,id,batchUpdate,item,grid,last,tables}=await setup(false,'Existing','https://example.org');
  expect(last().buttons[0].url).toMatch(/^https:\/\/example.org\/drafts#[a-f0-9]{64}$/);
  const principal={uid:'u',id};
  await expect(web(principal,{op:'load',id:'other'})).rejects.toThrow();
  await expect(web({uid:'k'},{op:'load',id})).rejects.toThrow();
  const model=await web(principal,{id,op:'load'}) as any;
  const rows=[{...model.rows[0],title:'New API',owner:'k',note:'ตรวจข้อมูล',status:'in_progress',date:'2027-02-02',due:'2027-02-02T15:30'}];
  const save={op:'save',id,rev:model.rev,baseline:model.baseline,name:'จองห้อง',rows};
  const result=await web(principal,save) as any;
  await expect(web(principal,save)).rejects.toThrow('โหลดใหม่');
  expect(item.title).toBe('ทำ API');
  expect((await web(principal,{id,op:'load'}) as any).rows[0].title).toBe('New API');
  const request={...save,rev:result.rev,target:'p',op:'review'};
  const preview=await web(principal,request) as any;
  expect(preview.message).toContain('New API');
  expect(batchUpdate).not.toHaveBeenCalled();
  expect(tables.has('draft_editor_files')).toBe(false);
  const confirm={...request,op:'confirm',confirm:preview.confirm};
  expect(await web(principal,confirm)).toMatchObject({success:true});
  expect(grid.values[2].slice(0,6)).toEqual(['จองห้อง','Booking','การจอง','New API','K','Doing']);
  expect(item).toMatchObject({title:'New API',owner:'k',due:'2027-02-02T15:30'});
  await expect(web(principal,confirm)).rejects.toThrow();
  expect(batchUpdate).toHaveBeenCalledOnce();
});
it('guards web autosaves against stale source tasks and allows reversible draft removal',async()=>{
  const {web,id,item,batchUpdate}=await setup();
  const actor={uid:'u'};
  const model=await web(actor,{op:'load',id}) as any;
  await web(actor,{...model,op:'save',rows:model.rows.map((r:any)=>({...r,removed:true}))});
  const draft=await web(actor,{op:'load',id}) as any;
  expect(draft.rows[0].removed).toBe(true);
  expect(item.done).toBe(false);
  item.title='changed';
  await expect(web(actor,{...draft,op:'save'})).rejects.toThrow('Checklist');
  expect(batchUpdate).not.toHaveBeenCalled();
});

it('keeps a web-only menu and cancels without creating or deleting a Google tab',async()=>{
  const {click,last,batchUpdate,tables}=await setup(false,'Existing','https://taskflow.test');
  expect(last().buttons.map(b=>b.label)).toEqual(['เปิดหน้าแก้ไข','ดูร่างล่าสุด','ยืนยันฉบับร่าง','ยกเลิกฉบับร่าง','โครงการรอตรวจ']);
  await click('ยกเลิกฉบับร่าง');
  await click('ยืนยันยกเลิก');
  expect(batchUpdate).not.toHaveBeenCalled();
  expect(tables.has('draft_editor_files')).toBe(false);
});

it('keeps draft review separate from sheet approval even while renaming a project',async()=>{
  const {say,click,last,tables,batchUpdate}=await setup();
  const name=tables.get('project_drafts')![0].name;
  await click('ชื่อโครงการ');
  await say('รออนุมัติ');
  expect(last().text).toContain('ไม่มีรายการ Google Sheets');
  expect(last().text).not.toContain(name);
  expect(tables.get('project_drafts')![0].name).toBe(name);
  await say('เมนู');
  expect(last().text).toContain('โครงการรอตรวจ · 1 ฉบับร่าง');
  expect(last().text).toContain('ชีตรออนุมัติ · 0 รายการ');
  await click('โครงการรอตรวจ');
  expect(last().text).toContain(name);
  expect(batchUpdate).not.toHaveBeenCalled();
});

it.each(['/drafts','/drafts@ScheduleBot'])('does not open the draft list with %s',async command=>{
  const {say,last}=await setup();
  const before=last();
  expect(await say(command)).toBe(false);
  expect(last()).toBe(before);
});
