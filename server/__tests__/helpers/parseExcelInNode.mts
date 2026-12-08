// Runs parseProjectExcel under plain Node (tsx), the way the server does, on a tiny workbook.
import * as XLSX from 'xlsx';
const { parseProjectExcel } = await import("../../../src/services/excelProjectImport.ts");
const X = XLSX.default ?? XLSX;
const ws = X.utils.aoa_to_sheet([['ประเภท','Module','Feature','Task','Owner','Status','Start','End'],['P','M','F','T','New','Done', 46000, 46001]]);
const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Plan');
const buf = X.write(wb, { type: 'array', bookType: 'xlsx' });
const r = await parseProjectExcel(buf);
console.log(JSON.stringify(r.projects.map((p) => p.tasks.map((t) => [t.title, t.ownerName, t.startDate, t.dueDate]))));
