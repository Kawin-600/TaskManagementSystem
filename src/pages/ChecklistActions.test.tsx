import { pointerDrag } from '../test/pointerDrag';
import { afterEach, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ChecklistPage } from './ChecklistPage';

const user = vi.hoisted(() => ({ id: 'u', role: 'admin' }));
vi.mock('../state/AuthContext', () => ({ useAuth: () => ({ currentUser: user }) }));
afterEach(() => {
  user.role = 'admin';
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
      requests.push(JSON.parse(String(init.body)));
      return { ok: true, json: async () => ({ items, channel: 'line' }) };
    }),
  );
  render(<ChecklistPage onConvert={onConvert} />);
  return { requests, onConvert, client: userEvent.setup() };
}

it('adds a weekly reminder with Enter and offers a keyboard alternative to dragging', async () => {
  const { client, requests } = setup();
  await client.click(await screen.findByLabelText('ตั้งเวลาแจ้งเตือน'));
  fireEvent.change(screen.getByLabelText('วันและเวลาไทย'), { target: { value: '2099-01-28T08:00' } });
  await client.selectOptions(screen.getByLabelText('ทำซ้ำ'), '7');
  await client.type(screen.getByLabelText('ชื่อกิจกรรม'), 'บันทึก{Enter}');
  expect(requests).toContainEqual({
    uid: 'u',
    op: 'add',
    title: 'บันทึก',
    due: '2099-01-28T08:00',
    repeatDays: 7,
  });
  screen.getByLabelText('จัดลำดับ รายงาน').focus();
  await client.keyboard('{ArrowDown}');
  expect(requests).toContainEqual({ uid: 'u', op: 'reorder', ids: ['1', '0'] });
});

it('adds a subitem and closes the checklist item only when task creation succeeds', async () => {
  const { client, requests, onConvert } = setup();
  await client.click(await screen.findByText('รายงาน'));
  await client.type(screen.getByLabelText('ชื่อรายการย่อย'), 'ตรวจยอด{Enter}');
  expect(requests).toContainEqual({ uid: 'u', op: 'stepAdd', id: '0', title: 'ตรวจยอด' });
  await client.click(screen.getByText('เปลี่ยนเป็นงาน'));
  expect(onConvert).toHaveBeenCalledWith('รายงาน', '2099-01-28', expect.any(Function));
  expect(requests.some((r) => r.op === 'done')).toBe(false);
  await act(async () => onConvert.mock.calls[0][2]());
  await waitFor(() => expect(requests).toContainEqual({ uid: 'u', op: 'done', id: '0' }));
});

it('hides conversion for staff', async () => {
  user.role = 'staff';
  const { client } = setup();
  await client.click(await screen.findByText('รายงาน'));
  expect(screen.queryByText('เปลี่ยนเป็นงาน')).toBeNull();
});

it('saves a touch reorder from the grip within a checklist group', async () => {
  const { requests } = setup();
  pointerDrag(await screen.findByLabelText('จัดลำดับ รายงาน'), screen.getByLabelText('จัดลำดับ ประชุม'), 60, 'touch');
  await waitFor(() => expect(requests).toContainEqual({ uid: 'u', op: 'reorder', ids: ['1', '0'] }));
});
