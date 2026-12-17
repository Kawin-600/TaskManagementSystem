import {draftLink,DraftError,webRows,type WebDraft,type Principal,type WebRow} from './draftWeb';
import {createHash,randomBytes} from 'node:crypto';
import type {Db} from 'mongodb';
import {STORAGE_KEYS} from '../src/config/appConfig';
import type {User,Project} from '../src/types/models';
import type {Checklist,Item} from './checklist';
import type {Turn} from './checklistAssignment';
import type {ApprovalCard,ApprovalInput,Channel} from './sheetApprovalInbox';
import type {ChatPlatform} from './mongoChatStore';
import {spreadsheetIdFromUrl,type SheetGrid,type GoogleSheets} from './googleSheets';
import {splitTasks,taskFeature} from './projectPlanning';
import {normalize,parseProjectEdit,resolveMember,suggestFeatures,type Edit} from './projectEditing';
import {projectRows} from './projectRows';
import {parseTaskGrid,type SheetAdd} from './sheetGrid';
import type {createWorkspaceQueue} from './workspaceQueue';

type Line=Partial<Pick<WebRow,"status"|"note"|"start"|"detail">>&{date?:string;manual?:boolean;id:string;module:string;feature:string};
type Draft={web?:WebDraft;_id:string;key:string;name:string;quote:string;lines:Line[];created:number;rev:number;
  closed?:boolean;lock?:string;attempt?:string;projectId?:string};
type Deps={webOrigin?:string;suggest?:(input:string)=>Promise<string>;db:Db;checklist:Checklist;run:ReturnType<typeof createWorkspaceQueue>;sheets:GoogleSheets;
  load:()=>Promise<Record<string,unknown>>;invalidate?:(id:string)=>void};
type Route={view?:string;assignment?:Extract<Edit,{kind:'owner'}>;uid:string;until:number;op:string;id?:string;rev?:number;target?:string;signature?:string;page?:number};
const clean=(v:unknown,n=120)=>typeof v==='string'?v.replace(/\s+/g,' ').trim().slice(0,n):'';
const keyOf=(v:string)=>clean(v,300).toLowerCase().normalize();
const digest=(data:unknown)=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const token=()=>randomBytes(12).toString('hex');
const day=(n:number)=>new Date(n+25200000).toISOString().slice(0,10);
const sheetId=(p:Project)=>spreadsheetIdFromUrl(p.sourceSheetUrl||'');
const asObject=(v:unknown)=>v&&typeof v==='object'?v as Record<string,unknown>:{};
const safe=(v:string)=>!!v&&!/^[=+@-]/.test(v);

type PreviewRow={module:string;feature:string;title:string;detail:string};
export function projectPreview(name:string,rows:PreviewRow[]){
  const lines=['📂 ประเภท · '+name];
  const details=new Map<string,number[]>();
  rows.forEach((row,index)=>{
    const previous=rows[index-1];
    const newModule=!previous||previous.module!==row.module;
    if(newModule)lines.push('','📁 Module · '+row.module);
    if(newModule||previous.feature!==row.feature)
      lines.push('  ▸ Feature · '+(row.feature||'ไม่ระบุ'));
    lines.push('    '+(index+1)+'. Task · '+row.title);
    const numbers=details.get(row.detail)??[];
    numbers.push(index+1);
    details.set(row.detail,numbers);
    if(rows[index+1]?.module!==row.module){
      for(const [detail,ids] of details)
        lines.push('       👤 '+(details.size>1?'ข้อ '+ids.join(', ')+' · ':'')+detail);
      details.clear();
    }
  });
  if(!rows.length)lines.push('ไม่มีงานค้างในฉบับร่างนี้');
  return lines.join('\n');
}

export function proposedProject(raw:unknown,turns:Turn[],items:Item[]){
  const input=asObject(raw);
  const name=clean(input.name);
  if(!safe(name)||!Number.isInteger(input.source)||!Array.isArray(input.tasks))return;
  const source=turns[Number(input.source)-1];
  if(!source?.sender||!clean(input.quote,500)||clean(source.text,500)!==clean(input.quote,500))return;
  const lines:Line[]=[];
  for(const task of input.tasks.slice(0,12)){
    const row=asObject(task);
    for(const title of splitTasks(clean(row.title,130))){
    const matches=items.filter(i=>keyOf(i.title)===keyOf(title));
    if(matches.length!==1||lines.some(l=>l.id===matches[0]._id))continue;
    const module=clean(row.module)||'ทั่วไป';
    const feature=taskFeature(module,title,clean(row.feature));
    if(safe(module)&&(!feature||safe(feature)))lines.push({id:matches[0]._id,module,feature});
    }
  }
  if(!lines.length)return;
  return {name,quote:clean(source.text,300),lines};
}

