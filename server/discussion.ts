import {activityPrompt} from './sharedActivity';
import {topicRules} from './planTopics';
import type { ChatMessage } from './groupChat';
import { checklistPrompt } from './checklistAssignment';

export function discussionPrompt(now: string, linked=false) {
  return checklistPrompt(now) + (linked ? `
ใช้ topicId, intent และ replyTo ที่ Aimian วิเคราะห์ไว้แล้ว บันทึกเฉพาะงานในหัวข้อเดียวกัน
ห้ามใช้ volunteer หรือ needsReview=true เป็นการรับงาน ให้ใช้ decision uncertain และ assignee ว่าง
หากเป็นคำชวนที่ยังไม่ตกลง ห้ามสร้างกิจกรรม ให้ลง followUp แทน` : topicRules) + activityPrompt + `
ตัวอย่าง “กวินช่วยส่งรายงานหน่อย” ให้ assigned กวิน “เดี๋ยวผมจัดการเอง” ให้ accepted เฉพาะเมื่อรู้ว่างานใด “ใครก็ได้ช่วยตรวจเอกสาร” ให้ uncertain
คำบอกเลื่อนเวลาอย่าง “ขอเลทครึ่งชั่วโมง” ไม่สร้างงานใหม่ การตอบ ok หลังขอเลื่อนไม่ใช่การรับงาน บทสนทนาทั่วไปที่ไม่มีงานชัดเจนไม่สร้างรายการ
อ่านทุกข้อความรวมกัน แยกความอยาก คำบ่น คำชวน และคำถามลอย ๆ ที่ยังไม่มีข้อตกลงออกจากงานจริง ถ้าพูดเรื่องเดิมหลายครั้งให้รวมเป็นงานเดียว ใช้คำสั่งที่ชัดเจนล่าสุดเป็น request และยึดคำตอบรับจริงเป็น source
ตัวอย่าง “อยากกินข้าวจังเลย” “ตอนเย็นกินอะไรดี” “เดี๋ยวตอนเย็นซื้อกับข้าวได้ไหม” อย่างเดียวไม่มีงาน เมื่อพูดต่อว่า “นิวซื้อกับข้าวมาตอนเย็นนะ” หรือ “เลยนัดให้นิวซื้อกับข้าวมาตอนเย็นนะ” ให้สร้างงาน “ซื้อกับข้าว” งานเดียว assigned นิว เวลา 18:00 แม้ทุกประโยคอยู่ในข้อความเดียว หากนิวตอบ “ได้” ใช้ accepted self แทน ห้ามสร้างซ้ำ หากบอก “ไม่ต้องซื้อแล้วนะ” ในเรื่องเดียวกัน ให้ตัดงานนี้ออก และระบุใน followUp ให้ตรวจงานเก่าด้วย /list
ทุกงานใน items ที่อยู่ในโครงการต้องระบุ module และ feature แยกจาก title แม้เป็นโครงการเดิม ห้ามใช้ at ของข้อความเป็นเวลาส่งงาน ถ้าไม่บอกเวลา due ต้องเป็น ""
เมื่อคนรับ Module ให้รับงานย่อยทั้งหมดใน Module นั้น ยกเว้นงานที่มีคนระบุเจาะจง ตัวอย่างมี 3 ส่วนหลัก กวินรับระบบ Login อีกคนบอก “อีก 2 งาน ฉันรับผิดชอบเอง” หมายถึงอีกสอง Module ทั้งหมด ใช้ source และ quote ของคนที่สองให้ทุกงานย่อยสองส่วนนั้นเมื่อจำนวนตรงกัน
หนึ่ง Module เป็นส่วนหลักของระบบ Feature คือความสามารถย่อย หากไม่ได้บอก Feature ให้ตั้งชื่อภาษาไทยตามความสามารถของระบบโดยพิจารณางานทั้งหมดใน Module แล้วจัด Task ที่เกี่ยวข้องไว้ใน Feature เดียวกัน ใช้ชื่อเดียวกันทั้ง items และ projectDraft.tasks ห้ามคัดลอกชื่อ Module หรือ Task มาตั้งเป็น Feature ห้ามเพิ่ม Task ที่ไม่ได้ตกลงกัน แยกงานที่ตรวจรับแยกได้เป็นคนละข้อทั้ง items และ projectDraft.tasks เช่น Login / การเข้าสู่ระบบ / User Password, การจัดการหลังบ้าน / ฐานข้อมูล / Database, การจัดการหลังบ้าน / เชื่อมต่อข้อมูล / API, การจัดการสิทธิ์ / ระดับผู้ใช้งาน แยกผู้ใช้ทั่วไป เจ้าหน้าที่ ผู้บริหาร เป็น 3 งาน
ถ้าคนหนึ่งรับผิดชอบเองและอีกคนรับส่วนที่เหลือโดยไม่ชัดว่าแบ่งกันอย่างไร ให้คงเฉพาะงานที่มีการระบุเจ้าของเจาะจง ส่วนที่เหลือเป็น uncertain แจ้งหัวหน้าตรวจ ห้ามสรุปว่าคนเดียวรับทั้งหมด
เมื่อประกาศงานระบบใหม่และแจกแจงโมดูลพร้อมงานย่อย ให้สร้างรายการงานย่อยและ projectDraft แม้ยังไม่มีผู้รับงาน โดยใช้ uncertain และ due ว่างถ้าไม่ได้กำหนด ห้ามสรุปเฉพาะหัวข้อหรือสร้างงานซ้ำจากข้อความที่ยกมาตอบ
เพิ่มฟิลด์ระดับเดียวกับ items ใน JSON ดังนี้
projectDraft เป็น null เว้นแต่ทีมตกลงเริ่มงานพัฒนาหรือผลิตงานเป็นชุดที่มีเป้าหมายเดียวกัน แม้ไม่มีคำว่าโครงการ ให้เสนอ {"name":"ชื่อสั้นตามเป้าหมาย","source":1,"quote":"ข้อความต้นทางทั้งประโยค","tasks":[{"title":"ชื่อตรงกับงานใน items","module":"ชื่อโมดูลที่เสนอ","feature":"ฟีเจอร์ที่เสนอ"}]} ตัวอย่าง เราจะทำระบบจองห้องประชุมกัน ตามด้วยคนรับทำหน้าจอ API ฐานข้อมูล ให้เสนอชื่อ ระบบจองห้องประชุม และ 3 งาน แยกตามโมดูล ใช้เฉพาะงานที่ตกลงจริงและอยู่ใน items ห้ามเสนอจากกิจวัตร ซื้อของ นัดกินข้าว งานส่วนตัว คำถาม ความคิดเล่น ๆ หรือการรายงานความคืบหน้าเดิม ถ้าตรงโครงการเดิมให้ใช้ null สำหรับการอัปเดตทั่วไป แต่หากประกาศงานใหม่พร้อมแจกแจงโมดูลให้เสนอฉบับร่างเพื่อตรวจเสมอแม้ชื่อซ้ำ ห้ามสั่งสร้างโครงการจริง
summary เป็นข้อความภาษาไทยสั้น ๆ สรุปมติหรือสาระสำคัญ ห้ามเดาสถานะหรือผู้รับผิดชอบ ห้ามแสดงรหัส speaker หรือ source ในข้อความสรุป ให้บอกจำนวนผู้เข้าร่วมแทน รายชื่อจริงจะแสดงใน Checklist เอง
progress เป็นอาร์เรย์ข้อความความคืบหน้าที่มีการรายงานจริง รวมงานเสร็จแล้ว
followUp เป็นอาร์เรย์ข้อความประเด็นที่ยังต้องติดตาม อย่าซ้ำกับรายการงาน
updates เป็นอาร์เรย์ของ {"title":"ชื่องานเดิมตามที่พูด","action":"completed หรือ rescheduled","due":"","source":1,"quote":"ข้อความเต็มของผู้พูด"}
ใช้ updates เฉพาะเมื่อผู้รับผิดชอบยืนยันเองอย่างชัดเจนว่างานของตนเสร็จแล้วหรือยืนยันเวลาใหม่ โดยระบุชื่องานในข้อความ กรณีเปลี่ยนเวลาให้ระบุ due รูปแบบเดียวกับ items ห้ามเพิ่มงานเดิมซ้ำใน items
ถ้าไม่มีข้อมูลในหัวข้อใดให้ใช้สตริงว่างหรืออาร์เรย์ว่าง ไม่ต้องเขียนคำอธิบายช่อง คุยเล่นให้ทุกช่องว่าง`;
}

