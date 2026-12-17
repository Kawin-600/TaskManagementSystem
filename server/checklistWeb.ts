import express from 'express';
import type {Db} from 'mongodb';
import {randomBytes} from 'node:crypto';
import {STORAGE_KEYS} from '../src/config/appConfig';
import {checklistUser} from './draftWeb';
import type {Checklist,Item} from './checklist';
import {workRows} from './checklistWork';
import type {SheetTaskReader} from './sheetTaskReader';
import type {ApprovalInbox} from './sheetApprovalInbox';

export function checklistRouter(db:Db,load:()=>Promise<Record<string,unknown>>,bot:Checklist,
  channel:ApprovalInbox['privateChannel'],read?:SheetTaskReader['rows']){
  const router=express.Router();
  const records=db.collection<Item>('checklist');
  router.post('/api/draft-editor/checklist',express.json({limit:'4kb'}),async(req,res)=>{
    res.set('Cache-Control','no-store');
    const uid=checklistUser(req);
    if(!uid||req.body?.uid!==uid||req.get('x-taskflow')!=='checklist')return res.sendStatus(401);
    const state=await load();
    if(!(state[STORAGE_KEYS.users] as {id:string}[]).some(u=>u.id===uid))return res.sendStatus(403);
    const {op,id,title,due}=req.body;
    if(op==='work'){
      const data=await workRows(state,uid,undefined,read);
      if(typeof data==='string')return res.json({notice:data,items:[]});
      const alerts=new Map<string,string[]>();
      const pending=await records.find({owner:uid,done:false,work:{$exists:true}}).toArray();
      for(const item of pending){
        if(!item.work||!item.due)continue;
        const {project,ref,title,module,feature}=item.work;
        const key=JSON.stringify([project,ref,title,module,feature]);
        alerts.set(key,[...(alerts.get(key)??[]),item.due]);
      }
      return res.json({notice:data.missing?'อ่านข้อมูลไม่ครบ '+data.missing+' โครงการ':'',
        items:data.visible.map(({project,module,feature,title,end,status,row,ref,note,start})=>({
          reminders:alerts.get(JSON.stringify([project,ref,title,module,feature]))?.sort(),
          id:project+'-'+row,ref,note,start,project,module,feature,title,due:end||'',status,done:status==='completed'
        }))});
    }
    const link=await channel(uid);
    if(op==='add'){
      if(typeof title!=='string'||!title.trim()||title.length>160||typeof due!=='string')return res.sendStatus(400);
      const next=Date.parse(due+':00+07:00');
      if(due && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(due)||!Number.isFinite(next)||
        new Date(next+25200000).toISOString().slice(0,16)!==due))return res.sendStatus(400);
      const route=link??{platform:'line' as const,chat:''};
      await records.insertOne({_id:randomBytes(12).toString('hex'),...route,fromWeb:true,group:false,
        scope:link?link.platform+':'+link.chat:'web:'+uid,owner:uid,createdAt:Date.now(),
        title:title.trim(),due,done:false,...(link&&due?{next}:{})});
    }else if(op==='done'&&typeof id==='string'){
      const item=await records.findOneAndUpdate({_id:id,owner:uid,done:false},
        {$set:{done:true,completedAt:Date.now(),remindedAt:0}});
      if(!item)return res.sendStatus(409);
      bot.invalidate(item.scope);
    }else if(op!=='general')return res.sendStatus(400);
    const mine=await records.find({owner:uid,cancelled:{$ne:true}}).sort({createdAt:-1}).toArray();
    res.json({channel:link?.platform,items:mine.filter(i=>!i.work).map(i=>({id:i._id,title:i.title,due:i.due||i.plannedDay||'',done:!!i.done,
      source:i.work?'เตือนส่วนตัว · '+i.work.project+' · '+i.work.ref:i.repeatDays?(i.repeatDays===7?'เตือนทุกสัปดาห์':'เตือนทุกวัน'):i.group?bot.groupName(i.scope)||'แชตกลุ่ม':i.fromWeb?'TaskFlow':i.platform}))});
  });
  return router;
}
