import { STORAGE_KEYS } from '../src/config/appConfig';
import { canViewProject } from '../src/domain/rbac';
import { splitOwnerNames } from '../src/services/excelProjectImport';
import type { Project, User } from '../src/types/models';
import { loadSheetRows, type SheetTaskReader } from './sheetTaskReader';

// A read-only projection. Sheet rows never receive Mongo checklist IDs.
export async function workRows(state:Record<string,unknown>, uid:string, groupIds:string[]|undefined, read?:SheetTaskReader['rows']){
  const users=(state[STORAGE_KEYS.users]??[]) as User[];
  const actor=users.find(u=>u.id===uid);
  if(!actor)return 'ไม่พบบัญชี TaskFlow';
  const projects=((state[STORAGE_KEYS.projects]??[]) as Project[]).filter(p=>
    p.sourceSheetUrl && (!groupIds || groupIds.includes(p.id)) && canViewProject(actor,p));
  if(!projects.length)return 'ไม่มีโครงการที่เชื่อมชีตในขอบเขตนี้';
  if(!read)return 'ยังไม่ได้เชื่อม Google Sheets';
  const key=(s?:string)=>s?.trim().toLowerCase();
  const alias=key(actor.excelAlias);
  if(!groupIds && (!alias || users.filter(u=>key(u.excelAlias)===alias).length!==1))
    return 'กรุณาตรวจชื่อผู้รับงานในชีตที่ผูกกับบัญชี TaskFlow ให้ไม่ซ้ำกัน';
  const rows=await loadSheetRows(state,projects.map(p=>p.id),read,2500);
  const visible=projects.flatMap(p=>(rows.get(p.id)??[]).filter(r=>
    groupIds || splitOwnerNames(r.owner).some(name=>key(name)===alias)));
  return {visible,missing:projects.length-rows.size};
}

export async function workList(...args:Parameters<typeof workRows>){
  const result=await workRows(...args);
  if(typeof result==='string')return result;
  const groupIds=args[2];
  const lines:string[]=[];
  let omitted=0;
  let project='';
  for(const task of result.visible){
      if(task.status==='completed')continue;
      const line=(project!==task.project?'📂 '+task.project+'\n':'')+'• '+task.title+
        (groupIds?' · '+(task.owner||'รอผู้รับงาน'):'')+' — '+(task.end||'ไม่ระบุวันที่');
      project=task.project;
      if(omitted || lines.join('\n').length+line.length>1600)omitted++;
      else lines.push(line);
  }
  if(omitted)lines.push('อีก '+omitted+' รายการ ดูต่อใน Google Sheets');
  if(result.missing)lines.push('อ่านชีตไม่ได้หรือไม่พบชื่อโครงการ '+result.missing+' โครงการ');
  return lines.join('\n')||'ไม่มีงานค้างในชีต';
}
