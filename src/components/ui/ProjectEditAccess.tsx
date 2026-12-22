import { LockKeyhole } from 'lucide-react';
import { useToast } from '../../state/ToastContext';
import type { UserRole } from '../../types/models';

export function ProjectEditAccess({ role, projectName }: { role: UserRole; projectName?: string }) {
  const { showToast } = useToast();
  const reason = role === 'supervisor'
    ? 'คุณเป็นสมาชิกของโปรเจคนี้ หัวหน้างานแก้ไขได้เฉพาะโปรเจคที่ตนเป็นผู้ดูแล'
    : 'เจ้าหน้าที่แก้ไขข้อมูลโปรเจคไม่ได้ กรุณาติดต่อหัวหน้าโปรเจค ผู้บริหาร หรือ Admin';

  return (
    <button
      type="button"
      className="project-access"
      title={reason}
      aria-label={projectName ? 'สิทธิ์แก้ไข ' + projectName : 'สิทธิ์แก้ไข'}
      onClick={() => showToast(reason, 'info')}
    >
      <LockKeyhole size={15} aria-hidden />
      สิทธิ์แก้ไข
    </button>
  );
}
