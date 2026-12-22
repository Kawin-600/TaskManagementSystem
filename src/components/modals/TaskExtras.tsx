import { useState } from 'react';
import type { Task } from '../../types/models';
import { getThaiStatusName } from '../ui/Badges';

const names: Record<string, string> = {
  created: 'สร้างงาน',
  status: 'สถานะ',
  priority: 'ความสำคัญ',
  title: 'ชื่องาน',
  description: 'รายละเอียด',
  checklist: 'งานย่อย',
  dependsOn: 'งานที่เกี่ยวข้อง',
  customFields: 'ข้อมูลเพิ่มเติม',
  estimate: 'ชั่วโมง',
  recurrence: 'รอบงาน',
  assigneeId: 'ผู้รับผิดชอบ',
  collaboratorIds: 'ผู้ร่วมงาน',
  dueDate: 'กำหนดส่ง',
  startDate: 'เริ่มงาน',
  module: 'โมดูล',
  feature: 'ฟีเจอร์',
  milestoneId: 'จุดหมาย',
};
export function TaskExtras({ task }: { task: Task }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="task-extra">
      <details onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary>กิจกรรมและความคิดเห็น ({(task.history?.length ?? 0) + task.comments.length})</summary>
        {expanded &&
          [
            ...(task.history ?? []).map((h) => ({
              at: h.at,
              text: h.changes.map((k) => names[k] ?? k).join(' · ') + ' · ' + getThaiStatusName(h.status),
            })),
            ...task.comments.map((c) => ({ at: c.createdAt, text: c.text })),
          ]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((event, i) => (
              <div key={i} className="my-2 break-words border-l-2 pl-3">
                <time className="block text-xs text-slate-500">
                  {new Date(event.at).toLocaleString('th-TH')}
                </time>
                {event.text}
              </div>
            ))}
      </details>
    </div>
  );
}
