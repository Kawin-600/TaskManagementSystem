import { Check, Plus } from 'lucide-react';
import type { User } from '../../types/models';
import { AvatarCircle } from '../ui/Badges';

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
    <fieldset className="task-collaborators">
      <legend>ผู้ร่วมงาน <span>(ไม่บังคับ)</span></legend>
      <div>
        {candidates.map(member => {
          const checked = selected.includes(member.id);
          const Icon = checked ? Check : Plus;
          return (
            <label key={member.id}>
              <input type="checkbox" className="sr-only" checked={checked} aria-label={member.name}
                onChange={event => onChange(event.target.checked
                  ? [...selected, member.id] : selected.filter(id => id !== member.id))} />
              <AvatarCircle avatar={member.avatar} color={member.color} size="xs" />
              {member.name}
              <Icon size={14} aria-hidden />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
