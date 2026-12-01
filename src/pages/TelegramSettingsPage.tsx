import { useEffect, useState } from 'react';
import { Bell, UserRound } from 'lucide-react';
import { AvatarCircle, RoleBadge } from '../components/ui/Badges';
import { useAuth } from '../state/AuthContext';
import { QRCodeSVG } from 'qrcode.react';
import { useWorkspace } from '../state/WorkspaceContext';
import { getThaiStatusName } from '../components/ui/Badges';
import { readTelegramPreferences, requestTelegramSettings, saveTelegramPreferences, telegramHeaders } from '../services/telegramSettings';
import {
  buildTelegramDigest, selectTelegramDigestTasks, telegramDigestKinds, telegramDigestLabels,
  telegramPriorities, telegramPriorityLabels, telegramTopics, type TelegramDigestKind,
} from '../domain/telegramDigest';
import { taskNotificationMessages } from '../domain/taskNotifications';

function LineSettings({ userId }: { userId: string }) {
  const [configured, setConfigured] = useState(false);
  const [ready, setReady] = useState(false);
  const [qrReady, setQrReady] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  async function request(action: string) {
    const response = await fetch('/api/task-notifications/line', {
      method: 'POST', headers: telegramHeaders(), body: JSON.stringify({ userId, action }),
    });
    if (!response.ok) throw new Error('ติดต่อระบบ LINE ไม่สำเร็จ');
    return response.json();
  }
  useEffect(() => {
    let active = true;
    const check = () => { void request('status').then((result) => {
      if (active) { setConfigured(result.configured); setReady(result.ready); setQrReady(result.qrReady); }
    }).catch(() => { if (active) setFeedback('โหลดสถานะ LINE ไม่สำเร็จ'); }); };
    check();
    const timer = window.setInterval(check, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [userId]);
  useEffect(() => {
    if (!qrUrl) return;
    const timer = window.setTimeout(() => { setQrUrl(''); setFeedback('QR Code หมดอายุแล้ว กรุณาสร้างใหม่'); }, 600000);
    return () => window.clearTimeout(timer);
  }, [qrUrl]);
  async function update(action: 'connect' | 'qr' | 'test' | 'clear') {
    setBusy(true); setFeedback('');
    const tab = action === 'connect' ? window.open('', '_blank') : null;
    try {
      const result = await request(action === 'qr' ? 'connect' : action);
      if (action === 'connect') {
        if (tab) tab.location.href = result.url; else window.location.href = result.url;
        setFeedback('เข้าสู่ระบบ LINE และเพิ่มบัญชีทางการเป็นเพื่อน จากนั้นกลับมาหน้านี้');
      } else if (action === 'qr') {
        setQrUrl(result.url); setFeedback('สแกนด้วยมือถือและเข้าสู่ระบบ LINE ภายใน 10 นาที');
      } else if (action === 'clear') { setQrUrl(''); setConfigured(false); setFeedback('ยกเลิกการเชื่อมต่อแล้ว'); }
      else setFeedback(result.result === 'accepted' ? 'LINE ตอบรับข้อความทดสอบแล้ว' : 'ส่งไม่สำเร็จ ตรวจสอบว่าเพิ่ม LINE OA เป็นเพื่อนแล้ว');
    } catch { tab?.close(); setFeedback('ติดต่อระบบ LINE ไม่สำเร็จ'); }
    finally { setBusy(false); }
  }
  return <section className="surface relative space-y-3 overflow-hidden p-5 transition hover:shadow-card-hover">
    <h2 className="section-title border-l-4 border-green-500 pl-3">LINE</h2>
    <p className="text-sm leading-relaxed text-slate-600">{configured ? 'เชื่อมต่อ LINE แล้ว' : 'ยังไม่ได้เชื่อมต่อ LINE'}</p>
    {!ready && <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">ผู้ดูแลต้องตั้งค่า LINE Login และ Messaging API บนเซิร์ฟเวอร์ก่อน</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy || !ready} onClick={() => void update('connect')} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-green-500 to-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-emerald-600/25 transition hover:from-green-400 hover:to-emerald-500 disabled:cursor-not-allowed disabled:opacity-50">{configured ? 'เชื่อมต่อบัญชีอื่น' : 'เชื่อมต่อ LINE'}</button>
      <button type="button" disabled={busy || !ready || !qrReady} onClick={() => void update('qr')} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-green-200 bg-green-50/60 px-4 py-2 text-sm font-semibold text-green-700 transition hover:bg-green-100/70 disabled:cursor-not-allowed disabled:opacity-50">สแกน QR Code</button>
      {configured && <><button type="button" disabled={busy} onClick={() => void update('test')} className="btn-secondary">ส่งข้อความทดสอบ</button>
      <button type="button" disabled={busy} onClick={() => void update('clear')} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100/70 disabled:cursor-not-allowed disabled:opacity-50">ยกเลิกการเชื่อมต่อ</button></>}
    </div>
    {!qrReady && <p className="text-xs text-slate-500">สแกน QR ต้องตั้งค่า HTTPS callback ก่อน</p>}
    {qrUrl && <div className="inline-block animate-scale-in rounded-2xl border border-slate-200 bg-white p-4 shadow-card"><QRCodeSVG value={qrUrl} size={220} marginSize={2} title="QR Code เชื่อมต่อ LINE" /></div>}
    <p role="status" className="text-sm font-medium text-indigo-700 empty:hidden">{feedback}</p>
  </section>;
}

function TelegramSettings({ userId }: { userId: string }) {
  const [configured, setConfigured] = useState<boolean>();
  const [botConfigured, setBotConfigured] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const check = () => requestTelegramSettings(userId, 'status', undefined, controller.signal)
      .then((result) => {
        setConfigured(result.configured === true);
        setBotConfigured(result.botConfigured !== false);
        if (result.configured && connecting && !result.pending) { setConnecting(false); setQrUrl(''); setFeedback('เชื่อมต่อ Telegram แล้ว'); }
      }).catch(() => { if (!controller.signal.aborted) { setConfigured(false); setFeedback('โหลดสถานะ Telegram ไม่สำเร็จ กรุณาตรวจสอบเซิร์ฟเวอร์แล้วลองใหม่'); } });
    void check();
    const timer = connecting ? window.setInterval(() => void check(), 3000) : undefined;
    return () => { controller.abort(); if (timer) window.clearInterval(timer); };
  }, [userId, connecting]);
  useEffect(() => {
    if (!qrUrl) return;
    const timer = window.setTimeout(() => {
      setQrUrl(''); setConnecting(false); setFeedback('QR Code หมดอายุแล้ว กรุณาสร้างใหม่');
    }, 600000);
    return () => window.clearTimeout(timer);
  }, [qrUrl]);
  async function update(action: 'connect' | 'qr' | 'test' | 'clear') {
    setBusy(true); setFeedback('');
    const tab = action === 'connect' ? window.open('', '_blank') : null;
    try {
      const result = await requestTelegramSettings(userId, action === 'qr' ? 'connect' : action);
      if (action === 'qr') {
        setQrUrl(result.url); setConnecting(true);
        setFeedback('สแกน QR Code ด้วยมือถือ แล้วกด Start ใน Telegram ลิงก์ใช้ได้ 10 นาที');
      } else if (action === 'connect') {
        setQrUrl('');
        if (tab) tab.location.href = result.url; else window.location.href = result.url;
        setConfigured(false); setConnecting(true);
        setFeedback('กด Start ใน Telegram แล้วกลับมาหน้านี้ ลิงก์ใช้ได้ 10 นาที');
      } else if (action === 'test') {
        setFeedback(result.result === 'accepted' ? 'ส่งข้อความทดสอบแล้ว' : 'ส่งข้อความทดสอบไม่สำเร็จ');
      } else { setConfigured(false); setConnecting(false); setQrUrl(''); setFeedback('ยกเลิกการเชื่อมต่อแล้ว'); }
    } catch (error) { tab?.close(); setFeedback(error instanceof Error ? error.message : 'เกิดข้อผิดพลาด'); }
    finally { setBusy(false); }
  }
  return <div className="surface relative space-y-4 overflow-hidden p-5 transition hover:shadow-card-hover"><h2 className="section-title border-l-4 border-sky-500 pl-3">Telegram</h2>
    <p className="text-sm leading-relaxed text-slate-600">{configured === undefined ? 'กำลังตรวจสอบ…' : configured ? 'เชื่อมต่อ Telegram แล้ว' : 'ยังไม่ได้เชื่อมต่อ Telegram'}</p>
    {configured && <p className="text-sm leading-relaxed text-slate-600">พิมพ์ถาม AI ในแชตส่วนตัวกับบอทได้ โดยต้องตั้งค่า DeepSeek API Key บนเซิร์ฟเวอร์</p>}
    {!botConfigured && <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">ผู้ดูแลต้องตั้งค่า TELEGRAM_BOT_TOKEN บนเซิร์ฟเวอร์ก่อน</p>}
    <div className="flex flex-wrap gap-2">
      <button type="button" disabled={busy || !botConfigured} onClick={() => void update('connect')} className="btn-primary">{configured ? 'เชื่อมต่อบัญชีอื่น' : 'เชื่อมต่อ Telegram'}</button>
      <button type="button" disabled={busy || !botConfigured} onClick={() => void update('qr')} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50/60 px-4 py-2 text-sm font-semibold text-indigo-700 transition hover:bg-indigo-100/70 disabled:cursor-not-allowed disabled:opacity-50">สแกน QR Code</button>
      {configured && <><button type="button" disabled={busy} onClick={() => void update('test')} className="btn-secondary">ส่งข้อความทดสอบ</button>
      <button type="button" disabled={busy} onClick={() => void update('clear')} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100/70 disabled:cursor-not-allowed disabled:opacity-50">ยกเลิกการเชื่อมต่อ</button></>}
    </div>
    {qrUrl && <div className="inline-block animate-scale-in rounded-2xl border border-slate-200 bg-white p-4 shadow-card"><QRCodeSVG value={qrUrl} size={200} marginSize={2} title="QR Code สำหรับเชื่อมต่อ Telegram" /></div>}
    <p role="status" className="text-sm font-medium text-indigo-700 empty:hidden">{feedback}</p>
  </div>;
}

function TelegramGroupSettings({ userId }: { userId: string }) {
  const [status, setStatus] = useState<{ count: number; groups: { id: string; name: string; managedByEnv: boolean }[]; botConfigured: boolean; aiConfigured: boolean }>();
  const [command, setCommand] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    const check = () => { void requestTelegramSettings(userId, 'group-status').then((result) => {
      if (active) setStatus(result);
    }).catch(() => { if (active) setFeedback('ตรวจสอบสถานะกลุ่มไม่สำเร็จ'); }); };
    check();
    const timer = window.setInterval(check, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [userId]);
  async function connect() {
    setBusy(true);
    try {
      const result = await requestTelegramSettings(userId, 'group-connect');
      setCommand(result.command);
      setFeedback('คัดลอกคำสั่งไปส่งในกลุ่มภายใน 10 นาที');
    } catch (error) { setFeedback(error instanceof Error ? error.message : 'สร้างคำสั่งไม่สำเร็จ'); }
    finally { setBusy(false); }
  }
  async function removeGroup(groupId: string) {
    try {
      await requestTelegramSettings(userId, 'group-remove', { groupId });
      setStatus(await requestTelegramSettings(userId, 'group-status'));
      setFeedback('ยกเลิกการเชื่อมต่อกลุ่มแล้ว');
    } catch { setFeedback('ยกเลิกการเชื่อมต่อกลุ่มไม่สำเร็จ กรุณาลองใหม่'); }
  }
  return <section className="surface relative space-y-3 overflow-hidden p-5 transition hover:shadow-card-hover">
    <h2 className="section-title border-l-4 border-violet-500 pl-3">ถาม AI ในกลุ่ม Telegram</h2>
    <p className="text-sm leading-relaxed text-slate-600">เชื่อมต่อแล้ว {status?.count ?? 0} กลุ่ม · เพิ่มบอทเข้ากลุ่มก่อน แล้วส่งคำสั่งด้านล่างในกลุ่ม</p>
    {status?.groups?.map((group) => <div key={group.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
      <span className="text-sm text-slate-700"><strong>{group.name || 'ไม่พบชื่อกลุ่ม'}</strong><br />Group ID: {group.id}</span>
      {group.managedByEnv ? <span className="text-xs text-slate-500">ตั้งค่าผ่าน TELEGRAM_AI_GROUP_IDS ในเซิร์ฟเวอร์</span> : <button type="button" onClick={() => void removeGroup(group.id)} className="rounded-lg border border-rose-200 px-3 py-2 text-sm text-rose-700">ยกเลิกการเชื่อมต่อกลุ่ม</button>}
    </div>)}
    {status && (!status.botConfigured || !status.aiConfigured) && <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">ตั้งค่า {!status.botConfigured ? 'Telegram Bot Token' : ''}{!status.botConfigured && !status.aiConfigured ? ' และ ' : ''}{!status.aiConfigured ? 'DeepSeek API Key' : ''} ในเซิร์ฟเวอร์ก่อนใช้งาน</p>}
    <button type="button" disabled={busy} onClick={() => void connect()} className="btn-primary">{busy ? 'กำลังสร้างคำสั่ง…' : 'สร้างคำสั่งเชื่อมกลุ่ม'}</button>
    {command && <div className="space-y-2"><p className="select-all break-all rounded-xl border border-slate-200 bg-slate-900 p-3.5 font-mono text-sm text-emerald-300 shadow-inner">{command}</p><button type="button" onClick={() => void navigator.clipboard.writeText(command).then(() => setFeedback('คัดลอกแล้ว นำไปส่งในกลุ่ม Telegram')).catch(() => setFeedback('กรุณาเลือกและคัดลอกคำสั่งด้วยตนเอง'))} className="btn-secondary">คัดลอกคำสั่ง</button></div>}
    <p className="text-xs text-slate-500">เมื่อเชื่อมต่อแล้ว ให้แท็กชื่อบอทเพื่อถามในกลุ่ม หากต้องการถามข้อมูลงาน ให้เชื่อมบัญชี Telegram ส่วนตัวและถามในแชตส่วนตัว</p>
    <p role="status" className="text-sm font-medium text-indigo-700 empty:hidden">{feedback}</p>
  </section>;
}

function TelegramChecklist<T extends string>({ title, options, labels, selected, onChange }: {
  title: string;
  options: readonly T[];
  labels: Record<T, string>;
  selected: T[];
  onChange: (values: T[]) => void;
}) {
  return (
    <fieldset className="space-y-1.5 rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
      <legend className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-700">{title}</legend>
      {options.map((option) => (
        <label key={option} className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-transparent px-2.5 py-2 text-sm text-slate-700 transition hover:border-slate-200 hover:bg-white hover:shadow-sm has-[:checked]:border-indigo-100 has-[:checked]:bg-white has-[:checked]:text-indigo-800">
          <input type="checkbox" className="h-4 w-4 cursor-pointer rounded accent-indigo-600" checked={selected.includes(option)} onChange={(event) =>
            onChange(event.target.checked ? [...selected, option] : selected.filter((value) => value !== option))
          } />
          {labels[option]}
        </label>
      ))}
    </fieldset>
  );
}

function TelegramConditionSettings({ userId }: { userId: string }) {
  const { visibleTasks, isLoading } = useWorkspace();
  const [preferences, setPreferences] = useState(() => readTelegramPreferences(userId));
  const [feedback, setFeedback] = useState('');
  const [simulating, setSimulating] = useState<TelegramDigestKind | null>(null);
  const [simulationFeedback, setSimulationFeedback] = useState('');

  async function simulate(kind: TelegramDigestKind) {
    const time = kind === 'pending' ? '08:00' : '17:00';
    setSimulating(kind);
    setSimulationFeedback('');
    try {
      const tasks = selectTelegramDigestTasks(visibleTasks, userId, preferences.priorities, kind, new Date());
      const result = await requestTelegramSettings(userId, 'digest', {
        ...buildTelegramDigest(kind, tasks, getThaiStatusName),
        simulated: true,
      });
      if (result.result === 'accepted') {
        setSimulationFeedback(`Telegram ตอบรับข้อความจำลองรอบ ${time} แล้ว (${tasks.length} งาน)`);
      } else if (result.result === 'unconfigured') {
        setSimulationFeedback('บันทึก Bot Token และ Chat ID ของบัญชีนี้ก่อนจำลองรอบส่ง');
      } else {
        setSimulationFeedback(`ส่งข้อความจำลองรอบ ${time} ไม่สำเร็จ`);
      }
    } catch {
      setSimulationFeedback('ติดต่อระบบแจ้งเตือน Telegram ไม่สำเร็จ');
    } finally {
      setSimulating(null);
    }
  }

  return (
    <form onSubmit={(event) => {
      event.preventDefault();
      try {
        saveTelegramPreferences(userId, preferences);
        setFeedback('บันทึกเงื่อนไขแล้ว');
      } catch {
        setFeedback('บันทึกเงื่อนไขไม่สำเร็จ');
      }
    }} className="surface relative space-y-4 overflow-hidden p-5 transition hover:shadow-card-hover">
      <h2 className="section-title border-l-4 border-indigo-500 pl-3">กำหนดเงื่อนไขการแจ้งเตือน</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <TelegramChecklist title="แจ้งทันทีเมื่อ" options={telegramTopics}
          labels={{ ...taskNotificationMessages, statusChanged: 'มีการเปลี่ยนสถานะงาน' }} selected={preferences.topics}
          onChange={(topics) => setPreferences({ ...preferences, topics })} />
        <TelegramChecklist title="ความสำคัญของงาน" options={telegramPriorities}
          labels={telegramPriorityLabels} selected={preferences.priorities}
          onChange={(priorities) => setPreferences({ ...preferences, priorities })} />
      </div>
      <TelegramChecklist title="สรุปรายวัน" options={telegramDigestKinds} labels={telegramDigestLabels}
        selected={preferences.digests} onChange={(digests) => setPreferences({ ...preferences, digests })} />
      <p className="text-sm leading-relaxed text-slate-600">สรุปเฉพาะงานที่คุณรับผิดชอบ ใช้เวลาของเครื่อง และต้องเปิดเว็บพร้อมล็อกอินไว้</p>
      <button type="submit" className="btn-primary">
        บันทึกเงื่อนไข
      </button>
      {feedback && <p role="status" className="rounded-xl bg-indigo-50 px-3.5 py-2 text-sm font-medium text-indigo-700">{feedback}</p>}
      <div className="space-y-2 border-t border-dashed border-slate-200 pt-4">
        <div className="flex flex-wrap gap-2">
          {telegramDigestKinds.map((kind) => (
            <button key={kind} type="button" onClick={() => void simulate(kind)}
              disabled={isLoading || simulating !== null || !preferences.priorities.length}
              className="btn-secondary">
              {simulating === kind ? 'กำลังส่ง…' : `จำลองรอบ ${kind === 'pending' ? '08:00' : '17:00'}`}
            </button>
          ))}
        </div>
        <p className="text-sm leading-relaxed text-slate-600">ส่งข้อความทดสอบเข้า Telegram ทันที โดยใช้ระดับความสำคัญที่เลือกตอนนี้</p>
        {simulationFeedback && <p role="status" className="rounded-xl bg-indigo-50 px-3.5 py-2 text-sm font-medium text-indigo-700">{simulationFeedback}</p>}
      </div>
    </form>
  );
}

export function TelegramSettingsPage() {
  const { currentUser } = useAuth();
  const { users, updateExcelAlias } = useWorkspace();
  const user = users.find((item) => item.id === currentUser?.id);
  const [alias, setAlias] = useState('');
  useEffect(() => { setAlias(user?.excelAlias ?? ''); }, [user?.id, user?.excelAlias]);
  if (!currentUser) return null;
  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-8">
      <header className="page-hero animate-fade-up">
        <p className="relative z-10 mb-1 text-xs font-semibold uppercase tracking-wider text-indigo-100">การตั้งค่า</p>
        <h1 className="relative z-10 text-2xl font-bold tracking-tight text-white sm:text-3xl">ตั้งค่าบัญชีและการแจ้งเตือน</h1>
        <p className="relative z-10 mt-1.5 text-sm text-indigo-100/90">จัดการข้อมูลบัญชีและเลือกการแจ้งเตือนที่เหมาะกับคุณ</p>
      </header>
      <section className="animate-fade-up space-y-3" aria-labelledby="account-heading">
        <div className="flex items-center gap-2.5"><UserRound size={34} className="rounded-xl bg-indigo-50 p-2 text-indigo-600 ring-1 ring-indigo-100" /><h2 id="account-heading" className="section-title">ข้อมูลบัญชี</h2></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="surface flex items-center gap-4 bg-gradient-to-br from-white to-indigo-50/50 p-5">
            <AvatarCircle avatar={currentUser.avatar} color={currentUser.color} size="lg" />
            <div className="min-w-0 space-y-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-slate-900">{currentUser.name}</h3><RoleBadge role={currentUser.role} /></div><p className="break-all text-sm text-slate-500">{currentUser.email}</p></div>
          </div>
          <form onSubmit={(event) => { event.preventDefault(); void updateExcelAlias(alias); }} className="surface relative space-y-3 overflow-hidden p-5 transition hover:shadow-card-hover">
            <div><label htmlFor="excel-alias" className="mb-1.5 block text-xs font-semibold text-slate-700">ชื่อเล่นที่ใช้ใน Excel</label><p className="mt-1 text-xs text-slate-500">ใช้จับคู่กับคอลัมน์ Owner ตอนนำเข้างาน</p></div>
            <div className="flex flex-col gap-2 sm:flex-row"><input id="excel-alias" value={alias} onChange={(event) => setAlias(event.target.value)} maxLength={100} placeholder="ระบุชื่อที่ใช้ใน Excel" className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100" /><button type="submit" className="btn-primary">บันทึกชื่อ</button></div>
          </form>
        </div>
      </section>
      <section className="animate-fade-up space-y-3" aria-labelledby="notifications-heading">
        <div><div className="flex items-center gap-2.5"><Bell size={34} className="rounded-xl bg-violet-50 p-2 text-violet-600 ring-1 ring-violet-100" /><h2 id="notifications-heading" className="section-title">การแจ้งเตือน</h2></div><p className="mt-1.5 text-sm text-slate-500">เชื่อมต่อแชตส่วนตัวเพื่อรับการแจ้งเตือนงานของ {currentUser.name}</p></div>
        <div className="grid items-start gap-4">
          <TelegramSettings key={currentUser.id} userId={currentUser.id} />
          <TelegramGroupSettings key={`group-${currentUser.id}`} userId={currentUser.id} />
          <LineSettings key={`line-${currentUser.id}`} userId={currentUser.id} />
          <div><TelegramConditionSettings key={`conditions-${currentUser.id}`} userId={currentUser.id} /></div>
        </div>
      </section>
    </div>
  );
}

