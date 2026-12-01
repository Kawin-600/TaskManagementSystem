import { useEffect, useRef, useState } from 'react';

/** Status refresh interval: slow normally, fast while a connect command is waiting to be sent in a group. */
const SLOW_POLL_MS = 15000;
const FAST_POLL_MS = 3000;

type GroupAction = 'group-status' | 'group-connect' | 'group-projects' | 'group-remove';
type BaseStatus = { groups: { id: string; name: string; projectIds: string[] }[] };

/** Shared admin-page logic for a group bot (Telegram, LINE): polling, project saving with a stale-poll guard, connect and remove. */
export function useBotGroups<S extends BaseStatus>(
  request: (action: GroupAction, fields?: { groupId: string } | { groupId: string; projectIds: string[] }) => Promise<any>,
  userId: string,
  options: { pollIntervalMs?: number; removeConfirm: (group: S['groups'][number]) => string },
) {
  const { pollIntervalMs, removeConfirm } = options;
  const [status, setStatus] = useState<S>();
  const [command, setCommand] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [savingGroups, setSavingGroups] = useState<Set<string>>(new Set());
  // Counts link saves; a status poll that started before a save (or during one) is ignored so it cannot undo the change.
  const saveSeq = useRef(0);
  const savesInFlight = useRef(0);
  const requestRef = useRef(request);
  requestRef.current = request;

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const check = () => {
      const startedAt = saveSeq.current;
      void requestRef.current('group-status').then((result: S) => {
        if (active && startedAt === saveSeq.current && savesInFlight.current === 0) setStatus(result);
      }).catch((error) => { if (active) setFeedback(error instanceof Error ? error.message : 'ตรวจสอบสถานะกลุ่มไม่สำเร็จ'); });
    };
    check();
    const timer = window.setInterval(check, pollIntervalMs ?? (command ? FAST_POLL_MS : SLOW_POLL_MS));
    return () => { active = false; window.clearInterval(timer); };
  }, [userId, command, pollIntervalMs]);

  async function connect() {
    setBusy(true);
    try {
      const result = await request('group-connect');
      setCommand(result.command);
      setFeedback('คัดลอกคำสั่งไปส่งในกลุ่มภายใน 10 นาที');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'สร้างคำสั่งไม่สำเร็จ'); }
    finally { setBusy(false); }
  }
  async function saveProjects(groupId: string, projectIds: string[]) {
    if (savingGroups.has(groupId)) return;
    saveSeq.current += 1;
    savesInFlight.current += 1;
    setSavingGroups((current) => new Set(current).add(groupId));
    setStatus((current) => current && { ...current, groups: current.groups.map((group) => (group.id === groupId ? { ...group, projectIds } : group)) });
    try {
      const result = await request('group-projects', { groupId, projectIds });
      setStatus((current) => current && { ...current, groups: current.groups.map((group) => (group.id === groupId ? { ...group, projectIds: result.projectIds } : group)) });
      setFeedback('บันทึกโครงการที่เชื่อมกับกลุ่มแล้ว');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'บันทึกโครงการไม่สำเร็จ กรุณาลองใหม่'); }
    finally {
      saveSeq.current += 1;
      savesInFlight.current -= 1;
      setSavingGroups((current) => { const next = new Set(current); next.delete(groupId); return next; });
    }
  }
  async function removeGroup(group: S['groups'][number]) {
    if (!window.confirm(removeConfirm(group))) return;
    try {
      await request('group-remove', { groupId: group.id });
      setStatus(await request('group-status'));
      setFeedback('ยกเลิกการเชื่อมต่อกลุ่มแล้ว');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'ยกเลิกการเชื่อมต่อกลุ่มไม่สำเร็จ กรุณาลองใหม่'); }
  }

  return { status, command, feedback, setFeedback, busy, savingGroups, connect, saveProjects, removeGroup };
}
