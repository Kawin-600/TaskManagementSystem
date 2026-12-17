import {expect,it,vi} from 'vitest';
import {render,screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DraftsPage from './DraftsPage';

it('switches queues and asks before assigning a pending job',async()=>{
  const user=userEvent.setup();
  const calls:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(_url:string,init:RequestInit)=>{
    const request=JSON.parse(String(init.body));
    calls.push(request.op);
    const data=request.op==='list'?{drafts:[]}:request.op==='jobs'?
      {jobs:[{id:'t',title:'รายงาน',group:'LINE · Ontest',due:'',choices:[{id:'b',name:'กวิน'}]}]}:
      {message:'มอบหมายเรียบร้อยแล้ว'};
    return {ok:true,json:async()=>data};
  }));
  try{
    render(<DraftsPage/>);
    await user.click(await screen.findByRole('button',{name:/งานรอผู้รับผิดชอบ/}));
    await user.selectOptions(await screen.findByLabelText('ผู้รับงาน รายงาน'),'b');
    await user.click(screen.getByRole('button',{name:'มอบหมาย'}));
    expect(calls).toEqual(['list','jobs']);
    await user.click(screen.getByRole('button',{name:'ยืนยัน'}));
    expect(await screen.findByText('ไม่มีงานรอผู้รับผิดชอบ')).toBeVisible();
    expect(calls).toEqual(['list','jobs','assignJob']);
    await user.click(screen.getByRole('button',{name:/โครงการรอตรวจ/}));
    expect(await screen.findByText('ยังไม่มีโครงการรอตรวจ')).toBeVisible();
  }finally{vi.unstubAllGlobals();}
});
