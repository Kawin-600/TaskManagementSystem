// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChecklist, formatPending, parsePlan, parseReply } from '../checklist';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('normalizes local dates and only collapses exact duplicates', () => {
  const items = ['2027-02-29T12:00','2027-02-28T12:00','2027-02-28T12:00'].map(due => ({ title:' ส่งเอกสาร ',due }));
  expect(parsePlan(JSON.stringify({items})).items).toEqual([
    {title:'ส่งเอกสาร',due:''},{title:'ส่งเอกสาร',due:'2027-02-28T12:00'},
  ]);
});

import { STORAGE_KEYS } from '../../src/config/appConfig';
import { applyRequestContext, assignment } from '../checklistAssignment';

function setup(auto = false, sheet?:{project:string;title:string;owner?:string}[]) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-15T09:29:00Z'));
  vi.stubEnv('CHECKLIST_GROUP_IDS','allowed');
  vi.stubEnv('AIMIAN_ASSISTANT_ID','bot');
  vi.stubEnv('AIMIAN_API_KEY','test');
  vi.stubEnv('AIMIAN_BASE_URL','https://test.invalid');
  const draft: {summary:string;progress?:string[];followUp?:string[];updates?:unknown[];items:Array<{title:string;due:string;source?:number;request?:number;assignee?:string;decision?:string;quote?:string}>} = {summary:'งานวันนี้',items:[{...(auto ? {source:1,request:1,assignee:'self',decision:'accepted',quote:'เดี๋ยวผมติดต่อบัญชีเอง'} : {}),title:'ติดต่อบัญชี',due:'2026-12-15T16:30'}]};
  const sent: string[] = [];
  const destinations: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url:string, init:RequestInit) => {
    if (url.includes('test.invalid')) return Response.json({status:'completed', content:JSON.stringify(draft)});
    destinations.push(JSON.parse(String(init.body)).chat_id);
    sent.push(JSON.parse(String(init.body)).text);
    return Response.json({ok:true});
  }));
  const extra: any[] = []; let row: Record<string,any> = {};
  const days = new Map<string,string>();
  const db = {collection:(name:string)=>name==='checklist_digest' ? {
    findOneAndUpdate:async ({_id}:any,update:any)=>{
      const day = days.get(_id);
      days.set(_id,update.$max.day);
      return day ? {day} : null;
    },
  } : ({
    updateMany:async (match:any,update:any)=>{
      const rows = [row,...extra].filter(i=>match._id.$in.includes(i._id) && i.owner===match.owner);
      rows.forEach(i=>Object.assign(i,update.$set));
      return {modifiedCount:rows.length};
    },
    findOneAndUpdate:async (_:unknown, update:any)=>row={...update.$setOnInsert,...update.$set},
    findOne:async ()=>row,
    find:(query:any)=>({
      sort(){return this;},
      limit(){return this;},
      toArray:async ()=>[row,...extra].filter(item=>Object.entries(query).every(([key,value])=>
        key==='_id' ? (value as any).$in.includes(item._id) : typeof value==='object' ? true : item[key]===value)),
    }),
    updateOne:async (match:any, update:any)=>{
      if (Object.keys(match).some(k=>k!=='$or' && !(match[k]===null && row[k]===undefined) && match[k]!==row[k])) return {matchedCount:0};
      Object.assign(row,update.$set);
      return {matchedCount:1,modifiedCount:1};
    },
  })};
  const handle = createChecklist(db as never,vi.fn() as never,async()=>({
    [STORAGE_KEYS.users]:[{id:"u",name:"บี",role:"staff",excelAlias:'Bee'}],
    [STORAGE_KEYS.projects]:[...new Set(sheet?.map(r=>r.project))].map(name=>({name,id:name,sourceSheetUrl:name,memberIds:['u']}))
  }),sheet?async name=>sheet.filter(r=>r.project===name).map((r,i)=>({module:'',feature:'',owner:'Bee',ref:'R'+(i+2),status:'todo',...r} as never)):undefined);
  handle.register('telegram',async()=>true,async id=>id==='123'?'u':null,()=>({name:'Ontest',members:[{id:'123',name:'Bee'}],projectIds:[]}));
  const chat = (text:string,user='u',room='')=>handle({platform:'telegram',group:!!room,sender:'123',chat:room||'123',text,speaker:'A',link:async()=>user});
  return {draft,handle,chat,sent,destinations,extra,item:()=>row};
}

it('automatically assigns private requests, reminds at Bangkok time and checks ownership', async()=>{
  const {chat,item,sent} = setup();
  await chat('ช่วยเตือนติดต่อบัญชี 16:30');
  expect(item().owner).toBe('u');
  const id = item()._id;
  await vi.advanceTimersByTimeAsync(60000);
  expect(sent.at(-1)).toContain('เสร็จหรือยัง');
  expect(sent.at(-1)).toContain('จากแชตส่วนตัว');
  await chat('/done '+id,'someone');
  expect(item().done).toBe(false);
  await chat('/later '+id);
  expect(item().next).toBe(Date.now()+1800000);
  await chat('/done '+id);
  expect(item().done).toBe(true);
});

it('only summarizes opted-in groups after ten idle minutes', async()=>{
  const {chat,sent} = setup();
  await chat('ข้อความ','u','blocked');
  await chat('ติดต่อบัญชี','u','allowed');
  await vi.advanceTimersByTimeAsync(570000);
  expect(sent).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(30000);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('สรุปงานค้างวันนี้');
});

it('classifies casual chat once without sending a group message', async()=>{
  const {chat,draft,sent} = setup();
  draft.items=[];
  draft.summary='';
  await chat('สวัสดีครับ','u','allowed');
  await vi.advanceTimersByTimeAsync(1200000);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(sent).toHaveLength(0);
});

it('sends group reminders only to the linked recipient and supports private completion', async()=>{
  const {chat,destinations,item,sent} = setup();
  await chat('/plan ติดต่อบัญชี','u','allowed');
  const id = item()._id;
  await chat('/take '+id,'u','allowed');
  destinations.length = 0;
  await vi.advanceTimersByTimeAsync(60000);
  expect(destinations).toEqual(['123']);
  expect(sent.at(-1)).toContain('📍 จากกลุ่ม Telegram · Ontest');
  await chat('/later '+id);
  await vi.advanceTimersByTimeAsync(1800000);
  expect(destinations).toEqual(['123','123','123']);
  expect(sent.at(-1)).toContain('จากกลุ่ม Telegram · Ontest');
  await chat('/done '+id);
  expect(item().done).toBe(true);
});

it('never falls back to a group when a personal link is unavailable', async()=>{
  const {chat,destinations,item} = setup();
  await chat('/plan ติดต่อบัญชี','u','allowed');
  await chat('/take '+item()._id,'u','allowed');
  destinations.length = 0;
  item().recipient = '456';
  await vi.advanceTimersByTimeAsync(60000);
  expect(destinations).toEqual([]);
});

