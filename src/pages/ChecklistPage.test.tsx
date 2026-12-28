import { expect, it, vi } from 'vitest';
import { render,screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChecklistPage } from './ChecklistPage';
vi.mock('../state/AuthContext',()=>({useAuth:()=>({currentUser:{id:'u'}})}));
it('adds and closes a general item and shows sheet work read-only',async()=>{
  const user=userEvent.setup();
  const fetchMock=vi.fn(async (_url:string,init:RequestInit)=>{
    const body=JSON.parse(String(init.body));
    const work=body.op==='work';
    return {ok:true,json:async()=>({items:body.op==='general'?[]:[{id:'a',due:'',title:work?'ส่งรายงาน':'ซื้อกาแฟ',reminders:['2026-12-17T07:00'],note:work?'ตรวจยอดก่อนส่ง':'',ref:'R15',project:work?'โครงการ A':'',done:body.op==='done'}]})};
  });
  vi.stubGlobal('fetch',fetchMock);
  try{
    render(<ChecklistPage/>);
    await user.type(await screen.findByLabelText('ชื่อกิจกรรม'),'ซื้อกาแฟ');
    await user.click(screen.getByText('เพิ่ม'));
    await user.click(await screen.findByLabelText('ทำเสร็จ ซื้อกาแฟ'));
    await user.click(screen.getByRole('button',{name:'ยกเลิก'}));
    expect(screen.getByLabelText('ทำเสร็จ ซื้อกาแฟ')).toBeVisible();
    expect(fetchMock.mock.calls.some(([,init])=>JSON.parse(String(init.body)).op==='done')).toBe(false);
    await user.click(screen.getByLabelText('ทำเสร็จ ซื้อกาแฟ'));
    await user.click(screen.getByRole('button',{name:'ยืนยัน'}));
    expect(await screen.findByText('เสร็จแล้ว 1')).toBeVisible();
    await user.click(screen.getByRole('button',{name:'งาน'}));
    expect(await screen.findByText('ส่งรายงาน')).toBeVisible();
    expect(screen.getByRole('heading',{name:'โครงการ A'})).toBeVisible();
    expect(screen.getByText('ตรวจยอดก่อนส่ง')).toBeVisible();
    expect(screen.getByText(/เตือนส่วนตัว.*07:00/)).toBeVisible();
    expect(screen.getByText('แถว 15')).toBeVisible();
    expect(screen.queryByLabelText(/ทำเสร็จ/)).toBeNull();
    expect(screen.queryByLabelText(/ลบรายการ/)).toBeNull();
    expect(screen.queryByText('เพิ่ม')).toBeNull();
  }finally{vi.unstubAllGlobals();}
});
