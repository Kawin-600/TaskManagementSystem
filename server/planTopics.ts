import {hasThaiTime} from './thaiTime';
import type {Evidence,Turn} from './checklistAssignment';

export const topicRules = `
กฎ /plan แยกหัวข้อก่อนสรุป
1. แบ่งข้อความเป็นเรื่องย่อย แม้อยู่บรรทัดเดียวกัน ตามรอยแต่ละเรื่องแยกกันตั้งแต่คำชวน คำตอบ ผู้รับผิดชอบ วัน เวลา จนถึงสถานะล่าสุด
2. ใส่ request เป็นเลขข้อความต้นทาง และ topicQuote เป็นส่วนที่คัดตรงจากข้อความนั้นเฉพาะเรื่องนี้ รวมชื่อกิจกรรมและเวลาถ้ามี ห้ามใช้เวลาส่งข้อความ ถ้าไม่มีหลักฐานเวลาในเรื่องนั้นให้ due ว่าง ใช้เวลาร่วมเมื่อบอกว่าครอบคลุมหลายงานจริงเท่านั้น
3. คำตอบสั้น เช่น ok หรือ ได้ ใช้กับเรื่องที่ตอบเท่านั้น ถ้ากำกวมให้ถามใน followUp ห้ามเดาว่ารับทุกงาน
4. นัดหมายที่ตกลงแล้วต้องอยู่ใน Checklist ทั่วไป แยกจากงานโครงการ อย่าสร้างจากความอยากหรือคำถามสั่งอาหารที่ยังไม่มีข้อตกลง
5. บอกว่าเสร็จแล้วให้ลง progress และตรวจงานเดิม ห้ามสร้างเป็นงานค้างใหม่ ห้ามถือว่าเขียนชีตสำเร็จโดยไม่มีผลยืนยัน
6. ระบุ Module และ Feature เฉพาะงานโครงการ ใช้ Task, Module, Feature, Owner และโครงการร่วมกัน ไม่แน่ใจให้ถามเฉพาะข้อมูลที่ขาด ห้ามเปิดเผยข้อมูลจากชีตในกลุ่ม
ตัวอย่าง Gateway เสร็จแล้ว / สั่งข้าวไหม / พรุ่งนี้กวินทำ User Password / นัดไปเล่นน้ำพรุ่งนี้บ่ายสาม / ok
ให้ลง Gateway ใน progress เท่านั้น ไม่สร้างสั่งข้าว เก็บ User Password พรุ่งนี้ไม่ระบุเวลา และไปเล่นน้ำพรุ่งนี้ 15:00 เป็นคนละรายการ ห้ามใช้ ok แต่งตั้งคนไปทำ User Password`;

const compact=(s:string)=>s.toLowerCase().replace(/[\s.,!?，]/g,'');
const clockPattern=/\d{1,2}[:.]\d{2}|โมง|ทุ่ม|นาที|ชั่วโมง|ตอนเช้า|ตอนสาย|เที่ยง|บ่าย|เย็น|ค่ำ|ก่อนนอน|ตี\s*\d|ตอนนี้|ทันที|\d+\s*น\./;
const clock={test:(text:string)=>clockPattern.test(text)||hasThaiTime(text)};
type TopicItem=Evidence & {title:string;due:string};

export function guardTopics(items:TopicItem[],turns:Turn[]){
  return items.filter(item=>{
    const key=compact(item.title).replace(/^(?:ไป|ทำ|พัฒนา)/,'');
    const mentions=(text:string)=>key.length>=3&&compact(text).includes(key);
    const matches=turns.filter(t=>mentions(t.text));
    const claimed=turns[(item.request??1)-1];
    const turn=matches.length===1?matches[0]:claimed;
    if(!turn){item.due='';return true;}
    if(turn!==claimed){
      item.request=turns.indexOf(turn)+1;
      item.decision='uncertain';item.assignee='';item.needsReview=true;
    }
    const own=turn.text.split(/[,，;\n]|(?:ส่วน|แล้วก็|อีกเรื่อง|จากนั้น|และนัด|แต่พรุ่งนี้)/).filter(mentions);
    const quote=item.topicQuote;
    const clause=own.length===1?own[0]:turn.text;
    const text=quote&&turn.text.includes(quote)&&mentions(quote)&&
      (clock.test(quote)||items.some(other=>other!==item&&compact(clause).includes(compact(other.title))))?quote:clause;
    if(mentions(text)&&/(?:เสร็จแล้ว|เสร็จเรียบร้อยแล้ว|เรียบร้อยแล้ว)/.test(text)&&
       !/ยังไม่|ยังไม่ได้|ถ้า|เมื่อ|แล้วให้|ต่อไป|ทำใหม่|แก้ใหม่/.test(text)&&items.filter(i=>compact(text).includes(compact(i.title))).length<=1)return false;
    if(/สั่ง(?:ข้าว|อาหาร)/.test(item.title)&&/ไหม|มั้ย|ดีหรือเปล่า|[?？]/.test(text)&&item.decision!=='accepted'&&item.decision!=='assigned')return false;
    const anotherTime=turns.some(t=>t!==turn&&clock.test(t.text))||text!==turn.text&&clock.test(turn.text);
    const shared=/^(?:วันนี้|พรุ่งนี้|มะรืน)?\s*(?:อีก|ภายใน|เวลา|ตอน)?\s*(?:\d{1,2}[:.]\d{2}|\d+\s*(?:นาที|ชั่วโมง|โมง)|บ่าย|เที่ยง)|ทั้ง(?:สอง|หมด|คู่|\d+)/.test(turn.text);
    if(anotherTime&&!clock.test(text)&&!(shared&&clock.test(turn.text)))item.due='';
    if(!item.due){
      const day=/มะรืน|พรุ่งนี้|วันนี้/.exec(clause)?.[0];
      const base=Date.parse(turn.at+':00Z');
      if(day&&Number.isFinite(base))item.plannedDay=new Date(base+(day==='มะรืน'?2:day==='พรุ่งนี้'?1:0)*86400000).toISOString().slice(0,10);
    }
    if(item.decision==='accepted'&&item.source&&item.request&&item.source>item.request+1&&
       /^(?:ok|โอเค|ได้|ตกลง|ครับ|ค่ะ)(?:ครับ|ค่ะ)?[.!]*$/i.test(item.quote?.trim()??'')&&
       turns.slice(item.request,item.source-1).some(t=>!mentions(t.text)&&/นัด|ส่ง|สั่ง|ไป|ซื้อ|ทำ|ช่วย|ฝาก/.test(t.text))){
      item.decision='uncertain';item.assignee='';item.needsReview=true;
    }
    return true;
  });
}