it('interprets conversational replies without treating negation as completion',()=>{
  expect(parseReply('ยังไม่เสร็จครับ')).toBeNull();
  expect(parseReply('เสร็จหรือยัง')).toBeNull();
  expect(parseReply('เสร็จแล้วค่ะ')).toBe(0);
  expect(parseReply('เตือนอีก 15 นาที')).toBe(15);
  expect(parseReply('ยังเลย เตือนอีกครึ่งชั่วโมงนะ')).toBe(30);
});

it('accepts natural replies only after a private reminder',async()=>{
  const {chat,item,draft} = setup();
  await chat('/plan ติดต่อบัญชี','u','allowed');
  await chat('/take '+item()._id,'u','allowed');
  await chat('เรียบร้อยแล้วครับ');
  expect(item().done).toBe(false);
  await vi.advanceTimersByTimeAsync(60000);
  draft.items=[];
  await chat('เสร็จแล้ว','u','allowed');
  await chat('เสร็จแล้ว','other');
  expect(item().done).toBe(false);
  await chat('ยังเลย เตือนอีกครึ่งชั่วโมงนะ');
  expect(item().next).toBe(Date.now()+1800000);
  await vi.advanceTimersByTimeAsync(1800000);
  await chat('เรียบร้อยแล้วครับ');
  expect(item().done).toBe(true);
});

it('asks which task before closing and accepts the task name',async()=>{
  const {chat,item,extra,sent} = setup();
  await chat('/plan ติดต่อบัญชี');
  await vi.advanceTimersByTimeAsync(60000);
  extra.push({...item(),_id:'second',title:'ตรวจเอกสาร'});
  await chat('เสร็จแล้ว');
  expect(sent.at(-1)).toContain('หมายถึงงานไหน');
  expect(item().done).toBe(false);
  await chat('ติดต่อบัญชี');
  expect(item().done).toBe(true);
});

it('accepts a task without showing or typing its ID',async()=>{
  const {chat,item,sent} = setup();
  await chat('/plan ติดต่อบัญชี','u','allowed');
  expect(sent.at(-1)).not.toContain(item()._id);
  await chat('รับงานนี้ครับ','u','allowed');
  expect(item().owner).toBe('u');
  await vi.advanceTimersByTimeAsync(60000);
  await chat('เสร็จแล้ว');
  expect(item().done).toBe(true);
});
it('requires the displayed task name to match',async()=>{
  const {chat,item,sent} = setup();
  await chat('/plan ติดต่อบัญชี','u','allowed');
  await chat('รับงาน ส่งเอกสาร','u','allowed');
  expect(item().owner).toBeUndefined();
  expect(sent.at(-1)).toContain('ต้องการรับงานไหน');
  await chat('ติดต่อบัญชี','u','allowed');
  expect(item().owner).toBe('u');
});

it('auto-assigns a linked commitment and reminds privately without /take',async()=>{
  const {chat,item,sent,destinations} = setup(true);
  await chat('เดี๋ยวผมติดต่อบัญชีเอง','u','allowed');
  await vi.advanceTimersByTimeAsync(600000);
  expect(item().owner).toBe('u');
  expect(sent[0]).toContain('บี');
  await vi.advanceTimersByTimeAsync(30000);
  expect(destinations).toEqual(['allowed','123']);
  await chat('เสร็จแล้ว');
  expect(item().done).toBe(true);
});

it('requires an authorized source and an unambiguous linked member',async()=>{
  const roster = {projectIds:['p'],members:[{id:'1',name:'A'},{id:'2',name:'Bee'}]};
  const users = [{id:'a',role:'supervisor',name:'เอ'},{id:'b',role:'staff',name:'บี'}];
  const links = new Map([['1','a'],['2','b']]);
  const check = () => assignment({source:1,request:1,decision:'assigned',quote:'บี ฝากส่งเอกสาร',assignee:'บี'},[{at:'',sender:'1',text:'บี ฝากส่งเอกสาร'}],
    roster,users as never,[{id:'p',supervisorId:'a',memberIds:['b']}] as never,async id=>links.get(id)??null);
  expect(await check()).toMatchObject({recipient:'2',owner:'b'});
  users[0].role='staff';
  expect(await check()).toBeUndefined();
  users[0].role='admin';
  roster.members.push({id:'3',name:'บี'});
  expect(await check()).toBeUndefined();
  roster.members.pop();
  links.delete('2');
  expect(await check()).toBeUndefined();
});

it('sends one private 17:30 Bangkok digest and keeps the individual reminder schedule',async()=>{
  const {chat,item,extra,sent,destinations} = setup(true);
  await chat('/plan เดี๋ยวผมติดต่อบัญชีเอง','u','allowed');
  await vi.advanceTimersByTimeAsync(60000);
  const next = item().next;
  extra.push({...item(),title:'งานพรุ่งนี้',due:'2026-12-16T08:00',_id:'other'});
  vi.setSystemTime(new Date('2026-12-15T10:29:30Z'));
  await vi.advanceTimersByTimeAsync(90000);
  expect(sent.filter((s,i)=>destinations[i]==='123' && s.includes('สรุปงานค้าง'))).toHaveLength(1);
  expect(sent.at(-1)).toContain('ติดต่อบัญชี');
  expect(sent.at(-1)).toContain('งานพรุ่งนี้');
  expect(sent.at(-1)).toContain('จากกลุ่ม Telegram · Ontest');
  expect(destinations.at(-1)).toBe('123');
  expect(item().next).toBe(next);
});

it('schedules a private five-minute reminder immediately without claiming it',async()=>{
  const {chat,item,sent} = setup();
  await chat('ช่วยเตือนฉันอีก 5 นาทีให้ไปซื้อกาแฟ');
  expect(item().next).toBe(Date.now()+300000);
  expect(sent[0]).toContain('16:34');
  expect(sent[0]).not.toContain('รับงานนี้');
  await vi.advanceTimersByTimeAsync(300000);
  expect(sent.at(-1)).toContain('เสร็จหรือยัง');
  await chat('เรียบร้อยแล้ว');
  expect(item().done).toBe(true);
});

it('shows only titles and times in the Thai daily list',()=>{
  expect(formatPending([
    {title:'ตรวจสอบเอกสาร',due:''},
    {title:'ส่งใบเสนอราคา',due:'2026-12-15T14:00'},
    {title:'ติดต่อฝ่ายบัญชี',due:'2026-12-15T10:00'},
  ], Date.parse('2026-12-14T18:00Z'))).toBe(`📋 สรุปงานค้างวันนี้

1. ติดต่อฝ่ายบัญชี — 10:00 น.
2. ส่งใบเสนอราคา — 14:00 น.
3. ตรวจสอบเอกสาร — ไม่ระบุเวลา`);
});

