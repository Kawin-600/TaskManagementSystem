import type { ReactNode } from 'react';

export type BotGroupMember = { id: number | string; name: string; username?: string; isBot?: boolean; taskflowName?: string | null };
export type BotGroup<M extends BotGroupMember = BotGroupMember> = {
  id: string; name: string; projectIds: string[]; memberCount: number | null; members: M[];
};

export function BotGroupCard<M extends BotGroupMember>({ group, projects, saving, membersHint, envNote, memberBadges, onProjects, onRemove }: {
  group: BotGroup<M>;
  saving: boolean;
  projects: { id: string; name: string }[];
  membersHint: string;
  /** When set, the group is managed outside the UI: show this note instead of the remove button. */
  envNote?: string;
  memberBadges?: (member: M) => ReactNode;
  onProjects: (projectIds: string[]) => void;
  onRemove: () => void;
}) {
  const toggle = (projectId: string, checked: boolean) =>
    onProjects(checked ? [...group.projectIds, projectId] : group.projectIds.filter((id) => id !== projectId));
  return <article className="surface space-y-4 p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 text-sm text-slate-700"><h3 className="break-words text-base font-semibold text-slate-900">{group.name || 'ไม่พบชื่อกลุ่ม'}</h3>Group ID: {group.id}</div>
      {envNote
        ? <span className="text-xs text-slate-500">{envNote}</span>
        : <button type="button" onClick={onRemove} className="rounded-lg border border-rose-200 px-3 py-2 text-sm text-rose-700">ยกเลิกการเชื่อมต่อกลุ่ม</button>}
    </div>
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-slate-800">โครงการที่บอทใช้ตอบในกลุ่มนี้</legend>
      {projects.length ? <div className="grid gap-2 sm:grid-cols-2">
        {projects.map((project) => <label key={project.id} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm text-slate-700 hover:border-indigo-300 has-[:checked]:bg-indigo-50 has-[:disabled]:cursor-wait">
          <input type="checkbox" disabled={saving} checked={group.projectIds.includes(project.id)} onChange={(event) => toggle(project.id, event.target.checked)} className="project-switch order-last" />
          <span className="min-w-0 break-words">{project.name}</span>
        </label>)}
      </div> : <p className="text-xs text-slate-500">ยังไม่มีโครงการใน TaskFlow</p>}
      {!group.projectIds.length && <p className="text-xs text-amber-700">ยังไม่ผูกโครงการ บอทจะไม่ตอบข้อมูลงานในกลุ่มนี้</p>}
    </fieldset>
    <details className="text-sm text-slate-700">
      <summary className="cursor-pointer font-semibold text-slate-800">สมาชิกที่บอทรู้จัก {group.members.length}{typeof group.memberCount === 'number' ? ` จาก ${group.memberCount}` : ''} คน</summary>
      {group.members.length ? <ul className="mt-2 divide-y divide-slate-100">
        {group.members.map((member) => <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
          <span className="min-w-0 break-words">{member.name}{member.username ? <span className="text-slate-500"> @{member.username}</span> : null}
            {memberBadges?.(member)}
            {!member.isBot && <span className={`block text-xs ${member.taskflowName ? 'text-emerald-700' : 'text-amber-700'}`}>
              {member.taskflowName ? `TaskFlow: ${member.taskflowName}` : 'ยังไม่เชื่อม TaskFlow'}
            </span>}</span>
          <code className="select-all break-all rounded bg-slate-100 px-2 py-0.5 text-xs">{member.id}</code>
        </li>)}
      </ul> : <p className="mt-2 text-xs text-slate-500">ยังไม่มีข้อมูล ให้สมาชิกพิมพ์ข้อความในกลุ่ม</p>}
      <p className="mt-2 text-xs text-slate-500">{membersHint}</p>
    </details>
  </article>;
}
