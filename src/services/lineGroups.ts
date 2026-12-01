import { telegramHeaders } from './telegramSettings';

export type LineGroupAction = 'group-status' | 'group-connect' | 'group-projects' | 'group-remove';

export async function requestLineGroups(
  userId: string,
  action: LineGroupAction,
  fields?: { groupId: string } | { groupId: string; projectIds: string[] },
) {
  const response = await fetch('/api/line/groups', {
    method: 'POST',
    headers: telegramHeaders(),
    body: JSON.stringify({ userId, action, ...fields }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    if (response.status === 403) throw new Error('เฉพาะผู้ดูแลระบบเท่านั้น');
    const body = await response.json().catch(() => ({}));
    if (body.error === 'group_service_unavailable') throw new Error('บริการกลุ่มยังไม่ทำงาน กรุณาเริ่มแอปผ่าน Docker หรือเซิร์ฟเวอร์ที่เชื่อมฐานข้อมูล');
    if (body.error === 'missing_line_token') throw new Error('ยังไม่ได้ตั้งค่า LINE Channel Access Token บนเซิร์ฟเวอร์');
    if (body.error === 'line_leave_failed') throw new Error('บอทออกจากกลุ่ม LINE ไม่สำเร็จ กรุณาลองใหม่');
    if (body.error === 'remove_save_failed') throw new Error('บอทออกจากกลุ่ม LINE แล้ว แต่บันทึกการยกเลิกไม่สำเร็จ กรุณาลองกดยกเลิกอีกครั้ง');
    if (body.error === 'save_failed') throw new Error('บันทึกโครงการไม่สำเร็จ กรุณาลองใหม่');
    throw new Error('ติดต่อระบบบอท LINE ไม่สำเร็จ');
  }
  return response.json();
}
