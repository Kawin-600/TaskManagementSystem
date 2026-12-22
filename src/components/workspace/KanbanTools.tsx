import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowDownWideNarrow, Columns3, Flag, Maximize2, Minimize2, Plus, Rows3, SlidersHorizontal, UserRound, Users } from 'lucide-react';
import { addDays, getTodayStr } from '../../domain/dates';
import { getAssignableMembers } from '../../domain/rbac';
import { useWorkspace } from '../../state/WorkspaceContext';
import type { Project, Task, TaskStatus, User } from '../../types/models';
import { getThaiStatusName } from '../ui/Badges';
import { Modal } from '../ui/Modal';
import { emptyFilters, priorities, statuses, type BoardPreferences, type BoardSort } from './kanbanView';

interface ToolsProps {
  filters: typeof emptyFilters;
  setFilters: (value: typeof emptyFilters) => void;
  prefs: BoardPreferences;
  change: (value: Partial<BoardPreferences>) => void;
  sort: BoardSort;
  setSort: (value: BoardSort) => void;
  members: User[];
  hasModules: boolean;
  fullscreen: boolean;
  toggleFullscreen: () => void;
  onAdd?: () => void;
}

// Let the open picker handle Escape before the surrounding dialog or fullscreen board.
function handlePickerKey(event: KeyboardEvent<HTMLDivElement>) {
  if (event.key === 'Escape' && event.target instanceof HTMLOptionElement) {
    event.stopPropagation();
  }
}

