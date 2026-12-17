// @vitest-environment node
import {it,vi,expect,afterEach} from 'vitest';
import {createChecklist,type Item} from '../checklist';
import {STORAGE_KEYS} from '../../src/config/appConfig';
import {invitation} from '../sharedActivity';

afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();});
function setup(meal=false){
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-16T04:00:00Z'));
  vi.stubEnv('CHECKLIST_GROUP_IDS','allowed');
  vi.stubEnv('AIMIAN_ASSISTANT_ID','bot');
  vi.stubEnv('AIMIAN_API_KEY','test');
  vi.stubEnv('AIMIAN_BASE_URL','https://test.invalid');
  const rows:Item[]=[];
  const sent:{chat_id:string;text:string}[]=[];
  const inputs:{text:string}[][]=[];
  const users=['เอ','กวิน','นิว','เบียร์'].map((name,n)=>({id:String(n+1),name}));
  const match=(filter:any)=>rows.filter((row:any)=>Object.entries(filter).every(([k,v]:[string,any])=>
    v===null?row[k]==null:v?.$in?v.$in.includes(row[k]):v?.$exists!==undefined?(k in row)===v.$exists:row[k]===v));
  const update=(filter:any,change:any)=>{
    const found=match(filter);
    found.forEach(row=>Object.assign(row,change.$set));
    return {modifiedCount:found.length,matchedCount:found.length};
  };
  const records={
    find:(filter:any)=>({sort(){return this;},limit(){return this;},toArray:async()=>match(filter)}),
    findOne:async(filter:any)=>match(filter)[0],
    findOneAndUpdate:async(filter:any,change:any)=>{
      if(!match(filter).length)rows.push({...filter,...change.$setOnInsert});
      return match(filter)[0];
    },
    updateOne:update,updateMany:update,
  };
  vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    if(url.includes('test.invalid')){
      inputs.push(JSON.parse(body.messages[1].content));
      const items=meal?[{title:'กินหมูกะทะ',request:3,source:5,assignee:'self',decision:'accepted',quote:'ไปด้วย',due:''}]:[{title:'ไปเล่นน้ำ',shared:true,request:1,due:'2026-12-17T15:00'}];
      return Response.json({status:'completed', content:JSON.stringify({items})});
    }
    sent.push(body);
    return Response.json({ok:true});
  }));
  const bot=createChecklist({collection:()=>records} as never,vi.fn() as never,async()=>({[STORAGE_KEYS.users]:users}));
  bot.register('telegram',async()=>true,async id=>users.find(u=>u.id===id)?.id??null,()=>({members:users,projectIds:[]}));
  const post=(sender:string,text:string)=>bot({platform:'telegram',chat:'allowed',group:true,sender,speaker:'',text,link:async()=>sender});
  const plan=async()=>{
    await post('1','พรุ่งนี้บ่ายสามไปเล่นน้ำกันไหม');
    await post('2','ไปด้วย');
    await post('2','ไปด้วยครับ');
    await post('3','ไปเหมือนกัน');
    await post('4','ขอผ่านนะ');
    await post('1','/plan');
  };
  return {rows,sent,inputs,post,plan};
}

