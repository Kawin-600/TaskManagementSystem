// @vitest-environment node
import {afterEach,expect,it,vi} from 'vitest';
import {createWorkspaceQueue} from '../workspaceQueue';
import {STORAGE_KEYS as K} from '../../src/config/appConfig';
import {catalog,createTaskTools} from '../aimianTools';
import {createAimianLine} from '../aimianLine';
import {createHmac} from 'node:crypto';
import {Readable} from 'node:stream';
import {lineAssistant} from '../lineAssistant';

const actor={uid:'a',chat:'U'+'1'.repeat(32)};
const staff={uid:'b',chat:'U'+'2'.repeat(32)};
const config={assistantId:'test',apiKey:'fake',baseUrl:'http://test.invalid'};
const create={projectId:'p',title:'รายงาน',dueDate:'2099-02-04'};
const user=(id:string,role:string)=>({id,name:id,email:id+'@example.org',avatar:'',color:'',role});
const project={id:'p',name:'Demo',supervisorId:'a',memberIds:['b'],description:'',color:''};
function setup(){
  let data:Record<string,unknown>={[K.users]:[user('a','supervisor'),user('b','staff'),user('c','staff')],
    [K.projects]:[project,{...project,id:'q',name:'secret',memberIds:[]}],[K.tasks]:[],[K.milestones]:[]};
  const run=createWorkspaceQueue({load:async()=>structuredClone(data),save:async s=>{data=s}});
  const sync=vi.fn(async()=>{});
  const insertOne=vi.fn();
  const records={insertOne,find:vi.fn(()=>({sort:()=>({limit:()=>({toArray:async()=>[{_id:'x',title:'demo'}]})})}))};
  const batch={id:'batch',projectId:'p',revision:1,items:[{n:1,text:'แก้งาน',remove:false}]};
  const web=vi.fn(async(_u:any,b:any)=>b.op==='sheetQueue'?{sheets:[batch]}:{message:'ok',updatedRows:1});
  const tools=createTaskTools({run,sync,db:{collection:()=>records} as never,approvals:{web} as never});
  return {tools,run,sync,insertOne,web,batch,records,bot:createAimianLine(tools,config)};
}
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers()});
function mock(...answers:unknown[]){
  const fn=vi.fn(async()=>Response.json({status:'completed',content:JSON.stringify(answers.shift())}));
  vi.stubGlobal('fetch',fn);
  return fn;
}
it('scopes all read tools and filters credentials',async()=>{
  const {tools,records}=setup();
  expect(catalog).toHaveLength(12);
  const read=async(name:string,args={})=>(await tools.execute(staff,name,args)).result;
  expect(await read('list_projects')).toMatchObject({total:1});
  expect(JSON.stringify(await read('list_projects'))).not.toMatch(/secret|example.org/);
  expect(await read('get_checklist')).toMatchObject({total:1});
  expect(records.find).toHaveBeenCalledWith(expect.objectContaining({owner:'b'}));
  expect(await read('summarize_project',{projectId:'p'})).toMatchObject({proposals:[]});
  await expect(read('summarize_project',{projectId:'q'})).rejects.toThrow();
  for(const name of ['search_tasks','get_my_tasks','get_overdue_tasks'])expect(await read(name)).toMatchObject({total:0});
  await expect(read('get_task',{taskId:'missing'})).rejects.toThrow();
});
it('limits writes, checks members and prevents invalid status transitions',async()=>{
  const {tools,sync}=setup();
  await expect(tools.execute(staff,'create_task',create)).rejects.toThrow();
  await expect(tools.execute(actor,'create_task',{...create,dueDate:'2099-02-30'})).rejects.toThrow();
  const p=await tools.execute(actor,'create_task',create);
  expect(sync).not.toHaveBeenCalled();
  const {result}=await tools.execute(actor,'create_task',create,p.proposal);
  const {taskId}=result as any;
  await expect(tools.execute(staff,'get_task',{taskId})).rejects.toThrow();
  await expect(tools.execute(actor,'assign_task',{taskId,assigneeId:'c'})).rejects.toThrow();
  const assign={taskId,assigneeId:'b'};
  const q=await tools.execute(actor,'assign_task',assign);
  await tools.execute(actor,'assign_task',assign,q.proposal);
  expect((await tools.execute(staff,'get_my_tasks',{})).result).toMatchObject({total:1});
  await expect(tools.execute(staff,'update_task',{taskId,status:'completed'})).rejects.toThrow();
  await expect(tools.execute(staff,'update_task',{taskId,assigneeId:'a'})).rejects.toThrow();
  const edit={taskId,status:'review'};
  const r=await tools.execute(staff,'update_task',edit);
  await tools.execute(staff,'update_task',edit,r.proposal);
  await expect(tools.execute(staff,'update_task',edit,r.proposal)).rejects.toThrow();
  expect(sync).toHaveBeenCalledTimes(3);
});
it('only schedules a future reminder for the linked LINE account after confirmation',async()=>{
  const {tools,insertOne}=setup();
  const args={title:'ประชุม',remindAt:'2099-03-01T03:00:00Z'};
  const {proposal}=await tools.execute(actor,'create_reminder',args);
  expect(insertOne).not.toHaveBeenCalled();
  await tools.execute(actor,'create_reminder',args,proposal);
  expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({chat:actor.chat,owner:'a',due:'2099-03-01T10:00'}));
});
it('rejects changed batches and batches containing deletions',async()=>{
  const {tools,web,batch}=setup();
  const a={projectId:'p',proposalId:'batch'};
  const {proposal}=await tools.execute(actor,'update_sheet',a);
  batch.revision++;
  await expect(tools.execute(actor,'update_sheet',a,proposal)).rejects.toThrow();
  const fresh=await tools.execute(actor,'update_sheet',a);
  await tools.execute(actor,'update_sheet',a,fresh.proposal);
  expect(web).toHaveBeenCalledWith({uid:'a'},expect.objectContaining({op:'sheetDecision',revision:2,selected:[1]}));
  batch.items[0].remove=true;
  await expect(tools.execute(actor,'update_sheet',a)).rejects.toThrow();
});
it('binds approval to the sender and rejects duplicates, cancellation and expiry',async()=>{
  const {bot,sync}=setup();
  const request={tool:'create_task',args:create};
  mock(request,request,request);
  const buttons=async()=> (await bot.handle(actor,'สร้างงาน')).quickReply!.items.map(i=>i.action.data);
  const [yes]=await buttons();
  await bot.handle({...actor,uid:'b'},yes,true);
  await bot.handle(actor,yes,false);
  expect(sync).not.toHaveBeenCalled();
  await Promise.all([bot.handle(actor,yes,true),bot.handle(actor,yes,true)]);
  expect(sync).toHaveBeenCalledTimes(1);
  const [old,no]=await buttons();
  await bot.handle(actor,no,true);await bot.handle(actor,old,true);
  const [late]=await buttons();
  vi.useFakeTimers();vi.advanceTimersByTime(301000);
  await bot.handle(actor,late,true);
  expect(sync).toHaveBeenCalledTimes(1);
});
it('routes a signed private LINE event and real quick reply postback through the tool handler',async()=>{
  const {bot,sync}=setup();
  const env={LINE_CHANNEL_SECRET:'secret',LINE_CHANNEL_ACCESS_TOKEN:'token'};
  const sent:any[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,opts:any)=>{
    if(url.endsWith('/run'))return Response.json({status:'completed',content:JSON.stringify({tool:'create_task',args:create})});
    sent.push(JSON.parse(opts.body).messages[0]);return Response.json({});
  }));
  const plugin=lineAssistant(env,{lineTools:bot,storageDir:'/tmp/empty-taskflow-test',chatStore:{
    listChatLinks:async()=>[{externalId:actor.chat,userId:'a'}]} as never});
  let handler:any;
  (plugin.configureServer as Function)({middlewares:{use:(fn:unknown)=>handler=fn}});
  const send=async(event:object)=>{
    const body=Buffer.from(JSON.stringify({events:[{...event,replyToken:'r',source:{type:'user',userId:actor.chat}}]}));
    const req=Object.assign(Readable.from([body]),{url:'/api/line/webhook',method:'POST',
      headers:{'x-line-signature':createHmac('sha256','secret').update(body).digest('base64')}});
    await handler(req,{writeHead:vi.fn(),end:vi.fn()},vi.fn());
  };
  await send({type:'message',message:{type:'text',text:'สร้างงานส่งรายงานพรุ่งนี้'}});
  expect(sent[0].text).toContain('รายงาน');
  expect(sync).not.toHaveBeenCalled();
  await send({type:'postback',postback:{data:sent[0].quickReply.items[0].action.data}});
  expect(sent[1].text).toContain('บันทึก');
  expect(sync).toHaveBeenCalledTimes(1);
});
it('runs the twelve direct commands without depending on the model',async()=>{
  const {bot,sync,insertOne}=setup();
  const fetchMock=vi.fn();vi.stubGlobal('fetch',fetchMock);
  const ask=(q:string)=>bot.handle(actor,'/tf '+q);
  const confirm=async(q:string)=>{
    const response=await ask(q);
    expect(response.quickReply,response.text).toBeDefined();
    return bot.handle(actor,response.quickReply!.items[0].action.data,true);
  };
  expect((await ask('โครงการ')).text).toContain('Demo');
  await confirm('สร้างงาน รายงาน ในโครงการ Demo ส่งพรุ่งนี้');
  expect((await ask('งานของฉัน')).text).toContain('รายงาน');
  expect((await ask('ค้นหางาน รายงาน')).text).toContain('รายงาน');
  expect((await ask('ดูงาน รายงาน')).text).toContain('รายงาน');
  expect((await ask('งานเกินกำหนด')).text).toContain('0 งาน');
  expect((await ask('เช็กลิสต์')).text).toContain('demo');
  expect((await ask('สรุปโครงการ Demo')).text).toContain('batch');
  await confirm('เปลี่ยนสถานะ รายงาน เป็น รอตรวจ');
  await confirm('มอบหมาย รายงาน ให้ b');
  await confirm('เตือน ประชุม พรุ่งนี้ 09:00');
  await confirm('แก้ชีต Demo batch');
  expect(insertOne).toHaveBeenCalledOnce();
  expect(sync).toHaveBeenCalledTimes(3);
  expect(fetchMock).not.toHaveBeenCalled();
});

