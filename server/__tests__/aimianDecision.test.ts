// @vitest-environment node
import {afterEach,expect,it,vi} from 'vitest';
import {aiConfigFromEnv} from '../aiClient';
import {createDecisionScreen,checkEvidence,directReminder} from '../aimianDecision';
import {createChecklist} from '../checklist';
import {STORAGE_KEYS} from '../../src/config/appConfig';

const config=aiConfigFromEnv({AIMIAN_ASSISTANT_ID:'bot',AIMIAN_API_KEY:'fake-key'})!;
const at='2026-12-16T11:00';
const intent=(choice:string)=>({type:'choice',choice,confidence:0.99});
const yes=(noul:number)=>({type:'noul',noul});
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();vi.unstubAllEnvs();vi.useRealTimers();});

it('requires opt-in and an assistant',()=>{
  expect(createDecisionScreen(null)).toBeUndefined();
  expect(createDecisionScreen(config,{})).toBeUndefined();
  expect(createDecisionScreen(config,{AIMIAN_DECISION_ENABLED:'false'})).toBeUndefined();
});

it('keeps timing and refusal signals scoped by source and does not invent a user',async()=>{
  const turns=['พรุ่งนี้ทำ User Password','ขอผ่าน','ไปเล่นน้ำบ่ายสาม'].map(text=>({at,text}));
  const screen=createDecisionScreen(config,{AIMIAN_DECISION_ENABLED:'true'})!;
  const answers={idle:yes(0),intent_2:intent('decline'),time_1:yes(0.002),time_3:yes(0.999)};
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({answers})));
  const result=await screen(turns,JSON.stringify(turns));
  const row={source:2,request:1,assignee:'self',decision:'accepted' as const,due:'2026-12-17T15:00'};
  checkEvidence(row,turns,result!.signals);
  expect(row).toMatchObject({decision:'uncertain',assignee:'',needsReview:true,due:''});
});

it('never trusts low confidence or a single idle flag over a commitment',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({answers:{idle:yes(1),intent_1:{...intent('casual'),confidence:0.6}}})));
  const result=await createDecisionScreen(config,{AIMIAN_DECISION_ENABLED:'true'})!([{at,text:'พรุ่งนี้ส่งรายงาน'}],'[]');
  expect(result?.skip).toBe(false);
  expect(result?.hint).toBe('');
});
it('only extracts simple future times directly',()=>{
  const result={skip:false,signals:[{intent:'reminder' as const}],hint:''};
  expect(JSON.parse(directReminder({at,text:'เตือนส่งรายงานพรุ่งนี้ตอน 7 โมง'},result)!).items[0])
    .toMatchObject({title:'ส่งรายงาน',due:'2026-12-17T07:00'});
  for(const text of ['เตือนส่งรายงานและซื้อกาแฟพรุ่งนี้ 07:00','เตือนออกกำลังกายทุกวัน 07:00','เตือนวันนี้ไปประชุม 08:00'])
    expect(directReminder({text,at},result)).toBeUndefined();
});
function setup(response:()=>Response){
  vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-16T04:00Z'));
  vi.stubEnv('AIMIAN_ASSISTANT_ID','bot');vi.stubEnv('AIMIAN_API_KEY','fake-key');vi.stubEnv('AIMIAN_BASE_URL','');
  vi.stubEnv('AIMIAN_DECISION_ENABLED','true');vi.stubEnv('CHECKLIST_GROUP_IDS','allowed');
  const calls:{url:string;body:any}[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));calls.push({url,body});
    if(url.endsWith('/decisions'))return response();
    return Response.json({status:'completed', content:JSON.stringify({items:[],summary:'ทดสอบ'})});
  }));
  const save=vi.fn(async(_filter:any,update:any)=>({...update.$setOnInsert,...update.$set}));
  const bot=createChecklist({collection:()=>({findOneAndUpdate:save})} as never,vi.fn() as never,
    async()=>({[STORAGE_KEYS.users]:[]}));
  bot.register('telegram',async()=>true,async()=>null,()=>({members:[],projectIds:[]}));
  const send=(text:string,group=true)=>bot({platform:'telegram',chat:group?'allowed':'123',group,text,sender:'secretSender',speaker:'A',link:async()=>'u',respond:async()=>true});
  return {calls,save,send};
}
it('screens group messages once per /plan with anonymized speakers and forwards hints',async()=>{
  const {send,calls}=setup(()=>Response.json({answers:{idle:yes(0),intent_1:intent('shared')}}));
  await send('ไปเล่นน้ำกันไหม');await send('ไปด้วย');
  expect(calls).toHaveLength(0);
  await send('/plan');
  expect(calls.map(c=>c.url.split('/').pop())).toEqual(['decisions','run']);
  expect(calls[0].body.input).not.toContain('secretSender');
  expect(calls[1].body.messages[0].content).toContain('1 shared');
});
it('skips generation for idle chatter and an explicit simple personal reminder',async()=>{
  const {send,calls,save}=setup(()=>Response.json({answers:{idle:yes(0),intent_1:intent('reminder')}}));
  await send('55555');await send('/plan');
  expect(save).not.toHaveBeenCalled();
  await send('เตือนส่งรายงานพรุ่งนี้ 07:00',false);
  expect(calls.every(c=>c.url.endsWith('/decisions'))).toBe(true);
  expect(save.mock.calls[0][1].$setOnInsert.due).toBe('2026-12-17T07:00');
});
it.each([429,500,200])('continues via the main model and backs off when Decision fails (%i)',async status=>{
  const {send,calls}=setup(()=>Response.json({error:'invalid'},{status}));
  await send('ไปเล่นน้ำกันไหม');await send('/plan');
  await send('ส่งงานพรุ่งนี้');await send('/plan');
  expect(calls.map(c=>c.url.split('/').pop())).toEqual(['decisions','run','run']);
});

it('routes a shared activity separately from a sheet change',async()=>{
  const answers={idle:yes(0),domain_1:intent('shared'),action_1:intent('create'),domain_2:intent('work'),action_2:intent('complete')};
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({answers})));
  const turns=['ไปเล่นน้ำกัน 5 โมง','งาน API ระบบ POS เสร็จแล้ว'].map(text=>({text,at}));
  const result=await createDecisionScreen(config,{AIMIAN_DECISION_ENABLED:'true'})!(turns,JSON.stringify(turns));
  expect(result?.signals.map(s=>s.route)).toEqual(['general','sheetReview']);
  const row={request:1,module:'5 โมง',due:'2026-12-16T17:00'};
  checkEvidence(row,turns,result!.signals);
  expect(row.module).toBeUndefined();
  expect(row.due).toContain('17:00');
});
