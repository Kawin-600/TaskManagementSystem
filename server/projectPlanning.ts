import {cleanActivityFields} from './sharedActivity';
import type {Turn,Evidence} from './checklistAssignment';

type Work=Evidence & {title:string;due:string;needsReview?:boolean};
const norm=(s:string)=>s.toLowerCase().replace(/[\s.,，/]+/g,'');
const volunteers=/(?:ผม|ฉัน|เรา|หนู|เดี๋ยว).*(?:รับผิดชอบ|รับเอง|ทำ.*เอง|จัดการเอง|ดูแล|ผมเอง|ฉันเอง)|(?:ที่เหลือ|ตอนเหลือ).*(?:เอง|รับ)/;
export function splitTasks(title:string){
  const parts=title.split(/(?:\s+|,|，|\/|และ)+/).filter(Boolean);
  if(parts.length>1 && parts.every(t=>['ผู้ใช้ทั่วไป','เจ้าหน้าที่','ผู้บริหาร','ผู้ดูแลระบบ'].includes(t)))return [...new Set(parts)];
  if(/^(?:database|ฐานข้อมูล)(?:\s|,|\/|และ)+api$/i.test(title))return ['Database','API'];
  return [title];
}
export function taskFeature(module:string,title:string,feature:string){
  if(feature && norm(feature)!==norm(module) && norm(feature)!==norm(title))return feature;
  if(/^(user\s*password|username\s*password)$/i.test(title))return 'การเข้าสู่ระบบ';
  if(/^(database|ฐานข้อมูล)$/i.test(title))return 'ฐานข้อมูล';
  if(/^api$/i.test(title))return 'เชื่อมต่อข้อมูล';
  if(/สิทธิ/.test(module))return 'ระดับผู้ใช้งาน';
  return '';
}
const moduleKey=(s:string)=>norm(s).replace(/^ระบบ/,'').replace(/สิทธิ์/g,'สิทธิ');
const timed=/(?:\d{1,2}[:.]\d{2}|โมง|ทุ่ม|ครึ่งชั่วโมง|นาที|ชั่วโมง|ตอนเช้า|ตอนสาย|เที่ยง|บ่าย|เย็น|ค่ำ|ก่อนนอน|ตี\s*\d|เดี๋ยวนี้|ตอนนี้|ทันที)/;
const remaining=/(?:อีก\s*(\d+)\s*(งาน|ส่วน|โมดูล|module|ข้อ|task)|ที่เหลือ|ส่วนเหลือ|ตอนเหลือ)/i;
const rejects=/(?:ไม่รับ|ไม่ทำ|ไม่ว่าง|รับไม่ได้|ไม่ได้รับ|ไม่สะดวก|ใคร|ไหม|มั้ย|หรือเปล่า|[?？])/;
function inferModule(title:string,turns:Turn[]){
  for(const t of turns){
    const m=/^(?:เรื่อง\s*)?(.{2,50}?)\s*(?:มันจะมี|จะมีงานย่อยคือ|จะมี|มีงานย่อยคือ|ประกอบด้วย|มี)\s*(.+)$/.exec(t.text.trim());
    if(m&&norm(m[2]).includes(norm(title))&&!volunteers.test(t.text))return m[1].trim();
  }
  return '';
}
export function reviewAssignments(items:Work[],turns:Turn[],draft?:unknown):Work[]{
  const candidate=(draft as {tasks?:unknown})?.tasks;
  const hierarchy=Array.isArray(candidate)?candidate.filter(t=>typeof t?.title==='string'):[];
  const expanded=items.flatMap(i=>splitTasks(i.title).map(title=>{
    const row=hierarchy.find(t=>splitTasks(t.title).some(s=>norm(s)===norm(title)));
    const module=i.module||(typeof row?.module==='string'?row.module.trim().slice(0,120):'')||inferModule(title,turns);
    const feature=taskFeature(module,title,i.feature||(typeof row?.feature==='string'?row.feature.trim().slice(0,120):''));
    const due=turns.some(t=>t.at===i.due)&&!turns.some(t=>timed.test(t.text))?'':i.due;
    return cleanActivityFields({...i,title,due,...(module?{module,feature}:{})});
  }));
  const claims=turns.map((t,j)=>({...t,n:j+1})).filter(t=>t.sender&&volunteers.test(t.text)&&!rejects.test(t.text));
  const people=new Set(claims.map(t=>t.sender));
  const modules=new Set(expanded.map(i=>moduleKey(i.module||'')).filter(Boolean));
  if(!modules.size&&(expanded.length<2||people.size<2))return expanded;
  const hold=(i:Work):Work=>({...i,decision:'uncertain',assignee:'',needsReview:true});
  const accept=(i:Work,t:typeof claims[number]):Work=>({
    ...i,request:i.request&&i.request<=t.n?i.request:t.n,source:t.n,quote:t.text,
    assignee:'self',decision:'accepted',needsReview:false,
  });
  const explicit=expanded.map(i=>{
    const source=turns[(i.source??0)-1];
    const module=moduleKey(i.module||'');
    const mentions=(s:string,word:string)=>word.length>=2&&norm(s).replace(/สิทธิ์/g,'สิทธิ').includes(word);
    const scoped=claims.filter(t=>!remaining.test(t.text)&&(!i.request||t.n>=i.request||
      turns.slice(0,t.n).some(x=>mentions(x.text,norm(i.title)))));
    const direct=scoped.filter(t=>mentions(t.text,norm(i.title)));
    const feature=scoped.filter(t=>mentions(t.text,norm(i.feature||'')));
    const byModule=scoped.filter(t=>mentions(t.text,module)&&!expanded.some(other=>
      other.module===i.module&&other.title!==i.title&&mentions(t.text,norm(other.title))));
    const matches=direct.length?direct:feature.length?feature:byModule;
    if(!matches.length&&source?.sender&&i.assignee==='self'&&i.decision==='accepted'&&i.quote?.trim()===source.text.trim()
      &&!rejects.test(source.text)&&!remaining.test(source.text)&&mentions(source.text,norm(i.title)))return i;
    if(i.decision==='assigned'&&i.assignee&&source?.text.trim()===i.quote?.trim()&&source.text.includes(i.assignee)
      &&(mentions(source.text,norm(i.title))||mentions(source.text,module)))return i;
    if(matches.length)return new Set(matches.map(t=>t.sender)).size===1?accept(i,matches[0]):hold(i);
    if(people.size<2&&!claims.some(t=>remaining.test(t.text)))return i;
    return hold(i);
  });
  const restClaims=claims.filter(t=>remaining.test(t.text));
  if(restClaims.length!==1||!modules.size||expanded.some(i=>!i.module))return explicit;
  const last=restClaims[0];
  const unclaimed=explicit.filter(i=>i.needsReview);
  const resolved=explicit.filter(i=>!i.needsReview);
  if(!resolved.length||resolved.some(i=>!i.source||i.source>=last.n)||unclaimed.some(i=>resolved.some(r=>moduleKey(r.module!)===moduleKey(i.module!))))return explicit;
  const count=new Set(unclaimed.map(i=>moduleKey(i.module!))).size;
  const match=remaining.exec(last.text)!;
  const declared=turns.map(t=>/(\d+)\s*(?:ส่วนหลัก|ส่วน|โมดูล|modules?)/i.exec(t.text)).find(Boolean);
  if(declared&&Number(declared[1])!==modules.size)return explicit;
  if(match[1]&&Number(match[1])!==(/^(ข้อ|task)$/i.test(match[2])?unclaimed.length:count))return explicit;
  if(!declared&&!unclaimed.every(i=>turns.slice(0,last.n-1).some(t=>norm(t.text).includes(norm(i.title)))))return explicit;
  if(unclaimed.some(i=>claims.some(t=>t.n!==last.n&&
      (norm(t.text).includes(norm(i.title))||norm(t.text).replace(/สิทธิ์/g,'สิทธิ').includes(moduleKey(i.module!))))))return explicit;
  return explicit.map(i=>i.needsReview?accept(i,last):i);
}