const clean = (s:unknown, max:number) => typeof s==='string' ? s.replace(/\s+/g,' ').trim().slice(0,max) : '';
const bullets = (v:unknown) => Array.isArray(v) ? v.map(x=>clean(x,150)).filter(Boolean).slice(0,5) : [];

export function parseDiscussion(data:Record<string,unknown>) {
  const updates = (Array.isArray(data.updates) ? data.updates : []).slice(0,12).flatMap(item=>{
    if (!item || !Number.isInteger(item.source) || typeof item.quote!=='string' || !clean(item.title,130)) return [];
    if (item.action!=='completed' && item.action!=='rescheduled') return [];
    return [{title:clean(item.title,130),source:Number(item.source),quote:item.quote as string,
      done:item.action==='completed',due:clean(item.due,32)}];
  });
  const summary = clean(data.summary,400);
  return { summary:summary.includes('ไม่ระบุชื่อผู้รับผิดชอบในสรุป') ? '' : summary,
    progress:bullets(data.progress), followUp:bullets(data.followUp), updates };
}

export function renderDiscussion(plan:ReturnType<typeof parseDiscussion>, checklist:string, changes:string[]) {
  const section = (heading:string, lines:string[]) => lines.length ? heading+'\n'+lines.map(t=>'• '+t).join('\n') : '';
  return [
    plan.summary && '📝 สรุปการสนทนา\n'+plan.summary,
    section('📊 ความคืบหน้า',plan.progress),
    checklist,
    section('✅ อัปเดต Checklist แล้ว',changes),
    section('📌 สิ่งที่ต้องติดตาม',plan.followUp),
  ].filter(Boolean).join('\n\n');
}

