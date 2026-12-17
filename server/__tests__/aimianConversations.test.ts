// @vitest-environment node
import {it,expect,afterEach,vi} from 'vitest';
import {capabilities,verifyEvidence,topicInvitation,type Analysis} from '../aimianConversations';
import type {Evidence} from '../checklistAssignment';
const analysis:Analysis={
  messages:['request','suggest','accept','decline','accept'].map((intent,i)=>({intent,source:i+1,topicId:'ABAAB'[i],
    speaker:['a','a','b','b','c'][i],needsReview:false,id:String(i+1)})),topics:[],output:{},
};
afterEach(()=>vi.unstubAllGlobals());
it('blocks cross-topic answers and later refusals, accepts matching answers',()=>{
  for(const [request,source,allowed] of [[1,5,false],[1,3,false],[2,5,true]] as const){
    const evidence:Evidence={request,source,decision:'accepted',assignee:'self'};
    verifyEvidence(evidence,analysis);
    expect(evidence.decision==='accepted').toBe(allowed);
  }
});
it('does not count a reply from another topic as attendance',()=>{
  const turns=analysis.messages.map(m=>({sender:m.speaker,text:'',at:''}));
  expect(topicInvitation({shared:true,request:2},analysis,turns)?.people).toEqual(['a','c']);
});
it('detects a rolling upgrade without forwarding a group message',async()=>{
  const fetchMock=vi.fn().mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(Response.json({analysis:true,namespaces:['Taskflow']}));
  vi.stubGlobal('fetch',fetchMock);
  const probe=capabilities({baseUrl:'http://localhost:4000',assistantId:'bot',apiKey:'k'});
  expect(await probe()).toEqual({analysis:false,native:false});
  const now=Date.now();
  const clock=vi.spyOn(Date,'now').mockReturnValue(now+61000);
  try{expect(await probe()).toEqual({analysis:true,native:true})}finally{clock.mockRestore()}
  expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
});

it('keeps one quoted pending task without an owner if the model skipped it',async()=>{
  const {reconcilePending}=await import('../aimianConversations');
  const items:(Evidence & {title:string;due:string})[]=[];
  const data={...analysis,topics:[{id:'A',title:'งาน',status:'pending_confirmation',summary:'รอยืนยัน'}],
    pendingActions:[{source:1,topicId:'A',title:'เก็บข้อมูลใหม่'},{source:1,topicId:'A',title:'ข้อมูลที่ไม่มีในแชต'}]};
  const turns=[{text:'ต้องเก็บข้อมูลใหม่',at:'2026-12-17T09:01'}];
  reconcilePending(items,data,turns);
  reconcilePending(items,data,turns);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({title:'เก็บข้อมูลใหม่',assignee:'',decision:'uncertain',needsReview:true});
});
