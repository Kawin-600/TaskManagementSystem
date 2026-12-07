import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  Mail,
  RefreshCw,
  Search,
  Send,
  AlertCircle,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import type { UserRole } from '../types/models';
import { useAuth } from '../state/AuthContext';
import { useToast } from '../state/ToastContext';
import {
  createInvite,
  listInvites,
  resendInvite,
  revokeInvite,
  type EmailProviderMode,
  type InviteCodeItem,
  type InviteStatus,
  type SentEmailPreview,
} from '../services/inviteService';

const ROLE_OPTIONS: { value: UserRole; label: string }[] = [
  { value: 'staff', label: 'พนักงาน (Staff)' },
  { value: 'supervisor', label: 'หัวหน้างาน (Supervisor)' },
  { value: 'executive', label: 'ผู้บริหาร (Executive)' },
  { value: 'admin', label: 'ผู้ดูแลระบบ (Admin)' },
];

const EXPIRY_OPTIONS = [
  { value: 24, label: '24 ชั่วโมง' },
  { value: 72, label: '3 วัน' },
  { value: 168, label: '7 วัน (แนะนำ)' },
  { value: 720, label: '30 วัน' },
];

const STATUS_BADGES: Record<InviteStatus, { label: string; className: string }> = {
  pending: { label: 'รอใช้งาน', className: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' },
  used: { label: 'ใช้แล้ว', className: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' },
  expired: { label: 'หมดอายุ', className: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200' },
  revoked: { label: 'ยกเลิกแล้ว', className: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200' },
};

function formatDateTime(iso?: string): string {
  if (!iso) return '-';
  return new Date(iso).toLocaleString('th-TH', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function AdminInvitesPage() {
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const [emailMode, setEmailMode] = useState<EmailProviderMode>('mock');
  const [invites, setInvites] = useState<InviteCodeItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [statusFilter, setStatusFilter] = useState<InviteStatus | ''>('');
  const [search, setSearch] = useState('');
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [lastPreview, setLastPreview] = useState<SentEmailPreview | null>(null);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await listInvites({ status: statusFilter, search });
      setEmailMode(data.emailMode);
      setInvites(data.invites);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลได้');
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await createInvite({
        email: email.trim(),
        role,
        expiresInHours,
        note: note.trim() || undefined,
        createdBy: currentUser?.name || currentUser?.email || 'Admin',
      });
      setLastPreview(res.preview ?? null);
      setEmail('');
      setNote('');
      showToast(
        res.invite.emailDelivery.status === 'failed'
          ? `สร้างรหัส ${res.invite.code} แล้ว แต่ส่งอีเมลไม่สำเร็จ`
          : `สร้างและส่งรหัส ${res.invite.code} ไปยัง ${res.invite.email} เรียบร้อย`,
        res.invite.emailDelivery.status === 'failed' ? 'error' : 'success',
      );
      await loadData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถสร้างรหัสเชิญได้';
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async (code: string) => {
    setBusyCode(code);
    try {
      const res = await resendInvite(code);
      if (res.preview) setLastPreview(res.preview);
      showToast(
        res.invite.emailDelivery.status === 'failed'
          ? `ส่งอีเมลซ้ำไม่สำเร็จ: ${res.invite.emailDelivery.lastError ?? ''}`
          : `ส่งอีเมลรหัส ${code} ซ้ำเรียบร้อย`,
        res.invite.emailDelivery.status === 'failed' ? 'error' : 'success',
      );
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ส่งอีเมลซ้ำไม่สำเร็จ', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleRevoke = async (code: string) => {
    setBusyCode(code);
    try {
      await revokeInvite(code);
      showToast(`ยกเลิกรหัส ${code} เรียบร้อย`, 'success');
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ยกเลิกรหัสไม่สำเร็จ', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 1500);
    } catch {
      showToast('ไม่สามารถคัดลอกได้', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <KeyRound className="h-5 w-5 text-indigo-600" />
            <span>สร้างและส่งรหัสเชิญทางอีเมล (Invite ID)</span>
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            สร้างรหัสเชิญแบบใช้ครั้งเดียว ส่งให้ผู้รับทางอีเมลเพื่อนำไปสมัครสมาชิกเข้าสู่ระบบ
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
            emailMode === 'smtp'
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
          }`}
        >
          <Mail className="h-3.5 w-3.5" />
          {emailMode === 'smtp' ? 'SMTP Mode (ส่งอีเมลจริง)' : 'Dev / Mock Mode (โหมดทดสอบ)'}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Create & Send Form */}
      <form
        onSubmit={handleCreate}
        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm"
      >
        <h2 className="mb-4 text-sm font-bold text-slate-800">สร้างรหัสเชิญใหม่และส่งอีเมล</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label htmlFor="invite-email" className="mb-1 block text-xs font-semibold text-slate-700">
              อีเมลผู้รับ *
            </label>
            <input
              id="invite-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="invite-role" className="mb-1 block text-xs font-semibold text-slate-700">
              บทบาท (Role)
            </label>
            <select
              id="invite-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100"
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="invite-expiry" className="mb-1 block text-xs font-semibold text-slate-700">
              อายุรหัส
            </label>
            <select
              id="invite-expiry"
              value={expiresInHours}
              onChange={(e) => setExpiresInHours(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100"
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="invite-note" className="mb-1 block text-xs font-semibold text-slate-700">
              หมายเหตุ (ไม่บังคับ)
            </label>
            <input
              id="invite-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น ทีมพัฒนา / โปรเจกต์ A"
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100"
            />
          </div>
        </div>

        <div className="mt-4 flex justify-end">
          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-xs"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{isSubmitting ? 'กำลังสร้างและส่งอีเมล...' : 'สร้างและส่ง ID ทางอีเมล'}</span>
          </button>
        </div>
      </form>

      {/* Mock Email Preview */}
      {lastPreview && (
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 text-xs text-slate-700">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-bold text-indigo-800">
              <CheckCircle2 className="h-4 w-4" />
              ตัวอย่างอีเมลที่ส่งล่าสุด (Mock Mode)
            </span>
            <button
              type="button"
              onClick={() => setLastPreview(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              ปิด
            </button>
          </div>
          <p className="mt-2">
            <strong>ถึง:</strong> {lastPreview.to} | <strong>หัวข้อ:</strong> {lastPreview.subject}
          </p>
          <p className="mt-1 break-all">
            <strong>ลิงก์สมัครสมาชิก:</strong>{' '}
            <a href={lastPreview.registrationUrl} className="font-semibold text-indigo-700 underline">
              {lastPreview.registrationUrl}
            </a>
          </p>
        </div>
      )}

      {/* History Table */}
      <div className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหารหัส หรืออีเมล..."
                className="rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:bg-white"
              />
            </div>

            <select
              aria-label="กรองตามสถานะ"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as InviteStatus | '')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:bg-white"
            >
              <option value="">สถานะทั้งหมด</option>
              <option value="pending">รอใช้งาน</option>
              <option value="used">ใช้แล้ว</option>
              <option value="expired">หมดอายุ</option>
              <option value="revoked">ยกเลิกแล้ว</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>รีเฟรช</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">รหัสเชิญ (ID)</th>
                <th className="px-4 py-3">อีเมลผู้รับ</th>
                <th className="px-4 py-3">บทบาท</th>
                <th className="px-4 py-3">สถานะ</th>
                <th className="px-4 py-3">การส่งอีเมล</th>
                <th className="px-4 py-3">หมดอายุ</th>
                <th className="px-4 py-3 text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    กำลังโหลดข้อมูล...
                  </td>
                </tr>
              ) : invites.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    ยังไม่มีรายการรหัสเชิญ
                  </td>
                </tr>
              ) : (
                invites.map((item) => {
                  const badge = STATUS_BADGES[item.status];
                  const isBusy = busyCode === item.code;
                  return (
                    <tr key={item.code} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-mono font-bold text-slate-800">
                        <div className="flex items-center gap-1.5">
                          <span>{item.code}</span>
                          <button
                            type="button"
                            onClick={() => void handleCopy(item.code)}
                            title="คัดลอกรหัส"
                            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-indigo-600"
                          >
                            {copiedCode === item.code ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        {item.note && (
                          <div className="mt-0.5 font-sans text-[11px] font-normal text-slate-400">
                            {item.note}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{item.email}</td>
                      <td className="px-4 py-3 capitalize text-slate-600">{item.role}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">
                        {item.emailDelivery.status === 'sent' && (
                          <span className="text-emerald-700">ส่งแล้ว ({item.emailDelivery.attempts} ครั้ง)</span>
                        )}
                        {item.emailDelivery.status === 'mocked' && (
                          <span className="text-amber-700">Mock ({item.emailDelivery.attempts} ครั้ง)</span>
                        )}
                        {item.emailDelivery.status === 'failed' && (
                          <span className="text-rose-600" title={item.emailDelivery.lastError}>
                            ส่งไม่สำเร็จ ({item.emailDelivery.attempts} ครั้ง)
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          {formatDateTime(item.expiresAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {item.status === 'pending' ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleResend(item.code)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50"
                            >
                              <Send className="h-3 w-3" />
                              ส่งซ้ำ
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleRevoke(item.code)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                            >
                              <Ban className="h-3 w-3" />
                              ยกเลิก
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
