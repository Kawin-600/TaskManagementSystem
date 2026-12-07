import { useEffect, useState } from 'react';
import { telegramHeaders } from '../services/telegramSettings';

/** Links this TaskFlow user to Facebook Messenger, so they can ask the team Page about their tasks in a 1:1 chat. */
export function FacebookSettings({ userId }: { userId: string }) {
  const [configured, setConfigured] = useState<boolean>();
  const [botConfigured, setBotConfigured] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  async function request(action: 'status' | 'connect' | 'clear') {
    const response = await fetch('/api/facebook/settings', {
      method: 'POST', headers: telegramHeaders(), body: JSON.stringify({ userId, action }), signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error === 'page_unknown' ? 'page_unknown' : String(response.status));
    }
    return response.json();
  }
  useEffect(() => {
    let active = true;
    const check = () => { void request('status').then((result) => {
      if (!active) return;
      setConfigured(result.configured === true);
      setBotConfigured(result.botConfigured !== false);
      if (result.configured && connecting) { setConnecting(false); setFeedback('เชื่อมต่อ Facebook Messenger แล้ว'); }
    }).catch(() => { if (active) setFeedback('โหลดสถานะ Facebook ไม่สำเร็จ'); }); };
    check();
    const timer = connecting ? window.setInterval(check, 3000) : undefined;
    return () => { active = false; if (timer) window.clearInterval(timer); };
  }, [userId, connecting]);
  async function update(action: 'connect' | 'clear') {
    setBusy(true); setFeedback('');
    const tab = action === 'connect' ? window.open('', '_blank') : null;
    try {
      const result = await request(action);
      if (action === 'connect') {
        if (tab) tab.location.href = result.url; else window.location.href = result.url;
        setConnecting(true);
        setFeedback('เปิด Messenger แล้วกด "เริ่มต้นใช้งาน" ภายใน 10 นาที จากนั้นกลับมาหน้านี้');
      } else { setConfigured(false); setConnecting(false); setFeedback('ยกเลิกการเชื่อมต่อแล้ว'); }
    } catch (error) {
      tab?.close();
      setFeedback(error instanceof Error && error.message === 'page_unknown'
        ? 'เซิร์ฟเวอร์ยังไม่รู้ว่า Page ไหน ผู้ดูแลต้องใส่ FACEBOOK_PAGE_ID ใน .env.local แล้วรีสตาร์ต'
        : 'ติดต่อระบบ Facebook ไม่สำเร็จ');
    }
    finally { setBusy(false); }
  }
  return <section className="surface relative space-y-3 overflow-hidden p-5 transition hover:shadow-card-hover">
    <h2 className="section-title border-l-4 border-blue-600 pl-3">Facebook Messenger</h2>
    {configured !== undefined && <p className="text-sm leading-relaxed text-slate-600">{configured ? 'เชื่อมต่อ Facebook Messenger แล้ว' : 'ยังไม่ได้เชื่อมต่อ Facebook Messenger'}</p>}
    {!botConfigured && <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">ผู้ดูแลต้องตั้งค่า Facebook Page บนเซิร์ฟเวอร์ก่อน</p>}
    {configured && <p className="text-sm leading-relaxed text-slate-600">แชทส่วนตัวกับ Page ใน Messenger เพื่อถามเรื่องงานของคุณได้</p>}
    <div className="flex flex-wrap gap-2">
      {!configured && <button type="button" disabled={busy || !botConfigured} onClick={() => void update('connect')} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-500 to-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:from-blue-400 hover:to-blue-600 disabled:cursor-not-allowed disabled:opacity-50">เชื่อมต่อ Facebook Messenger</button>}
      {configured && <button type="button" disabled={busy} onClick={() => void update('clear')} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100/70 disabled:cursor-not-allowed disabled:opacity-50">ยกเลิกการเชื่อมต่อ</button>}
    </div>
    <p role="status" className="text-sm font-medium text-indigo-700 empty:hidden">{feedback}</p>
  </section>;
}
