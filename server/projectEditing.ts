import type {User} from '../src/types/models';
import type {Roster} from './checklistAssignment';
import {taskFeature} from './projectPlanning';

export type Edit = {kind:'owner';module:string;person:string}|{kind:'feature';numbers:number[];feature:string};
export function parseProjectEdit(text:string):Edit|undefined{
  const owner=/^(?:📁\s*)?(?:module|โมดูล)\s*[·:：]?\s*(.+?)\s+(?:ให้\s*)?(.+?)\s*รับผิดชอบ(?:ครับ|ค่ะ)?$/i.exec(text);
  if(owner)return {kind:'owner',module:owner[1].trim(),person:owner[2].trim()};
  const feature=/^(?:task|งาน|ข้อ)\s*(\d+(?:\s*[,，]\s*\d+)*)\s*(?:อยู่ใน|ย้ายไป|เปลี่ยน)?\s*feature\s*[·:：]?\s*(?:เป็น\s*)?(.+)$/i.exec(text);
  if(feature)return {kind:'feature',numbers:[...new Set(feature[1].split(/[,，]/).map(Number))],feature:feature[2].trim()};
}

export const normalize=(s:string)=>s.normalize().replace(/^@/,'').replace(/\s/g,'').replace(/สิทธิ์/g,'สิทธิ').toLowerCase();
export function resolveMember(person:string,users:User[],roster:Roster,links:Map<string,string>){
  const matches=roster.members.flatMap(member=>{
    const user=users.find(u=>u.id===links.get(member.id));
    const names=[member.name,member.username,user?.name,user?.name.trim().split(/\s+/)[0],user?.excelAlias];
    return names.some(n=>n&&normalize(n)===normalize(person))?[{user,recipient:member.id}]:[];
  });
  const match=matches[0];
  if(matches.length!==1||!match?.user)return;
  return {owner:match.user.id,ownerName:match.user.name,recipient:match.recipient};
}

type FeatureInput={module:string;feature:string;title:string};
export async function suggestFeatures(rows:FeatureInput[],ask?:(input:string)=>Promise<string>){
  const result=rows.map(r=>taskFeature(r.module,r.title,r.feature));
  if(!ask||result.every(Boolean))return result;
  try{
    const data=JSON.parse((await ask(JSON.stringify(rows.map((r,i)=>({n:i+1,module:r.module,title:r.title,feature:result[i]})))))
      .trim().replace(/^```(?:json)?|```$/g,''));
    if(!Array.isArray(data.features))return result;
    for(const [index,row] of rows.entries()){
      if(result[index])continue;
      const matches=data.features.filter((v:{n:number})=>v?.n===index+1);
      const value=matches[0]?.feature;
      if(matches.length!==1||typeof value!=='string'||value.length>100||/^[=+@-]|[\r\n]/.test(value.trim()))continue;
      result[index]=taskFeature(row.module,row.title,value.trim());
    }
  }catch{ /* The reviewer can enter a feature when AI is unavailable. */ }
  return result;
}