describe('AI evidence for a group commitment',()=>{
  const check = (reply:string, quote=reply, source=3) =>
    assignment({request:1,source,quote,decision:'accepted',assignee:'self'},[
      {sender:'1',text:'ใครดูแลสไลด์พรุ่งนี้',at:''},{sender:'3',text:'ขอไฟล์ด้วย',at:''},
      {sender:'2',text:reply,at:''},
    ],{members:[{id:'1',name:'A'},{id:'2',name:'Bee'},{id:'3',name:'ซี'}],projectIds:[]},
    [{id:'b',name:'บี',role:'staff'}] as never,[],async id=>id==='2'?'b':null);
  it.each(['ได้','ทางนี้เองจ้า','ยกให้เป็นหน้าที่ข้าพเจ้า','leave it with me'])('uses the verified author of %s',async reply=>{
    expect(await check(reply)).toMatchObject({owner:'b',recipient:'2'});
  });
  it('rejects invented quotes, mismatched sources and missing turns',async()=>{
    expect(await check('ทำไม่ได้','ได้')).toBeUndefined();
    expect(await check('ได้','ได้',2)).toBeUndefined();
    expect(await check('ได้','ได้',4)).toBeUndefined();
  });
});

it('shows each group owner once above their tasks and keeps unassigned work separate',()=>{
  const now = Date.parse('2026-12-15T07:00Z');
  const items = [
    {title:'ส่งรายงาน',due:'2026-12-15T14:00',owner:'a',ownerName:'KawinxD'},
    {title:'เช็กยอด',due:'2026-12-15T15:00',owner:'b',ownerName:'บี'},
    {title:'ส่งเอกสาร',due:'2026-12-15T16:00',owner:'a',ownerName:'KawinxD'},
    {title:'นัดประชุม',due:''},
  ];
  expect(formatPending(items,now,true)).toBe(`📋 สรุปงานค้างวันนี้

KawinxD
1. ส่งรายงาน — 14:00 น.
2. ส่งเอกสาร — 16:00 น.

บี
3. เช็กยอด — 15:00 น.

รอผู้รับงาน
4. นัดประชุม — ไม่ระบุเวลา`);
  expect(formatPending(items,now)).not.toContain('KawinxD');
});

it('uses the original 14:10 request for both deadlines and the linked reply for ownership',async()=>{
  const turns = [
    {sender:'1',at:'2026-12-15T14:10',text:'กวิน อีก 10 นาที ส่งรายงาน ซื้อกาแฟให้ฉันด้วย'},
    {sender:'2',at:'2026-12-15T14:12',text:'ได้'},
  ];
  const items = ['ส่งรายงาน','ซื้อกาแฟ'].map(title=>({title,request:1,source:2,decision:'accepted' as const,assignee:'self',quote:'ได้',due:''}));
  applyRequestContext(items,turns);
  for (const item of items) {
    expect(item.due).toBe('2026-12-15T14:20');
    expect(await assignment(item,turns,{members:[{id:'1',name:'A'},{id:'2',name:'KawinxD'}],projectIds:[]},
      [{id:'b',name:'KawinxD'}] as never,[],async id=>id==='2'?'b':null)).toMatchObject({owner:'b'});
  }
});

it('keeps independent deadlines and handles midnight rollover',()=>{
  const items = [{title:'ส่งรายงาน',due:'2026-12-15T14:20'},{title:'ซื้อกาแฟ',due:'2026-12-15T15:00'}];
  applyRequestContext(items,[{at:'2026-12-15T14:10',text:'อีก 10 นาที ส่งรายงาน ซื้อกาแฟ 15:00'}]);
  expect(items[1].due).toBe('2026-12-15T15:00');
  applyRequestContext(items,[{at:'2026-12-15T23:55',text:'อีก 10 นาที ส่งรายงาน ซื้อกาแฟ'}]);
  expect(items.map(i=>i.due)).toEqual(['2026-12-16T00:05','2026-12-16T00:05']);
});

it('keeps the pending choice across /list and shows only my own private and group work',async()=>{
  const {chat,item,extra,sent} = setup();
  await chat('/plan ติดต่อบัญชี');
  await vi.advanceTimersByTimeAsync(60000);
  const group = {...item(),done:false,_id:'second',group:true,chat:'allowed',scope:'telegram:allowed',title:'ส่งรายงาน'};
  extra.push(group,{...group,owner:'other',title:'งานคนอื่น'},{...group,platform:'line',title:'งานต่างแพลตฟอร์ม'});
  await chat('เสร็จ');
  expect(sent.at(-1)).toContain('หมายถึงงานไหน');
  await chat('/list');
  expect(sent.at(-1)).toContain('ส่งรายงาน (กลุ่ม Telegram · Ontest)');
  expect(sent.at(-1)).toContain('ติดต่อบัญชี');
  expect(sent.at(-1)).not.toContain('งานคนอื่น');
  expect(sent.at(-1)).toContain('งานต่างแพลตฟอร์ม');
  await chat('ติดต่อบัญชี');
  expect(item().done).toBe(true);
  expect(group.done).toBe(false);
});

it.each(['1 กับ 2 เสร็จแล้ว','เสร็จแล้ว 1,2','ข้อ 1 และ 2 เสร็จ','1 2 เสร็จแล้วครับ'])('closes multiple displayed numbers with %s',async message=>{
  const {chat,item,extra,sent} = setup();
  await chat('/plan ติดต่อบัญชี');
  const report = {...item(),done:false,_id:'report',group:true,chat:'allowed',title:'ส่งรายงาน',due:'2026-12-15T14:00'};
  extra.push(report);
  await chat('/list');
  expect(sent.at(-1)).toContain('1. ส่งรายงาน');
  expect(sent.at(-1)).toContain('2. ติดต่อบัญชี');
  extra.push({...report,_id:'another',due:'2026-12-15T13:00'});
  await chat('1,3 เสร็จแล้ว');
  expect(report.done).toBe(false);
  await chat(message);
  expect(item().done).toBe(true);
  expect(report.done).toBe(true);
  expect(extra[1].done).toBe(false);
});

it('lists and completes the same tasks on Messenger without exposing another account',async()=>{
  const {chat,handle,item,extra} = setup();
  await chat('/plan ติดต่อบัญชี');
  extra.push({...item(),_id:'line',title:'ส่งรายงาน',platform:'line',recipient:'U1'});
  extra.push({...item(),_id:'private',title:'ห้ามเห็น',owner:'other'});
  const replies:string[]=[];
  const facebook = (text:string)=>handle({platform:'facebook',group:false,chat:'999',speaker:'',text,
    link:async()=>'u',respond:async s=>{ replies.push(s);return true; }});
  await facebook('list');
  expect(replies[0]).toContain('ติดต่อบัญชี');
  expect(replies[0]).toContain('ส่งรายงาน');
  expect(replies[0]).not.toContain('ห้ามเห็น');
  await facebook('1 และ 2 เสร็จแล้ว');
  expect(item().done).toBe(true);
  expect(extra[0].done).toBe(true);
  expect(extra[1].done).toBe(false);
});