it('requires a live grant and the approved arguments for native HTTP callbacks',async()=>{
  const express=(await import('express')).default;
  const {tools,sync}=setup();
  const bot=createAimianLine(tools,config,true);
  const api=express();api.use(bot.router);
  const server=api.listen(0,'127.0.0.1');
  await new Promise<void>((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject)});
  const address=server.address();
  if(!address||typeof address==='string')throw Error('port');
  const original=fetch;
  const request=(key:string,body?:object)=>original('http://127.0.0.1:'+address.port+'/api/aimian/'+(body?'tasks':'projects'),{
    method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const statuses:number[]=[];
  let lastKey='';
  vi.stubGlobal('fetch',vi.fn(async(url:string,opts:RequestInit)=>{
    lastKey=JSON.parse(String(opts.body)).upstreamAuth.Taskflow.bearerToken;
    if(url.endsWith('/run')){
      statuses.push((await request(lastKey)).status,(await request(lastKey,create)).status);
      return Response.json({status:'awaiting_approval',approval:{id:'req',externalUserId:actor.uid,
        toolName:'Taskflow.create_task',arguments:{body:create}}});
    }
    statuses.push((await request(lastKey,create)).status,(await request(lastKey,create)).status);
    return Response.json({status:'completed'});
  }));
  try{
    const card=await bot.handle(actor,'ช่วยจัดงานให้ที');
    expect((await request(lastKey)).status).toBe(401);
    const result=await bot.handle(actor,card.quickReply!.items[0].action.data,true);
    expect(result.text).toContain('บันทึก');
    expect(statuses).toEqual([200,403,200,403]);
    expect(sync).toHaveBeenCalledOnce();
  }finally{server.closeAllConnections();server.close()}
});
