import { usePageMotion } from '../hooks/usePageMotion';
import { useState } from 'react';
import { Check, Minus, X, ShieldCheck } from 'lucide-react';

interface MatrixRow {
  capability: string;
  admin: { type: 'allow' | 'partial' | 'deny'; text: string };
  executive: { type: 'allow' | 'partial' | 'deny'; text: string };
  supervisor: { type: 'allow' | 'partial' | 'deny'; text: string };
  staff: { type: 'allow' | 'partial' | 'deny'; text: string };
}

const ROWS: MatrixRow[] = [
  {
    capability: 'การมองเห็นโปรเจค, ปฏิทินรวม และภาระงานทีม (Member-Scoped)',
    admin: { type: 'allow', text: 'เห็นทุกโปรเจคและสมาชิกทั้งหมด' },
    executive: { type: 'allow', text: 'เห็นทุกโปรเจคและสมาชิกทั้งหมด' },
    supervisor: { type: 'partial', text: 'เฉพาะโปรเจคที่ตนดูแลหรือเป็นสมาชิก' },
    staff: { type: 'partial', text: 'เฉพาะโปรเจคที่ตนเป็นสมาชิก' },
  },
  {
    capability: 'สร้างโปรเจคใหม่',
    admin: { type: 'allow', text: 'ทำได้ทั้งหมด' },
    executive: { type: 'allow', text: 'สร้างได้ (เป็นหัวหน้าโปรเจคอัตโนมัติ)' },
    supervisor: { type: 'allow', text: 'สร้างได้ (เป็นหัวหน้าโปรเจคอัตโนมัติ)' },
    staff: { type: 'deny', text: 'ทำไม่ได้' },
  },
  {
    capability: 'แก้ไขโปรเจค / จัดการสมาชิกเข้า-ออก / ลบโปรเจค',
    admin: { type: 'allow', text: 'ทุกโปรเจค' },
    executive: { type: 'allow', text: 'ทุกโปรเจค' },
    supervisor: { type: 'partial', text: 'เฉพาะโปรเจคที่ตนเป็นหัวหน้า' },
    staff: { type: 'deny', text: 'ดูรายชื่อสมาชิกได้อย่างเดียว' },
  },
  {
    capability: 'สร้างและมอบหมายงาน',
    admin: { type: 'allow', text: 'ทุกโปรเจค, มอบหมายสมาชิกในโปรเจคได้ทุกคน' },
    executive: { type: 'allow', text: 'ทุกโปรเจค, มอบหมายสมาชิกในโปรเจคได้ทุกคน' },
    supervisor: { type: 'partial', text: 'โปรเจคที่เห็นได้, มอบหมายสมาชิกในโปรเจคได้' },
    staff: { type: 'partial', text: 'เฉพาะโปรเจคที่เป็นสมาชิก และผูกให้ตัวเองเท่านั้น' },
  },
  {
    capability: 'แก้ไขรายละเอียด / เปลี่ยนสถานะงาน (ล็อกงานที่เสร็จสิ้นสำหรับเจ้าหน้าที่)',
    admin: { type: 'allow', text: 'ทุกงานและทุกสถานะ' },
    executive: { type: 'partial', text: 'ทุกงาน ยกเว้นอนุมัติให้เสร็จสิ้น' },
    supervisor: { type: 'partial', text: 'ทุกงานในโปรเจคที่เห็นได้' },
    staff: {
      type: 'partial',
      text: 'เฉพาะงานของตนที่ยังไม่เสร็จสิ้น (ส่งได้ถึง "รอตรวจสอบ", ล็อกงานที่เสร็จสิ้นแล้ว)',
    },
  },
  {
    capability: 'อนุมัติ / ส่งกลับแก้ไข / เปิดงานที่เสร็จสิ้นใหม่',
    admin: { type: 'allow', text: 'ทำได้ทั้งหมด' },
    executive: { type: 'deny', text: 'ทำไม่ได้' },
    supervisor: { type: 'partial', text: 'ในโปรเจคที่เห็นได้' },
    staff: { type: 'deny', text: 'ทำไม่ได้ (ส่งตรวจสอบได้เท่านั้น)' },
  },
  {
    capability: 'แสดงความคิดเห็น & แนบลิงก์ส่งงาน',
    admin: { type: 'allow', text: 'ทุกงาน' },
    executive: { type: 'allow', text: 'ทุกงาน' },
    supervisor: { type: 'allow', text: 'ทุกงานในโปรเจคที่เห็นได้' },
    staff: { type: 'allow', text: 'ทุกงานในโปรเจคที่เป็นสมาชิก (รวมถึงงานที่เสร็จสิ้นแล้ว)' },
  },
  {
    capability: 'ลบงาน',
    admin: { type: 'allow', text: 'ทำได้ทั้งหมด' },
    executive: { type: 'allow', text: 'ทุกงาน' },
    supervisor: { type: 'partial', text: 'ในโปรเจคที่เห็นได้' },
    staff: { type: 'deny', text: 'ทำไม่ได้' },
  },
  {
    capability: 'จัดการผู้ใช้งาน',
    admin: { type: 'allow', text: 'ทำได้ทั้งหมด (ห้ามลดสิทธิ์หรือลบตัวเอง)' },
    executive: { type: 'partial', text: 'สร้าง/ลบบัญชีได้; สร้างได้เฉพาะ Staff' },
    supervisor: { type: 'deny', text: 'ไม่มีสิทธิ์เข้าถึง' },
    staff: { type: 'deny', text: 'ไม่มีสิทธิ์เข้าถึง' },
  },
  {
    capability: 'กำหนดสิทธิ์และดูตาราง RBAC',
    admin: { type: 'allow', text: 'ทำได้ทั้งหมด' },
    executive: { type: 'deny', text: 'ไม่มีสิทธิ์เข้าถึง' },
    supervisor: { type: 'deny', text: 'ไม่มีสิทธิ์เข้าถึง' },
    staff: { type: 'deny', text: 'ไม่มีสิทธิ์เข้าถึง' },
  },
];

