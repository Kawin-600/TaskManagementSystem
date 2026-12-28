import { usePageMotion } from '../hooks/usePageMotion';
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
  ShieldCheck,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useToast } from '../state/ToastContext';
import type { UserRole } from '../types/models';
import {
  inviteService,
  type EmailProviderMode,
  type InviteRecordView,
  type InviteStatus,
} from '../services/inviteService';

const ROLE_OPTIONS: Array<{ value: UserRole; label: string }> = [
  { value: 'staff', label: 'พนักงาน (Staff)' },
  { value: 'supervisor', label: 'หัวหน้างาน (Supervisor)' },
  { value: 'executive', label: 'ผู้บริหาร (Executive)' },
  { value: 'admin', label: 'ผู้ดูแลระบบ (Admin)' },
];

const EXPIRY_OPTIONS = [
  { hours: 24, label: '24 ชั่วโมง (1 วัน)' },
  { hours: 72, label: '3 วัน' },
  { hours: 168, label: '7 วัน (แนะนำ)' },
  { hours: 720, label: '30 วัน' },
];

const STATUS_BADGE: Record<InviteStatus, { label: string; className: string }> = {
  pending: { label: 'รอใช้งาน', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  used: { label: 'ใช้แล้ว', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  expired: { label: 'หมดอายุ', className: 'bg-slate-100 text-slate-600 border-slate-200' },
  revoked: { label: 'ยกเลิกแล้ว', className: 'bg-rose-50 text-rose-700 border-rose-200' },
};

export function AdminInvitesPage() {
  const motion = usePageMotion();
  const { currentUser } = useAuth();
  const { showToast } = useToast();

  const [emailMode, setEmailMode] = useState<EmailProviderMode>('mock');
  const [invites, setInvites] = useState<InviteRecordView[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState<boolean>();
  const showForm = formOpen ?? (!isLoading && !invites.length && !search && statusFilter === 'all');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<UserRole>('staff');
  const [expiresInHours, setExpiresInHours] = useState(168);
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadInvites = useCallback(async (silent = false) => {
    if (!silent) setIsLoading(true);
    try {
      const data = await inviteService.listInvites({ status: statusFilter, search });
      setEmailMode(data.emailMode);
      setInvites(data.invites);
    } catch (err) {
      if (!silent) {
        showToast(err instanceof Error ? err.message : 'โหลดรายการรหัสเชิญไม่สำเร็จ', 'error');
      }
    } finally {
      if (!silent) setIsLoading(false);
    }
  }, [statusFilter, search, showToast]);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  // AJAX Polling: ดึงข้อมูลสถานะล่าสุดทุก 5 วินาทีโดยไม่รีโหลดหน้าเว็บ
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadInvites(true);
      }
    }, 5000);
    return () => window.clearInterval(intervalId);
  }, [loadInvites]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setIsSubmitting(true);
    try {
      const result = await inviteService.createInvite({
        email: email.trim(),
        role,
        expiresInHours,
        note: note.trim() || undefined,
        createdBy: currentUser?.name || currentUser?.id || 'admin',
      });
      if (result.emailError) {
        showToast(`สร้างรหัส ${result.invite.code} แล้ว แต่ส่งอีเมลไม่สำเร็จ: ${result.emailError}`, 'error');
      } else {
        showToast(`สร้างและส่งรหัส ${result.invite.code} ไปยัง ${result.invite.email} เรียบร้อยแล้ว`, 'success');
      }
      setFormOpen(false);
      setEmail('');
      setNote('');
      await loadInvites();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'สร้างรหัสเชิญไม่สำเร็จ', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async (code: string) => {
    setBusyCode(code);
    try {
      const result = await inviteService.resendInvite(code);
      if (result.emailError) {
        showToast(`ส่งซ้ำไม่สำเร็จ: ${result.emailError}`, 'error');
      } else {
        showToast(`ส่งอีเมลรหัส ${code} ซ้ำเรียบร้อยแล้ว`, 'success');
      }
      await loadInvites();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ส่งซ้ำไม่สำเร็จ', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleRevoke = async (code: string) => {
    setBusyCode(code);
    try {
      await inviteService.revokeInvite(code);
      showToast(`ยกเลิกรหัส ${code} เรียบร้อยแล้ว`, 'success');
      await loadInvites();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ยกเลิกรหัสไม่สำเร็จ', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleDelete = async (code: string) => {
    if (!window.confirm(`ต้องการลบรหัส ${code} ออกจากระบบใช่หรือไม่?`)) return;
    setBusyCode(code);
    try {
      await inviteService.deleteInvite(code);
      showToast(`ลบรหัส ${code} เรียบร้อยแล้ว`, 'success');
      await loadInvites();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'ลบรหัสไม่สำเร็จ', 'error');
    } finally {
      setBusyCode(null);
    }
  };

  const handleCopy = async (text: string, code: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCode(code);
      showToast('คัดลอกเรียบร้อยแล้ว', 'success');
      setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 1500);
    } catch {
      showToast('ไม่สามารถคัดลอกได้', 'error');
    }
  };

  return (
    <div ref={motion} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900">
            <KeyRound className="h-5 w-5 text-indigo-600" />
            จัดการรหัสเชิญ (Email Invite ID)
          </h1>
          <p className="mt-1 text-xs text-slate-500">
            ส่งรหัสเชิญทางอีเมลและติดตามสถานะการสมัคร
          </p>
        </div>

        <div
          className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
            emailMode === 'smtp'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-amber-200 bg-amber-50 text-amber-700'
          }`}
        >
          {emailMode === 'smtp' ? (
            <>
              <ShieldCheck className="h-4 w-4" />
              SMTP Mode (ส่งอีเมลจริง)
            </>
          ) : (
            <>
              <AlertTriangle className="h-4 w-4" />
              Dev / Mock Mode (จำลองการส่งอีเมล)
            </>
          )}
        </div>
      </div>

      <button type="button" className={showForm ? 'btn-secondary' : 'btn-primary'}
        aria-controls="invite-form" aria-expanded={showForm} onClick={() => setFormOpen(!showForm)}>
        {showForm ? 'ซ่อนแบบฟอร์ม' : 'สร้างคำเชิญ'}
      </button>
      <form id="invite-form" hidden={!showForm} onFocus={() => setFormOpen(true)}
        onSubmit={handleCreate}
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <h2 className="mb-4 text-sm font-bold text-slate-800">สร้างและส่ง Invite ID ใหม่</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label htmlFor="invite-email" className="mb-1 block text-xs font-semibold text-slate-700">
              อีเมลผู้รับ *
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="invite-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="user@company.com"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:bg-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="invite-role" className="mb-1 block text-xs font-semibold text-slate-700">
              บทบาท (Role)
            </label>
            <select
              id="invite-role"
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:bg-white"
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="invite-expiry" className="mb-1 block text-xs font-semibold text-slate-700">
              อายุการใช้งาน
            </label>
            <select
              id="invite-expiry"
              value={expiresInHours}
              onChange={(e) => setExpiresInHours(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:bg-white"
            >
              {EXPIRY_OPTIONS.map((opt) => (
                <option key={opt.hours} value={opt.hours}>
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
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น แผนกการตลาด / พนักงานใหม่"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:bg-white"
            />
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary flex w-full items-center justify-center gap-2 py-2.5 text-sm"
            >
              <Send className="h-4 w-4" />
              {isSubmitting ? 'กำลังส่ง...' : 'สร้างและส่ง ID'}
            </button>
          </div>
        </div>
      </form>

      {/* Filter & Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(['all', 'pending', 'used', 'expired', 'revoked'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === st
                    ? 'bg-indigo-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {st === 'all' ? 'ทั้งหมด' : STATUS_BADGE[st].label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ค้นหารหัสหรืออีเมล..."
                className="rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:bg-white"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadInvites()}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-50"
              title="รีเฟรช"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2.5 pr-4 font-semibold">Invite ID</th>
                <th className="py-2.5 pr-4 font-semibold">อีเมลผู้รับ</th>
                <th className="py-2.5 pr-4 font-semibold">บทบาท</th>
                <th className="py-2.5 pr-4 font-semibold">สถานะ</th>
                <th className="py-2.5 pr-4 font-semibold">การส่งอีเมล</th>
                <th className="py-2.5 pr-4 font-semibold">หมดอายุ</th>
                <th className="py-2.5 text-right font-semibold">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invites.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    {isLoading ? 'กำลังโหลดข้อมูล...' : 'ยังไม่มีรายการรหัสเชิญ'}
                  </td>
                </tr>
              ) : (
                invites.map((item) => {
                  const badge = STATUS_BADGE[item.status];
                  const isBusy = busyCode === item.code;
                  const hoursLeft = Math.ceil((new Date(item.expiresAt).getTime() - Date.now()) / 3600000);
                  return (
                    <tr key={item.code} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4 font-mono font-bold text-slate-800">
                        <div className="flex items-center gap-1.5">
                          <span>{item.code}</span>
                          <button
                            type="button"
                            onClick={() => void handleCopy(item.code, item.code)}
                            className="rounded p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                            title="คัดลอกรหัส"
                          >
                            {copiedCode === item.code ? (
                              <Check className="h-3.5 w-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-800">{item.email}</div>
                        {item.note && <div className="text-[11px] text-slate-400">{item.note}</div>}
                      </td>
                      <td className="py-3 pr-4 capitalize text-slate-600">{item.role}</td>
                      <td className="py-3 pr-4">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <div className="text-slate-700">
                          {item.emailDelivery.status === 'sent' && 'ส่งแล้ว (SMTP)'}
                          {item.emailDelivery.status === 'mocked' && 'จำลองแล้ว (Mock)'}
                          {item.emailDelivery.status === 'failed' && (
                            <span className="text-rose-600">ล้มเหลว</span>
                          )}
                          <span className="ml-1 text-slate-400">({item.emailDelivery.attempts} ครั้ง)</span>
                        </div>
                        {item.emailDelivery.lastError && (
                          <div className="max-w-[180px] truncate text-[11px] text-rose-500" title={item.emailDelivery.lastError}>
                            {item.emailDelivery.lastError}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-slate-500">
                        {new Date(item.expiresAt).toLocaleString('th-TH', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                        {item.status === 'pending' && hoursLeft > 0 && (
                          <div className={hoursLeft <= 24 ? 'font-medium text-amber-700' : 'text-xs'}>
                            เหลือ {hoursLeft <= 24 ? `${hoursLeft} ชม.` : `${Math.floor(hoursLeft / 24)} วัน`}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopy(item.registerUrl, `${item.code}-link`)}
                            className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                          >
                            {copiedCode === item.code + '-link' ? 'คัดลอกแล้ว' : 'คัดลอกลิงก์'}
                          </button>
                          {item.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleResend(item.code)}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                              >
                                <Send className="h-3 w-3" />
                                ส่งซ้ำ
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRevoke(item.code)}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <Ban className="h-3 w-3" />
                                ยกเลิก
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDelete(item.code)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                            title="ลบรหัสเชิญ"
                          >
                            <Trash2 className="h-3 w-3" />
                            ลบ
                          </button>
                        </div>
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
