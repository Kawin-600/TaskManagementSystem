import { expect,it,vi } from 'vitest';
import { STORAGE_KEYS } from '../../src/config/appConfig';
import { workList } from '../checklistWork';
import type { SheetTaskRow } from '../sheetGrid';

const actor={id:'u',role:'staff',excelAlias:'New'};
const state={
  [STORAGE_KEYS.users]:[actor],
  [STORAGE_KEYS.projects]:['A','B','C'].map(name=>({id:name,name,memberIds:name==='C'?[]:['u'],sourceSheetUrl:name}))
};
const read=vi.fn(async(project:string)=>[
  {project,owner:'Nest, new',title:'mine'+project,status:'todo'},
  {project,owner:'Nest',title:'theirs',status:'in_progress'},
  {project,owner:'New',title:'done',status:'completed'}
] as SheetTaskRow[]);
it('shows private co-owned sheet tasks only from visible projects',async()=>{
  const text=await workList(state,'u',undefined,read);
  expect(text).toContain('mineA');
  expect(text).toContain('mineB');
  expect(text).not.toMatch(/mineC|theirs|done/);
});
it('limits shared tasks to linked and visible projects',async()=>{
  const text=await workList(state,'u',['A','C'],read);
  expect(text).toContain('theirs');
  expect(text).not.toMatch(/mine[BC]|done/);
});
it('does not guess ambiguous aliases or report a failed read as empty',async()=>{
  expect(await workList({...state,[STORAGE_KEYS.users]:[actor,{...actor,id:'v'}]},'u',undefined,read)).toContain('ไม่ซ้ำ');
  expect(await workList(state,'u',undefined,async()=>{throw Error()})).toContain('อ่านชีตไม่ได้');
});
