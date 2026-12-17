import { bangkok,ToolError,type Actor,type createTaskTools } from './aimianTools';
import {thaiDeadline} from './thaiTime';

type Engine=ReturnType<typeof createTaskTools>;
type Project={projectId:string;name:string;members:{id:string;name:string}[]};
type Row={taskId:string;title:string;dueDate:string;status:string;owner?:string;description?:string};
const statuses:Record<string,string>={todo:'รอดำเนินการ',in_progress:'กำลังทำ',review:'รอตรวจ',completed:'เสร็จแล้ว'};
const line=(row:Row)=>[row.title,statuses[row.status],row.dueDate,row.owner,'('+row.taskId+')'].filter(Boolean).join(' · ');
const dayPattern='วันนี้|พรุ่งนี้|มะรืน(?:นี้)?|วัน(?:จันทร์|อังคาร|พุธ|พฤหัส(?:บดี)?|ศุกร์|เสาร์|อาทิตย์)(?:นี้|หน้า)?|\\d{4}-\\d{2}-\\d{2}';
const create=new RegExp('^(?:สร้าง|เพิ่ม)งาน(?:ชื่อ)?\\s*(.+?)\\s+(?:ใน)?(?:โครงการ|โปรเจกต์|โปรเจค)\\s*(.+?)\\s+(?:กำหนด)?ส่ง(?:วันที่)?\\s*('+dayPattern+')$');
const help=['คำสั่งส่วนตัว TaskFlow','/tf โครงการ','/tf งานของฉัน','/tf งานเกินกำหนด','/tf ค้นหางาน Login','/tf ดูงาน รหัสงาน',
  '/tf เช็กลิสต์','/tf สรุปโครงการ ABC','/tf สร้างงาน รายงาน ในโครงการ ABC ส่งพรุ่งนี้',
  '/tf เปลี่ยนสถานะ รหัสงาน เป็น รอตรวจ','/tf มอบหมาย รหัสงาน ให้ สมชาย','/tf เตือน ประชุม พรุ่งนี้ 09:00',
  '/tf แก้ชีต ABC รหัสข้อเสนอ','คำสั่งแก้ไขต้องกดยืนยันก่อนบันทึก'].join('\n');