it('assigns both deliverables after เพิ่มงานอีก and ได้ and never displays AI template text',async()=>{
  const {draft,handle,sent,item} = setup();
  draft.summary='สรุปมติ ไม่ระบุชื่อผู้รับผิดชอบในสรุป';
  draft.items=['ส่งตัวอย่าง','powerpoint'].map(title=>({title,due:'2026-12-15T14:30',request:1,source:2,decision:'accepted',quote:'ได้',assignee:'self'}));
  const post = (sender:string,text:string)=>handle({platform:'telegram',chat:'allowed',group:true,
    sender,text,speaker:'',link:async()=>sender==='123'?'u':'other'});
  await post('456','เพิ่มงานอีก ตอน บ่าย 2 ครึ่ง ต้องส่งตัวอย่าง และ powerpoint');
  await post('123','ได้');
  await post('456','/plan');
  expect(sent[0]).toBe('📋 สรุปงานค้างวันนี้\n\nบี\n1. ส่งตัวอย่าง — 14:30 น.\n2. powerpoint — 14:30 น.');
  expect(item().recipient).toBe('123');
});

it('uses one model decision per item with no local acceptance vocabulary',async()=>{
  const {draft,handle,sent} = setup();
  draft.items=[
    {title:'ดูแลสไลด์',due:'',request:1,source:2,decision:'accepted',assignee:'self',quote:'สไลด์ทางนี้เองจ้า'},
    {title:'จองห้อง',due:'',request:1,source:2,decision:'uncertain',assignee:'',quote:''},
  ];
  for (const [sender,text] of [['456','ใครดูแลสไลด์กับจองห้อง'],['123','สไลด์ทางนี้เองจ้า']]) {
    await handle({platform:'telegram',group:true,chat:'allowed',sender,text,speaker:'',link:async()=>'u'});
  }
  await vi.advanceTimersByTimeAsync(600000);
  expect(sent[0]).toContain('บี\n1. ดูแลสไลด์');
  expect(sent[0]).toContain('รอผู้รับงาน\n2. จองห้อง');
  expect(sent[0]).toContain('ใครรับผิดชอบ');
  expect(fetch).toHaveBeenCalledTimes(2);
});

import type { SheetUpdateService, SummaryContext } from '../groupSheetUpdates';

const context:SummaryContext = {
  key:'telegram:allowed',groupName:'Ontest',projectIds:['project'],
  requester:{platformUserId:'123',taskflowUserId:'u'},
};

it('shares a discussion across /plan and the idle timer without leaking sheet data to staff',async()=>{
  const {chat,handle,draft,sent} = setup(true);
  const sheets = {canSummarize:async()=>false,summarize:vi.fn()} as unknown as SheetUpdateService;
  draft.summary = 'ตกลงให้ติดต่อบัญชี';
  draft.progress = ['ตรวจเอกสารเสร็จแล้ว'];
  draft.followUp = ['รอใบเสร็จ'];
  await chat('เดี๋ยวผมติดต่อบัญชีเอง','u','allowed');
  await chat('/plan','u','allowed');
  expect(sent[0]).toContain('ตกลงให้');
  const report = await handle.summary('telegram','allowed',context,sheets);
  expect(report).toContain('ตกลงให้ติดต่อบัญชี');
  expect(report).toContain('ตรวจเอกสารเสร็จแล้ว');
  expect(report).toContain('รอใบเสร็จ');
  expect(report).toContain('1. ติดต่อบัญชี');
  expect(await handle.summary('telegram','allowed',context,sheets)).toBe(report);
  expect(sheets.summarize).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(600000);
  expect(sent.filter(t=>t.includes('สรุปงานค้าง'))).toHaveLength(1);
  expect(vi.mocked(fetch).mock.calls.filter(c=>String(c[0]).includes('test.invalid'))).toHaveLength(1);
  handle.forget('telegram','allowed');
  expect(await handle.summary('telegram','allowed',context,sheets)).not.toContain('ติดต่อบัญชี');
});

