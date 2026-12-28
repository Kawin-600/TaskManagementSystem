import { pointerDrag } from '../test/pointerDrag';
import { afterEach, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { addDays } from '../domain/dates';
import userEvent from '@testing-library/user-event';
import { ChecklistPage } from './ChecklistPage';

const user = vi.hoisted(() => ({ id: 'u', role: 'admin' }));
vi.mock('../state/AuthContext', () => ({ useAuth: () => ({ currentUser: user }) }));
afterEach(() => {
  user.role = 'admin';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const requests: Record<string, unknown>[] = [];
  const onConvert = vi.fn();
  const items = ['รายงาน', 'ประชุม'].map((title, index) => ({
    id: String(index),
    title,
    due: '2099-01-28T08:00',
    canSchedule: true,
    done: false,
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      requests.push(body);
      if (body.op === 'rename') {
        const row = items.find(item => item.id === body.id);
        if (row) row.title = body.title;
      }
      return { ok: true, json: async () => ({ items, channel: 'line' }) };
    }),
  );
  render(<ChecklistPage onConvert={onConvert} />);
  return { requests, onConvert, client: userEvent.setup() };
}

it('defaults to Bangkok time on open and reads the clock again each time Today is pressed', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-31T16:58:42Z'));
  const { client, requests } = setup();
  await client.click(await screen.findByLabelText('ตั้งเวลาแจ้งเตือน'));
  const dialog = within(screen.getByRole('dialog'));
  const hour = dialog.getByLabelText('ชั่วโมง');
  const minute = dialog.getByLabelText('นาที');
  expect(hour).toHaveValue('23');
  expect(minute).toHaveValue('58');
  await client.click(dialog.getByText('12:00'));
  now.mockReturnValue(Date.parse('2026-12-31T17:03:25Z'));
  await client.click(dialog.getByText('วันนี้'));
  expect(dialog.queryByLabelText('วัน เดือน ปี')).toBeNull();
  expect(dialog.getByLabelText('1 มกราคม 2570')).toHaveAttribute('aria-pressed', 'true');
  expect(hour).toHaveValue('00');
  expect(minute).toHaveValue('03');
  now.mockReturnValue(Date.parse('2026-12-31T17:04:10Z'));
  await client.click(dialog.getByText('วันนี้'));
  expect(minute).toHaveValue('04');
  await client.click(dialog.getByText('ใช้วันเวลา'));
  await client.type(screen.getByLabelText('ชื่อกิจกรรม'), 'เตือน{Enter}');
  expect(requests).toContainEqual({ uid: 'u', op: 'add', title: 'เตือน', due: '2027-01-01T00:04', repeatDays: 0 });
});

it('adds a weekly reminder with Enter and offers a keyboard alternative to dragging', async () => {
  const { client, requests } = setup();
  await client.click(await screen.findByLabelText('ตั้งเวลาแจ้งเตือน'));
  const dialog = within(screen.getByRole('dialog'));
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  await client.click(dialog.getByText('พรุ่งนี้'));
  await client.type(dialog.getByLabelText('ชั่วโมง'), '08');
  await client.keyboard('00');
  await client.click(dialog.getByText('ทุกสัปดาห์'));
  await client.click(dialog.getByText('ใช้วันเวลา'));
  expect(screen.getByText(/08:00 น. · ทุกสัปดาห์/)).toBeTruthy();
  await client.type(screen.getByLabelText('ชื่อกิจกรรม'), 'บันทึก{Enter}');
  expect(requests).toContainEqual({
    uid: 'u',
    op: 'add',
    title: 'บันทึก',
    due: addDays(today, 1) + 'T08:00',
    repeatDays: 7,
  });
  screen.getByLabelText('จัดลำดับ รายงาน').focus();
  await client.keyboard('{ArrowDown}');
  expect(requests).toContainEqual({ uid: 'u', op: 'reorder', ids: ['1', '0'] });
});

it('changes the date from the calendar without a date text field or a change to the saved time', async () => {
  const { client, requests } = setup();
  await client.click(await screen.findByText('รายงาน'));
  await client.click(screen.getByText('ตั้งเวลาแจ้งเตือน'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByLabelText('วัน เดือน ปี')).toBeNull();
  await client.click(dialog.getByLabelText('29 มกราคม 2642'));
  await client.click(dialog.getByText('บันทึกเวลา'));
  expect(requests).toContainEqual({ uid: 'u', op: 'schedule', id: '0', due: '2099-01-29T08:00', repeatDays: 0 });
});

it('keeps the original reminder until a different month and time are saved', async () => {
  const { client, requests } = setup();
  await client.click(await screen.findByText('รายงาน'));
  await client.click(screen.getByText('ตั้งเวลาแจ้งเตือน'));
  await client.click(screen.getByText('12:00'));
  await client.keyboard('{Escape}');
  expect(requests.some(r => r.op === 'schedule')).toBe(false);
  await client.click(screen.getByText('ตั้งเวลาแจ้งเตือน'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByDisplayValue('08')).toBeTruthy();
  await client.click(dialog.getByLabelText('เดือนถัดไป'));
  await client.click(dialog.getByLabelText('1 กุมภาพันธ์ 2642'));
  await client.click(dialog.getByText('15:00'));
  await client.click(dialog.getByText('ทุกวัน'));
  await client.click(dialog.getByText('บันทึกเวลา'));
  expect(requests).toContainEqual({ uid: 'u', op: 'schedule', id: '0', due: '2099-02-01T15:00', repeatDays: 1 });
});

it('blocks out-of-range times and clears a reminder only on explicit request', async () => {
  const { client, requests } = setup();
  await client.click(await screen.findByText('รายงาน'));
  await client.click(screen.getByText('ตั้งเวลาแจ้งเตือน'));
  const dialog = within(screen.getByRole('dialog'));
  await client.type(dialog.getByLabelText('นาที'), '61');
  await client.click(dialog.getByText('บันทึกเวลา'));
  expect(requests.some(r => r.op === 'schedule')).toBe(false);
  await client.click(dialog.getByText('ล้างวันเวลา'));
  expect(requests).toContainEqual({ uid: 'u', op: 'schedule', id: '0', due: '', repeatDays: 0 });
});

it('omits step creation and closes the checklist item only when task creation succeeds', async () => {
  const { client, requests, onConvert } = setup();
  await client.click(await screen.findByText('รายงาน'));
  expect(screen.queryByLabelText('ชื่อรายการย่อย')).toBeNull();
  expect(screen.queryByLabelText('เพิ่มรายการย่อย')).toBeNull();
  await client.click(screen.getByText('เปลี่ยนเป็นงาน'));
  expect(onConvert).toHaveBeenCalledWith('รายงาน', '2099-01-28', expect.any(Function));
  expect(requests.some((r) => r.op === 'done')).toBe(false);
  await act(async () => onConvert.mock.calls[0][2]());
  await waitFor(() => expect(requests).toContainEqual({ uid: 'u', op: 'done', id: '0' }));
});

it('cancels edits, rejects blank names and saves a renamed item', async () => {
  const { client, requests } = setup();
  await client.click(await screen.findByText('รายงาน', { selector: 'button span' }));
  await client.click(screen.getByRole('button', { name: 'แก้ไขชื่อ' }));
  const input = screen.getByLabelText('แก้ไขชื่อรายการ');
  expect(input).toHaveValue('รายงาน');
  await client.clear(input);
  await client.type(input, '   ');
  expect(screen.getByText('บันทึกชื่อ')).toBeDisabled();
  await client.keyboard('{Escape}');
  expect(requests.some(r => r.op === 'rename')).toBe(false);
  await client.click(screen.getByRole('button', { name: 'แก้ไขชื่อ' }));
  await client.keyboard(' รายงานใหม่ {Enter}');
  expect(requests).toContainEqual({ uid: 'u', op: 'rename', id: '0', previousTitle: 'รายงาน', title: 'รายงานใหม่' });
  expect(screen.getByLabelText('ทำเสร็จ รายงานใหม่')).toBeVisible();
});

it('hides conversion for staff', async () => {
  user.role = 'staff';
  const { client } = setup();
  await client.click(await screen.findByText('รายงาน'));
  expect(screen.queryByText('เปลี่ยนเป็นงาน')).toBeNull();
});

it('focuses quick add and shows reminders without a stopwatch', async () => {
  const { client, requests } = setup();
  const input = await screen.findByLabelText('ชื่อกิจกรรม');
  await client.keyboard('{Shift>}[KeyA]{/Shift}');
  expect(input).toHaveFocus();
  await screen.findByText('รายงาน');
  expect(screen.queryByRole('button', { name: /จับเวลา/ })).toBeNull();
  expect(screen.getByLabelText('ตั้งเวลาแจ้งเตือน')).toBeVisible();
  await client.click(screen.getByRole('button', { name: 'งาน' }));
  expect(screen.queryByRole('timer')).toBeNull();
  expect(requests.every(r => r.op === 'general' || r.op === 'work')).toBe(true);
});

it('does not delete on Escape and sends only the confirmed item once', async () => {
  const { client, requests } = setup();
  const remove = await screen.findByLabelText('ลบรายการ รายงาน');
  await client.click(remove);
  expect(screen.getByRole('dialog', { name: 'ยืนยันการลบรายการ' })).toHaveTextContent('รายงาน');
  await client.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(requests.some(r => r.op === 'delete')).toBe(false);
  await client.click(remove);
  await client.click(screen.getByRole('button', { name: 'ยืนยันการลบ' }));
  expect(requests.filter(r => r.op === 'delete')).toEqual([
    { uid: 'u', op: 'delete', id: '0', due: '2099-01-28T08:00', done: false, title: 'รายงาน' },
  ]);
});

it('keeps the item and shows a conflict when the server rejects deletion', async () => {
  const { client } = setup();
  await client.click(await screen.findByLabelText('ลบรายการ ประชุม'));
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 409 }));
  await client.click(screen.getByRole('button', { name: 'ยืนยันการลบ' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('รายการเปลี่ยนไปแล้ว');
  await client.click(screen.getByRole('button', { name: 'ยกเลิก' }));
  expect(screen.getByLabelText('ลบรายการ ประชุม')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('confirms advancing a recurring item and removing a step without closing the parent', async () => {
  const client = userEvent.setup();
  const requests: Record<string, unknown>[] = [];
  const row = { id: 'r', title: 'ตรวจงาน', due: '2099-01-28T08:00', canSchedule: true, repeatDays: 7,
    done: false, steps: [{ id: 's', title: 'อ่านบันทึก', done: false }] };
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    return { ok: true, json: async () => ({ items: [row] }) };
  }));
  render(<ChecklistPage />);
  await client.click(await screen.findByLabelText('ทำเสร็จ ตรวจงาน'));
  expect(screen.getByRole('dialog')).toHaveTextContent('รอบถัดไป');
  expect(requests.some(r => r.op === 'advance')).toBe(false);
  await client.click(screen.getByRole('button', { name: 'ยืนยัน' }));
  expect(requests).toContainEqual({ uid: 'u', op: 'advance', id: 'r', due: row.due, repeatDays: 7 });
  await client.click(screen.getByText('ตรวจงาน'));
  await client.click(screen.getByLabelText('อ่านบันทึก'));
  await client.click(screen.getByRole('button', { name: 'ยกเลิก' }));
  expect(requests.some(r => r.op === 'stepCheck')).toBe(false);
  await client.click(screen.getByLabelText('ลบรายการย่อย อ่านบันทึก'));
  expect(requests.some(r => r.op === 'stepRemove')).toBe(false);
  await client.click(screen.getByRole('button', { name: 'ยืนยันการลบ' }));
  expect(requests).toContainEqual({ uid: 'u', op: 'stepRemove', id: 'r', stepId: 's' });
  expect(requests.some(r => r.op === 'done' || r.op === 'delete')).toBe(false);
});

it('saves a touch reorder from the grip within a checklist group', async () => {
  const { requests } = setup();
  pointerDrag(await screen.findByLabelText('จัดลำดับ รายงาน'), screen.getByLabelText('จัดลำดับ ประชุม'), 60, 'touch');
  await waitFor(() => expect(requests).toContainEqual({ uid: 'u', op: 'reorder', ids: ['1', '0'] }));
});

it('counts search matches by period and opens an item found through a step', async () => {
  const client = userEvent.setup();
  const items = [
    { id: 'a', title: 'รายงาน', due: '2020-01-01', done: false,
      steps: [{ id: 's', title: 'ตรวจยอด', done: false }] },
    { id: 'b', title: 'ประชุม', due: '', done: true },
  ];
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ items }) })));
  render(<ChecklistPage />);
  await client.click(await screen.findByRole('button', { name: 'ค้นหา' }));
  expect(screen.getByRole('status')).toHaveTextContent('เสร็จแล้ว 1 จาก 2 รายการ');
  await client.type(screen.getByLabelText('ค้นหารายการ'), 'ตรวจยอด');
  expect(screen.getByRole('button', { name: 'ทั้งหมด' })).toHaveTextContent('ทั้งหมด1');
  await client.click(screen.getByRole('button', { name: 'เลยกำหนด' }));
  await client.click(screen.getByText('รายงาน'));
  expect(screen.getByLabelText('ลบรายการย่อย ตรวจยอด')).toBeVisible();
  await client.click(screen.getByRole('button', { name: 'พรุ่งนี้' }));
  await client.click(screen.getByRole('button', { name: 'ล้างตัวกรอง' }));
  expect(screen.getByRole('button', { name: 'ทั้งหมด' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('status')).toHaveTextContent('เสร็จแล้ว 1 จาก 2 รายการ');
});
