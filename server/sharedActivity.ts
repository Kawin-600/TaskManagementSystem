import {createHash} from 'node:crypto';
import type {Collection} from 'mongodb';
import type {Item} from './checklist';
import type {Turn,Roster,Evidence} from './checklistAssignment';
import type {User} from '../src/types/models';

export const PLAN_WINDOW=200;
export const activityPrompt=`
ห้ามใช้เวลาหรือวันที่ เช่น “5 โมง” เป็นชื่อ Module หรือ Feature ให้เก็บเฉพาะใน due เท่านั้น
กิจกรรมทั่วไปที่ไปด้วยกัน เช่น นัดเล่นน้ำ กินข้าว ดูหนัง ให้สร้างรายการเดียว ใส่ shared:true และ request เป็นเลขข้อความชวนจริง ชื่อกิจกรรมเช่น ไปเล่นน้ำ ไม่ใส่เวลาในชื่อ ไม่ใส่ module หรือ feature ห้ามส่งเข้า projectDraft หรือชีต
ให้แยกกิจกรรมร่วมออกจากการฝากซื้อของหรือมอบหมายงาน ผู้ชวนที่ตั้งใจไปด้วยและผู้ที่ตอบตกลงเท่านั้นจึงเข้าร่วม ห้ามนับคนที่ปฏิเสธ ไม่ตอบ หรือตอบอีกเรื่อง หากผู้ชวนประกาศเลื่อนนัดเดิม ให้ใช้ updates rescheduled พร้อมชื่อเดิมและเวลานัดใหม่ ห้ามเพิ่มกิจกรรมซ้ำ`;

type Activity=Evidence & {title:string;due:string};
const key=(s:string)=>s.trim().toLowerCase().replace(/[\s,!.?？]+/g,'');
const recreation=/^(?:นัด)?(?:ไป)?(?:เล่นน้ำ|กินข้าว|ดูหนัง|เที่ยว|วิ่ง|เตะบอล|ว่ายน้ำ|เล่นบอล|ปั่นจักรยาน|ทานข้าว|ออกกำลังกาย)(?:กัน|ด้วยกัน)?$/;
const timeLabel=/^(?:วันนี้|พรุ่งนี้|มะรืน)?(?:ตอน|เวลา|ประมาณ|ช่วง)?(?:\d{1,2}[:.]\d{2}(?:น)?|(?:ตี|บ่าย)?(?:\d{1,2}|หนึ่ง|สอง|สาม|สี่|ห้า|หก|เจ็ด|แปด|เก้า|สิบ)(?:โมง|ทุ่ม|น)(?:เช้า|เย็น)?(?:ครึ่ง|\d+นาที)?|บ่าย(?:\d+|สอง|สาม|สี่|ห้า)?|เย็น|เช้า|ค่ำ|เที่ยง|วันนี้|พรุ่งนี้|มะรืน)$/;
export function cleanActivityFields<T extends {title:string;module?:string;feature?:string;shared?:boolean}>(item:T){
  if(timeLabel.test(key(item.module||''))||recreation.test(key(item.title))){
    delete item.module;
    delete item.feature;
  }else if(timeLabel.test(key(item.feature||'')))delete item.feature;
  return item;
}
const decline=/ไม่ไป|ไม่ว่าง|ไปไม่ได้|ไม่สะดวก|ขอผ่าน|ถอนตัว|ไม่เอา|ไม่แน่|ไว้ก่อน|ดูก่อน|ยกเลิก|ติดธุระ|อาจจะ|ขอคิด|ยังไม่รู้|เปลี่ยนใจ/;
const yes=/^(?:ผม|ฉัน|เรา|หนู|ขอ|งั้น|เดี๋ยวผม)*(?:ไป(?:ด้วย|เหมือนกัน|เช่นกัน|แน่นอน|อยู่แล้ว)?|ร่วมด้วย|เข้าร่วม|เอาด้วย|ด้วยคน|ไปด้วยคน|ไปกัน|ไปเลย|ตกลง|โอเค|ok|ได้|ได้เลย)(?:นะ|ครับ|ค่ะ|คับ|จ้า|ด้วย|ครับผม|นะคะ|นะครับ)*$/;
const attendanceQuestion=/^ใคร(?:จะ)?(?:ไป|มา|ร่วม)(?:ด้วย)?(?:บ้าง|มั่ง)(?:ๆ|ครับ|ค่ะ|นะ)*$/;
export function reconcileMeal(items:Activity[],turns:Turn[]){
  const invites=turns.flatMap((t,index)=>{
    const title=/^(?:ไป)?((?:กิน|ทาน)[^?？!]{1,45}?)กัน(?:ไหม|มั้ย|นะ|เถอะ|ครับ|ค่ะ|ๆ|[! ?？])*$/u.exec(t.text.trim())?.[1];
    if(!title||!t.sender||/ไม่|อยาก|ยกเลิก|เลื่อน|กี่โมง|วันนี้|พรุ่งนี้|โมง|ทุ่ม|\d/.test(title))return [];
    return [{title,index}];
  });
  if(invites.length!==1)return;
  const {title,index}=invites[0];
  const next=turns[index+1];
  if(!next||next.sender!==turns[index].sender||!attendanceQuestion.test(key(next.text)))return;
  const match=items.filter(i=>/^(?:นัด)?(?:ไป)?(?:กิน|ทาน)/.test(key(i.title))&&
    (i.request===index+1||i.request===index+2||i.request===index+3||!i.request||i.source===index+3));
  if(match.length>1)return;
  const entry:Activity={title,request:index+1,shared:true,due:match[0]?.due||'',plannedDay:match[0]?.plannedDay};
  if(!invitation(entry,turns)?.accepted)return;
  if(match.length)items.splice(items.indexOf(match[0]),1,entry);
  else items.push(entry);
  return title;
}

