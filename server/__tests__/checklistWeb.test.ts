// @vitest-environment node
import { expect,it,vi } from 'vitest';
import {once} from 'node:events';
import express from 'express';
import {checklistRouter} from '../checklistWeb';
import {draftLogin} from '../draftWeb';
import {STORAGE_KEYS} from '../../src/config/appConfig';

it('uses the login cookie for private records and scopes completion to the owner',async()=>{
  const records={insertOne:vi.fn(),findOneAndUpdate:vi.fn(),find:vi.fn(()=>({sort:()=>({toArray:async()=>[]})}))};
  const app=express();
  app.get('/login',(_,res)=>{draftLogin(res,'u');res.end();});
  app.use(checklistRouter({collection:()=>records} as never,async()=>({[STORAGE_KEYS.users]:[{id:'u'}]}),{} as never,async()=>({platform:'telegram',chat:'123'})));
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    const addr=server.address();
    if(!addr||typeof addr==='string')throw Error();
    const base='http://127.0.0.1:'+addr.port;
    const cookie=(await fetch(base+'/login')).headers.get('set-cookie')!.split(';')[0];
    const post=(body:object)=>fetch(base+'/api/draft-editor/checklist',{method:'POST',headers:{cookie,'content-type':'application/json','x-taskflow':'checklist'},body:JSON.stringify(body)});
    expect((await post({uid:'v',op:'general'})).status).toBe(401);
    expect((await post({uid:'u',op:'add',title:'coffee',due:'2027-01-01T08:00'})).ok).toBe(true);
    expect(records.insertOne).toHaveBeenCalledWith(expect.objectContaining({owner:'u',chat:'123',next:Date.parse('2027-01-01T01:00Z')}));
    expect(records.find).toHaveBeenCalledWith({owner:'u',cancelled:{$ne:true}});
    expect((await post({uid:'u',op:'done',id:'another'})).status).toBe(409);
    expect(records.findOneAndUpdate.mock.calls[0][0]).toEqual({_id:'another',done:false,owner:'u'});
  }finally{server.close();}
});