// Recover explicit work breakdowns when the model returns a summary without tasks.
export function projectOutline(turns:Turn[]){
  const clean=(text:string)=>text.normalize('NFKC').replace(/\p{Cf}/gu,'').replace(/\s+/g,' ').trim();
  const announcements=turns.flatMap((t,i)=>{
    const text=clean(t.text);
    const name=/^(?:มี|แจ้ง|เริ่ม)?(?:งาน|โครงการ|โปรเจกต์|โปรเจค)\s*ใหม่[^?？]{0,50}?(ระบบ[^?？]{2,100})$/.exec(text)?.[1];
    return name&&!/ยกเลิก|ไม่ต้อง|ไหม|หรือเปล่า/.test(text)?[{t,i,name}]:[];
  });
  if(!announcements.length||new Set(announcements.map(a=>norm(a.name))).size!==1)return;
  const {t,i,name}=announcements[0];
  const after=turns.slice(i+1);
  if(!t.sender||after.some(x=>/ยกเลิก|ไม่ต้อง|เลิกทำ|พักไว้ก่อน/.test(x.text)))return;
  const declaration=after.find(x=>x.sender===t.sender&&/(?:แบ่ง|ประกอบ|ส่วนหลัก|โมดูล|module)/i.test(x.text)&&/\d/.test(x.text));
  if(!declaration)return;
  const listed=moduleKey(clean(declaration.text));
  const tasks:Work[]=[];
  const seen=new Set<string>();
  for(const [j,line] of after.entries()){
    if(!line.sender||line===declaration||/[?？]|ไหม|หรือเปล่า|รับผิดชอบ|เสร็จแล้ว/.test(line.text)||timed.test(line.text))continue;
    const match=/^(?:เรื่อง|ส่วน|โมดูล|module)?\s*(.{2,50}?)\s*(?:มันจะมี|จะมี|ประกอบด้วย|มี|[:：])\s*(?:งาน?ย่อย\s*)?(?:คือ|ได้แก่|[:：])?\s*(.+)$/i.exec(clean(line.text));
    if(!match)continue;
    const module=match[1].trim();
    if(!moduleKey(module)||!listed.includes(moduleKey(module)))continue;
    for(const title of splitTasks(match[2].trim()).flatMap(s=>s.split(/\s+และ\s+|[,，]/)).map(s=>s.trim())){
      if(!title||title.length>100||seen.has(norm(title))||/^[=+@-]/.test(title))continue;
      seen.add(norm(title));
      tasks.push({title,module,feature:taskFeature(module,title,''),request:i+j+2,due:'',decision:'uncertain',needsReview:true});
    }
  }
  const count=Number(declaration.text.match(/(\d+)\s*(?:ส่วน|โมดูล|module)/i)?.[1]);
  if(!tasks.length||tasks.length>12)return;
  const partial=Number.isFinite(count)&&new Set(tasks.map(x=>moduleKey(x.module!))).size!==count;
  return {name,quote:t.text,source:i+1,tasks,partial};
}

