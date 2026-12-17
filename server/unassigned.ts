import {DraftError} from './draftWeb';
import {randomBytes} from 'node:crypto';
import type {Db} from 'mongodb';
import {STORAGE_KEYS} from '../src/config/appConfig';
import type {User,Project,Task} from '../src/types/models';
import type {Roster} from './checklistAssignment';
import type {ChatPlatform as Platform} from './mongoChatStore';
import type {ApprovalCard,Channel} from './sheetApprovalInbox';
import {formatPending,displayOrder,type Item} from './checklist';

type Deps={reviewOwner?:(item:Item,project:Project,user:User,uid:string,group:string)=>Promise<void>;remember?:(key:string,uid:string,ids:string[])=>void;invalidate?:(key:string)=>void;db:Db;load:()=>Promise<Record<string,unknown>>;now?:()=>number;
  roster:(key:string)=>Promise<Roster|undefined>};
type Job=Item & {createdAt?:number;cancelled?:boolean;managedBy?:string};
type Entry={item:Job;group:Roster;projects:Project[]};
type Session={uid:string;until:number;token:string;items:Job[];confirm?:number[]};
const date=(t:number)=>new Date(t+7*3600000).toISOString().slice(0,16);
const due=(item:Job)=>Date.parse(item.due+':00+07:00');
const label=(i:Job)=>(i.needsReview?'รอหัวหน้าตรวจ · ':'')+i.title+' — '+(i.due.replace('T',' ')||'ไม่ระบุเวลา');
const source=(e:Entry)=>(e.item.platform==='line'?'LINE':'Telegram')+' · '+(e.group.name||'ไม่ทราบชื่อ');
const rows=(e:Entry[])=>e.map((x,i)=>(i+1)+'. '+label(x.item)+'\n📍 '+source(x)).join('\n');
const normalize=(s:string)=>s.normalize().trim().replace(/^@/,'').toLowerCase();
const day=86400000;
const command=/^(?:ข้อ\s*(\d+)\s*(?:ให้\s*(.+)|(ฉันทำเอง|ผมทำเอง|รับเอง))|ยกเลิก\s*(?:ข้อ\s*(\d+)|(ทั้งหมด))|แก้ข้อ\s*(\d+)\s*(ชื่องาน|กำหนดส่ง)\s+(.+))$/;
export function createUnassigned(deps:Deps,channels:Map<Platform,Channel>){
  const now=deps.now??Date.now;
  const records=deps.db.collection<Job>('checklist');
  const markers=deps.db.collection<{_id:string;at:number}>('checklist_lead_notices');
  const sessions=new Map<string,Session>();
  const open={done:false,group:true,owner:{$exists:false}};
  async function context(uid:string,jobs:Job[]){
    const state=await deps.load();
    const users=(state[STORAGE_KEYS.users]??[]) as User[];
    const projects=(state[STORAGE_KEYS.projects]??[]) as Project[];
    const actor=users.find(u=>u.id===uid);
    const entries:Entry[]=[];
    if(actor?.role==='admin'||actor?.role==='supervisor'){
      const groups=new Map<string,Roster|undefined>();
      for(const item of jobs){
        if(!groups.has(item.scope))groups.set(item.scope,await deps.roster(item.scope));
        const group=groups.get(item.scope);
        if(!group)continue;
        const allowed=projects.filter(p=>group.projectIds.includes(p.id)&&(!item.reviewProjectId||item.reviewProjectId===p.id)&&(actor.role==='admin'||p.supervisorId===uid));
        if(actor.role==='admin'||allowed.length) entries.push({item,group,projects:allowed});
      }
    }
    return {actor,users,entries};
  }
  async function candidates(e:Entry,actor:User,users:User[],cache=new Map<Platform,Map<string,string>>()){
    const platform=e.item.platform;
    const links=cache.get(platform)??await channels.get(platform)?.links()??new Map<string,string>();
    cache.set(platform,links);
    const members=e.group.members;
    return [...(links??[])].flatMap(([recipient,id])=>{
      const member=members.find(m=>m.id===recipient);
      const u=users.find(x=>x.id===id);
      if(!u || (!member && id!==actor.id))return [];
      if(!(e.item.platform==='line'?/^U[a-f0-9]{32}$/:/^[1-9]\d*$/).test(recipient))return [];
      if(actor.id!==id && actor.role!=='admin'&&!e.projects.some(p=>p.memberIds?.includes(id)))return [];
      return [{owner:id,ownerName:u.name,recipient,names:[u.name,u.excelAlias,member?.name,member?.username].filter(Boolean) as string[]}];
    });
  }
  function card(scope:string,uid:string,entries:Entry[],heading:string,confirm?:number[]):ApprovalCard{
    const token=randomBytes(10).toString('hex');
    sessions.set(scope,{uid,token,until:now()+3600000,items:entries.map(e=>e.item),confirm});
    const button=(label:string,op:string)=>({label,data:'ap:job:'+token+':'+op});
    if(confirm)return {text:heading,buttons:[button('ยืนยันยกเลิก','confirm'),button('ย้อนกลับ','open')]};
    return {text:[heading,rows(entries)].join('\n\n'),buttons:[
      button('มอบหมายงาน','assign'),button('รับเอง','take'),button('แก้ไข','edit'),button('ยกเลิกงาน','cancel')]};
  }
  const guard=(i:Job)=>({...open,_id:i._id,scope:i.scope,title:i.title,due:i.due});
  async function handle(platform:Platform,chat:string,text:string,mode?:'plan'|'group',expected?:string){
    const scope=platform+':'+chat;
    const session=sessions.get(scope);
    if(text==='ap:job:menu')text='งานรอผู้รับผิดชอบ';
    const action=text.startsWith('ap:job:');
    const m=command.exec(text);
    const menu=text==='งานรอผู้รับผิดชอบ';
    if(!mode&&!menu&&!action&&!m)return false;
    if(m&&!session&&text.startsWith('แก้ข้อ'))return false;
    const channel=channels.get(platform);
    if(!channel)return false;
    const uid=(await channel.links()).get(chat);
    const reply=async(message:string)=>{await channel.send(chat,{text:message,buttons:[]});return true;};
    if(!uid||expected&&expected!==uid)return false;
    const jobs=await records.find(open).sort({createdAt:1}).toArray();
    const {actor,users,entries}=await context(uid,jobs);
    if(!actor)return false;
    if(mode==='plan'){
      const mine=displayOrder(await records.find({owner:uid,done:false}).toArray(),now(),false);
      deps.remember?.(scope,uid,mine.map(i=>i._id));
      await reply('📋 งานของฉัน\n'+(mine.length?formatPending(mine,now()):'ไม่มีงานค้าง'));
    }
    if(actor.role!=='admin'&&actor.role!=='supervisor')return !!mode||await reply('เฉพาะหัวหน้าโครงการและผู้ดูแลจัดการงานรอผู้รับผิดชอบได้ครับ');
    const show=async()=>{
      if(entries.length)await channel.send(chat,card(scope,uid,entries,'👤 งานรอผู้รับผิดชอบ'));
      else if(mode!=='group')await reply('👤 ไม่มีงานรอผู้รับผิดชอบ');
      return true;
    };
    if(mode||menu)return show();
    const [, ,token,op]=text.split(':');
    if(!session||session.uid!==uid||session.until<=now()||action&&session.token!==token)
      return reply('รายการเปลี่ยนหรือหมดอายุ พิมพ์ “งานรอผู้รับผิดชอบ” เพื่อดูรายการล่าสุดครับ');
    if(op==='open')return show();
    if(session.confirm && op!=='confirm')return reply('กดยืนยันยกเลิกหรือย้อนกลับก่อน หรือพิมพ์ “งานรอผู้รับผิดชอบ” เพื่อเปิดรายการใหม่');
    const old=session.items;
    const lookup=(n:number)=>entries.find(e=>e.item._id===old[n-1]?._id&&e.item.title===old[n-1].title&&e.item.due===old[n-1].due);
    const stale=()=>reply('มีรายการเปลี่ยนไปแล้ว พิมพ์ “งานรอผู้รับผิดชอบ” เพื่อตรวจอีกครั้งครับ');
    const displayed=old.map((_,i)=>lookup(i+1));
    if(op==='assign'){
      const lines:string[]=[];
      for(const [i,e] of displayed.entries()){
        if(!e)return stale();
        const people=await candidates(e,actor,users);
        lines.push((i+1)+'. '+e.item.title+' · '+(people.map(p=>p.ownerName).join(', ')||'ยังไม่มีบัญชีที่เชื่อม'));
      }
      return reply(lines.join('\n')+'\nพิมพ์ “ข้อ 1 ให้...” ตามด้วยชื่อผู้รับงาน');
    }
    if(op==='edit')return reply('พิมพ์ “แก้ข้อ 1 ชื่องาน ส่งเอกสาร” หรือ “แก้ข้อ 1 กำหนดส่ง 2026-12-20 16:30”');
    if(op==='take'&&old.length>1)return reply('พิมพ์เลขข้อ เช่น “ข้อ 2 ฉันทำเอง”');
    if(op==='cancel'&&old.length>1)return reply('พิมพ์ “ยกเลิกข้อ 1” หรือ “ยกเลิกทั้งหมด”');
    if(op==='confirm'){
      if(!session.confirm)return stale();
      const chosen=session.confirm.map(lookup);
      if(chosen.some(e=>!e))return stale();
      sessions.delete(scope);
      const result=await records.updateMany({$or:chosen.map(e=>guard(e!.item))},{$set:{done:true,cancelled:true,managedBy:uid}});
      for(const entry of chosen)deps.invalidate?.(entry!.item.scope);
      return reply('ยกเลิกแล้ว '+result.modifiedCount+' จาก '+chosen.length+' งาน · พิมพ์ “งานรอผู้รับผิดชอบ” เพื่อดูที่เหลือ');
    }
    const n=Number(m?.[1]||m?.[4]||m?.[6]||1);
    const e=lookup(n);
    if(!e)return stale();
    if(op==='cancel'||m?.[4]||m?.[5]){
      const indexes=m?.[5]?old.map((_,i)=>i+1):[n];
      const selected=indexes.map(lookup);
      if(selected.some(x=>!x))return stale();
      const confirmation=card(scope,uid,selected as Entry[],'ยืนยันยกเลิก '+indexes.length+' งาน?\n'+rows(selected as Entry[]),selected.map((_,i)=>i+1));
      await channel.send(chat,confirmation);
      return true;
    }
    if(m?.[6]){
      const value=m[8].trim();
      const change=m[7]==='ชื่องาน'?{title:value}:{due:value.replace(' ','T')};
      if(!value||value.length>130)return reply('กรุณาตรวจชื่องานอีกครั้ง');
      if(change.due){
        const t=Date.parse(change.due+':00+07:00');
        if(!Number.isFinite(t)||t<=now()||date(t)!==change.due)return reply('ระบุวันเวลาในอนาคตแบบ YYYY-MM-DD HH:mm');
      }
      const updated=await records.updateOne(guard(e.item),{$set:{...change,managedBy:uid}});
      if(!updated.modifiedCount)return stale();
      deps.invalidate?.(e.item.scope);
      session.items[n-1]={...e.item,...change};
      return reply('แก้ไขแล้ว · '+label(session.items[n-1]));
    }
    if(!m&&!['take'].includes(op))return stale();
    const people=await candidates(e,actor,users);
    const name=m?.[2];
    const matches=people.filter(p=>name?p.names.some(s=>normalize(s)===normalize(name)):p.owner===uid);
    if(matches.length!==1)return reply('ชื่อซ้ำหรือไม่พบบัญชีที่เชื่อมกับช่องทางของกลุ่ม กรุณาตรวจชื่อและสิทธิ์ก่อนมอบหมาย');
    try{return reply(await assign(e,actor,users,matches[0]));}
    catch(error){if(error instanceof DraftError)return reply(error.message);throw error;}
  }

  async function assign(e:Entry,actor:User,users:User[],person:Awaited<ReturnType<typeof candidates>>[number]){
    const uid=actor.id;
    const {owner,ownerName,recipient}=person;
    const target=channels.get(e.item.platform)!;
    if((await target.links()).get(recipient)!==owner)throw new DraftError('ข้อมูลเปลี่ยนแล้ว กรุณาโหลดใหม่');
    const project=e.projects.find(p=>p.id===e.item.reviewProjectId);
    const account=users.find(u=>u.id===owner);
    if(e.item.reviewProjectId&&(!project||!deps.reviewOwner||!account?.excelAlias?.trim()||
      users.filter(u=>u.excelAlias&&normalize(u.excelAlias)===normalize(account.excelAlias!)).length!==1))
      throw new DraftError('ตรวจโครงการและ Excel Alias ของผู้รับงานก่อนครับ');
    const result=await records.updateOne(guard(e.item),{$set:{owner,ownerName,recipient,managedBy:uid,next:due(e.item)||now()+day,remindedAt:0,needsReview:false}});
    if(!result.modifiedCount)throw new DraftError('ข้อมูลเปลี่ยนแล้ว กรุณาโหลดใหม่');
    deps.invalidate?.(e.item.scope);
    let note='';
    if(project&&account&&deps.reviewOwner){
      try{
        await deps.reviewOwner(e.item,project,account,uid,e.group.name??'');
        note='\nพิมพ์ “ชีตรออนุมัติ” เพื่อยืนยันผู้รับงานใน Google Sheets';
      }catch{note='\nยังไม่ได้เปลี่ยนชีต กรุณาตรวจข้อมูลในชีตอีกครั้ง';}
    }
    try{
      await target.send(recipient,{text:'📋 คุณได้รับงานจาก '+actor.name+'\n'+label(e.item)+'\n📍 '+source(e),buttons:[]});
    } catch {return 'มอบหมายให้ '+ownerName+' แล้ว แต่ส่งข้อความส่วนตัวไม่สำเร็จ'+note;}
    return '✅ '+e.item.title+' · ผู้รับผิดชอบ '+ownerName+note;
  }

  async function web(uid:string,body:Record<string,unknown>){
    const pending=await records.find(open).sort({createdAt:1}).toArray();
    const {actor,entries,users}=await context(uid,pending);
    if(!actor||!['admin','supervisor'].includes(actor.role))throw new DraftError('ไม่มีสิทธิ์จัดการงานรอผู้รับผิดชอบ');
    if(body.op==='assignJob'){
      const entry=entries.find(e=>e.item._id===body.id);
      if(!entry||entry.item.title!==body.title||entry.item.due!==body.due)
        throw new DraftError('รายการเปลี่ยนหรือมีผู้รับแล้ว กรุณาโหลดใหม่');
      const people=(await candidates(entry,actor,users)).filter(p=>p.owner===body.owner);
      if(people.length!==1)throw new DraftError('กรุณาตรวจสิทธิ์และบัญชีของผู้รับงานอีกครั้ง');
      return {message:await assign(entry,actor,users,people[0])};
    }
    const jobs=[];
    const cache=new Map<Platform,Map<string,string>>();
    for(const e of entries){
      const people=await candidates(e,actor,users,cache);
      const choices=people.filter(p=>people.filter(other=>other.owner===p.owner).length===1)
        .map(p=>({id:p.owner,name:p.ownerName,alias:users.find(u=>u.id===p.owner)?.excelAlias}));
      const i=e.item;
      jobs.push({id:i._id,title:i.title,group:source(e),due:i.due,day:i.plannedDay,module:i.module,
        feature:i.feature,sheetReview:!!i.reviewProjectId,choices});
    }
    return {jobs};
  }
  async function completedWork(t:number){
    const pending=await records.find({done:true,notifyLead:true}).sort({completedAt:1}).toArray();
    if(!pending.length)return;
    const state=await deps.load();
    const users=(state[STORAGE_KEYS.users]??[]) as User[];
    const projects=(state[STORAGE_KEYS.projects]??[]) as Project[];
    const tasks=(state[STORAGE_KEYS.tasks]??[]) as Task[];
    const messages=new Map<string,{item:Job;origin:string;who:string;time:string}[]>();
    for(const item of pending){
      const group=item.group?await deps.roster(item.scope):undefined;
      const task=item.task?tasks.find(x=>x.id===item.task):undefined;
      let related=projects.filter(p=>task?p.id===task.projectId:group?.projectIds.includes(p.id));
      if(related.length>1){
        const member=related.filter(p=>p.memberIds?.includes(item.owner??'')||p.supervisorId===item.owner);
        if(member.length===1)related=member;
      }
      const heads=new Set(related.map(p=>p.supervisorId));
      const lead=related[0]?.supervisorId;
      if(item.sharedId||item.cancelled||!item.owner||!lead||heads.size!==1||!users.some(u=>u.id===lead&&['supervisor','admin'].includes(u.role))){
        await records.updateOne({_id:item._id},{$set:{notifyLead:false}});
        continue;
      }
      const who=users.find(u=>u.id===item.owner)?.name||item.ownerName||'ผู้รับงาน';
      const origin=item.group ? group?.name?.trim() || 'กลุ่ม '+item.platform : 'แชตส่วนตัว';
      const time=date(item.completedAt??t).replace('T',' ');
      const batch=messages.get(lead)??[];
      batch.push({item,origin,who,time});
      messages.set(lead,batch);
    }
    for(const [uid,batch] of messages){
      const groups=new Map<string,Map<string,typeof batch>>();
      for(const row of batch){
        const people=groups.get(row.item.scope)??new Map<string,typeof batch>();
        const tasks=people.get(row.item.owner!)??[];
        tasks.push(row);
        people.set(row.item.owner!,tasks);
        groups.set(row.item.scope,people);
      }
      const lines=['✅ แจ้งงานเสร็จ'];
      for(const people of groups.values()){
        let first=true;
        for(const tasks of people.values()){
          lines.push('');
          if(first)lines.push(tasks[0].origin);
          first=false;
          lines.push(tasks[0].who);
          tasks.forEach(({item,time},n)=>lines.push((n+1)+'. '+item.title+' '+time));
        }
      }
      for(const [platform,channel] of channels){
        if(platform==='facebook')continue;
        try{
          const chat=[...await channel.links()].find(([,id])=>id===uid)?.[0];
          if(!chat)continue;
          await channel.send(chat,{text:lines.join('\n'),buttons:[]});
        }catch{continue;}
        for(const {item} of batch)await records.updateOne({_id:item._id},{$set:{notifyLead:false}});
        break;
      }
    }
  }
  async function tick(){
    const t=now();
    await completedWork(t);
    for(const [key,s] of sessions)if(s.until<=t)sessions.delete(key);
    const jobs=await records.find(open).sort({createdAt:1}).toArray();
    for(const i of jobs)if(!i.createdAt){
      await records.updateOne({...open,_id:i._id,createdAt:{$exists:false}},{$set:{createdAt:t}});
      i.createdAt=t;
    }
    const daily=date(t).slice(11)>='17:30'&&date(t).slice(11)<'17:40';
    const reasons=(i:Job)=>[
      ...(due(i)>t&&due(i)<=t+1800000?['due:'+due(i)]:[]),
      ...(t-i.createdAt!>=day?['24h']:[])];
    const relevant=jobs.filter(i=>daily||reasons(i).length);
    if(!relevant.length)return;
    const state=await deps.load();
    const leads=new Set(((state[STORAGE_KEYS.users]??[]) as User[]).filter(u=>u.role==='admin'||u.role==='supervisor').map(u=>u.id));
    const reached=new Set<string>();
    for(const [platform,channel] of channels){
      if(platform==='facebook')continue;
      for(const [chat,uid] of await channel.links()){
        if(!leads.has(uid)||reached.has(uid))continue;
        try{
          const {entries}=await context(uid,relevant);
          if(!entries.length)continue;
          const dailyKey=uid+':day:'+date(t).slice(0,10);
          const digest=daily&&!await markers.findOne({_id:dailyKey});
          const ids:string[]=digest?[dailyKey]:[];
          const selected:Entry[]=[];
          for(const e of entries){
            let needed=!!digest;
            for(const reason of reasons(e.item)){
              const id=uid+':'+e.item._id+':'+reason;
              if(!await markers.findOne({_id:id})){ids.push(id);needed=true;}
            }
            if(needed)selected.push(e);
          }
          if(!selected.length)continue;
          await channel.send(chat,card(platform+':'+chat,uid,selected,digest?'👤 งานรอผู้รับผิดชอบ':'⚠️ งานรอผู้รับผิดชอบใกล้ครบกำหนดหรือค้างเกิน 24 ชั่วโมง'));
          reached.add(uid);
          for(const id of ids)await markers.updateOne({_id:id},{$set:{at:t}},{upsert:true});
        }catch{console.warn('Could not send private unassigned task reminder');}
      }
    }
  }
  async function count(uid:string){
    const pending=await records.find(open).sort({createdAt:1}).toArray();
    return (await context(uid,pending)).entries.length;
  }
  return {handle,tick,web,count,leave:(scope:string)=>sessions.delete(scope)};
}
