import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { telegramHeaders } from '../services/telegramSettings';

/** Links this TaskFlow user to Facebook Messenger, so they can ask the team Page about their tasks in a 1:1 chat. */
export function FacebookSettings({ userId }: { userId: string }) {
  const [configured, setConfigured] = useState<boolean>();
  const [botConfigured, setBotConfigured] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  async function request(action: 'status' | 'connect' | 'test' | 'clear') {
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
      setFeedback((current) => (current === 'โหลดสถานะ Facebook ไม่สำเร็จ' ? '' : current));
      if (result.configured && connecting && !result.pending) { setConnecting(false); setQrUrl(''); setCode(''); setFeedback('เชื่อมต่อ Facebook Messenger แล้ว'); }
    }).catch(() => { if (active) setFeedback('โหลดสถานะ Facebook ไม่สำเร็จ'); }); };
    check();
    const timer = connecting ? window.setInterval(check, 3000) : undefined;
    return () => { active = false; if (timer) window.clearInterval(timer); };
  }, [userId, connecting]);
  useEffect(() => {
    if (!qrUrl && !code) return;
    // The m.me link and the typed code are accepted by the server for 10 minutes.
    const timer = window.setTimeout(() => { setQrUrl(''); setCode(''); setConnecting(false); setFeedback('QR Code หมดอายุแล้ว กรุณาสร้างใหม่'); }, 600000);
    return () => window.clearTimeout(timer);
  }, [qrUrl, code]);
  async function update(action: 'connect' | 'qr' | 'test' | 'clear') {
    setBusy(true); setFeedback('');
    const tab = action === 'connect' ? window.open('', '_blank') : null;
    try {
      const result = await request(action === 'qr' ? 'connect' : action);
      if (action === 'connect' || action === 'qr') setCode(typeof result.code === 'string' ? result.code : '');
      if (action === 'qr') {
        setQrUrl(result.url); setConnecting(true);
        setFeedback('สแกน QR Code ด้วยมือถือ เปิดใน Messenger แล้วกด "เริ่มต้นใช้งาน" ภายใน 10 นาที');
      } else if (action === 'connect') {
        setQrUrl('');
        if (tab) tab.location.href = result.url; else window.location.href = result.url;
        setConnecting(true);
        setFeedback('เปิด Messenger แล้วกด "เริ่มต้นใช้งาน" ภายใน 10 นาที จากนั้นกลับมาหน้านี้');
      } else if (action === 'test') {
        setFeedback(result.result === 'accepted' ? 'ส่งข้อความทดสอบแล้ว ดูใน Messenger'
          : result.result === 'not_linked' ? 'ยังไม่ได้เชื่อมต่อ Facebook Messenger'
            : 'ส่งไม่สำเร็จ Messenger ส่งได้เฉพาะภายใน 24 ชั่วโมงหลังคุณทักเพจครั้งล่าสุด ลองพิมพ์หาเพจก่อนแล้วกดใหม่');
      } else { setConfigured(false); setConnecting(false); setQrUrl(''); setCode(''); setFeedback('ยกเลิกการเชื่อมต่อแล้ว'); }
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
      <button type="button" disabled={busy || !botConfigured} onClick={() => void update('connect')} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-500 to-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-blue-600/25 transition hover:from-blue-400 hover:to-blue-600 disabled:cursor-not-allowed disabled:opacity-50">{configured ? 'เชื่อมต่อบัญชีอื่น' : 'เชื่อมต่อ Facebook Messenger'}</button>
      <button type="button" disabled={busy || !botConfigured} onClick={() => void update('qr')} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/60 px-4 py-2 text-sm font-semibold text-blue-700 transition hover:bg-blue-100/70 disabled:cursor-not-allowed disabled:opacity-50">สแกน QR Code</button>
      {configured && <button type="button" disabled={busy || !botConfigured} onClick={() => void update('test')} className="btn-secondary">ส่งข้อความทดสอบ</button>}
      {configured && <button type="button" disabled={busy} onClick={() => void update('clear')} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:bg-rose-100/70 disabled:cursor-not-allowed disabled:opacity-50">ยกเลิกการเชื่อมต่อ</button>}
    </div>
    {qrUrl && <div className="inline-block animate-scale-in rounded-2xl border border-slate-200 bg-white p-4 shadow-card"><QRCodeSVG value={qrUrl} size={220} marginSize={2} title="QR Code เชื่อมต่อ Facebook Messenger" /></div>}
    {code && <p className="text-sm leading-relaxed text-slate-600">ถ้าเปิดลิงก์หรือสแกนแล้วบอทไม่ตอบ ให้พิมพ์รหัส <span className="rounded-lg bg-blue-50 px-2 py-0.5 font-mono text-base font-bold tracking-widest text-blue-700">{code}</span> ส่งหาเพจในแชต Messenger (ใช้ได้ 10 นาที)</p>}
    <p role="status" className="text-sm font-medium text-indigo-700 empty:hidden">{feedback}</p>
  </section>;
}
