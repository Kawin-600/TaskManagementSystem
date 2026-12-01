import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../state/AuthContext';
import { requestLineGroups } from '../../services/lineGroups';
import { BotGroupCard, type BotGroup, type BotGroupMember } from '../../components/admin/BotGroupCard';

type LineGroup = BotGroup<BotGroupMember>;
type LineStatus = { count: number; groups: LineGroup[]; projects: { id: string; name: string }[]; botConfigured: boolean; aiConfigured: boolean };

const membersHint = 'LINE ไม่อนุญาตให้บอทดึงรายชื่อสมาชิกทั้งหมด บอทจึงรู้จักเฉพาะคนที่เคยพิมพ์หรือเข้ากลุ่มหลังบอท';
const SLOW_POLL_MS = 15000;
const FAST_POLL_MS = 3000;

export function LineGroupsSection({ pollIntervalMs }: { pollIntervalMs?: number } = {}) {
  const { currentUser } = useAuth();
  const userId = currentUser?.id ?? '';
  const [status, setStatus] = useState<LineStatus>();
  const [command, setCommand] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const [savingGroups, setSavingGroups] = useState<Set<string>>(new Set());
  // Counts link saves; a status poll that started before a save (or during one) is ignored so it cannot undo the change.
  const saveSeq = useRef(0);
  const savesInFlight = useRef(0);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const check = () => {
      const startedAt = saveSeq.current;
      void requestLineGroups(userId, 'group-status').then((result: LineStatus) => {
        if (active && startedAt === saveSeq.current && savesInFlight.current === 0) setStatus(result);
      }).catch((error) => { if (active) setFeedback(error instanceof Error ? error.message : 'ตรวจสอบสถานะกลุ่มไม่สำเร็จ'); });
    };
    check();
    const timer = window.setInterval(check, pollIntervalMs ?? (command ? FAST_POLL_MS : SLOW_POLL_MS));
    return () => { active = false; window.clearInterval(timer); };
  }, [userId, command, pollIntervalMs]);

  if (!currentUser) return null;

  async function connect() {
    setBusy(true);
    try {
      const result = await requestLineGroups(userId, 'group-connect');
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
      const result = await requestLineGroups(userId, 'group-projects', { groupId, projectIds });
      setStatus((current) => current && { ...current, groups: current.groups.map((group) => (group.id === groupId ? { ...group, projectIds: result.projectIds } : group)) });
      setFeedback('บันทึกโครงการที่เชื่อมกับกลุ่มแล้ว');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'บันทึกโครงการไม่สำเร็จ กรุณาลองใหม่'); }
    finally {
      saveSeq.current += 1;
      savesInFlight.current -= 1;
      setSavingGroups((current) => { const next = new Set(current); next.delete(groupId); return next; });
    }
  }
  async function removeGroup(group: LineGroup) {
    if (!window.confirm(`ยกเลิกการเชื่อมต่อกลุ่ม "${group.name || group.id}"? บอทจะออกจากกลุ่ม LINE นี้ รายชื่อสมาชิกและโครงการที่ผูกไว้จะถูกลบ หากต้องการใช้อีกต้องเชิญบอทเข้ากลุ่มใหม่`)) return;
    try {
      await requestLineGroups(userId, 'group-remove', { groupId: group.id });
      setStatus(await requestLineGroups(userId, 'group-status'));
      setFeedback('ยกเลิกการเชื่อมต่อกลุ่มแล้ว');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'ยกเลิกการเชื่อมต่อกลุ่มไม่สำเร็จ กรุณาลองใหม่'); }
  }

  return (
    <div className="space-y-6">
      <section className="surface space-y-3 p-5">
        <h2 className="text-lg font-semibold text-slate-900">กลุ่ม LINE</h2>
        <p className="text-sm leading-relaxed text-slate-600">เชื่อมต่อแล้ว {status?.count ?? 0} กลุ่ม · เชิญบอทเข้ากลุ่ม LINE ก่อน (เปิด "Allow bot to join group chats" ใน LINE Official Account Manager) แล้วส่งคำสั่งด้านล่างในกลุ่ม ในกลุ่มให้แท็กบอท ตอบกลับข้อความของบอท หรือพิมพ์ "บอท" นำหน้าข้อความ และพิมพ์ /members เพื่อดูรายชื่อสมาชิก</p>
        {status && (!status.botConfigured || !status.aiConfigured) && <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">ตั้งค่า {!status.botConfigured ? 'LINE Channel Access Token' : ''}{!status.botConfigured && !status.aiConfigured ? ' และ ' : ''}{!status.aiConfigured ? 'DeepSeek API Key' : ''} ในเซิร์ฟเวอร์ก่อนใช้งาน</p>}
        <button type="button" disabled={busy} onClick={() => void connect()} className="btn-primary">{busy ? 'กำลังสร้างคำสั่ง…' : 'สร้างคำสั่งเชื่อมกลุ่ม LINE'}</button>
        {command && <div className="space-y-2"><p className="select-all break-all rounded-xl border border-slate-200 bg-slate-900 p-3.5 font-mono text-sm text-emerald-300 shadow-inner">{command}</p><button type="button" onClick={() => void navigator.clipboard.writeText(command).then(() => setFeedback('คัดลอกแล้ว นำไปส่งในกลุ่ม LINE')).catch(() => setFeedback('กรุณาเลือกและคัดลอกคำสั่งด้วยตนเอง'))} className="btn-secondary">คัดลอกคำสั่ง</button></div>}
        <p role="status" className="text-sm font-medium text-indigo-700 empty:hidden">{feedback}</p>
      </section>
      {status?.groups.map((group) => <BotGroupCard key={group.id} group={group} projects={status.projects} saving={savingGroups.has(group.id)} membersHint={membersHint}
        onProjects={(projectIds) => void saveProjects(group.id, projectIds)} onRemove={() => void removeGroup(group)} />)}
    </div>
  );
}
