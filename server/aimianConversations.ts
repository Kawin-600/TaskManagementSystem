import {createHash, randomUUID} from 'node:crypto';
import {postAimian,type AiConfig} from './aiClient';
import type {Evidence,Turn} from './checklistAssignment';

export type Link={source:number;speaker:string;topicId:string;intent:string;needsReview:boolean;replyTo?:string;id:string};
export type Analysis={pendingActions?:{source:number;topicId:string;title:string}[];messages:Link[];topics:{id:string;title:string;summary:string;status:string}[];output:Record<string,unknown>};
const hash=(...parts:string[])=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');

export function conversationClient(ai:AiConfig,scope:string){
  const key={assistantId:ai.assistantId,conversationId:hash(ai.assistantId,scope)};
  return {
    forget:()=>postAimian(ai,'/v1/conversations/forget',key,6000),
    async analyze(turns:Turn[],outputInstructions:string,context?:unknown):Promise<Analysis>{
      const messages=turns.map(t=>({
        id:t.messageId||t.eventId||randomUUID(), at:t.at,text:t.text,
        speaker:t.sender?hash(scope,t.sender):'unknown',
        ...(t.quoted?{replyTo:t.quoted}:{}),
      }));
      const result=await postAimian(ai,'/v1/conversations/analyze',{...key,messages,outputInstructions,context},110000);
      if(!result?.output||!Array.isArray(result.topics)||!Array.isArray(result.messages)||
        result.messages.length!==turns.length||!messages.every((m,i)=>{
          const row=result.messages[i];
          return row?.id===m.id&&row.speaker===m.speaker&&row.source===i+1&&typeof row.needsReview==='boolean'&&
            typeof row.intent==='string'&&result.topics.some((t:{id:string})=>t.id===row.topicId);
        }))throw Error('Invalid Aimian conversation response');
      return result as Analysis;
    },
  };
}

// Authorize evidence against the original event indices, never against an AI-provided identity.
export function verifyEvidence(item:Evidence,analysis:Analysis){
  const request=analysis.messages[(item.request??0)-1];
  const answer=analysis.messages[(item.source??0)-1];
  const revoked=answer&&analysis.messages.some(row=>row.source>answer.source&&row.topicId===answer.topicId&&
    (row.intent==='decline'||row.intent==='cancel')&&row.speaker===answer.speaker);
  const valid=request&&answer&&request.topicId===answer.topicId&&
    analysis.topics.find(t=>t.id===request.topicId)?.status!=='cancelled'&&!request.needsReview&&!answer.needsReview&&
    !revoked&&((item.decision==='accepted'&&answer.intent==='accept')||
      (item.decision==='assigned'&&answer.intent==='request'));
  if(!valid){
    item.assignee='';
    item.decision='uncertain';
    item.needsReview=true;
  }
}

export function topicInvitation(entry:Evidence,analysis:Analysis,turns:Turn[]){
  if(!entry.shared)return;
  const start=(entry.request??0)-1;
  const link=analysis.messages[start];
  const host=turns[start]?.sender;
  const people=new Set<string>();
  if(link&&!link.needsReview&&host){
    people.add(host);
    for(const row of analysis.messages.slice(start+1)){
      const who=turns[row.source-1]?.sender;
      if(!who||row.topicId!==link.topicId)continue;
      if(row.intent==='accept'&&!row.needsReview)people.add(who);
      if(row.intent==='decline'||row.intent==='cancel')people.delete(who);
    }
  }
  return {host,people:[...people],accepted:!!host&&people.has(host)&&people.size>1};
}

// Probe a rolling upgrade without sending chat content. A missing route means an older Aimian.
export function capabilities(ai:AiConfig){
  let cached:{until:number;value:{analysis:boolean;native:boolean}}|undefined;
  return async ()=>{
    if(cached&&cached.until>Date.now())return cached.value;
    const url=ai.baseUrl+'/v1/conversations/capabilities?assistantId='+encodeURIComponent(ai.assistantId);
    const response=await fetch(url,{headers:{'X-Aimian-Api-Key':ai.apiKey},redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!response.ok&&response.status!==404)throw Error('Aimian capabilities HTTP '+response.status);
    const info=response.ok?await response.json():{};
    const value={analysis:info.analysis===true,native:info.analysis===true&&info.namespaces?.includes('Taskflow')===true};
    cached={value,until:Date.now()+60000};
    return value;
  };
}

// A volunteer is not an owner. Preserve an explicit, quoted task even if the projection omitted it.
export function reconcilePending(items:(Evidence & {title:string;due:string})[],analysis:Analysis,turns:Turn[]){
  for(const action of analysis.pendingActions??[]){
    const request=analysis.messages[action.source-1];
    if(!request||request.topicId!==action.topicId||request.needsReview||
      !turns[action.source-1]?.text.includes(action.title)||!action.title.trim()||
      !analysis.topics.some(t=>t.id===action.topicId&&t.status==='pending_confirmation'))continue;
    const existing=items.find(i=>i.request===action.source || i.title===action.title);
    if(!existing&&items.length<12)items.push({title:action.title,request:action.source,due:'',needsReview:true,decision:'uncertain'});
  }
  for(const item of items)verifyEvidence(item,analysis);
}
