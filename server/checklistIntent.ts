import {hasThaiTime,thaiDeadline} from './thaiTime';
import type { SheetTaskRow } from './sheetGrid';

export type WorkRef=Pick<SheetTaskRow,'project'|'ref'|'title'|'module'|'feature'>;
export type Reminder={title:string;due:string;work?:WorkRef;repeatDays?:number};
export const privatePrompt=`
แชตส่วนตัว ให้จำแนก intent ระดับบนสุดเป็น reminder, question, update, project, clarify หรือ chat
เฉพาะ reminder เท่านั้นที่มี items คำสั่งจด ความตั้งใจชัดเจน หรือนัดหมาย เช่น พรุ่งนี้ส่งรายงานตอน 7 โมง ให้ตั้งเตือน 07:00 พรุ่งนี้ โดยไม่แก้กำหนดส่งของชีต
แต่ละ item ให้เพิ่ม lookup เป็นชื่อเนื้องานสั้นตามต้นฉบับโดยตัดวันเวลา คำว่าเตือน ชื่อโครงการออก และ confidence ตัวเลข 0-100 ความมั่นใจว่าเป็นคำสั่งเตือนจริง
ถ้าไม่ชัดใส่ clarification เป็นคำถามสั้นๆ ห้ามเดาชื่อคน วันที่หรือเวลากรณีกำกวม ถ้าไม่ระบุเลย due ว่าง
ตัวอย่าง ทำฐานข้อมูล lookup ฐานข้อมูล, ส่งรายงานโครงการระบบจองห้องประชุม lookup ส่งรายงาน
ทุกวันหรือทุกวันจันทร์ ให้ due เป็นครั้งแรกที่ยังไม่ถึง ตามเวลาไทย ช่วงเย็น 18:00 ทุ่มครึ่ง 19:30 บ่ายสองครึ่ง 14:30
อยากกินกาแฟ ถ้ามีเวลาอาจไปซื้อของ เมื่อวานทำแล้ว วันนี้หยุดไหม ไม่ใช่การเตือน
การเปลี่ยนเจ้าของ เปลี่ยนกำหนดส่ง แจ้งความคืบหน้าหรือเสร็จแล้วเป็น update ถามสถานะเป็น question โครงการใหม่เป็น project ห้ามสร้างงานซ้ำ
`;

export function privateRequest(text:string){
  if(/^(?:ช่วย)?(?:เตือน|จดไว้|สร้างเช็กลิสต์)/.test(text)&&!/ไม่ต้องเตือน|ยกเลิก/.test(text))return true;
  if(!text||text.startsWith('/')||/^(?:ถ้า|สมมติ|อยาก|น่าจะ|อาจจะ|ไม่ต้อง|ยกเลิก|เมื่อวาน)|[?？]|(?:ไหม|มั้ย|หรือเปล่า|หรือยัง|ถึงไหน|อะไรบ้าง|กี่โมง|เสร็จแล้ว|เรียบร้อยแล้ว|ทำไปแล้ว|เลื่อนไป|เปลี่ยนกำหนด|ไม่ต้องเตือน)/.test(text))return false;
  return /เตือน|จดไว้|สร้างเช็กลิสต์|อย่าลืม|นัดหมาย/.test(text) ||
    ((hasThaiTime(text)||/พรุ่งนี้|มะรืน|วันนี้|ทุกวัน|ตอนเย็น|ตอนเช้า|บ่าย|ทุ่ม|โมง|เที่ยง|วัน(?:จันทร์|อังคาร|พุธ|พฤหัส|ศุกร์|เสาร์|อาทิตย์)|\d+:\d\d|อีก\s*(?:ครึ่ง|\d+)|ภายใน\s*\d+/.test(text))&&
    /ส่ง|ซื้อ|ทำ|ไป|ประชุม|ตรวจ|ตื่น|กิน|จ่าย|ออกกำลัง|นัด|โทร|รับ|ติดต่อ|ล้าง|อ่าน|เขียน|เข้าพบ|เตรียม|ทดสอบ/.test(text));
}