function Cell({ item }: { item: { type: 'allow' | 'partial' | 'deny'; text: string } }) {
  if (item.type === 'allow') {
    return (
      <span className="inline-flex items-start gap-2 font-medium leading-relaxed text-slate-700">
        <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 ring-1 ring-emerald-200/70"><Check className="h-3 w-3" strokeWidth={3} /></span>
        <span>{item.text}</span>
      </span>
    );
  }
  if (item.type === 'partial') {
    return (
      <span className="inline-flex items-start gap-2 font-medium leading-relaxed text-slate-700">
        <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600 ring-1 ring-amber-200/70"><Minus className="h-3 w-3" strokeWidth={3} /></span>
        <span>{item.text}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-start gap-2 font-medium leading-relaxed text-slate-700">
      <span aria-hidden="true" className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-100 text-rose-500 ring-1 ring-rose-200/70"><X className="h-3 w-3" strokeWidth={3} /></span>
      <span>{item.text}</span>
    </span>
  );
}

export function AdminRbacPage() {
  const motion = usePageMotion();
  const [role, setRole] = useState('staff');
  return (
    <div ref={motion} className="surface overflow-hidden">
      <div className="flex items-center gap-3 border-b border-slate-100 bg-gradient-to-r from-indigo-50/60 via-white to-violet-50/40 px-6 py-5">
        <span className="icon-chip bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100"><ShieldCheck className="h-5 w-5" /></span>
        <div>
          <h3 className="section-title">
            ตารางเปรียบเทียบสิทธิ์การใช้งาน
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            เลือกดูสิทธิ์และเงื่อนไขของสมาชิกตามบทบาท
          </p>
        </div>
      </div>

      <label className="flex items-center justify-between gap-2 p-3 text-sm md:hidden">
        ดูสิทธิ์ของ
        <select className="min-h-10 border px-3" value={role} onChange={e => setRole(e.target.value)}>
          <option value="staff">เจ้าหน้าที่</option>
          <option value="supervisor">หัวหน้างาน</option>
          <option value="executive">ผู้บริหาร</option>
          <option value="admin">Admin</option>
          <option value="all">เปรียบเทียบทุกบทบาท</option>
        </select>
      </label>
      <div className="max-h-[68dvh] overflow-auto">
        <table data-role={role} className="permission-table w-full min-w-[880px] border-separate border-spacing-0 text-left text-xs">
          <thead>
            <tr className="text-xs font-semibold text-slate-500">
              <th className="sticky left-0 z-10 w-64 border-b border-r border-slate-200/80 bg-slate-50 px-4 py-3.5">ฟังก์ชันการใช้งาน</th>
              <th className="border-b border-slate-200/80 bg-slate-50 px-4 py-3.5 text-purple-700">Admin (ผู้ดูแลระบบ)</th>
              <th className="border-b border-slate-200/80 bg-slate-50 px-4 py-3.5 text-sky-700">ผู้บริหาร (Executive)</th>
              <th className="border-b border-slate-200/80 bg-slate-50 px-4 py-3.5 text-indigo-700">หัวหน้างาน (Supervisor)</th>
              <th className="border-b border-slate-200/80 bg-slate-50 px-4 py-3.5 text-emerald-700">เจ้าหน้าที่ (Staff)</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.capability} className="group transition-colors hover:bg-indigo-50/40">
                <td className="sticky left-0 z-10 border-b border-r border-slate-100 bg-white px-4 py-3.5 font-semibold leading-relaxed text-slate-800 transition-colors group-hover:bg-indigo-50">{row.capability}</td>
                <td className="border-b border-slate-100 px-4 py-3.5 align-top">
                  <Cell item={row.admin} />
                </td>
                <td className="border-b border-slate-100 px-4 py-3.5 align-top">
                  <Cell item={row.executive} />
                </td>
                <td className="border-b border-slate-100 px-4 py-3.5 align-top">
                  <Cell item={row.supervisor} />
                </td>
                <td className="border-b border-slate-100 px-4 py-3.5 align-top">
                  <Cell item={row.staff} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
