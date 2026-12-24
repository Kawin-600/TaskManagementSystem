import { AlignLeft, ArrowRight, CalendarRange, Flag, UserRound } from 'lucide-react';
import { calculateDaysBetween } from '../../domain/dates';
import type { TaskPriority, User } from '../../types/models';
import { AvatarCircle } from '../ui/Badges';
import './task-fields.css';

interface FieldProps<T> {
  id: string;
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  required?: boolean;
}

export function TaskDescription({ id, value, onChange, disabled }: FieldProps<string>) {
  return (
    <div className="task-description">
      <label htmlFor={id}><AlignLeft size={15} aria-hidden />รายละเอียดงาน</label>
      <textarea id={id} rows={3} value={value} onChange={event => onChange(event.target.value)}
        disabled={disabled} className="task-input" placeholder="ระบุสิ่งที่ต้องทำและผลลัพธ์ที่ต้องการ" />
    </div>
  );
}

export function TaskPriorityField({ id, value, onChange, disabled, required }: FieldProps<TaskPriority>) {
  return (
    <div>
      <label htmlFor={id}>ความสำคัญ{required && ' *'}</label>
      <div className="task-choice" data-priority={value}>
        <Flag size={16} aria-hidden />
        <select id={id} value={value} disabled={disabled} aria-required={required}
          onChange={event => onChange(event.target.value as TaskPriority)} className="task-input">
          <option value="low">ต่ำ</option>
          <option value="medium">ปานกลาง</option>
          <option value="high">สูง</option>
          <option value="urgent">ด่วนที่สุด</option>
        </select>
      </div>
    </div>
  );
}

interface OwnerProps extends FieldProps<string> {
  members: User[];
  allowUnassigned: boolean;
}

export function TaskOwnerField({ id, value, onChange, members, disabled, allowUnassigned, required }: OwnerProps) {
  const owner = members.find(member => member.id === value);
  return (
    <div>
      <label htmlFor={id}>ผู้รับผิดชอบหลัก{required && ' *'}</label>
      <div className="task-choice">
        <span aria-hidden>{owner ? <AvatarCircle avatar={owner.avatar} color={owner.color} size="sm" />
          : <UserRound size={16} />}</span>
        <select id={id} className="task-input" value={value} disabled={disabled} aria-required={required}
          onChange={event => onChange(event.target.value)}>
          {allowUnassigned && <option value="">ยังไม่มอบหมาย</option>}
          {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
        </select>
      </div>
    </div>
  );
}

interface DatesProps {
  prefix: 'create-task' | 'edit-task';
  start: string;
  due: string;
  onStart: (date: string) => void;
  onDue: (date: string) => void;
  disabled?: boolean;
  overdue?: boolean;
}

export function TaskDates({ prefix, start, due, onStart, onDue, disabled, overdue }: DatesProps) {
  const invalid = Boolean(start && due && due < start);
  const duration = start && due && !invalid ? calculateDaysBetween(start, due) : 0;
  const required = prefix === 'create-task' ? ' *' : '';
  return (
    <div className="task-range">
      <div className="task-range-summary">
        <CalendarRange size={16} aria-hidden />ระยะเวลาดำเนินงาน
        <span aria-live="polite">{duration ? duration + ' วัน' : '—'}</span>
      </div>
      <div className="task-range-fields">
        <div>
          <label htmlFor={prefix + '-start'}>วันเริ่มต้น{required}</label>
          <input type="date" id={prefix + '-start'} className="task-input" value={start}
            required disabled={disabled} onChange={event => onStart(event.target.value)} />
        </div>
        <ArrowRight size={16} aria-hidden />
        <div>
          <label htmlFor={prefix + '-due'} data-late={overdue || invalid}>
            วันกำหนดส่ง{required}{overdue && !invalid && ' · เลยกำหนด'}
          </label>
          <input type="date" id={prefix + '-due'} className="task-input" value={due}
            required disabled={disabled} onChange={event => onDue(event.target.value)}
            aria-invalid={invalid} aria-describedby={invalid ? prefix + '-range-error' : undefined} />
        </div>
      </div>
      {invalid && <p id={prefix + '-range-error'} className="task-date-error">วันกำหนดส่งต้องไม่น้อยกว่าวันเริ่มต้น</p>}
    </div>
  );
}