// A short announcement may span two turns without a numbered module list.
export function splitAnnouncement(turns:Turn[]){
  const markers=turns.flatMap((t,i)=>/^(?:มี|แจ้ง|เริ่ม)?(?:งาน|โครงการ|โปรเจกต์|โปรเจค)ใหม่(?:เข้ามา)?(?:นะ|ครับ|ค่ะ|ทุกคน|ทีม|แล้ว|จ้า|[! ])*$/.test(t.text.trim())?[i]:[]);
  if(markers.length!==1)return;
  const i=markers[0],author=turns[i].sender,nameTurn=turns[i+1];
  if(!author||nameTurn?.sender!==author)return;
  const name=nameTurn.text.trim();
  if(!/^ระบบ[^?？\n]{2,95}$/.test(name)||/ไหม|หรือเปล่า|ไม่ต้อง|ยกเลิก/.test(name))return;
  const tail=turns.slice(i+2);
  if(tail.some(t=>/ยกเลิก|ไม่ต้อง|พักไว้|โครงการใหม่|โปรเจคใหม่/.test(t.text)))return;
  const task=tail[0];
  if(task?.sender!==author||!/(ต้อง|ให้ทำ|ช่วย|จัดทำ|พัฒนา|เก็บ|รวบรวม|ปรับปรุง)/.test(task.text)||/[?？]|ไหม|ใครว่าง/.test(task.text))return;
  return {name,quote:nameTurn.text,source:i+2,request:i+3};
}

export function availabilityCandidate(turns:Turn[]){
  const candidates=turns.flatMap((t,i)=>{
    if(!t.sender||!/(?:ใครว่าง|ใครพอว่าง|ใครสะดวก)/.test(t.text))return [];
    const reply=turns[i+1],ack=turns[i+2];
    if(!reply?.sender||reply.sender===t.sender||ack?.sender!==t.sender)return [];
    const compact=(s:string)=>s.replace(/[ !.]/g,'');
    if(!/^(?:ผม|ฉัน|เรา|หนู)?(?:พอ)?ว่าง(?:พอดี|อยู่)?(?:ครับ|ค่ะ|นะ|จ้า)*$/.test(compact(reply.text))||
      !/^(?:ตามนั้น|โอเค|ตกลง|โอเคตามนั้น)(?:ครับ|ค่ะ|นะ)*$/.test(compact(ack.text)))return [];
    if(turns.slice(i+3).some(x=>x.sender===reply.sender&&/ไม่ว่าง|ไม่รับ|ติดธุระ/.test(x.text)))return [];
    return [{sender:reply.sender,question:i+1}];
  });
  return candidates.length===1?candidates[0]:undefined;
}