it('handles a supervisor summary and sheet proposal with one model request',async()=>{
  const {chat,handle,draft} = setup(true);
  const sheets = {canSummarize:async()=>true,summarize:async(ctx:SummaryContext)=>{
    const raw = await ctx.analyze!([{role:'system',content:'sheet rules'},{role:'user',content:'sheet context'}]);
    expect(JSON.parse(raw)).toEqual({items:[]});
    return 'รอยืนยันข้อเสนอ';
  }} as unknown as SheetUpdateService;
  await chat('เดี๋ยวผมติดต่อบัญชีเอง','u','allowed');
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({status:'completed', content:JSON.stringify({
    discussion:{summary:draft.summary,checklist:draft.items},sheet:{items:[]},
  })}));
  const report=await handle.summary('telegram','allowed',context,sheets);
  expect(report).toContain('1. ติดต่อบัญชี');
  expect(report).toContain('รอยืนยันข้อเสนอ');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('updates only the linked speaker’s exact open task with verified evidence',async()=>{
  const {chat,handle,draft,item} = setup(true);
  const sheets = {canSummarize:async()=>false} as unknown as SheetUpdateService;
  await chat('/plan เดี๋ยวผมติดต่อบัญชีเอง','u','allowed');
  draft.items=[];
  draft.summary='แจ้งความคืบหน้า';
  const text='ติดต่อบัญชีเรียบร้อยแล้ว';
  draft.updates=[{title:'ติดต่อบัญชี',action:'completed',quote:'ข้อความปลอม',source:1}];
  await chat(text,'u','allowed');
  await handle.summary('telegram','allowed',context,sheets);
  expect(item().done).toBe(false);
  draft.updates=[{title:'ติดต่อบัญชี',action:'rescheduled',quote:'ติดต่อบัญชีเลื่อนเป็นห้าโมง',source:1,due:'2026-12-15T17:00'}];
  await chat('ติดต่อบัญชีเลื่อนเป็นห้าโมง','u','allowed');
  await handle.summary('telegram','allowed',context,sheets);
  expect(item().due).toBe('2026-12-15T17:00');
  draft.updates=[{title:'ติดต่อบัญชี',action:'completed',quote:text,source:1}];
  await chat(text,'u','allowed');
  const report=await handle.summary('telegram','allowed',context,sheets);
  expect(report).toContain('อัปเดต Checklist แล้ว');
  expect(item().done).toBe(true);
});

it('does not send a group discussion twice when the idle timer and summary overlap',async()=>{
  const {chat,handle,draft,sent} = setup();
  const service = {canSummarize:async()=>false} as unknown as SheetUpdateService;
  await chat('ติดต่อบัญชี','u','allowed');
  let release!:(response:Response)=>void;
  vi.mocked(fetch).mockReturnValueOnce(new Promise<Response>(resolve=>{release=resolve;}));
  await vi.advanceTimersByTimeAsync(600000);
  const manual=handle.summary('telegram','allowed',context,service);
  release(Response.json({status:'completed', content:JSON.stringify(draft)}));
  expect(await manual).toContain('ติดต่อบัญชี');
  expect(sent).toHaveLength(1);
  expect(vi.mocked(fetch).mock.calls.filter(c=>String(c[0]).includes('test.invalid'))).toHaveLength(1);
});

it('retains the batch on an AI failure and allows retry by /plan',async()=>{
  const {chat,handle} = setup();
  const service = {canSummarize:async()=>false} as unknown as SheetUpdateService;
  await chat('ติดต่อบัญชี','u','allowed');
  vi.mocked(fetch).mockRejectedValueOnce(Error('timeout'));
  await expect(handle.summary('telegram','allowed',context,service)).rejects.toThrow();
  expect(await handle.summary('telegram','allowed',context,service)).toContain('ติดต่อบัญชี');
});

it('previews tomorrow privately, then sends once at 06:30 and again at 07:00 Bangkok',async()=>{
  const {chat,draft,item,sent,destinations,extra}=setup(true);
  draft.items[0].due='2026-12-16T07:00';
  await chat('/plan เดี๋ยวผมติดต่อบัญชีเอง','u','allowed');
  extra.push({...item(),title:'มะรืน',due:'2026-12-17T07:00',_id:'other',next:Date.parse('2026-12-17T00:00Z')});
  vi.setSystemTime(new Date('2026-12-15T10:29:30Z'));
  await vi.advanceTimersByTimeAsync(30000);
  expect(sent.at(-1)).toContain('16/12/2026');
  expect(sent.at(-1)).not.toContain('มะรืน');
  expect(item().remindedAt).toBeFalsy();
  expect(destinations.at(-1)).toBe('123');
  vi.setSystemTime(new Date('2026-12-15T23:29:00Z'));
  await vi.advanceTimersByTimeAsync(30000);
  expect(sent.at(-1)).not.toContain('อีก 30 นาที');
  await vi.advanceTimersByTimeAsync(60000);
  expect(sent.filter(s=>s.includes('อีก 30 นาที'))).toHaveLength(1);
  expect(sent.at(-1)).toContain('07:00 น.');
  expect(sent.at(-1)).toContain('Ontest');
  expect(destinations.at(-1)).toBe('123');
  expect(item().next).toBe(Date.parse('2026-12-16T00:00Z'));
  vi.setSystemTime(new Date('2026-12-15T23:59:30Z'));
  await vi.advanceTimersByTimeAsync(30000);
  expect(sent.at(-1)).toContain('เสร็จหรือยัง');
  expect(destinations.at(-1)).toBe('123');
});

it('cancels only the quoted unclaimed group item for the linked plan requester',async()=>{
  const {chat,item,handle,sent}=setup();
  await chat('ช่วยติดต่อบัญชี','u','allowed');
  const text=await handle.summary('telegram','allowed',context,{canSummarize:async()=>false} as SheetUpdateService);
  handle.bindSummary(context.key,text!,['42'],'u');
  const cancel=(quoted:string,user:string)=>handle({platform:'telegram',group:true,chat:'allowed',sender:'123',
    speaker:'A',text:'ยกเลิก',quoted,link:async()=>user});
  await cancel('41','u');
  await cancel('42','other');
  expect(item().done).toBe(false);
  await cancel('42','u');
  expect(item().cancelled).toBe(true);
  expect(sent.at(-1)).toContain('ยกเลิก Checklist แล้ว');
});

it('reschedules only a single timed commitment of the speaker for a standalone delay',async()=>{
  const {chat,item,draft}=setup(true);
  await chat('/plan เดี๋ยวผมติดต่อบัญชีเอง','u','allowed');
  draft.items=[{title:'ขอเลทครึ่งชั่วโมง',due:'',request:1}];
  await chat('/plan ขอเลท ครึ่งชั่วโมง','u','allowed');
  expect(item().title).toBe('ติดต่อบัญชี');
  expect(item().due).toBe('2026-12-15T17:00');
});

it('numbers group rows in rendered order across owners and dates and queues only owned completions',async()=>{
  const {chat,item,extra,sent}=setup(true);
  await chat('/plan เดี๋ยวผมติดต่อบัญชีเอง','u','allowed');
  extra.push({...item(),_id:'other',owner:'v',ownerName:'เอ',title:'ของคนอื่น',due:'2026-12-15T16:40'},
    {...item(),_id:'late',title:'งานที่สอง',due:'2026-12-15T17:00'},
    {...item(),_id:'tomorrow',title:'งานพรุ่งนี้',due:'2026-12-16T08:00'});
  await chat('/list','u','allowed');
  expect(sent.at(-1)).toMatch(/1\. ติดต่อบัญชี.*2\. งานที่สอง.*3\. ของคนอื่น.*1\. งานพรุ่งนี้/s);
  await chat('3 เสร็จแล้ว','u','allowed');
  expect(extra[0].done).toBe(false);
  await chat('1 เสร็จแล้ว','u','allowed');
  expect(sent.at(-1)).toContain('มีหลายวัน');
  expect(extra[2].done).toBe(false);
  await chat('2 เสร็จแล้ว','u','allowed');
  await chat('16/12/2026 1 เสร็จแล้ว','u','allowed');
  expect(extra[1].notifyLead).toBe(true);
  expect(extra[2].done).toBe(true);
  expect(item().done).toBe(false);
});

import {conversationItems,mergeChecklistItems} from '../checklistAssignment';

it.each([['ตอนเช้า','08:00'],['ตอนสาย','10:00'],['ตอนเที่ยง','12:00'],['ตอนบ่าย','13:00'],['ตอนเย็น','18:00'],['ตอนค่ำ','19:00'],['ก่อนนอน','22:00']])('uses Bangkok defaults for %s', (phrase,time)=>{
  const items=[{title:'ส่งรายงาน',due:''}];
  applyRequestContext(items,[{at:'2026-12-31T23:00',text:'พรุ่งนี้ส่งรายงาน'+phrase}]);
  expect(items[0].due).toBe('2027-01-01T'+time);
});

it('preserves specific or independent deadlines',()=>{
  const items=[{title:'ส่งรายงาน',due:'2026-12-15T18:30'}];
  applyRequestContext(items,[{at:'2026-12-15T15:00',text:'ส่งรายงานตอนเย็น 18:30'}]);
  expect(items[0].due).toBe('2026-12-15T18:30');
  applyRequestContext(items,[{at:'2026-12-15T15:00',text:'โทรตอนเช้า ส่งรายงานตอนเย็น'}]);
  expect(items[0].due).toBe('2026-12-15T18:30');
});

it('only keeps the actual linked grocery assignment from a conversation',async()=>{
  const turns=['อยากกินข้าวจังเลย','ตอนเย็นกินอะไรดี','เดี๋ยวตอนเย็นซื้อกับข้าวได้ไหม','นิวซื้อกับข้าวมาตอนเย็นนะ'].map(text=>({text,sender:'1',at:'2026-12-15T15:00'}));
  const request={title:'ซื้อกับข้าว',due:'',request:4,source:4,decision:'assigned' as const,quote:turns[3].text,assignee:'นิว'};
  const items=conversationItems([...turns.slice(0,3).map((_,i)=>({title:'ซื้อกับข้าว',due:'',request:i+1})),request],turns);
  expect(items).toHaveLength(1);
  applyRequestContext(items,turns);
  expect(items[0].due).toBe('2026-12-15T18:00');
  const check=async(item:typeof items[number])=>assignment(item,turns,{members:[{id:'1',name:'เอ'},{id:'2',name:'นิว'}],projectIds:[]},[{id:'1',role:'admin',name:'เอ'},{id:'2',name:'นิว'}] as never,[],async id=>id);
  expect(await check(items[0])).toMatchObject({owner:'2',ownerName:'นิว'});
  turns.push({sender:'2',text:'ได้',at:'2026-12-15T15:01'});
  const merged=mergeChecklistItems([...items,{...request,source:5,decision:'accepted',assignee:'self',quote:'ได้'}]);
  expect(merged).toHaveLength(1);
  expect(await check(merged[0])).toMatchObject({owner:'2'});
  turns.push({sender:'1',text:'ไม่ต้องซื้อแล้วนะ',at:'2026-12-15T15:02'});
  expect(conversationItems(merged,turns)).toEqual([]);
});

it('normalizes a combined request and preserves other tasks on cancellation',()=>{
  const text='อยากกินข้าวจังเลยเดี๋ยวตอนเย็นซื้อกับข้าวได้ไหมเลยนัดให้นิวซื้อกับข้าวมาตอนเย็นนะ';
  const turns=[{text,sender:'1',at:'2026-12-15T15:00'}];
  const items=conversationItems([{title:'ซื้อกับข้าว',due:'',request:1}],turns);
  applyRequestContext(items,turns);
  expect(items[0].due).toBe('2026-12-15T18:00');
  turns.push({sender:'1',text:'ไม่ต้องซื้อแล้วนะ',at:'2026-12-15T15:02'});
  expect(conversationItems([...items,{title:'ส่งงาน',due:'',request:1}],turns).map(i=>i.title)).toEqual(['ส่งงาน']);
});

it('captures an unnamed development project from discussion without showing the draft in group chat',async()=>{
  const {handle,draft,chat,item,sent}=setup(true);
  const quote='เราจะทำระบบจองห้องประชุมกัน เดี๋ยวผมทำ API เอง';
  draft.items=[{title:'ทำ API',request:1,source:1,assignee:'self',quote,decision:'accepted',due:''}];
  const projectDraft={name:'ระบบจองห้องประชุม',source:1,quote,tasks:[{title:'ทำ API',module:'Booking',feature:'สร้างรายการจอง'}]};
  Object.assign(draft,{projectDraft});
  const capture=vi.fn();
  handle.drafts({context:async()=>['Existing'],capture});
  await chat(quote,'u','allowed');
  await chat('/plan','u','allowed');
  expect(capture).toHaveBeenCalledWith('telegram:allowed',projectDraft,[expect.objectContaining({text:quote})],[expect.objectContaining({_id:item()._id,owner:'u'})]);
  expect(sent.at(-1)).toContain('Module · Booking');
  expect(sent.at(-1)).not.toContain('ยืนยันสร้างโครงการ');
});

it.each([false,true])('recovers an unassigned six-task project with partial AI output %s',async partial=>{
  const {handle,draft,chat,sent}=setup();
  draft.items=partial?[{title:'database และ api',due:''},{title:'ผู้ใช้ทั่วไป เจ้าหน้าที่ ผู้บริหาร',due:''}]:[];
  const capture=vi.fn();
  handle.drafts({context:async()=>['ระบบจองห้องประชุม'],capture});
  for(const text of ['มีงานใหม่เข้ามาทุกคน ระบบจองการบิน','โดยที่มันแบ่งการทำงานออกเป็น 3 ส่วนหลักคือ 1 เรื่องระบบlogin 2การจัดการหลังบ้าน 3.การจัดการสิทธิ',
    'เรื่องระบบlogin จะมีงานย่อยคือ user password','เรื่องระบบlogin จะมีงานย่อยคือ user password',
    'การจัดการหลังบ้าน มันจะมี database และ api','การจัดการสิทธิ มี ผู้ใช้ทั่วไป เจ้าหน้าที่ ผู้บริหาร','/plan'])await chat(text,'u','allowed');
  expect(sent.at(-1)).toContain('ระบบจองการบิน · 3 Module · 6 งาน');
  const [,project,,items]=capture.mock.calls[0];
  expect(project.name).toBe('ระบบจองการบิน');
  expect(items.map((i:any)=>i.title)).toEqual(['user password','Database','API','ผู้ใช้ทั่วไป','เจ้าหน้าที่','ผู้บริหาร']);
  expect(items.every((i:any)=>!i.owner&&!i.due&&i.draftProject==='ระบบจองการบิน')).toBe(true);
});

it('lists all work when only Login was accepted and surfaces the private menu after successful capture',async()=>{
  const {handle,draft,chat,sent}=setup();
  const capture=vi.fn(async()=>true);
  handle.drafts({context:async()=>['ระบบจองห้องประชุม'],capture});
  const quote='ผมรับผิดชอบ ระบบlogin';
  draft.items=[{title:'user password',source:6,request:3,quote,decision:'accepted',assignee:'self',due:''}];
  for(const text of ['มีงานใหม่เข้ามาทุกน ระบบจองการบิน','โดยที่มันแบ่งการทำงานออกเป็น 3 ส่วนหลักคือ 1 เรื่องระบบlogin 2การจัดการหลังบ้าน 3.การจัดการสิทธิ',
    'เรื่องระบบlogin จะมีงาย่อยคือ user password','การจัดการหลังบ้าน มันจะมี database และ api','การจัดการสิทธิ มี ผู้ใช้ทั่วไป เจ้าหน้าที่ ผู้บริหาร']){
    await handle({platform:'telegram',group:true,chat:'allowed',sender:'456',text,speaker:'Lead',link:async()=>'lead'});
  }
  await chat(quote,'u','allowed');
  await chat('/plan','u','allowed');
  expect(capture).toHaveBeenCalledWith('telegram:allowed',expect.objectContaining({name:'ระบบจองการบิน'}),expect.any(Array),
    [expect.objectContaining({title:'user password',owner:'u',feature:'การเข้าสู่ระบบ'}),...Array(5).fill(expect.objectContaining({needsReview:true}))]);
  expect(sent.at(-1)).toContain('โครงการรอตรวจ');
  expect(sent.at(-1)).toContain('6 งาน');
});
it('captures all six tasks for review when the announced project already exists and AI skipped the draft',async()=>{
  const {handle,draft,chat,sent}=setup();
  const capture=vi.fn(async()=>true);
  handle.drafts({context:async()=>['ระบบจองห้องประชุม'],capture});
  Object.assign(draft,{projectDraft:null,items:[]});
  for(const message of ['มีงานใหม่เข้ามาทุกคน ระบบจองห้องประชุม','แบ่งเป็น 3 ส่วนหลัก 1 ระบบlogin 2 การจัดการหลังบ้าน 3 การจัดการสิทธิ',
    'เรื่องระบบlogin จะมีงานย่อยคือ user password','การจัดการหลังบ้าน มันจะมี database และ api','การจัดการสิทธิ มี ผู้ใช้ทั่วไป เจ้าหน้าที่ ผู้บริหาร','/plan'])
    await chat(message,'u','allowed');
  expect(capture).toHaveBeenCalledWith('telegram:allowed',expect.objectContaining({name:'ระบบจองห้องประชุม',tasks:expect.any(Array)}),expect.any(Array),expect.any(Array));
  expect(sent.at(-1)).toContain('6 งาน');
  expect(sent.at(-1)).toContain('โครงการรอตรวจ');
});

import {privateRequest,timing,type Reminder} from '../checklistIntent';

it.each(['อยากกินกาแฟจัง','ถ้ามีเวลาจะไปซื้อของพรุ่งนี้','เมื่อวานส่งรายงานแล้ว','ทำ API ยากไหม','พรุ่งนี้หยุดไหม','API ถึงไหนแล้ว','วันนี้มีประชุมไหม','ไม่ต้องเตือนแล้ว','พรุ่งนี้ส่งรายงานหรือเปล่า'])('does not schedule casual text %s',text=>{
  expect(privateRequest(text)).toBe(false);
});

it.each([
  ['พรุ่งนี้ส่งรายงานตอน 7 โมง','2026-12-16T07:00'],
  ['ซื้อกับข้าว 7 โมงเย็น','2026-12-15T19:00'],
  ['ส่งรายงานบ่าย 2 ครึ่ง','2026-12-15T14:30'],
  ['กินข้าวทุ่มครึ่ง','2026-12-15T19:30'],
  ['อีกครึ่งชั่วโมงเตือนเอาผ้าออก','2026-12-15T17:00'],
  ['ส่งรายงานและซื้อกาแฟอีก 10 นาที','2026-12-15T16:40'],
])('resolves shared times %s',(input,due)=>{
  expect(privateRequest(input)).toBe(true);
  const items=[{title:'a',due:''},{title:'b',due:''}];
  timing(input,'2026-12-15T16:30',items);
  expect(items.map(i=>i.due)).toEqual([due,due]);
});
it('preserves separate times and computes the next Monday',()=>{
  const items:Reminder[]=[{title:'A',due:'2026-12-15T09:00'},{title:'B',due:'2026-12-15T10:00'}];
  timing('ส่งรายงาน 9 โมง ซื้อกาแฟ 10 โมง','2026-12-15T08:00',items);
  expect(items.map(i=>i.due)).toEqual(['2026-12-15T09:00','2026-12-15T10:00']);
  timing('ทุกวันจันทร์ 9 โมง','2026-12-15T08:00',[items[0]]);
  expect(items[0]).toMatchObject({due:'2026-12-21T09:00',repeatDays:7});
});
it('links an unambiguous owned sheet row, keeping the deadline separate',async()=>{
  const {chat,item,draft,sent}=setup(false,[{project:'ระบบ A',title:'API'},{project:'ระบบ B',title:'API',owner:'other'}]);
  draft.items=[{title:'ทำ API',due:''}];
  await chat('พรุ่งนี้ทำ API ตอน 7 โมง');
  expect(item()).toMatchObject({work:{project:'ระบบ A',ref:'R2'},due:'2026-12-16T07:00'});
  expect(sent.at(-1)).toContain('เตือนเท่านั้น');
});
it('asks before a partial match and rechecks the choice without another AI request',async()=>{
  const {chat,item,draft,sent}=setup(false,[{project:'ระบบ A',title:'ส่งรายงานประจำวัน'},{project:'ระบบ B',title:'ส่งรายงานบัญชี'}]);
  draft.items=[{title:'ส่งรายงาน',due:''}];
  await chat('พรุ่งนี้ส่งรายงานตอน 7 โมง');
  expect(sent.at(-1)).toContain('3. 🏠');
  expect(item()).toEqual({});
  await chat('2','other');
  expect(item()).toEqual({});
  await chat('2');
  expect(item().work.project).toBe('ระบบ B');
  expect(vi.mocked(fetch).mock.calls.filter(([url])=>String(url).includes('test.invalid'))).toHaveLength(1);
});
it('refuses changed sheet rows on selection',async()=>{
  const sheet=[{project:'ระบบ A',title:'ส่งรายงานประจำวัน',owner:'Bee'}];
  const {chat,item,draft,sent}=setup(false,sheet);
  draft.items=[{title:'ส่งรายงาน',due:''}];
  await chat('พรุ่งนี้ส่งรายงานตอน 7 โมง');
  sheet[0].owner='other';
  await chat('1');
  expect(sent.at(-1)).toContain('เปลี่ยนไป');
  expect(item()).toEqual({});
});
it.each(['ยกเลิก','2'])('can cancel or force a personal reminder %s',async answer=>{
  const {chat,item,draft}=setup(false,[{project:'ระบบ A',title:'ส่งรายงานประจำวัน'}]);
  draft.items=[{title:'ส่งรายงาน',due:''}];
  await chat('พรุ่งนี้ส่งรายงานตอน 7 โมง');
  await chat(answer);
  expect(item().work).toBeUndefined();
  expect(!!item()._id).toBe(answer==='2');
});
it('reschedules a daily reminder after delivery',async()=>{
  const {chat,item,draft,sent}=setup();
  draft.items=[{title:'ออกกำลังกาย',due:'2026-12-15T16:30'}];
  await chat('ทุกวัน 16:30 เตือนออกกำลังกาย');
  await vi.advanceTimersByTimeAsync(60000);
  expect(sent.at(-1)).toContain('เตือนครั้งถัดไป');
  expect(item().due).toBe('2026-12-16T16:30');
});
it.each([['update',99],['question',99],['chat',99],['reminder',45],['reminder',65],['reminder',85]] as const)('does not silently schedule %s at confidence %s',async(intent,confidence)=>{
  const {chat,item,draft}=setup();
  Object.assign(draft,{intent});
  Object.assign(draft.items[0],{confidence});
  await chat('เตือนติดต่อบัญชี 16:30');
  expect(item()).toEqual({});
});

it('keeps the swim time and short acceptance out of Login, progress and meal questions',async()=>{
  const {chat,draft,sent}=setup();
  const messages=['Gateway เสร็จแล้ว','สั่งข้าวไหม','พรุ่งนี้ทำ User Password','พรุ่งนี้นัดไปเล่นน้ำบ่ายสามโมง','ok'];
  for(const text of messages)await chat(text,'u','allowed');
  draft.progress=['Gateway เสร็จแล้ว'];
  const due='2026-12-16T15:00';
  Object.assign(draft,{items:[
    {title:'Gateway',request:1,due},
    {title:'สั่งข้าว',request:2,due},
    {title:'User Password',request:3,source:5,decision:'accepted',assignee:'self',quote:'ok',module:'Login',due},
    {title:'ไปเล่นน้ำ',request:4,source:5,decision:'accepted',assignee:'self',quote:'ok',due}
  ]});
  await chat('/plan','u','allowed');
  const report=sent.at(-1)!;
  expect(report).toContain('Gateway เสร็จแล้ว');
  expect(report).not.toMatch(/สั่งข้าว|Gateway —|15\/12\/2026/);
  expect(report).toContain('16/12/2026');
  expect(report).toMatch(/🏠 Checklist ทั่วไป[\s\S]*บี[\s\S]*1. ไปเล่นน้ำ — 15:00 น.[\s\S]*💼 Checklist งาน[\s\S]*รอผู้รับงาน[\s\S]*2. User Password — ไม่ระบุเวลา/);
});

import {guardTopics} from '../planTopics';
it('separates times in one turn without breaking explicitly shared deadlines',()=>{
  const due='2026-12-16T15:00',at='2026-12-15T10:00';
  const items=()=>[{title:'User Password',due,topicQuote:'พรุ่งนี้ทำ User Password'},{title:'เล่นน้ำ',due}];
  expect(guardTopics(items(),[{at,text:'พรุ่งนี้ทำ User Password แล้วก็นัดเล่นน้ำบ่ายสาม'}])[0]).toMatchObject({due:'',plannedDay:'2026-12-16'});
  expect(guardTopics(items(),[{at,text:'พรุ่งนี้ 15:00 ทำ User Password, เล่นน้ำ'}]).map(i=>i.due)).toEqual([due,due]);
});

it.each([true,false])('reconciles split announcements and availability with actual capture %s',async saved=>{
  const {handle,draft,sent,item}=setup();
  const capture=vi.fn(async()=>saved);
  handle.drafts({context:async()=>['Existing'],capture});
  const name='ระบบขนส่งการบินไทย';
  draft.summary='มีผู้รับงานเรียบร้อยแล้ว';
  draft.items=[{title:'เก็บข้อมูลใหม่',request:3,source:5,quote:'ผมว่างพอดีครับ',assignee:'self',decision:'accepted',due:''}];
  Object.assign(draft.items[0],{module:name});
  for(const [i,text] of ['งานใหม่นะทุกคน',name,'ตอนนี้เราต้องเก็บข้อมูลใหม่นะครับทุกคน','ใครว่างบ้าง','ผมว่างพอดีครับ','ตามนั้น','/plan'].entries())
    await handle({platform:'telegram',chat:'allowed',group:true,sender:i===4?'123':'456',speaker:'A',text,link:async()=>'u'});
  expect(capture).toHaveBeenCalledWith('telegram:allowed',expect.objectContaining({name,quote:name,source:2}),expect.any(Array),expect.any(Array));
  expect(item().owner).toBeFalsy();
  expect(sent.at(-1)).toContain('บี แจ้งว่าว่าง');
  expect(sent.at(-1)).not.toContain('รับงานเรียบร้อยแล้ว');
  expect(sent.at(-1)).not.toContain('Module · '+name);
  expect(sent.at(-1)?.includes('โครงการรอตรวจ')).toBe(saved);
});

it.each([true,false])('recovers an explicit task from a split announcement, existing=%s',async existing=>{
  const {handle,draft,item}=setup();
  const capture=vi.fn(async()=>true);
  const name='ระบบขนส่งการบินไทย';
  handle.drafts({context:async()=>existing?[name]:[],capture});
  draft.items=[];
  for(const [i,text] of ['งานใหม่นะทุกคน',name,'ตอนนี้ เราต้องเก็บข้อมูลใหม่นะครับทุกคน','ใครว่างบ้าง','ผมว่างพอดีครับ','ตามนั้น','/plan'].entries())
    await handle({platform:'telegram',chat:'allowed',group:true,sender:i===4?'123':'456',speaker:'A',text,link:async()=>'u'});
  expect(item().title).toBe('เก็บข้อมูลใหม่');
  expect(capture).toHaveBeenCalledTimes(existing?0:1);
});

it('uses Aimian links for interleaved group topics and refuses an unsafe assignment',async()=>{
  vi.stubEnv('AIMIAN_CONVERSATIONS','true');
  const {handle,item,sent}=setup();
  const turns=['มีงานใหม่นะทุกคน','ระบบขนส่งการบินไทย','เย็นนี้กินอะไรดี','ต้องเก็บข้อมูลใหม่','ไปกินหมูกระทะกัน','ใครว่างทำงานนี้บ้าง','ผมว่างครับ'];
  for(const [i,text] of turns.entries())await handle({platform:'telegram',chat:'allowed',group:true,sender:i===6?'123':'456',
    messageId:'m'+i,quoted:i===6?'m5':undefined,speaker:'A',text,link:async()=>'u'});
  let input:any;
  vi.mocked(fetch).mockImplementationOnce(async(url,init)=>{
    input=JSON.parse(String(init?.body));
    input.url=url;
    return Response.json({
      topics:[{id:'A',title:turns[1],summary:'รอยืนยันผู้รับผิดชอบ'},{id:'B',title:'อาหารเย็น',summary:'ชวนไปกินหมูกระทะ'}],
      messages:input.messages.map((m:any,i:number)=>({...m,source:i+1,topicId:'AABABAA'[i],intent:i===6?'volunteer':'request',needsReview:i===6})),
      output:{items:[{title:'เก็บข้อมูลใหม่',request:4,source:7,quote:turns[6],decision:'accepted',assignee:'self',due:''}]}});
  });
  await handle({platform:'telegram',chat:'allowed',group:true,sender:'123',speaker:'A',text:'/plan',link:async()=>'u'});
  expect(input.url).toBe('https://test.invalid/v1/conversations/analyze');
  expect(input.messages[6]).toMatchObject({id:'m6',replyTo:'m5'});
  expect(input.messages[6].speaker).not.toBe('123');
  expect(input.conversationId).not.toContain('allowed');
  expect(item().title).toBe('เก็บข้อมูลใหม่');
  expect(item().owner).toBeFalsy();
  expect(item().needsReview).toBe(true);
  expect(sent.at(-1)).toContain('หมูกระทะ');
  expect(sent.at(-1)).toContain('การบินไทย');
});
