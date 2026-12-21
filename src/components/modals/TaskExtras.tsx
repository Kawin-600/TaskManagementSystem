import { useState } from 'react';
import type { Task, UpdateTaskInput } from '../../types/models';
import { useWorkspace } from '../../state/WorkspaceContext';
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
export function TaskExtras({
  task,
  editable,
  planning,
}: {
  task: Task;
  editable: boolean;
  planning: boolean;
}) {
  const { visibleTasks, visibleProjects, updateTask } = useWorkspace();
  const linked = visibleProjects.find((p) => p.id === task.projectId)?.sourceSheetUrl;
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const checklist = task.checklist ?? [];
  const fields = task.customFields ?? [];
  const deps = task.dependsOn ?? [];
  const siblings = visibleTasks.filter((t) => t.projectId === task.projectId && t.id !== task.id);
  async function save(patch: UpdateTaskInput) {
    if (busy) return;
    setBusy(true);
    try {
      return await updateTask(task.id, patch);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="task-extra">
      {(editable || checklist.length > 0) && (
        <div className="mb-2 flex justify-between font-medium">
          <span>งานย่อย</span>
          {checklist.length > 0 && <span className="tabular-nums text-slate-600">
            {checklist.filter((i) => i.done).length}/{checklist.length}
          </span>}
        </div>
      )}
      {checklist.map((item) => (
        <div key={item.id} className="flex items-center justify-between gap-2">
          <label className="min-w-0 break-words">
            <input
              type="checkbox"
              disabled={!editable || busy}
              checked={item.done}
              onChange={() =>
                void save({ checklist: checklist.map((i) => (i === item ? { ...i, done: !i.done } : i)) })
              }
            />
            <span className={item.done ? 'line-through' : ''}>{item.title}</span>
          </label>
          {editable && (
            <button
              disabled={busy}
              aria-label={'ลบงานย่อย ' + item.title}
              onClick={() => void save({ checklist: checklist.filter((i) => i !== item) })}
            >
              ×
            </button>
          )}
        </div>
      ))}
      {editable && (
        <form
          className="mb-3 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const title = String(new FormData(form).get('item')).trim();
            if (
              title &&
              (await save({ checklist: [...checklist, { id: String(Date.now()), title, done: false }] }))
            )
              form.reset();
          }}
        >
          <input
            className="flex-1"
            aria-label="เพิ่มงานย่อย"
            placeholder="เพิ่มงานย่อย"
            name="item"
            maxLength={200}
          />
          <button disabled={busy} className="btn-secondary">
            เพิ่ม
          </button>
        </form>
      )}
      <details>
        <summary>งานที่เกี่ยวข้องและข้อมูลเพิ่มเติม</summary>
        {planning && (
          <>
            <label>
              ประมาณการ (ชม.)
              <input
                key={task.estimate}
                type="number"
                min={0}
                step={0.5}
                defaultValue={task.estimate}
                disabled={busy}
                className="w-24"
                onBlur={(e) => {
                  if (e.target.checkValidity() && Number(e.target.value) !== task.estimate)
                    void save({ estimate: Number(e.target.value) });
                }}
              />
            </label>
            {linked ? (
              <p className="text-slate-500">จัดการรอบงานที่เชื่อมกับ Google Sheets ในชีตต้นทาง</p>
            ) : (
              <label>
                เมื่อเสร็จ สร้างงานรอบถัดไป
                <select
                  value={task.recurrence ?? 'none'}
                  disabled={busy || task.status === 'completed'}
                  onChange={(e) => void save({ recurrence: e.target.value as Task['recurrence'] })}
                >
                  <option value="none">ไม่ทำซ้ำ</option>
                  <option value="daily">ทุกวัน</option>
                  <option value="weekly">ทุกสัปดาห์</option>
                </select>
              </label>
            )}
            <select
              aria-label="เพิ่มงานที่ต้องทำก่อน"
              value=""
              disabled={busy}
              onChange={(e) => void save({ dependsOn: [...deps, e.target.value] })}
            >
              <option value="" disabled>
                เพิ่มงานที่ต้องทำก่อน
              </option>
              {siblings
                .filter((t) => !deps.includes(t.id))
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
            </select>
          </>
        )}
        {siblings
          .filter((t) => deps.includes(t.id))
          .map((t) => (
            <p key={t.id}>
              {t.title} · {getThaiStatusName(t.status)}{' '}
              {planning && (
                <button onClick={() => void save({ dependsOn: deps.filter((id) => id !== t.id) })}>
                  เอาออก
                </button>
              )}
            </p>
          ))}
        {fields.map((field, i) => (
          <p className="my-2 break-words" key={i}>
            <strong>{field.name}</strong> {field.value}{' '}
            {planning && (
              <button
                aria-label={'ลบ ' + field.name}
                onClick={() => void save({ customFields: fields.filter((f) => f !== field) })}
              >
                ×
              </button>
            )}
          </p>
        ))}
        {planning && (
          <form
            className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-1"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              const name = String(data.get('key')).trim(),
                value = String(data.get('value')).trim();
              if (
                name &&
                value &&
                (await save({ customFields: [...fields.filter((f) => f.name !== name), { name, value }] }))
              )
                form.reset();
            }}
          >
            <input placeholder="ชื่อช่อง" aria-label="ชื่อช่อง" name="key" required />
            <input placeholder="ค่า" aria-label="ค่า" name="value" required />
            <button disabled={busy}>บันทึก</button>
          </form>
        )}
      </details>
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
