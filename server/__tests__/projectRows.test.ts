import {it,expect} from 'vitest';
import {reviewAssignments,taskFeature} from '../projectPlanning';
import {projectRows} from '../projectRows';
import {parseTaskGrid,type SheetAdd} from '../sheetGrid';
import {applySheetRequests} from './helpers/applySheetRequests';

it('keeps explicitly agreed tasks and withholds vague commitments, including a separate row per role',()=>{
  const turns=['แบ่งหน้าที่','เดี๋ยวผมรับผิดชอบเอง','ตอนเหลือผมเอง','ผมทำ API เอง'].map((text,i)=>({text,sender:String(i),at:''}));
  const items=reviewAssignments(['API','database','ผู้ใช้ทั่วไป เจ้าหน้าที่ ผู้บริหาร'].map((title,i)=>({
    title,due:'',decision:'accepted',assignee:'self',source:i?2:4,quote:turns[i?1:3].text})),turns);
  expect(items.map(i=>i.title)).toEqual(['API','database','ผู้ใช้ทั่วไป','เจ้าหน้าที่','ผู้บริหาร']);
  expect(items[0].assignee).toBe('self');
  expect(items.slice(1).every(i=>i.needsReview&&!i.assignee)).toBe(true);
  expect(taskFeature('ระบบlogin','user password','ระบบlogin')).toBe('การเข้าสู่ระบบ');
});
it('formats only the inserted rows and keeps merges within the module and project',()=>{
  const grid={sheetId:1,spreadsheetId:'id',title:'Plan',merges:[],values:[
    ['ประเภท','Module','Feature','Task','Owner','Status','Start','End','เพิ่มเติม',''],
    ['Old','Old','','old task','','Done','','','',false]]};
  const tasks:SheetAdd[]=['Database','API','ผู้ใช้ทั่วไป','เจ้าหน้าที่','ผู้บริหาร'].map((title,i)=>({
    kind:'add',project:'New',module:i<2?'หลังบ้าน':'สิทธิ์',feature:i<2?title:'ระดับผู้ใช้งาน',title,
    owner:'Bob',status:'todo',start:'2026-12-15',end:'2026-12-15',note:''}));
  const requests=projectRows(grid,tasks);
  const out=applySheetRequests(grid,requests);
  expect(out.values[1]).toEqual(grid.values[1]);
  expect(out.merges.map(m=>[m.startColumnIndex,m.startRowIndex,m.endRowIndex])).toEqual([[0,2,7],[1,2,4],[1,4,7],[2,4,7]]);
  expect(parseTaskGrid(out).rows.slice(1).map(r=>r.feature)).toEqual(tasks.map(t=>t.feature));
  expect(out.values[2][9]).toBe(false);
  expect(requests[2]).toHaveProperty('setDataValidation.rule.condition.type','BOOLEAN');
  expect(requests[1]).toHaveProperty('updateCells.rows.0.values.0.userEnteredFormat.textFormat.foregroundColorStyle.rgbColor.red',0);
});

const turns=['มีงานใหม่เข้ามาทุกคน ระบบจองห้องประชุม','โดยที่มันแบ่งการทำงานออกเป็น 3 ส่วนหลักคือ 1 เรื่องระบบlogin 2การจัดการหลังบ้าน 3.การจัดการสิทธิ',
  'เรื่องระบบlogin จะมีงานย่อยคือ user password','การจัดการหลังบ้าน มันจะมี database และ api','การจัดการสิทธิ มี ผู้ใช้ทั่วไป เจ้าหน้าที่ ผู้บริหาร',
  'เดี๋ยวผมรับผิดชอบ ระบบlogin','อีก 2 งาน ฉันรับผิดชอบเอง'].map((text,i)=>({sender:i===5?'k':'p',at:i<6?'2026-12-15T18:31':'2026-12-15T18:32',text}));
const jobs=['User Password','Database','API','ผู้ใช้ทั่วไป','เจ้าหน้าที่','ผู้บริหาร'].map((title,i)=>({
  title,due:turns[i?6:5].at,request:i===0?3:i<3?4:5,decision:'uncertain' as const,
}));
it('assigns one Login task and the remaining two whole modules, ignoring message timestamps',()=>{
  const plan=reviewAssignments(jobs,turns);
  expect(plan.map(i=>i.source)).toEqual([6,7,7,7,7,7]);
  expect(plan.every(i=>i.assignee==='self'&&!i.due&&!i.needsReview)).toBe(true);
  expect(plan.map(i=>i.module)).toEqual(['ระบบlogin','การจัดการหลังบ้าน','การจัดการหลังบ้าน',...Array(3).fill('การจัดการสิทธิ')]);
});
it('retains confirmed module ownership but declines an inconsistent count or a refusal',()=>{
  for(const text of ['อีก 3 งาน ฉันรับผิดชอบเอง','อีก 2 งาน ฉันไม่รับผิดชอบ']){
    const out=reviewAssignments(jobs,[...turns.slice(0,-1),{...turns[6],text}]);
    expect(out[0].source).toBe(6);
    expect(out.slice(1).every(i=>!i.assignee)).toBe(true);
  }
});
it('keeps real deadlines and does not assign a contested module to the last speaker',()=>{
  const conversation=[...turns.slice(0,-1),{...turns[5],sender:'x'},turns[6]];
  const result=reviewAssignments(jobs.map(i=>({...i,due:'2026-12-16T08:00'})),conversation);
  expect(result.every(i=>i.needsReview&&i.due==='2026-12-16T08:00')).toBe(true);
});
it('writes draft notes and detailed plans to separate columns in the destination sheet',()=>{
  const grid={sheetId:1,spreadsheetId:'id',title:'Plan',merges:[],values:[
    ['ประเภท','Module','Feature','Task','Owner','Status','Start','End','เพิ่มเติม','','แผนงานละเอียด'],
    ['Old','Old','','old task','','Done','','','',false,'do not replace']]};
  const task:SheetAdd={kind:'add',project:'New',module:'Admin',feature:'Roles',title:'Check',owner:'Bob',status:'in_progress',start:'2026-12-16',end:'2026-12-17',note:'ข้อสังเกต',detail:'ตรวจสิทธิ์'};
  const out=applySheetRequests(grid,projectRows(grid,[task]));
  expect(out.values[2].slice(8)).toEqual(['ข้อสังเกต',false,'ตรวจสิทธิ์']);
  expect(out.values[1]).toEqual(grid.values[1]);
});