export function invitation(entry:Activity,turns:Turn[],signals?:{intent?:string}[]){
  if(entry.module||entry.feature)return;
  const title=key(entry.title).replace(/^(?:นัด)?ไป/,'').replace(/(?:ด้วย)?กัน$/,'');
  const match=(t:Turn)=>title.length>=2&&key(t.text).includes(title)&&
    (/กัน(?:ไหม|มั้ย|นะ|เถอะ|ดีไหม|ครับ|ค่ะ|พรุ่งนี้|ตอน|วันนี้|บ่าย|\d|$)|ใคร.*(?:ไป|ร่วม)|ชวน|ไปด้วยกัน|ไป.+(?:ไหม|มั้ย|ปะ|ป่ะ|มะ)/.test(key(t.text))||entry.shared&&/นัด/.test(t.text))&&
    !/ฝาก|มอบหมาย|รับผิดชอบ|เลื่อน|ยกเลิก|ช่วยทำ|ช่วยซื้อ/.test(t.text);
  const index=(entry.request??1)-1;
  const source=turns[index]&&match(turns[index])?index:turns.findIndex(match);
  if(source<0||(!entry.shared&&!recreation.test(title)))return;
  const invite=turns[source];
  const people=new Set<string>();
  let hostDeclined=false;
  for(let i=source+1;i<turns.length;i++){
    const t=turns[i];
    const text=key(t.text);
    if(!t.sender)continue;
    if(/^(?:แล้ว)?(?:ไป)?(?:ที่ไหน|ตรงไหน|กี่โมง|เจอที่ไหน|ที่เดิม|เวลาเดิม)(?:กัน|นะ|ครับ|ค่ะ|เหรอ|หรอ)*$/.test(text))continue;
    if(t.sender===invite.sender&&attendanceQuestion.test(text))continue;
    if(decline.test(text)||signals?.[i]?.intent==='decline'){people.delete(t.sender);if(t.sender===invite.sender)hostDeclined=true;continue;}
    const repeatsTitle=text.includes(title)&&yes.test(text.replace(title,''));
    const shortYes=/^(?:ไป|เอา|ได้)(?:ดิ|สิ|เลย|ด้วย|ๆ|จัดไป|ค้าบ|คับ|ครับ|ค่ะ)+$/.test(text);
    if((!yes.test(text)&&!repeatsTitle&&!shortYes)||/[?？]|ไหม|มั้ย/.test(t.text))break;
    if(t.sender!==invite.sender)people.add(t.sender);
  }
  const accepted=people.size>0;
  const host=invite.sender;
  const going=host&&!decline.test(invite.text)&&/^(?:กิน|ทาน).+กัน|ไป.+(?:กัน|ไหม|มั้ย|ปะ|ป่ะ|มะ)|เราไป|ผมไป|ฉันไป|นัด.*กัน|กันไหม|กันมั้ย|ไปด้วยกัน/.test(key(invite.text));
  if(going&&!hostDeclined)people.add(host);
  return {host,people:[...people],accepted};
}

const digest=(...values:string[])=>createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0,24);
export async function saveActivity(records:Collection<Item>,target:Pick<Item,'platform'|'chat'|'group'>,scope:string,
  entry:Activity,invite:NonNullable<ReturnType<typeof invitation>>,roster:Roster,users:User[],lookup:(id:string)=>Promise<string|null>){
  const host=invite.host&&await lookup(invite.host);
  const sharedId=digest(scope,invite.host||'',key(entry.title),entry.due||entry.plannedDay||new Date(Date.now()+7*3600000).toISOString().slice(0,10));
  const seen=new Set<string>();
  const saved:Item[]=[];
  let missing=0;
  for(const recipient of invite.people){
    const owner=await lookup(recipient);
    const user=users.find(u=>u.id===owner);
    if(!user||!owner||!roster.members.some(m=>m.id===recipient)){missing++;continue;}
    if(seen.has(owner))continue;
    seen.add(owner);
    const _id=digest(sharedId,owner);
    const row=await records.findOneAndUpdate({_id},{$setOnInsert:{
      ...target,scope,sharedId,...(host?{host}:{}),title:entry.title,due:entry.due,
      ...(entry.plannedDay?{plannedDay:entry.plannedDay}:{}),
      ...(entry.due?{next:Date.parse(entry.due+':00+07:00')}:{}),
      owner,ownerName:user.name,recipient,createdAt:Date.now(),done:false,
    }},{upsert:true,returnDocument:'after'});
    if(row&&!row.done)saved.push(row);
  }
  return {saved,missing};
}

// Keep one group menu number while mapping each member to their own private record.
export function sharedMenu(items:Item[]){
  const groups=new Map<string,Item>();
  const out:Item[]=[];
  for(const item of items){
    if(!item.sharedId||!item.owner){out.push(item);continue;}
    let group=groups.get(item.sharedId);
    if(!group){
      group={...item,participants:[]};
      groups.set(item.sharedId,group);
      out.push(group);
    }
    if(!group.participants!.some(p=>p.owner===item.owner))
      group.participants!.push({owner:item.owner,id:item._id,name:item.ownerName||'สมาชิก'});
  }
  return out;
}
export function personalRow(item:Item,user:string){
  if(!item.participants)return item;
  const person=item.participants.find(p=>p.owner===user);
  return person?{...item,owner:user,_id:person.id}:undefined;
}