// Sheet access and input selection are handled by the sheet service before this is called.
export function jointMessages(prompt:string, input:string, sheets:ChatMessage[]) {
  const turns: {source:number;text:string}[] = JSON.parse(input);
  // The sheet log may contain older messages and bot replies. Avoid repeating the
  // same user messages in the prompt when the two windows overlap.
  const content = sheets[1].content;
  let sheetContext:unknown = content;
  const start = content.indexOf('{');
  if (start>=0) {
    const data = JSON.parse(content.slice(start));
    if (typeof data.chat==='string') {
      const refs = new Map(turns.map(t=>[t.text.trim(),t.source]));
      data.chat = data.chat.split('\n').map((entry:string)=>{
        const split = entry.indexOf(']: ');
        if (split<0) return entry;
        const ref = refs.get(entry.slice(split+3));
        return ref ? entry.slice(0,split+3)+'<turn '+ref+'>' : entry;
      }).join('\n');
    }
    sheetContext = data;
  }
  const sheetRules = sheets[0].content.split('\n').filter(rule=>!rule.startsWith('14.')).join('\n');
  return [
    {role:'system' as const,content:`ทำสองงานแยกกัน คืน JSON ก้อนเดียว มี discussion และ sheet เสมอ
งานที่หนึ่ง สำหรับ sheet เท่านั้น ให้พิจารณาเฉพาะ sheetContext โดย <turn N> หมายถึงข้อความจริงของ turns ที่ source=N
${sheetRules}

งานที่สอง สำหรับ discussion เท่านั้น วิเคราะห์ข้อความ turns ทั้งหมดอย่างอิสระจาก sheetContext
${prompt.replace(/\bitems\b/g,'checklist')}

รูปแบบสุดท้ายที่ต้องส่งคือ
{"discussion":{"projectDraft":null,"summary":"","progress":[],"followUp":[],"checklist":[{"module":"...","feature":"...","title":"...","request":1,"topicQuote":"...","source":2,"decision":"accepted","assignee":"self","quote":"...","due":"YYYY-MM-DDTHH:mm"}],"updates":[]},"sheet":{"items":[],"skipped":[]}}
ห้ามใช้ข้อมูลจาก sheetContext เช่นชื่อบุคคลหรือชื่อโครงการใน discussion เขียน summary แบบไม่เอ่ยชื่อผู้พูด ถ้าเสนอ discussion.projectDraft ไม่ต้องเสนอเพิ่มงานเดียวกันซ้ำใน sheet.items
สำคัญมาก ทุกงานใหม่ที่ตกลงให้ทำในอนาคตต้องอยู่ใน discussion.checklist แยกแต่ละสิ่งที่ต้องส่ง แม้ว่างานจะไม่มีในชีตหรือเขียนชีตไม่ได้ก็ตาม
ตัวอย่าง หากแจ้งว่างาน ก เสร็จ แล้วตกลงทำ ข และ ค ให้แสดง ก ใน progress และแยก ข กับ ค เป็น 2 รายการใน checklist
ตรวจว่าคำตอบมีทั้งสองส่วนก่อนส่ง ข้อจำกัดชื่อโครงการ แถว และชื่อเจ้าของจากกฎชีต ใช้กับ sheet.items เท่านั้น`},
    {role:'user' as const,content:JSON.stringify({turns,sheetContext})},
  ];
}

export function unpackJoint(response:string) {
  const combined = JSON.parse(response.trim().replace(/^```(?:json)?|```$/g,''));
  const discussion = combined.discussion;
  const items = discussion?.checklist ?? discussion?.items;
  if (!Array.isArray(items)) throw Error('invalid discussion');
  return {discussion:{...discussion,items},sheet:combined.sheet};
}
