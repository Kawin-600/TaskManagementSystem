import type {SheetGrid} from './googleSheets';
import {isoToSerial,parseTaskGrid,type SheetAdd} from './sheetGrid';

type Format={textFormat?:{fontFamily?:string;fontSize?:number;bold?:boolean};horizontalAlignment?:string;numberFormat?:{type?:string;pattern?:string}};
export type Template=Format[];

export function projectRows(grid:SheetGrid,tasks:SheetAdd[],template:Template=[],replace=0){
  const {columns:c}=parseTaskGrid(grid);
  const sheetId=grid.sheetId;
  const start=grid.values.length-replace;
  if(!tasks.length||start<2||replace>tasks.length||tasks.some(a=>a.project!==tasks[0].project))throw Error('invalid project rows');
  const key=(s:unknown)=>String(s??'').trim().normalize().toLowerCase();
  if(grid.values.slice(1,start).some(row=>key(row[c.project])===key(tasks[0].project)))throw Error('duplicate project');
  if([c.project,c.module,c.title,c.owner,c.status,c.start,c.end].some(n=>n<0)||tasks.some(t=>t.feature&&c.feature<0))throw Error('missing column');
  if(grid.merges.some(m=>m.startRowIndex<start+replace&&m.endRowIndex>start))throw Error('overlapping merged rows');
  const checks=!grid.values[0][9]&&!Object.values(c).includes(9)&&grid.values.slice(Math.max(1,start-8),start).some(row=>typeof row[9]==='boolean');
  const detail=grid.values[0].indexOf('แผนงานละเอียด');
  if((detail<0&&tasks.some(t=>t.detail))||(c.note<0&&tasks.some(t=>t.note)))throw Error('missing detail column');
  const width=Math.max(...Object.values(c),checks?9:-1,detail)+1;
  const requests:object[]=[];
  const range=(a:number,b:number,col:number,end=col+1)=>({sheetId,startRowIndex:start+a,endRowIndex:start+b,startColumnIndex:col,endColumnIndex:end});
  if(tasks.length>replace)requests.push({insertDimension:{range:{sheetId,dimension:'ROWS',startIndex:start+replace,endIndex:start+tasks.length},inheritFromBefore:true}});
  const rows=tasks.map((task,i)=>{
    const values=Array.from({length:width},(_,col)=>{
      const f=template[col];
      const heading=col===c.project||col===c.module;
      const date=col===c.start||col===c.end;
      const format={horizontalAlignment:f?.horizontalAlignment??(heading||date||col===c.status||col===9?'CENTER':'LEFT'),
        verticalAlignment:'MIDDLE',wrapStrategy:'WRAP',backgroundColorStyle:{rgbColor:{red:1,green:1,blue:1}},
        textFormat:{fontSize:f?.textFormat?.fontSize??12,fontFamily:f?.textFormat?.fontFamily??'Arial',bold:f?.textFormat?.bold??heading,foregroundColorStyle:{rgbColor:{red:0,green:0,blue:0}}},
        ...(date?{numberFormat:{type:'DATE',pattern:f?.numberFormat?.type==='DATE'?f.numberFormat.pattern||'d-mmm-yy':'d-mmm-yy'}}:{})};
      const data:Record<string,unknown>={userEnteredFormat:format};
      const prev=tasks[i-1];
      const sameModule=prev?.module===task.module;
      const string=col===c.project?(i===0?task.project:''):col===c.module?(sameModule?'':task.module):
        col===c.feature?(sameModule&&prev.feature===task.feature?'':task.feature):col===c.title?task.title:
        col===c.owner?task.owner:col===c.status?({todo:'Todo',in_progress:'Doing',review:'Review',completed:'Done'})[task.status]:col===c.note?task.note:col===detail?task.detail||'':'';
      if(string)data.userEnteredValue={stringValue:string};
      if(date)data.userEnteredValue={numberValue:isoToSerial(col===c.start?task.start:task.end)};
      if(checks&&col===9)data.userEnteredValue={boolValue:false};
      return data;
    });
    return {values};
  });
  requests.push({updateCells:{range:range(0,tasks.length,0,width),rows,fields:'userEnteredValue,userEnteredFormat'}});
  if(checks)requests.push({setDataValidation:{range:range(0,tasks.length,9),rule:{condition:{type:'BOOLEAN'},strict:true,showCustomUi:true}}});
  for(const col of [c.project,c.module,c.feature]){
    if(col<0)continue;
    const group=(t:SheetAdd)=>col===c.project?t.project:col===c.module?t.module:t.feature&&JSON.stringify([t.module,t.feature]);
    for(let i=0;i<tasks.length;){
      let j=i+1;
      while(j<tasks.length&&group(tasks[i])===group(tasks[j]))j++;
      if(j-i>1&&group(tasks[i]))requests.push({mergeCells:{range:range(i,j,col),mergeType:'MERGE_ALL'}});
      i=j;
    }
  }
  return requests;
}