it('keeps 200 newest messages including the first one even past 6000 characters',async()=>{
  const {inputs,post}=setup();
  for(let i=0;i<201;i++)await post('1',i+' '+('ก'.repeat(510)));
  await post('1','/plan');
  expect(inputs[0]).toHaveLength(200);
  expect(inputs[0][0].text).toMatch(/^1 /);
  expect(inputs[0][199].text).toMatch(/^200 /);
  expect(inputs[0][0].text).toHaveLength(500);
});
it('shows one group entry, completes by participant and does not reschedule a withdrawn participant',async()=>{
  const {plan,post,sent,rows}=setup();
  await plan();
  expect(rows.map(r=>r.owner).sort()).toEqual(['1','2','3']);
  expect(new Set(rows.map(r=>r.sharedId)).size).toBe(1);
  expect(sent.at(-1)?.text).toContain('ผู้เข้าร่วม 3 คน');
  expect(sent.at(-1)?.text.match(/ไปเล่นน้ำ/g)).toHaveLength(1);
  await post('2','เลื่อนนัด ไปเล่นน้ำ 16:00');
  expect(rows.every(r=>r.due.endsWith('15:00'))).toBe(true);
  await post('3','ถอนตัว ไปเล่นน้ำ');
  await post('1','เลื่อนนัด ไปเล่นน้ำ 16:00');
  expect(sent.filter(s=>s.text.startsWith('📅')).map(s=>s.chat_id).sort()).toEqual(['1','2']);
  expect(rows.find(r=>r.owner==='3')?.due).toContain('15:00');
  await post('1','/list ทั่วไป');
  await post('2','1 เสร็จแล้ว');
  expect(rows.filter(r=>!r.done).map(r=>r.owner)).toEqual(['1']);
});
it('stops accepting short replies after an unrelated topic',()=>{
  const turns=['ไปเล่นน้ำกันไหม','ไปด้วย','พรุ่งนี้ส่งรายงาน','ได้'].map((text,n)=>({text,sender:String(n),at:''}));
  expect(invitation({title:'เล่นน้ำ',due:''},turns)?.people.sort()).toEqual(['0','1']);
});
it('sends both reminders only to active private chats',async()=>{
  const {plan,post,sent}=setup();
  await plan();
  await post('3','ถอนตัว ไปเล่นน้ำ');
  sent.length=0;
  vi.setSystemTime(new Date('2026-12-17T07:29:30Z'));
  await vi.advanceTimersByTimeAsync(30000);
  expect(sent.map(s=>s.chat_id).sort()).toEqual(['1','2']);
  expect(sent.every(s=>s.text.includes('อีก 30 นาที'))).toBe(true);
  sent.length=0;
  vi.setSystemTime(new Date('2026-12-17T07:59:30Z'));
  await vi.advanceTimersByTimeAsync(30000);
  expect(sent.map(s=>s.chat_id).sort()).toEqual(['1','2']);
});
import {reviewAssignments} from '../projectPlanning';
import {formatPending} from '../checklist';
it.each(['5 โมง','17:00','ห้าโมงเย็น'])('rejects %s as a module and keeps the shared invitation',module=>{
  const turns=['5 โมงมีใครไปเล่นน้ำกันไหม','ไปด้วยครับ'].map((text,n)=>({text,sender:String(n+1),at:'2026-12-16T14:20'}));
  const [row]=reviewAssignments([{title:'ไปเล่นน้ำ',due:'2026-12-16T17:00',module,feature:'กิจกรรม'}],turns);
  expect(row.module).toBeUndefined();
  expect(invitation(row,turns)?.people.sort()).toEqual(['1','2']);
  const text=formatPending([{...row,participants:[{id:'1',name:'เอ',owner:'1'},{id:'2',name:'บี',owner:'2'}]}],Date.now(),true);
  expect(text).toContain('🏠 Checklist ทั่วไป');
  expect(text).toContain('ไปเล่นน้ำ — 17:00 น.');
  expect(text).toContain('ผู้เข้าร่วม 2 คน');
  expect(text).not.toMatch(/Module|Checklist งาน/);
});
it('does not infer a module from a clock before มี, while keeping legitimate module names',()=>{
  const [item,work]=reviewAssignments([{title:'ไปเล่นน้ำ',due:'2026-12-16T17:00'},{title:'API',due:''}],
    [{text:'5 โมงมีนัดไปเล่นน้ำ',at:'2026-12-16T14:20'},{text:'หลังบ้านมี API',at:'2026-12-16T14:21'}]);
  expect(item.module).toBeUndefined();
  expect(work.module).toBe('หลังบ้าน');
});

it('keeps an invitation open through a location question',()=>{
  const turns=['ไปเล่นน้ำกัน','ได้','ที่ไหน','ที่เดิม','ไปด้วย'].map((text,i)=>({text,at:'',sender:['a','b','c','a','c'][i]}));
  expect(invitation({title:'ไปเล่นน้ำ',due:'',shared:true},turns)?.people.sort()).toEqual(['a','b','c']);
});

it('keeps the original meal, host and respondent across a separate attendance question',async()=>{
  const {post,rows,sent}=setup(true);
  for(const text of ['ไปเว้ยๆ','ทุกคน','กินหมูย่างกัน','ใครไปบ้างๆ'])await post('1',text);
  await post('2','ไปด้วย');
  await post('1','อันก็ไปกันหมดเนียละ');
  await post('1','/plan');
  expect(rows.map(r=>r.owner).sort()).toEqual(['1','2']);
  expect(rows.every(r=>r.title==='กินหมูย่าง'&&r.sharedId===rows[0].sharedId&&!!r.sharedId)).toBe(true);
  expect(sent.at(-1)?.text).toContain('ผู้เข้าร่วม 2 คน');
  expect(sent.at(-1)?.text).not.toContain('หมูกะทะ');
});
