import { useEffect, useRef, useState } from 'react';
import { Bot } from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { requestTelegramSettings } from '../services/telegramSettings';

type GroupMember = { id: number; name: string; username?: string; status: 'member' | 'admin' | 'left'; isBot?: boolean; taskflowName?: string | null };
type TelegramGroup = { id: string; name: string; managedByEnv: boolean; projectIds: string[]; memberCount: number | null; members: GroupMember[] };
type GroupStatus = {
  count: number; groups: TelegramGroup[]; projects: { id: string; name: string }[];
  botConfigured: boolean; aiConfigured: boolean; groupReady: boolean;
};

const membersHint = 'Telegram ไม่อนุญาตให้บอทดึงรายชื่อสมาชิกทั้งหมด บอทจึงรู้จักเฉพาะคนที่เคยพิมพ์ เข้ากลุ่มหลังบอท หรือเป็นแอดมิน (ปิด Privacy Mode ใน BotFather หรือตั้งบอทเป็นแอดมินเพื่อให้เห็นทุกข้อความ)';

function GroupCard({ group, projects, saving, onProjects, onRemove }: {
  group: TelegramGroup;
  saving: boolean;
  projects: GroupStatus['projects'];
  onProjects: (projectIds: string[]) => void;
  onRemove: () => void;
}) {
  const toggle = (projectId: string, checked: boolean) =>
    onProjects(checked ? [...group.projectIds, projectId] : group.projectIds.filter((id) => id !== projectId));
  return <article className="surface space-y-4 p-5">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 text-sm text-slate-700"><h2 className="break-words text-base font-semibold text-slate-900">{group.name || 'ไม่พบชื่อกลุ่ม'}</h2>Group ID: {group.id}</div>
      {group.managedByEnv
        ? <span className="text-xs text-slate-500">ตั้งค่าผ่าน TELEGRAM_AI_GROUP_IDS ในเซิร์ฟเวอร์</span>
        : <button type="button" onClick={onRemove} className="rounded-lg border border-rose-200 px-3 py-2 text-sm text-rose-700">ยกเลิกการเชื่อมต่อกลุ่ม</button>}
    </div>
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-slate-800">โครงการที่บอทใช้ตอบในกลุ่มนี้</legend>
      {projects.length ? <div className="grid gap-2 sm:grid-cols-2">
        {projects.map((project) => <label key={project.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
          <input type="checkbox" disabled={saving} checked={group.projectIds.includes(project.id)} onChange={(event) => toggle(project.id, event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-indigo-600" />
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
            {member.status === 'admin' ? <span className="ml-1 text-xs text-violet-600">แอดมิน</span> : null}
            {member.isBot ? <span className="ml-1 text-xs text-slate-500">บอท</span> : null}
            {!member.isBot && <span className={`block text-xs ${member.taskflowName ? 'text-emerald-700' : 'text-amber-700'}`}>
              {member.taskflowName ? `TaskFlow: ${member.taskflowName}` : 'ยังไม่เชื่อม TaskFlow'}
            </span>}</span>
          <code className="select-all rounded bg-slate-100 px-2 py-0.5 text-xs">{member.id}</code>
        </li>)}
      </ul> : <p className="mt-2 text-xs text-slate-500">ยังไม่มีข้อมูล ให้สมาชิกพิมพ์ข้อความในกลุ่ม</p>}
      <p className="mt-2 text-xs text-slate-500">{membersHint}</p>
    </details>
  </article>;
}

/** Status refresh interval: slow normally, fast while a connect command is waiting to be sent in a group. */
const SLOW_POLL_MS = 15000;
const FAST_POLL_MS = 3000;

export function AdminTelegramPage({ pollIntervalMs }: { pollIntervalMs?: number } = {}) {
  const { currentUser } = useAuth();
  const userId = currentUser?.id ?? '';
  const [status, setStatus] = useState<GroupStatus>();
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
      void requestTelegramSettings(userId, 'group-status').then((result: GroupStatus) => {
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
      const result = await requestTelegramSettings(userId, 'group-connect');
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
      const result = await requestTelegramSettings(userId, 'group-projects', { groupId, projectIds });
      setStatus((current) => current && { ...current, groups: current.groups.map((group) => (group.id === groupId ? { ...group, projectIds: result.projectIds } : group)) });
      setFeedback('บันทึกโครงการที่เชื่อมกับกลุ่มแล้ว');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'บันทึกโครงการไม่สำเร็จ กรุณาลองใหม่'); }
    finally {
      saveSeq.current += 1;
      savesInFlight.current -= 1;
      setSavingGroups((current) => { const next = new Set(current); next.delete(groupId); return next; });
    }
  }
  async function removeGroup(group: TelegramGroup) {
    if (!window.confirm(`ยกเลิกการเชื่อมต่อกลุ่ม "${group.name || group.id}"? รายชื่อสมาชิกและโครงการที่ผูกไว้ของกลุ่มนี้จะถูกลบ`)) return;
    try {
      await requestTelegramSettings(userId, 'group-remove', { groupId: group.id });
      setStatus(await requestTelegramSettings(userId, 'group-status'));
      setFeedback('ยกเลิกการเชื่อมต่อกลุ่มแล้ว');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'ยกเลิกการเชื่อมต่อกลุ่มไม่สำเร็จ กรุณาลองใหม่'); }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <header className="page-hero animate-fade-up">
        <p className="relative z-10 mb-1 text-xs font-semibold uppercase tracking-wider text-indigo-100">การจัดการระบบ</p>
        <h1 className="relative z-10 flex items-center gap-2 text-2xl font-bold tracking-tight text-white sm:text-3xl"><Bot className="h-7 w-7" aria-hidden="true" />จัดการบอท Telegram</h1>
        <p className="relative z-10 mt-1.5 text-sm text-indigo-100/90">เชื่อมกลุ่ม Telegram เลือกโครงการที่บอทใช้ตอบ และดูรายชื่อสมาชิกพร้อม chat id</p>
      </header>
      <section className="surface space-y-3 p-5">
        <p className="text-sm leading-relaxed text-slate-600">เชื่อมต่อแล้ว {status?.count ?? 0} กลุ่ม · เพิ่มบอทเข้ากลุ่มก่อน แล้วส่งคำสั่งด้านล่างในกลุ่ม ในกลุ่มให้แท็กบอท ตอบกลับข้อความของบอท หรือพิมพ์ "บอท" นำหน้าข้อความ และพิมพ์ /members เพื่อดูรายชื่อสมาชิก</p>
        {status && (!status.botConfigured || !status.aiConfigured) && <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">ตั้งค่า {!status.botConfigured ? 'Telegram Bot Token' : ''}{!status.botConfigured && !status.aiConfigured ? ' และ ' : ''}{!status.aiConfigured ? 'DeepSeek API Key' : ''} ในเซิร์ฟเวอร์ก่อนใช้งาน</p>}
        <button type="button" disabled={busy} onClick={() => void connect()} className="btn-primary">{busy ? 'กำลังสร้างคำสั่ง…' : 'สร้างคำสั่งเชื่อมกลุ่ม'}</button>
        {command && <div className="space-y-2"><p className="select-all break-all rounded-xl border border-slate-200 bg-slate-900 p-3.5 font-mono text-sm text-emerald-300 shadow-inner">{command}</p><button type="button" onClick={() => void navigator.clipboard.writeText(command).then(() => setFeedback('คัดลอกแล้ว นำไปส่งในกลุ่ม Telegram')).catch(() => setFeedback('กรุณาเลือกและคัดลอกคำสั่งด้วยตนเอง'))} className="btn-secondary">คัดลอกคำสั่ง</button></div>}
        <p role="status" className="text-sm font-medium text-indigo-700 empty:hidden">{feedback}</p>
      </section>
      {status?.groups.map((group) => <GroupCard key={group.id} group={group} projects={status.projects} saving={savingGroups.has(group.id)}
        onProjects={(projectIds) => void saveProjects(group.id, projectIds)} onRemove={() => void removeGroup(group)} />)}
    </div>
  );
}
