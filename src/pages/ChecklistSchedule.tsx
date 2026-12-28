import { useEffect, useRef, useState } from 'react';
import { Bell, CalendarDays, ChevronLeft, ChevronRight, Clock3, Repeat2, Sunrise, Sun } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { addDays, formatThaiDateFull, getThaiMonthYearString, parseDateStr, shiftMonth } from '../domain/dates';
import './checklist-schedule.css';

export type ScheduleValue = { due: string; repeatDays: number };
export const bangkokNow = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 16);
const repeats = [[0, 'ไม่ทำซ้ำ'], [1, 'ทุกวัน'], [7, 'ทุกสัปดาห์']] as const;
const digits = (value: number) => String(value).padStart(2, '0');

export function scheduleLabel({ due, repeatDays }: ScheduleValue) {
  const repeat = repeats.find(([days]) => days === repeatDays);
  return formatThaiDateFull(due.slice(0, 10)) + ' · ' + due.slice(11, 16) + ' น.' +
    (repeatDays && repeat ? ' · ' + repeat[1] : '');
}

function DayPicker({ today, day, onChange, onPickTime }: {
  today: string;
  day: string;
  onChange: (date: string) => void;
  onPickTime: (time: string) => void;
}) {
  const [month, setMonth] = useState(day.slice(0, 7));
  const [cursor, setCursor] = useState(day);
  const tomorrow = addDays(today, 1);
  const first = month + '-01';
  const offset = (parseDateStr(first).getDay() + 6) % 7;
  const count = parseDateStr(addDays(shiftMonth(month, 1) + '-01', -1)).getDate();
  const select = (date: string) => {
    onChange(date);
    setCursor(date);
    setMonth(date.slice(0, 7));
  };
  const selectToday = () => {
    const now = bangkokNow();
    select(now.slice(0, 10));
    onPickTime(now.slice(11));
  };
  return (
    <div className="check-date">
      <div className="check-options">
        <button type="button" aria-pressed={day === today} onClick={selectToday}>
          <Sun size={16} />วันนี้
        </button>
        <button type="button" aria-pressed={day === tomorrow} onClick={() => select(tomorrow)}>
          <Sunrise size={16} />พรุ่งนี้
        </button>
      </div>
      <div className="check-month">
        <button type="button" aria-label="เดือนก่อนหน้า" onClick={() => setMonth(shiftMonth(month, -1))}>
          <ChevronLeft size={18} />
        </button>
        <strong aria-live="polite">{getThaiMonthYearString(month)}</strong>
        <button type="button" aria-label="เดือนถัดไป" onClick={() => setMonth(shiftMonth(month, 1))}>
          <ChevronRight size={18} />
        </button>
      </div>
      <div className="check-days" role="group" aria-label="เลือกวันที่"
        onKeyDown={event => {
          const deltas: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
          const delta = deltas[event.key];
          if (!delta || !(event.target instanceof HTMLButtonElement)) return;
          event.preventDefault();
          const dates = Array.from(event.currentTarget.querySelectorAll('button'));
          dates[dates.indexOf(event.target) + delta]?.focus();
        }}>
        {['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].map(label => <span key={label}>{label}</span>)}
        {Array.from({ length: count }, (_, index) => {
          const date = month + '-' + digits(index + 1);
          return (
            <button
              type="button"
              key={date}
              style={index === 0 ? { gridColumnStart: offset + 1 } : undefined}
              aria-label={formatThaiDateFull(date)}
              tabIndex={date === (cursor.startsWith(month) ? cursor : first) ? 0 : -1}
              onFocus={() => setCursor(date)}
              aria-pressed={date === day}
              aria-current={date === today ? 'date' : undefined}
              onClick={() => select(date)}
            >
              {index + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type Props = {
  initial: ScheduleValue;
  channel?: string;
  editing?: boolean;
  busy: boolean;
  onClose: () => void;
  onSave: (value: ScheduleValue) => Promise<boolean>;
  onStopRepeat?: () => void;
};

export function ChecklistSchedule({ initial, channel, editing, busy, onClose, onSave, onStopRepeat }: Props) {
  const now = bangkokNow();
  const today = now.slice(0, 10);
  const initialTime = initial.due.slice(11, 16) || now.slice(11);
  const [day, setDay] = useState(initial.due.slice(0, 10) || today);
  const [hour, setHour] = useState(initialTime.slice(0, 2));
  const [minute, setMinute] = useState(initialTime.slice(3));
  const [repeatDays, setRepeatDays] = useState(initial.repeatDays);
  const [failed, setFailed] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const minuteInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const dialog = form.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog) return;
    const previous = document.activeElement;
    form.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
    const keepFocus = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const controls = dialog.querySelectorAll<HTMLElement>('button:enabled:not([tabindex="-1"]), input:enabled');
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.target === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    dialog.addEventListener('keydown', keepFocus);
    return () => {
      dialog.removeEventListener('keydown', keepFocus);
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);
  const invalidTime = Number(hour) > 23 || Number(minute) > 59;
  const valid = hour !== '' && minute !== '' && !invalidTime;
  const time = valid ? digits(Number(hour)) + ':' + digits(Number(minute)) : '';
  const save = async (value: ScheduleValue) => {
    if (busy) return;
    setFailed(false);
    if (await onSave(value)) onClose();
    else setFailed(true);
  };
  const pickTime = (value: string) => {
    setHour(value.slice(0, 2));
    setMinute(value.slice(3));
  };
  return (
    <Modal isOpen title="กำหนดวันและเวลา" headerAccent="var(--accent)" onClose={() => { if (!busy) onClose(); }}>
      <form ref={form} className="check-schedule" onSubmit={(event) => {
        event.preventDefault();
        if (valid) void save({ due: day + 'T' + time, repeatDays });
      }}>
        <div className="check-schedule-body">
          <DayPicker today={today} day={day} onChange={setDay} onPickTime={pickTime} />
          <div className="check-settings">
            <div className="check-field-title"><Clock3 size={17} />เวลาไทย <small>24 ชั่วโมง</small></div>
            <div className="check-clock">
              <input
                aria-label="ชั่วโมง" inputMode="numeric" maxLength={2} required placeholder="ชม."
                pattern="([01]?[0-9]|2[0-3])" title="ระบุชั่วโมง 00 ถึง 23"
                value={hour}
                onFocus={e => e.target.select()}
                onChange={e => {
                  const value = e.target.value.replace(/\D/g, '');
                  setHour(value);
                  if (value.length === 2 && Number(value) < 24) minuteInput.current?.focus();
                }}
                onBlur={e => { if (e.currentTarget.value) setHour(e.currentTarget.value.padStart(2, '0')); }}
              />
              <span>:</span>
              <input
                ref={minuteInput} aria-label="นาที" inputMode="numeric" maxLength={2} required placeholder="นาที"
                pattern="[0-5]?[0-9]" title="ระบุนาที 00 ถึง 59"
                value={minute}
                onFocus={e => e.target.select()}
                onChange={e => setMinute(e.target.value.replace(/\D/g, ''))}
                onBlur={e => { if (e.currentTarget.value) setMinute(e.currentTarget.value.padStart(2, '0')); }}
              />
            </div>
            <div className="check-options check-times" role="group" aria-label="เวลาแนะนำ">
              {['09:00', '12:00', '15:00', '18:00'].map(value => (
                <button key={value} type="button" aria-pressed={time === value} onClick={() => pickTime(value)}>
                  {value}
                </button>
              ))}
            </div>
            <div className="check-field-title"><Repeat2 size={17} />ทำซ้ำ</div>
            <div className="check-options" role="group" aria-label="ทำซ้ำ">
              {repeats.map(([days, label]) => (
                <button key={days} type="button" aria-pressed={repeatDays === days} onClick={() => setRepeatDays(days)}>
                  {label}
                </button>
              ))}
            </div>
            <p className="check-channel"><Bell size={15} />
              {channel ? 'แจ้งเตือนทาง ' + (channel === 'line' ? 'LINE' : 'Telegram') : 'บันทึกในเว็บเท่านั้น ยังไม่ได้เชื่อมช่องทางแจ้งเตือน'}
            </p>
          </div>
        </div>
        <div className="check-summary" aria-live="polite">
          <CalendarDays size={17} />
          {invalidTime ? 'กรอกเวลาตั้งแต่ 00:00 ถึง 23:59' : valid
            ? scheduleLabel({ due: day + 'T' + time, repeatDays })
            : formatThaiDateFull(day) + ' · เลือกเวลา'}
        </div>
        {failed && <p role="alert" className="text-rose-700">บันทึกเวลาไม่สำเร็จ กรุณาลองอีกครั้ง</p>}
        <div className="check-schedule-footer">
          {initial.due.includes('T') && (
            <button type="button" disabled={busy} className="check-clear" onClick={() => void save({ due: '', repeatDays: 0 })}>
              ล้างวันเวลา
            </button>
          )}
          <button type="button" className="btn-secondary" disabled={busy} onClick={onClose}>ยกเลิก</button>
          <button className="btn-primary" disabled={busy}>{editing ? 'บันทึกเวลา' : 'ใช้วันเวลา'}</button>
        </div>
        {onStopRepeat && <button type="button" className="check-stop" disabled={busy} onClick={onStopRepeat}>
          ปิดรายการและหยุดทำซ้ำ
        </button>}
      </form>
    </Modal>
  );
}
