// Timestamps supplied by the chat adapters are Bangkok wall time, without an offset.
const periods:[RegExp,number][]=[
  [/หลังอาหารเช้า|หลังข้าวเช้า/,9],[/หลังอาหารกลางวัน|หลังข้าวเที่ยง/,13],[/หลังอาหารเย็น|หลังข้าวเย็น/,19],
  [/ก่อนเลิกงาน/,16],[/เลิกงานปุ๊บ|ตอนเลิกงาน/,17],[/กลางวัน/,12],
  [/เช้ามืด|ก่อนฟ้าสาง/,5],[/รุ่งเช้า|เช้าตรู่|เช้าๆ|เช้า ๆ|เช้าเลย|เช้าตอนต้น/,6],
  [/สายๆ|สาย ๆ|สายนี้|ตอนสาย|ช่วงสาย|พรุ่งนี้สาย/,10],
  [/ก่อนเที่ยง|ใกล้เที่ยง/,11],[/พักเที่ยง|เที่ยงวัน|เที่ยงนี้|เที่ยงตรง|ตอนเที่ยง|เที่ยง(?!คืน)/,12],
  [/หลังเที่ยง|หลังพักเที่ยง|บ่ายต้นๆ|บ่ายต้น ๆ/,13],[/บ่ายแก่|บ่ายคล้อย|ช่วงบ่ายแก่/,16],
  [/บ่าย/,13],[/หลังเลิกงาน|เลิกงานแล้ว/,18],[/หัวค่ำ|ค่ำ/,19],
  [/กลางคืน|คืนนี้|ตอนคืน/,20],[/ดึก|ก่อนนอน/,22],
  [/(?<!ตู้|น้ำ|ใจ|ชา|กาแฟ|ข้าว|มื้อ|อาหาร|ลม|แอร์)เย็น/,18],
  [/(?<!ข้าว|มื้อ|อาหาร|กะ)เช้า/,8],
];
const words=['ศูนย์','หนึ่ง','สอง','สาม','สี่','ห้า','หก','เจ็ด','แปด','เก้า','สิบ','สิบเอ็ด','สิบสอง'];
const number=(s:string)=>/^\d+$/.test(s)?Number(s):words.indexOf(s);
const digit='(?:[0-9]{1,2}|'+words.slice().reverse().join('|')+')';
const exact=new RegExp('(?:([01]?\\d|2[0-3])[:.]([0-5]\\d)|ตี\\s*('+digit+')|บ่าย\\s*('+digit+')\\s*(?:โมง)?|บ่ายโมง|('+digit+')\\s*โมง\\s*(เช้า|เย็น)?|('+digit+')?\\s*ทุ่ม|เที่ยงคืน|เที่ยง(?=ครึ่ง|\\s*\\d)|('+digit+')\\s*นาฬิกา)\\s*(ครึ่ง|[0-5]?\\d(?:\\s*นาที)?)?','g');
const normalize=(text:string)=>text.replace(/[๐-๙]/g,d=>String(d.charCodeAt(0)-3664)).replace(/พรุ้งนี้/g,'พรุ่งนี้');
export const vagueTime=/อีก(?:สัก|ซัก)?(?:พัก|แป๊บ|แปป|เดี๋ยว)|เมื่อไหร่ก็ได้|ไว้ทีหลัง/;
export const thaiTimeHint='เวลาไทยอิง at ของข้อความต้นเรื่อง เช้ามืด 05:00 เช้าตรู่ 06:00 เช้านี้ 08:00 สายๆ 10:00 ก่อนเที่ยง 11:00 เที่ยง 12:00 บ่าย 13:00 บ่ายแก่ 16:00 เย็น 18:00 ค่ำ 19:00 คืนนี้ 20:00 ดึกหรือก่อนนอน 22:00 ให้เวลาที่เจาะจงมาก่อน แยกเวลาแต่ละกิจกรรม ห้ามเดาเวลาจากคำว่าอีกสักพัก หรือชื่ออาหารและสิ่งของ เช่น กาแฟเย็น ตู้เย็น';
export function hasThaiTime(input:string){
  const text=normalize(input);
  return periods.some(([re])=>re.test(text))||new RegExp(exact.source).test(text)||/เที่ยงคืน|อีก.*(?:นาที|ชั่วโมง|ชม\.)/.test(text);
}
export function thaiDeadline(input:string,at:string){
  const text=normalize(input),base=Date.parse(at.slice(0,16)+':00Z');
  if(!Number.isFinite(base)||/ไม่กำหนด|ล่วงหน้า|เมื่อวาน|เมื่อเช้า|เมื่อคืน|วันที่|\d+\/\d+|\d{4}-\d\d-|เดือนหน้า|ปีหน้า/.test(text))return;
  const stamp=(n:number)=>new Date(n).toISOString().slice(0,16);
  const rel=[...text.matchAll(/(?:อีก|ภายใน)\s*(ครึ่ง|\d{1,3}|หนึ่ง|สอง|สาม|ห้า|สิบ)?\s*(ชั่วโมง|ชม\.|นาที)(?:\s*(ครึ่ง|\d+\s*นาที))?/g)];
  const clocks=[...text.matchAll(exact)];
  if(/\d{1,2}[:.]\d{2}\s*[-–]\s*\d|ถึง\s*\d+\s*โมง/.test(text))return;
  if(rel.length){
    if(rel.length!==1||clocks.length||/พรุ่งนี้|มะรืน|ทุกวัน/.test(text))return;
    const [,n,u,extra]=rel[0];
    const minutes=(n==='ครึ่ง'?0.5:n?number(n):1)*(u==='นาที'?1:60)+(extra==='ครึ่ง'?30:parseInt(extra||'0'));
    return minutes>0&&Number.isInteger(minutes)?stamp(base+minutes*60000):undefined;
  }
  const days=[...text.matchAll(/มะรืน(?:นี้)?|พรุ่งนี้|วันพรุ่ง|วันนี้|(?:วัน)?(?:จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์|อาทิตย์)(?:นี้|หน้า)|วัน(?:จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์|อาทิตย์)|อีก\s*\d+\s*วัน/g)];
  if(days.length>1||clocks.length>1||/สัปดาห์|อาทิตย์หน้า/.test(text)&&!text.includes('วันอาทิตย์หน้า'))return;
  const day=days[0]?.[0]||'';
  let delta=/พรุ่ง/.test(day)?1:/มะรืน/.test(day)?2:day.startsWith('อีก')?Number(day.match(/\d+/)?.[0]):0;
  const dow=['จันทร์','อังคาร','พุธ','พฤหัส','ศุกร์','เสาร์','อาทิตย์'].findIndex(x=>day.includes(x));
  if(dow>=0){
    const today=(new Date(base).getUTCDay()+6)%7;
    delta=day.endsWith('หน้า')?7+dow-today:(dow-today+7)%7;
  }
  let h:number,m=0;
  if(clocks.length){
    const [raw,hh,mm,dawn,pm,mong,part,night,hour,extra]=clocks[0];
    m=mm?Number(mm):extra==='ครึ่ง'?30:parseInt(extra||'0');
    if(hh)h=Number(hh);
    else if(dawn){h=number(dawn);if(h<1||h>5)return;}
    else if(pm){h=12+number(pm);if(h<13||h>17)return;}
    else if(mong){
      h=number(mong);
      if(h<1||h>12)return;
      if(part==='เย็น'||(!part&&/เย็น|ค่ำ/.test(text)))h+=12;
      else if(!part&&h<=5)return;
    }else if(raw.includes('ทุ่ม')){h=18+(night?number(night):1);if(h>23)return;}
    else if(hour)h=number(hour);
    else h=raw.includes('เที่ยงคืน')?0:raw.includes('บ่าย')?13:12;
    if(h>23||m>59)return;
    if(/คืนนี้|ตอนดึก|ดึกนี้/.test(text)&&dawn)delta++;
    if(/(?:เช้า|สาย|บ่าย|เย็น|ค่ำ|คืนนี้).*?(?:เช้า|สาย|บ่าย|เย็น|ค่ำ|คืนนี้)/.test(text)&&!/(?:เช้า|เย็น)นี้\s*\d+\s*โมง(?:เช้า|เย็น)/.test(text))return;
    if(raw.includes('เที่ยงคืน')&&/คืนนี้|เที่ยงคืนนี้/.test(text))delta++;
  }else{
    const hits=periods.filter(([re])=>re.test(text));
    if(!hits.length)return;
    const remainder=text.replace(hits[0][0],'');
    if(periods.some(([re,hour])=>hour!==hits[0][1]&&re.test(remainder)))return;
    h=hits[0][1];
  }
  return stamp(base+delta*86400000).slice(0,10)+'T'+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
}