export function KanbanTools({
  filters, setFilters, prefs, change, sort, setSort, members, hasModules,
  fullscreen, toggleFullscreen, onAdd,
}: ToolsProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const FullIcon = fullscreen ? Minimize2 : Maximize2;
  const fullLabel = fullscreen ? 'ออกจากโหมดเต็มจอ' : 'บอร์ดเต็มจอ';
  const views = <>
    {hasModules && <label><Rows3 size={15} /><select aria-label="จัดกลุ่ม Module" value={prefs.grouping}
      onChange={event => change({ grouping: event.target.value as BoardPreferences['grouping'] })}>
      <option value="rows">แถว Module</option>
      <option value="columns">แยกตามคอลัมน์</option>
    </select></label>}
    <label><ArrowDownWideNarrow size={15} /><select aria-label="เรียงลำดับ" value={sort}
      onChange={event => setSort(event.target.value as BoardSort)}>
      <option value="manual">เรียงเอง</option>
      <option value="due">กำหนดส่ง</option>
      <option value="priority">ความสำคัญ</option>
    </select></label>
    <label><Columns3 size={15} /><select aria-label="รายละเอียดการ์ด" value={prefs.density}
      onChange={event => change({ density: event.target.value as BoardPreferences['density'] })}>
      <option value="compact">กระชับ</option>
      <option value="standard">มาตรฐาน</option>
      <option value="detailed">ละเอียด</option>
    </select></label>
  </>;
  return <>
    <div onKeyDown={handlePickerKey} className="kanban-tools flex flex-wrap items-center gap-1.5 text-[13px] text-slate-700">
      <div className="kanban-views kanban-filters flex gap-1.5" role="group" aria-label="ตัวกรองบอร์ด">
        <label data-active={!!filters.assignee}>
          <Users size={15} />
          <select data-filter aria-label="กรองผู้รับผิดชอบ" value={filters.assignee}
            onChange={e => setFilters({ ...filters, assignee: e.target.value })}>
            <option value="">ทุกคน</option>
            <option value="unassigned">ยังไม่มอบหมาย</option>
            {members.map(user => <option key={user.id} value={user.id}>{user.name}</option>)}
          </select>
        </label>
        <label className="kanban-priority" data-active={!!filters.priority}>
          <Flag size={15} />
          <select aria-label="กรองความสำคัญ" value={filters.priority}
            onChange={e => setFilters({ ...filters, priority: e.target.value })}>
            <option value="">ทุกระดับ</option>
            {Object.entries(priorities).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
          </select>
        </label>
      </div>
      <button type="button" aria-label="เฉพาะงานของฉัน" title="เฉพาะงานของฉัน" aria-pressed={filters.mine}
        onClick={() => setFilters({ ...filters, mine: !filters.mine })}>
        <UserRound size={15} /><span className="hidden 2xl:inline">งานของฉัน</span>
      </button>
      <div className="kanban-views hidden gap-1.5 md:flex">{views}</div>
      <button type="button" aria-label="ตั้งค่าบอร์ด" title="ตั้งค่าบอร์ด" onClick={() => setSettingsOpen(true)}>
        <SlidersHorizontal size={16} />
        {prefs.hidden.length > 0 && <span>ซ่อน {prefs.hidden.length}</span>}
      </button>
      <button type="button" aria-label={fullLabel} title={fullLabel} className="ml-auto" onClick={toggleFullscreen}>
        <FullIcon size={16} />
      </button>
      {onAdd && <button type="button" className="btn-primary" onClick={onAdd}>
        <Plus size={16} /> เพิ่มงาน
      </button>}
    </div>
    <Modal isOpen={settingsOpen} title="ตั้งค่าบอร์ด" size="md" onClose={() => setSettingsOpen(false)}>
      <div className="kanban-options space-y-4 text-sm text-slate-700">
        <div onKeyDown={handlePickerKey} className="kanban-views flex flex-wrap gap-2 md:hidden">{views}</div>
        <fieldset className="grid grid-cols-2 gap-3">
          <legend className="mb-2 font-semibold">คอลัมน์ที่แสดง</legend>
          {statuses.map(id => {
            const hidden = prefs.hidden.includes(id);
            return <label key={id} className="flex items-center gap-2">
              <input type="checkbox" checked={!hidden} disabled={!hidden && prefs.hidden.length === statuses.length - 1}
                onChange={() => change({
                  hidden: hidden ? prefs.hidden.filter(key => key !== id) : [...prefs.hidden, id],
                  collapsed: false,
                })} />
              {getThaiStatusName(id)}
            </label>;
          })}
        </fieldset>
        <label>จำนวนงานที่กำลังทำพร้อมกันสูงสุด
          <input type="number" min="1" step="1" value={prefs.wip || ''} placeholder="ไม่จำกัด"
            onChange={e => {
              const wip = Number(e.target.value);
              if (Number.isSafeInteger(wip) && wip >= 0) change({ wip });
            }} />
        </label>
        <p className="text-[13px] text-slate-600">จำกัดการเพิ่มและย้ายงานบนบอร์ดของคุณในอุปกรณ์นี้ โดยนับงานที่คุณเห็นก่อนกรอง</p>
        <button type="button" className="btn-primary w-full" onClick={() => setSettingsOpen(false)}>ดูบอร์ด</button>
      </div>
    </Modal>
  </>;
}

export function KanbanQuickAdd({ status, project, user, tasks, full, onClose }: {
  status: TaskStatus; project: Project; user: User; tasks: Task[]; full: boolean; onClose: () => void;
}) {
  const { users, createTask } = useWorkspace();
  const members = getAssignableMembers(user, project, users);
  const [saving, setSaving] = useState(false);
  const today = getTodayStr();
  const modules = Array.from(new Set(tasks.map(task => task.module?.trim()).filter(Boolean)));
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || full) return;
    const fields = new FormData(event.currentTarget);
    const title = String(fields.get('title')).trim();
    if (!title) return;
    setSaving(true);
    const task = await createTask({
      title, status, projectId: project.id, description: '', priority: 'medium',
      startDate: today, dueDate: String(fields.get('dueDate')),
      module: String(fields.get('module')).trim(), assigneeId: String(fields.get('assigneeId')),
    });
    setSaving(false);
    if (task) onClose();
  }
  return <Modal isOpen size="md" title={`เพิ่มงานในคอลัมน์${getThaiStatusName(status)}`} onClose={onClose}>
    <form className="kanban-options space-y-4 text-sm" onSubmit={submit}>
      <label>ชื่องาน<input autoFocus required pattern=".*\S.*" name="title" /></label>
      <label>Module<input name="module" list="kanban-modules" placeholder="ไม่บังคับ" /></label>
      <datalist id="kanban-modules">{modules.map(name => <option key={name} value={name} />)}</datalist>
      <label>ผู้รับผิดชอบ
        <select name="assigneeId">
          <option value="">ยังไม่มอบหมาย</option>
          {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
      </label>
      <label>กำหนดส่ง<input type="date" required name="dueDate" min={today} defaultValue={addDays(today, 4)} /></label>
      {full && <p role="alert">จำนวนงานที่กำลังทำเต็มแล้ว</p>}
      <button type="submit" className="btn-primary w-full" disabled={saving || full}>บันทึกงาน</button>
    </form>
  </Modal>;
}
