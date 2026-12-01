import type { User } from '../../types/models';

interface Props {
  members: User[];
  ownerId: string;
  selected: string[];
  onChange: (ids: string[]) => void;
}

export function TaskCollaborators({ members, ownerId, selected, onChange }: Props) {
  const candidates = members.filter(member => member.id !== ownerId);
  if (!ownerId || !candidates.length) return null;
  return (
    <fieldset className="rounded-2xl border border-slate-100 bg-slate-50/70 px-4 pb-4 pt-1">
      <legend className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-100">ผู้ร่วมงาน (ไม่บังคับ)</legend>
      <div className="mt-1 flex flex-wrap gap-2">
        {candidates.map(member => (
          <label key={member.id} className="flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1.5 font-medium text-slate-700 shadow-sm transition hover:border-indigo-200 hover:bg-indigo-50/50 has-[:checked]:border-indigo-300 has-[:checked]:bg-indigo-50 has-[:checked]:text-indigo-800">
            <input type="checkbox" className="h-3.5 w-3.5 cursor-pointer rounded accent-indigo-600" checked={selected.includes(member.id)}
              onChange={e => onChange(e.target.checked ? [...selected, member.id] : selected.filter(id => id !== member.id))} />
            {member.name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