// Exact commands are independent of the model. All writes still go through the same preview and RBAC.
export async function directCommand(engine:Engine,actor:Actor,input:string){
  const q=input.trim().replace(/^ช่วย/,'').replace(/(?:ครับ|ค่ะ|หน่อย)$/,'').trim();
  const read=async(name:string,args:Record<string,string>={})=>(await engine.execute(actor,name,args)).result;
  const projects=async()=>((await read('list_projects')) as {projects:Project[]}).projects;
  async function project(value:string){
    const hits=(await projects()).filter(p=>p.projectId===value||p.name.toLowerCase()===value.trim().toLowerCase());
    if(hits.length!==1)throw new ToolError('ไม่พบโครงการหรือชื่อซ้ำ ลองใช้รหัสจาก /tf โครงการ');
    return hits[0];
  }
  async function task(value:string){
    if(/^t_[\w-]+$/.test(value))return (await read('get_task',{taskId:value})) as Row & {members:Project['members']};
    const found=await read('search_tasks',{query:value}) as {tasks:Row[];total:number};
    const hits=found.tasks.filter(t=>t.title.toLowerCase()===value.toLowerCase());
    if(hits.length!==1||found.total>found.tasks.length)throw new ToolError('กรุณาระบุรหัสงานจาก /tf ค้นหางาน '+value);
    return (await read('get_task',{taskId:hits[0].taskId})) as Row & {members:Project['members']};
  }
  if(/^(?:วิธีใช้|help|คำสั่ง|)$/.test(q))return help;
  if(/^(?:ดู|รายการ|มี|ตอนนี้มี)?(?:โครงการ|โปรเจกต์|โปรเจค)(?:อะไรบ้าง|ทั้งหมด)?$/.test(q))
    return (await projects()).map(p=>p.name+' ('+p.projectId+')').join('\n')||'ไม่มีโครงการที่เข้าถึงได้';
  const search=/^ค้นหา(?:งาน)?\s*(.+)$/.exec(q);
  const mine=/^(?:วันนี้)?(?:ฉัน|ผม|เรา)?(?:มี|ดู)?งาน(?:ของฉัน|ของผม|ของเรา|ฉัน|ผม)?(?:วันนี้)?(?:อะไรบ้าง|อะไร|บ้าง)?$/.test(q);
  const late=/^(?:มี|ดู)?งาน(?:ไหน)?(?:เกินกำหนด|เลยกำหนด)(?:บ้าง|ไหม)?$/.test(q);
  if(mine||late||search){
    const name=late?'get_overdue_tasks':mine?'get_my_tasks':'search_tasks';
    const data=await read(name,search?{query:search[1].trim()}: {}) as {tasks:Row[];total:number};
    const items=data.tasks;
    return [late?'งานเกินกำหนด':mine?'งานของฉัน':'ผลค้นหา',data.total+' งาน',...items.map(line),
      data.total>items.length?'แสดง '+items.length+' รายการแรก':''].filter(Boolean).join('\n');
  }
  if(/^(?:ดู)?(?:เช็กลิสต์|เช็คลิสต์|checklist)(?:ของฉัน)?$/i.test(q)){
    const {items}=await read('get_checklist') as {items:{title:string;completed:boolean;due:string}[]};
    return items.map(i=>(i.completed?'✓ ':'○ ')+i.title+' '+i.due).join('\n')||'ยังไม่มีรายการ';
  }
  const detail=/^ดูงาน\s+(.+)$/.exec(q);
  if(detail){const row=await task(detail[1]);return line(row)+'\n'+row.description}
  const summary=/^สรุป(?:โครงการ|โปรเจกต์|โปรเจค)\s*(.+)$/.exec(q);
  if(summary){
    const p=await project(summary[1]);
    const data=await read('summarize_project',{projectId:p.projectId}) as {summary:string;proposals:{proposalId:string;items:string[]}[]};
    return [data.summary,...data.proposals.map(b=>'รออนุมัติ '+b.proposalId+'\n'+b.items.join('\n'))].join('\n');
  }
  const add=create.exec(q);
  if(add){
    const p=await project(add[2]);
    const dueDate=/^\d/.test(add[3])?add[3]:thaiDeadline(add[3]+' 12:00',bangkok())?.slice(0,10);
    if(!dueDate)throw new ToolError('กรุณาระบุวันส่งเป็น YYYY-MM-DD');
    return engine.execute(actor,'create_task',{projectId:p.projectId,title:add[1],dueDate});
  }
  const update=/^(?:เปลี่ยน|อัปเดต)สถานะ(?:งาน)?\s+(.+?)\s+เป็น\s*(.+)$/.exec(q);
  if(update){
    const status=Object.keys(statuses).find(k=>statuses[k]===update[2]||k===update[2]);
    if(!status)throw new ToolError('ใช้สถานะ '+Object.values(statuses).join(' / '));
    return engine.execute(actor,'update_task',{taskId:(await task(update[1])).taskId,status});
  }
  const assign=/^มอบหมาย(?:งาน)?\s+(.+?)\s+ให้\s*(.+)$/.exec(q);
  if(assign){
    const row=await task(assign[1]);
    const found=row.members.filter(m=>m.id===assign[2]||m.name===assign[2]);
    if(found.length!==1)throw new ToolError('ไม่พบสมาชิกหรือชื่อซ้ำ กรุณาระบุชื่อเต็มหรือรหัสสมาชิก');
    return engine.execute(actor,'assign_task',{taskId:row.taskId,assigneeId:found[0].id});
  }
  const reminder=/^(?:ตั้ง)?เตือน(?:ฉัน|ผม)?\s*(.+?)\s+((?:วันนี้|พรุ่งนี้|มะรืน(?:นี้)?)\s*(?:เวลา|ตอน)?\s*(?:\d{1,2}:\d\d|\d{1,2}\s*โมง(?:เช้า|เย็น)?))$/.exec(q);
  if(reminder){
    const due=thaiDeadline(reminder[2],bangkok());
    if(!due)throw new ToolError('ระบุเวลาแบบ 09:00');
    return engine.execute(actor,'create_reminder',{title:reminder[1],remindAt:due+':00+07:00'});
  }
  const sheet=/^แก้ชีต\s+(.+)\s+(\S+)$/.exec(q);
  if(sheet)return engine.execute(actor,'update_sheet',{projectId:(await project(sheet[1])).projectId,proposalId:sheet[2]});
}