export function createProjectDrafts(deps:Deps,channels:Map<ChatPlatform,Channel>,enqueue:(input:ApprovalInput)=>Promise<unknown>){
  const drafts=deps.db.collection<Draft>('project_drafts');
  const records=deps.db.collection<Item>('checklist');
  const routes=new Map<string,Route>();
  const editing=new Map<string,Route>();
  const open={closed:{$ne:true}};
  const projects=async(key:string)=>{
    const ids=await deps.checklist.projects(key);
    return ((await deps.load())[STORAGE_KEYS.projects] as Project[]).filter(p=>ids.includes(p.id)&&sheetId(p));
  };
  deps.checklist.drafts({
    context:async key=>(await projects(key)).map(p=>p.name),
    async capture(key,raw,turns,items){
      const proposal=proposedProject(raw,turns,items);
      if(!proposal||!(await projects(key)).length)return false;
      const _id=digest([key,proposal.lines.map(l=>l.id).sort()]);
      await drafts.updateOne({_id},{$setOnInsert:{key,...proposal,created:Date.now(),rev:1}},{upsert:true});
      return !!await drafts.findOne({_id,...open});
    }
  });
  async function allowed(d:Draft,actor:User){
    if(d.web&&d.web.uid!==actor.id)return [];
    if(!['admin','supervisor'].includes(actor.role)||!await deps.checklist.roster(d.key))return [];
    return (await projects(d.key)).filter(p=>actor.role==='admin'||p.supervisorId===actor.id);
  }
  async function visible(actor:User){
    const result:Draft[]=[];
    for(const d of await drafts.find(open).sort({created:1}).toArray())if((await allowed(d,actor)).length)result.push(d);
    return result;
  }
  const menuButton={label:'โครงการรอตรวจ',data:'ap:pd:list'};
  type WebCall={body:Record<string,unknown>;output?:unknown;principal:Principal};
  async function web(principal:Principal,body:Record<string,unknown>){
    const {uid}=principal;
    const actor=((await deps.load())[STORAGE_KEYS.users] as User[]).find(u=>u.id===uid);
    if(!actor||!['admin','supervisor'].includes(actor.role))throw new DraftError('ไม่มีสิทธิ์ตรวจโครงการ');
    if(body.op==='list'&&!principal.id){
      return {drafts:(await visible(actor)).map(d=>({id:d._id,name:d.name,group:deps.checklist.groupName(d.key),
        count:d.web?.rows.filter(r=>!r.removed).length??d.lines.length,created:day(d.created)}))};
    }
    const id=body.id;
    if(typeof id!=='string'||(principal.id&&principal.id!==id))throw new DraftError('ไม่มีสิทธิ์เปิดฉบับร่างนี้');
    const d=await drafts.findOne({_id:id,...open});
    if(!d||d.lock||!((await allowed(d,actor)).length))throw new DraftError('ฉบับร่างปิดแล้ว กำลังบันทึก หรือคุณไม่มีสิทธิ์เข้าถึง');
    if(body.op!=='load'&&body.rev!==d.rev)throw new DraftError('มีการแก้ไขจากหน้าต่างอื่น กรุณาโหลดใหม่');
    const call:WebCall={principal,body};
    const chat='web-'+uid+'-'+id;
    let data='ap:pd:'+token();
    if(body.op==='confirm'){
      if(typeof body.confirm!=='string')throw new DraftError('กรุณาตรวจฉบับร่างอีกครั้ง');
      data=body.confirm;
      const saved=routes.get('line:'+chat+':'+data);
      if(!saved||!['queue','write','cancel'].includes(saved.op)||saved.id!==id)throw new DraftError('การยืนยันหมดอายุ');
    }else{
      if(!['load','save','review','cancel'].includes(String(body.op)))throw new DraftError('คำสั่งไม่ถูกต้อง');
      const op=body.op==='review'?(body.existing===true?'route':'review'):body.op==='cancel'?'cancelAsk':'web';
      routes.set('line:'+chat+':'+data,{uid,op,id,rev:d.rev,target:clean(body.target),until:Date.now()+60000});
    }
    await handle('line',chat,data,call);
    if(!call.output)throw new DraftError('ยังตรวจสอบผลไม่ได้ กรุณาโหลดใหม่');
    return call.output;
  }
  async function handle(platform:ChatPlatform,chat:string,text:string,webCall?:WebCall){
    const channel:Channel|undefined=webCall?{
      links:async()=>new Map([[chat,webCall.principal.uid]]),
      send:async(_,card)=>{
        const confirm=card.buttons.find(b=>b.label.startsWith('ยืนยัน'))?.data;
        const success=card.text.startsWith('✅')||card.text.startsWith('ส่งเข้าคิวแล้ว')||card.text.startsWith('ปิดฉบับร่างแล้ว');
        if(!success&&!confirm)throw new DraftError(card.text);
        webCall.output={message:card.text,confirm,success};
      }
    }:channels.get(platform);
    if(!channel)return false;
    const scope=platform+':'+chat;
    // Normalize menu requests only, preserving names and spreadsheet URLs verbatim.
    const command=text.normalize('NFKC').replace(/[\s\p{Cf}\p{Extended_Pictographic}\uFE0F?!？。]/gu,'');
    const menu=text===menuButton.data||
      /^(?:ขอ|ช่วย|ขอให้)?(?:เปิด|ดู|แสดง|เช็ก|เช็ค|มี)?(?:รายการ|สรุป)?(?:โครงการ|โปรเจกต์|โปรเจค|ชื่องาน)(?:ที่)?(?:กำลัง)?รอ(?:การ)?(?:ตรวจ(?:สอบ)?|อนุมัติ)(?:ทั้งหมด|อะไรบ้าง|ไหม|ให้หน่อย|หน่อย|ด้วย)?(?:ครับ|คับ|ค่ะ|คะ|นะครับ|นะคะ)?$/.test(command);
    const current=editing.get(scope);
    const typing=current&&current.until>Date.now()&&!menu&&!/^(?:ap:|\/|งานรอผู้รับผิดชอบ$|ดูรายการรออนุมัติ$)/.test(text);
    const edit:Edit|undefined=parseProjectEdit(text);
    const rename=/^เปลี่ยนชื่อโครงการ\s+(.+)$/.exec(text)??(typing&&current.op==='rename'?[text,text]:null);
    if(!menu&&!rename&&!edit&&!text.startsWith('ap:pd:'))return false;
    const reply=async(text:string,buttons:ApprovalCard['buttons']=[])=>{
      await channel.send(chat,{text,buttons});return true;
    };
    const uid=(await channel.links()).get(chat);
    const state=await deps.load();
    const users=state[STORAGE_KEYS.users] as User[];
    const actor=users.find(u=>u.id===uid);
    if(!uid||!actor||!['admin','supervisor'].includes(actor.role))return reply('ไม่มีสิทธิ์ตรวจโครงการ');
    const stale=()=>reply('ข้อมูลเปลี่ยนหรือปุ่มหมดอายุ กรุณาตรวจอีกครั้ง',[menuButton]);
    const key=scope+':'+text;
    const route=rename||edit?editing.get(scope):routes.get(key);
    routes.delete(key);
    if(!edit)editing.delete(scope);
    if(!menu&&(!route||route.uid!==uid||route.until<Date.now()))return stale();
    const button=(label:string,op:string,details:Partial<Route>={})=>{
      const data='ap:pd:'+token();
      routes.set(scope+':'+data,{uid,until:Date.now()+1800000,op,...details});
      return {label:label.slice(0,20),data};
    };
    const page=route?.page??0;
    if(menu||route?.op==='list'){
      const list=await visible(actor);
      const part=list.slice(page,page+6);
      const buttons=part.map((d,i)=>button('ดู '+(page+i+1)+' '+d.name,'open',{id:d._id,rev:d.rev}));
      if(page)buttons.push(button('ก่อนหน้า','list',{page:page-6}));
      if(page+6<list.length)buttons.push(button('ถัดไป','list',{page:page+6}));
      return reply(['📂 โครงการรอตรวจ '+list.length+' รายการ',...part.map((d,i)=>
        (page+i+1)+'. '+d.name+' · '+deps.checklist.groupName(d.key))].join('\n'),buttons);
    }
    if(!route?.id)return stale();
    const d=await drafts.findOne({_id:route.id,...open});
    if(!d||d.lock||d.rev!==route.rev)return stale();
    if('editor' in d&&d.editor)return reply('ฉบับร่างเดิมนี้ยังไม่ได้ย้ายเข้าเว็บ กรุณาตรวจข้อมูลก่อนดำเนินการ');
    const choices=await allowed(d,actor);
    if(!choices.length)return stale();
    const base={id:d._id,rev:d.rev};
    const guard={_id:d._id,rev:d.rev,lock:{$exists:false},...open};
    const back=()=>button('ย้อนกลับ','open',base);
    const webButton=()=>({label:'เปิดหน้าแก้ไข',url:draftLink(deps.webOrigin!,{uid,id:d._id,linked:async()=>(await channel.links()).get(chat)===uid})});
    if(d.web&&(rename||edit||['rename','assign'].includes(route.op)))return reply('แก้ไขต่อในหน้าเว็บ',[webButton()]);
    if(rename&&route.op!=='rename'&&route.op!=='open')return stale();
    if(rename){
      const name=clean(rename[1]);
      if(!safe(name)||d.attempt)return stale();
      const result=await drafts.updateOne(guard,{$set:{name},$inc:{rev:1}});
      return result.modifiedCount?reply('เปลี่ยนชื่อฉบับร่างเป็น '+name,[button('ตรวจอีกครั้ง','open',{...base,rev:d.rev+1})]):stale();
    }
    if(route.op==='rename'){
      if(d.attempt)return reply('กรุณาตรวจผลการเขียนชีตก่อนแก้ไข',[back()]);
      editing.set(scope,route);
      return reply('ชื่อปัจจุบัน · '+d.name+'\nพิมพ์ชื่อโครงการใหม่ได้เลย เช่น ระบบจองห้องประชุม',[back()]);
    }
    if(['keep','cancel'].includes(route.op)){
      const result=await drafts.updateOne(guard,{$set:{closed:true,decision:route.op,reviewer:uid}});
      return result.modifiedCount?reply('ปิดฉบับร่างแล้ว เก็บ Checklist เดิมไว้ ไม่มีการเขียนชีตเพิ่ม',[menuButton]):stale();
    }
    const group=deps.checklist.groupName(d.key);
    const tasks=await records.find({scope:d.key,done:false,_id:{$in:d.lines.map(l=>l.id)}}).toArray();
    const entries=d.lines.flatMap(l=>{
      const item=tasks.find(i=>i._id===l.id);
      if(!item||item.task)return [];
      const user=users.find(u=>u.id===item.owner);
      return [{...l,title:item.title,owner:user?.id,alias:user?.excelAlias?.trim(),name:user?.name,due:item.due}];
    });
    const baseline=(items:Item[])=>digest(items.map(i=>[i._id,i.title,i.owner,i.due,i.task,i.module,i.feature]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
    const original=baseline(tasks);
    const origin=channels.get(d.key.split(':')[0] as ChatPlatform);
    const recipients=new Map<string,string>();
    if(webCall||d.web){
      const roster=await deps.checklist.roster(d.key);
      const links=await origin?.links();
      if(roster&&links)for(const member of roster.members){
        const owner=links.get(member.id);
        if(owner)recipients.set(owner,member.id);
      }
    }
    const members=users.filter(u=>recipients.has(u.id)&&(actor.role==='admin'||actor.id===u.id||choices.some(p=>p.memberIds?.includes(u.id))));
    if(webCall){
      const {body}=webCall;
      const baselineRows=entries.map(e=>({id:e.id,module:e.module,feature:e.feature,title:e.title,owner:e.owner,
        start:'',date:e.due.slice(0,10),due:e.due,status:'todo' as const,note:'',detail:'',removed:false}));
      if(d.attempt||d.projectId)throw new DraftError('มีการบันทึกก่อนหน้า กรุณาตรวจผลจากแชตส่วนตัวก่อน');
      if(d.web&&original!==d.web.baseline)throw new DraftError('Checklist ต้นทางเปลี่ยนแล้ว กรุณาตรวจรายการก่อนดำเนินการ');
      if(body.op==='load'){
        webCall.output={id:d._id,rev:d.rev,name:d.name,originalName:d.web?.originalName??d.name,group,quote:d.quote,baseline:original,
          original:baselineRows,rows:d.web?.rows??baselineRows,created:day(d.created),
          members:members.map(m=>({id:m.id,name:m.name})),
          projects:choices.map(p=>({id:p.id,name:p.name,url:p.sourceSheetUrl}))};
        return true;
      }
      if(body.baseline!==original)throw new DraftError('งานต้นทางเปลี่ยนแล้ว กรุณาโหลดใหม่');
      if(body.op==='save'){
        const name=clean(body.name);
        if(!safe(name)||String(body.name).length>120)throw new DraftError('กรุณาตรวจชื่อโครงการ');
        const rows=webRows(body.rows,new Set(baselineRows.map(t=>t.id)),new Set(members.map(m=>m.id)));
        if(baselineRows.some(r=>!rows.some(x=>x.id===r.id)))throw new DraftError('กรุณาใช้ปุ่มลบเพื่อทำเครื่องหมายงาน');
        const web={uid,baseline:original,originalName:d.web?.originalName??d.name,rows};
        if(!(await drafts.updateOne(guard,{$set:{web,name},$inc:{rev:1}})).modifiedCount)return stale();
        webCall.output={rev:d.rev+1};
        return true;
      }
    }
    if(d.web){
      const active=d.web.rows.filter(r=>!r.removed);
      if(route.op!=='open'&&route.op!=='cancelAsk'){
        if(original!==d.web.baseline)return stale();
        if(!active.length||active.some(r=>!r.module||!r.feature||!r.title||!r.owner||!members.some(m=>m.id===r.owner)||
          (r.start&&r.date&&r.start>r.date)))return reply('โปรดตรวจ Module, Feature, ชื่องาน, ผู้รับผิดชอบ และช่วงวันที่ในหน้าเว็บ');
        if(new Set(active.map(r=>JSON.stringify([r.module,r.feature,r.title]).toLowerCase())).size!==active.length)return reply('พบชื่องานซ้ำใน Feature เดียวกัน');
      }
      entries.splice(0,entries.length,...active.map(r=>{
        const u=users.find(user=>user.id===r.owner);
        return {...r,owner:u?.id,name:u?.name,alias:u?.excelAlias?.trim()};
      }));
    }
    if(d.projectId){
      const saved=(state[STORAGE_KEYS.projects] as Project[]).find(p=>p.id===d.projectId);
      if(!saved||!choices.some(p=>sheetId(p)===sheetId(saved))||
        (actor.role!=='admin'&&actor.id!==saved.supervisorId))return stale();
      if(route.op!=='attach')return reply('เพิ่ม '+saved.name+' ในชีตและ TaskFlow แล้ว ยังต้องเชื่อมกับกลุ่ม '+deps.checklist.groupName(d.key),
        [button('เชื่อมกลุ่มอีกครั้ง','attach',base)]);
      await deps.checklist.attach(d.key,saved.id);
      await drafts.updateOne(guard,{$set:{closed:true,reviewer:uid}});
      return reply('✅ เชื่อมโครงการ '+saved.name+' กับกลุ่มแล้ว',[menuButton]);
    }
    if(!d.web&&route.op==='open'&&!edit&&!d.attempt){
      const features=await suggestFeatures(entries.map(e=>({...e,feature:e.feature})),deps.suggest);
      const updates=new Map(entries.flatMap((e,i)=>!e.manual&&features[i]!==e.feature?[[e.id,features[i]] as const]:[]));
      if(updates.size){
        const lines=d.lines.map(l=>updates.has(l.id)?{...l,feature:updates.get(l.id)!}:l);
        if(!(await drafts.updateOne(guard,{$set:{lines},$inc:{rev:1}})).modifiedCount)return stale();
        d.rev++;base.rev=d.rev;
        for(const e of entries)if(updates.has(e.id))e.feature=updates.get(e.id)!;
      }
    }
    // Group by first occurrence so the preview and the sheet merge the same adjacent rows.
    const sections=new Map<string,Map<string,typeof entries>>();
    for(const e of entries){
      const features=sections.get(e.module)??new Map<string,typeof entries>();
      const rows=features.get(e.feature)??[];
      rows.push(e);features.set(e.feature,rows);sections.set(e.module,features);
    }
    entries.splice(0,entries.length,...[...sections.values()].flatMap(m=>[...m.values()].flat()));
    const view=digest(entries);
    const step={...base,view};
    if(route.view&&route.view!==view&&route.op!=='open')return stale();
    if(edit||route.op==='assign'){
      if(d.attempt||route.view!==digest(entries))return stale();
      if(edit?.kind==='feature'){
        const selected=edit.numbers.map(n=>entries[n-1]);
        if(!safe(edit.feature)||edit.feature.length>100||selected.some(e=>!e)||new Set(selected.map(e=>e.module)).size>1)
          return reply('กรุณาเลือกเลข Task ที่อยู่ใน Module เดียวกันและระบุชื่อ Feature',[back()]);
        const lines=d.lines.map(l=>selected.some(e=>e.id===l.id)?{...l,feature:edit.feature,manual:true}:l);
        const changed=await drafts.updateOne(guard,{$set:{lines},$inc:{rev:1}});
        if(!changed.modifiedCount)return stale();
        return handle(platform,chat,button('ดูฉบับร่าง','open',{id:d._id,rev:d.rev+1}).data);
      }
      const command=edit?.kind==='owner'?edit:route.assignment;
      if(!command)return stale();
      const selected=entries.filter(e=>normalize(e.module)===normalize(command.module));
      const roster=await deps.checklist.roster(d.key);
      const origin=channels.get(d.key.split(':')[0] as ChatPlatform);
      const match=roster&&origin&&resolveMember(command.person,users,roster,await origin.links());
      if(!selected.length)return reply('ไม่พบ Module นี้ ลองคัดลอกชื่อจากฉบับร่าง',[back()]);
      if(!match||!origin||!roster)return reply('ชื่อซ้ำหรือยังไม่ได้เชื่อมบัญชี กรุณาตรวจชื่อเต็มของสมาชิกกลุ่ม',[back()]);
      if(actor.role!=='admin'&&actor.id!==match.owner&&!choices.some(p=>p.memberIds?.includes(match.owner)))
        return reply('ผู้รับงานไม่ได้อยู่ในโครงการที่คุณดูแล',[back()]);
      const affected=selected.filter(e=>e.owner!==match.owner);
      if(!affected.length)return reply('งานใน Module นี้เป็นของ '+match.ownerName+' อยู่แล้ว',[back()]);
      const signature=digest([entries,match,command.module]);
      if(route.op!=='assign'){
        const review=affected.map(e=>'• '+e.title+' · '+(e.name||'รอผู้รับงาน')+' → '+match.ownerName);
        return reply(['📁 '+d.name+' · '+selected[0].module,...review,'ยืนยันเพื่อปรับ Checklist และฉบับร่าง ยังไม่เขียนชีต'].join('\n'),
          [button('ยืนยันมอบหมาย','assign',{...base,view:digest(entries),assignment:command,signature}),back()]);
      }
      if(route.signature!==signature||(await channel.links()).get(chat)!==uid)return stale();
      const lock=token();
      if(!(await drafts.updateOne(guard,{$set:{lock}})).modifiedCount)return stale();
      let count=0;
      try{
        for(const e of affected){
          const result=await records.updateOne({_id:e.id,scope:d.key,title:e.title,due:e.due,done:false,
            owner:e.owner??{$exists:false},task:{$exists:false}},
            {$set:{...match,managedBy:uid,needsReview:false,remindedAt:0,module:e.module,feature:e.feature,
              next:e.due?Date.parse(e.due+':00+07:00'):Date.now()+86400000}});
          count+=result.modifiedCount;
        }
      }finally{
        await drafts.updateOne({_id:d._id,lock},{$unset:{lock:''},$inc:{rev:1}});
        deps.checklist.invalidate?.(d.key);
      }
      if(count!==affected.length)return reply('ปรับได้ '+count+' จาก '+affected.length+' งาน มีข้อมูลเปลี่ยน กรุณาตรวจอีกครั้ง',[menuButton]);
      const notice='📋 คุณได้รับงาน · '+d.name+'\n📁 '+selected[0].module+'\n'+affected.map(e=>'• '+e.title).join('\n');
      try{
        if((await origin.links()).get(match.recipient)!==match.owner)throw Error('link changed');
        await origin.send(match.recipient,{text:notice,buttons:[]});
      }catch{await reply('ปรับผู้รับงานแล้ว แต่ส่งข้อความส่วนตัวไม่สำเร็จ');}
      return handle(platform,chat,button('ดูฉบับร่าง','open',{id:d._id,rev:d.rev+1}).data);
    }
    const matches=choices.filter(p=>keyOf(p.name)===keyOf(d.name));
    const sameName=matches.length>0&&!d.attempt;
    const heading='📍 '+group+'\n💬 “'+d.quote+'”';
    const preview=projectPreview(d.name,entries.map(e=>({...e,
      detail:(e.name||'รอผู้รับงาน')+' · '+(e.due.replace('T',' ')||e.date||'ไม่ระบุเวลา')})));
    const status=d.attempt?'โปรดตรวจผลการบันทึกในชีตก่อนลองใหม่':'ฉบับร่าง ณ '+new Date(Date.now()+25200000).toISOString().slice(0,16).replace('T',' ')+' น. · รอยืนยัน';
    if(route.op==='open'){
      editing.set(scope,{...route,rev:d.rev,view:digest(entries),until:Date.now()+1800000});
      return reply([heading,preview,...(sameName?['มีโครงการชื่อนี้แล้ว ยืนยันเพื่อเลือกเพิ่มงานในโครงการเดิม หรือเปลี่ยนชื่อหากเป็นโครงการใหม่']:[]),status].join('\n\n'),[
      ...(deps.webOrigin?[webButton(),button('ดูร่างล่าสุด','open',base)]:[button('ชื่อโครงการ','rename',base)]),
      button('ยืนยันฉบับร่าง',sameName?'existing':'new',step),button('ยกเลิกฉบับร่าง','cancelAsk',base),menuButton]);
    }
    if(route.op==='cancelAsk')return reply('ยกเลิกฉบับร่าง '+d.name+' หรือไม่? Checklist จะยังอยู่ตามเดิม',
      [button('ยืนยันยกเลิก','cancel',base),back()]);
    const existing=['existing','route','queue'].includes(route.op);
    if(route.op==='new'||route.op==='existing'){
      const targets=existing?[...matches,...choices.filter(p=>!matches.includes(p))]:[...new Map(choices.map(p=>[JSON.stringify([sheetId(p),p.supervisorId]),p])).values()];
      const part=targets.slice(page,page+6);
      const buttons=part.map((p,i)=>button('เลือก '+(page+i+1)+' '+p.name,existing?'route':'review',{...step,target:p.id}));
      if(page)buttons.push(button('ก่อนหน้า',route.op,{...base,page:page-6}));
      if(page+6<targets.length)buttons.push(button('ถัดไป',route.op,{...base,page:page+6}));
      if(!existing&&!d.attempt)buttons.push(button('เลือกโครงการเดิม','existing',step));
      return reply([existing?'เพิ่มงานในโครงการใด?':'เลือกชีตเดิมที่จะเพิ่มโครงการ '+d.name,...part.map((p,i)=>
        (page+i+1)+'. '+(existing?'':'ชีตของ ')+p.name+'\n'+p.sourceSheetUrl)].join('\n\n'),[...buttons,back()]);
    }
    const target=choices.find(p=>p.id===route.target);
    if(!target)return stale();
    const id=sheetId(target)!;
    const url=target.sourceSheetUrl!;
    const name=existing?target.name:d.name;
    const supervisor=users.find(u=>u.id===target.supervisorId);
    if(!supervisor)return reply('กรุณาตรวจหัวหน้าโครงการต้นทาง',[back()]);
    if(!entries.length)return reply('ไม่มีงานค้างที่จะเพิ่มแล้ว',[back()]);
    if(entries.some(e=>!e.alias||users.filter(u=>u.excelAlias&&keyOf(u.excelAlias)===keyOf(e.alias!)).length!==1))
      return reply('กรุณาเลือกผู้รับงาน และตรวจ Excel Alias ให้ครบและไม่ซ้ำก่อน',[back()]);
    const date=day(d.created);
    const adds:SheetAdd[]=entries.map(e=>({kind:'add',project:name,module:e.module,feature:e.feature,title:e.title,
      owner:e.alias!,start:e.start||((e.date||e.due.slice(0,10)||date)<date?(e.date||e.due.slice(0,10)):date),end:e.date||e.due.slice(0,10)||e.start||date,status:e.status||'todo',note:e.note||'',...(e.detail?{detail:e.detail}:{})}));
    const signature=digest([id,name,supervisor.id,entries]);
    if(!existing&&new Set(adds.map(a=>JSON.stringify([keyOf(a.module),keyOf(a.feature),keyOf(a.title)]))).size!==adds.length)
      return reply('พบชื่องานซ้ำในโมดูลเดียวกัน กรุณาตรวจ Checklist ก่อน',[back()]);
    if(d.attempt&&d.attempt!==signature)return reply('มีการลองบันทึกก่อนหน้า กรุณาตรวจชีตเดิมก่อน',[back()]);
    if(!existing&&(state[STORAGE_KEYS.projects] as Project[]).some(p=>keyOf(p.name)===keyOf(name)))
      return reply('ชื่อโครงการนี้มีอยู่แล้ว กรุณาเลือกโครงการเดิมหรือแก้ชื่อ',[back()]);
    if(route.op==='review'||route.op==='route'){
      if(d.web&&adds.some(a=>a.detail||a.note)){
        const grid=await deps.sheets.readTaskSheet(id);
        if(adds.some(a=>a.detail)&&!grid.values[0].includes('แผนงานละเอียด'))return reply('ชีตปลายทางไม่มีคอลัมน์แผนงานละเอียด');
        if(adds.some(a=>a.note)&&!grid.values[0].includes('เพิ่มเติม'))return reply('ชีตปลายทางไม่มีคอลัมน์เพิ่มเติม');
      }
      const review=projectPreview(name,adds.map((a,i)=>({...a,detail:a.owner+' · '+a.start+' → '+a.end+(entries[i].due?' · เตือน '+entries[i].due.slice(11)+' น.':'')})));
      return reply([existing?'ส่งเข้าคิวอนุมัติงานเดิม':'เพิ่มโครงการและเชื่อมกับกลุ่ม '+group,url,'หัวหน้า '+supervisor.name,review,...(d.web?['เมื่อยืนยันจะปรับ Checklist ทันที งานที่เอาออกจากตารางยังอยู่ใน Checklist เดิม'+(existing?' ส่วนชีตต้องอนุมัติในคิวอีกครั้ง':'')]:[])].join('\n\n'),
        [button(existing?'ยืนยันส่งเข้าคิว':'ยืนยันสร้างโครงการ',existing?'queue':'write',{...base,target:target.id,signature}),back()]);
    }
    const syncChecklist=async()=>{
      if(!d.web)return [];
      const failed:string[]=[];
      const [kind,...chatParts]=d.key.split(':');
      for(const e of entries){
        const previous=tasks.find(t=>t._id===e.id);
        const recipient=e.owner&&recipients.get(e.owner);
        if(!recipient||!e.owner){failed.push(e.title);continue}
        const fields={module:e.module,feature:e.feature,title:e.title,due:e.due,owner:e.owner,ownerName:e.name,
          recipient,managedBy:uid,needsReview:false,...(e.status==='completed'?{done:true,completedAt:Date.now()}:{}),next:e.due?Date.parse(e.due+':00+07:00'):Date.now()+86400000,advanceFor:null,remindedAt:0};
        try{
          if(previous){
            if(e.status!=='completed'&&previous.title===e.title&&previous.owner===e.owner&&previous.due===e.due&&previous.module===e.module&&previous.feature===e.feature)continue;
            const result=await records.updateOne({_id:e.id,scope:d.key,task:{$exists:false},done:false,title:previous.title,
              due:previous.due,owner:previous.owner??{$exists:false}},{$set:fields});
            if(!(result.matchedCount??result.modifiedCount))failed.push(e.title);
          }else{
            const result=await records.updateOne({_id:e.id},{$setOnInsert:{done:false,...fields,scope:d.key,platform:kind as ChatPlatform,
              group:true,chat:chatParts.join(':'),createdAt:Date.now()}},{upsert:true});
            if(!result.upsertedCount)failed.push(e.title);
          }
        }catch{failed.push(e.title)}
      }
      deps.checklist.invalidate?.(d.key);
      return failed;
    };
    if(route.signature!==signature||!['queue','write'].includes(route.op)||(await channel.links()).get(chat)!==uid)return stale();
    const lock=token();
    if(!(await drafts.updateOne(guard,{$set:{lock}})).modifiedCount)return stale();
    let failed:string[]=[];
    try{
      if(existing){
        await enqueue({key:d.key,group,projectId:target.id,project:name,sheetId:id,requester:uid,checkpoint:d.created,
          items:adds.map((change,i)=>({change,n:i+1,spreadsheetId:id,evidence:{quote:d.quote,speaker:group}}))});
      }else{
        const projectId=await deps.run(async repo=>{
          const current=await repo.loadAll();
          const approver=current.users.find(u=>u.id===uid);
          const anchor=current.projects.find(p=>p.id===target.id);
          if(!approver||!anchor||anchor.sourceSheetUrl!==url||anchor.supervisorId!==supervisor.id||
            !(await allowed(d,approver)).some(p=>p.id===anchor.id)||current.projects.some(p=>keyOf(p.name)===keyOf(name))||
            entries.some(e=>current.users.find(u=>u.id===e.owner)?.excelAlias?.trim()!==e.alias))throw Error('context changed');
          const grid=await deps.sheets.readTaskSheet(id);
          if(!parseTaskGrid(grid).rows.some(row=>keyOf(row.project)===keyOf(anchor.name)))throw Error('source missing');
          const activeItems=await records.find({scope:d.key,done:false,_id:{$in:d.lines.map(e=>e.id)}}).toArray();
          if((d.web?baseline(activeItems)!==d.web.baseline:entries.some(e=>!activeItems.some(item=>item._id===e.id&&!item.task&&item.owner===e.owner&&item.due===e.due&&item.title===e.title)))||
             (await channel.links()).get(chat)!==uid||!(await deps.checklist.projects(d.key)).includes(anchor.id))throw Error('stale draft');
          const findRows=(sheet:SheetGrid)=>parseTaskGrid(sheet).rows.filter(r=>keyOf(r.project)===keyOf(name));
          if(!findRows(grid).length){
            const requests=projectRows(grid,adds,await deps.sheets.taskTemplate?.(grid));
            const marked=await drafts.updateOne({_id:d._id,lock},{$set:{attempt:signature}});
            if(!marked.matchedCount&&!marked.modifiedCount)throw Error('lock lost');
            await deps.sheets.batchUpdate(id,requests);
            deps.invalidate?.(id);
          }else if(!d.attempt)throw Error('duplicate');
          const verifiedGrid=await deps.sheets.readTaskSheet(id);
          const verified=findRows(verifiedGrid);
          if(verified.length!==adds.length||!adds.every((a,i)=>{
            const r=verified[i];
            return r.title===a.title&&r.module===a.module&&r.feature===a.feature&&r.owner===a.owner&&r.start===a.start&&r.end===a.end&&r.status===a.status&&(!a.note||r.note===a.note)&&(!a.detail||verifiedGrid.values[r.row]?.[verifiedGrid.values[0].indexOf('แผนงานละเอียด')]===a.detail);
          }))throw Error('unverified');
          const result=await repo.importProjects({sourceName:'Google Sheets',supervisorId:supervisor.id,
            projects:[{name,sourceSheetUrl:url,tasks:adds.map((a,i)=>({title:a.title,module:a.module,feature:a.feature,
              description:[a.note,a.detail].filter(Boolean).join('\n'),ownerName:a.owner,assigneeId:entries[i].owner,status:a.status,startDate:a.start,dueDate:a.end}))}]});
          if(result.projectCount!==1)throw Error('sync failed');
          return (await repo.loadAll()).projects.find(p=>p.name===name)!.id;
        });
        await drafts.updateOne({_id:d._id,lock},{$set:{projectId}});
        failed=await syncChecklist();
        await deps.checklist.attach(d.key,projectId);
      }
      if(existing)failed=await syncChecklist();
      await drafts.updateOne({_id:d._id,lock},{$set:{closed:true,reviewer:uid},$unset:{lock:''}});
    }catch{
      if((await drafts.findOne({_id:d._id}))?.projectId)
        return reply('บันทึกชีตและ TaskFlow แล้ว เชื่อมกลุ่มไม่สำเร็จ',[button('เชื่อมกลุ่มอีกครั้ง','attach',base)]);
      return reply('ยังยืนยันผลไม่ได้ โปรดตรวจชื่อโครงการ คอลัมน์ และสิทธิ์ชีตก่อนลองใหม่\n'+url,[menuButton]);
    }finally{
      await drafts.updateOne({_id:d._id,lock},{$unset:{lock:''}});
    }
    const warnings=[];
    if(failed.length)warnings.push('⚠️ Checklist ยังไม่อัปเดต '+failed.join(', '));
    return reply([(existing?'ส่งเข้าคิวแล้ว พิมพ์ “ชีตรออนุมัติ” เพื่ออนุมัติการเพิ่มงาน':'✅ เพิ่ม '+name+' ในชีตเดิมและซิงก์ TaskFlow แล้ว\n'+url),...warnings].join('\n'),[menuButton]);
  }
  function prune(){
    for(const cache of [routes,editing])for(const [key,route] of cache)if(route.until<=Date.now())cache.delete(key);
  }
  return {web,handle,visible,menuButton,prune,leave:(scope:string)=>editing.delete(scope),hasPending:()=>drafts.findOne(open)};
}