const norm=(s:string)=>s.toLowerCase().replace(/ส่งราย(?=ตอน|\s|$)/g,'ส่งรายงาน').replace(/ฐานข้อมูล/g,'database').replace(/(?:ระบบ)?เข้าสู่ระบบ|ระบบlogin/g,'login').replace(/[\s.,_\-/]/g,'');
const core=(s:string)=>norm(s).replace(/^(?:ช่วย)?(?:เตือน(?:ฉัน|ผม|เรา)?)?(?:ให้)?(?:ไป)?(?:ทำ|พัฒนา|จัดทำ|ตรวจสอบ|ตรวจ|แก้ไข)?/,'');
export function candidates(title:string, input:string, rows:SheetTaskRow[], lookup?:string){
  const raw=norm(input);
  const query=core(lookup && raw.includes(norm(lookup))?lookup:title);
  if(query.length<3||/^(?:รายงาน|งาน|ระบบ|เอกสาร|ข้อมูล)$/.test(query)&&!raw.includes(query))return [];
  const named=rows.filter(r=>norm(r.project).length>=3&&raw.includes(norm(r.project)));
  const pool=named.length?named:rows;
  if(!named.length&&/โครงการ|โปรเจ[คก]/.test(input))return [];
  return pool.flatMap(r=>{
    if(r.status==='completed')return [];
    const name=core(r.title);
    const exact=name===query && raw.includes(query);
    const related=exact||[name,core(r.feature),core(r.module)].some(n=>n.length>=3&&(query.includes(n)||n.includes(query)));
    if(!related)return [];
    const {ref,project,title,module,feature}=r;
    return [{work:{ref,project,title,module,feature},exact}];
  });
}

export function timing(input:string,at:string,items:Reminder[]){
  const base=Date.parse(at+':00Z');
  if(!Number.isFinite(base))return;
  const relative=[...input.matchAll(/(?:อีก|ภายใน)\s*(ครึ่ง|\d{1,3})\s*(นาที|ชั่วโมง)/g)];
  const clocks=[...input.matchAll(/บ่าย\s*([1-5]|สอง|สาม|สี่|ห้า)?\s*(ครึ่ง)?|(?:([1-9]|1[0-2])\s*โมง\s*(เช้า|เย็น)?\s*(ครึ่ง)?)|([1-5])?\s*ทุ่ม\s*(ครึ่ง)?|([01]?\d|2[0-3]):([0-5]\d)/g)];
  const day=base+(/มะรืน/.test(input)?2:/พรุ่งนี้/.test(input)?1:0)*86400000;
  if(relative.length===1&&!clocks.length&&!/พรุ่งนี้|มะรืน|ก่อน|ล่วงหน้า/.test(input)){
    const [,n,unit]=relative[0];
    const mins=n==='ครึ่ง'?30:Number(n)*(unit==='นาที'?1:60);
    if(mins>0)for(const item of items)item.due=new Date(base+mins*60000).toISOString().slice(0,16);
  }
  if(clocks.length===1&&!relative.length&&!/วันที่|วัน(?:จันทร์|อังคาร|พุธ|พฤหัส|ศุกร์|เสาร์|อาทิตย์)|สัปดาห์|เดือน|ปีหน้า|\d+[/.-]\d+|ก่อน|ล่วงหน้า|\d\s*โมง\s*\d|(?:วันนี้.*พรุ่งนี้|พรุ่งนี้.*วันนี้)/.test(input)){
    const m=clocks[0];
    const thai:Record<string,number>={สอง:2,สาม:3,สี่:4,ห้า:5};
    const h=m[8]?Number(m[8]):m[3]?Number(m[3])+(m[4]==='เย็น'&&Number(m[3])<12?12:0):
      m[0].includes('ทุ่ม')?18+Number(m[6]||1):12+(thai[m[1]]||Number(m[1]||1));
    const time=String(h).padStart(2,'0')+':'+(m[9]||((m[2]||m[5]||m[7])?'30':'00'));
    const date=new Date(day).toISOString().slice(0,10);
    for(const item of items){
      const dayHint=/วันนี้|พรุ่งนี้|มะรืน/.test(input)?date:item.due.slice(0,10)||date;
      if(!m[3]||m[4]||Number(m[3])>=6)item.due=dayHint+'T'+time;
    }
  }
  const thai=thaiDeadline(input,at);
  if(thai)for(const item of items)item.due=thai;
  const repeat=/ทุกวัน(จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์|อาทิตย์)?/.exec(input);
  if(repeat&&items.length===1&&items[0].due){
    const item=items[0];
    const weekday=repeat[1]&&['อาทิตย์','จันทร์','อังคาร','พุธ','พฤหัส','ศุกร์','เสาร์'].indexOf(repeat[1].replace('บดี',''));
    let date=new Date(at.slice(0,10)+item.due.slice(10)+':00Z');
    if(weekday!==undefined)date.setUTCDate(date.getUTCDate()+(Number(weekday)-date.getUTCDay()+7)%7);
    item.repeatDays=weekday===undefined?1:7;
    if(date.getTime()<=base)date.setUTCDate(date.getUTCDate()+item.repeatDays);
    item.due=date.toISOString().slice(0,16);
  }
}
