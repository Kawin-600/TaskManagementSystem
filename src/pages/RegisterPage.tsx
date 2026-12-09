import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Layers,
  Lock,
  Mail,
  User as UserIcon,
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { inviteService } from '../services/inviteService';

const INPUT_CLASS =
  'w-full rounded-xl border border-slate-200 bg-slate-50/70 py-3 pl-10 pr-3 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100';
const LABEL_CLASS = 'mb-1.5 block text-xs font-semibold text-slate-700';
const ICON_CLASS = 'pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400';

function extractInviteBody(raw: string): string {
  const upper = raw.toUpperCase().trim();
  const withoutPrefix = upper.startsWith('ID-')
    ? upper.slice(3)
    : upper.startsWith('ID') && upper.replace(/[^A-Z0-9]/g, '').length > 8
      ? upper.slice(2)
      : upper;
  return withoutPrefix.replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function formatInviteBody(body: string): string {
  const clean = body.replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

function toFullInviteCode(body: string): string {
  const clean = body.replace(/[^A-Z0-9]/g, '').slice(0, 8);
  if (!clean) return '';
  return `ID-${formatInviteBody(clean)}`;
}

export function RegisterPage() {
  const { currentUser, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [name, setName] = useState('');
  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [inviteBody, setInviteBody] = useState(() => extractInviteBody(searchParams.get('code') ?? ''));
  const inviteCode = toFullInviteCode(inviteBody);
  const part1Ref = useRef<HTMLInputElement>(null);
  const part2Ref = useRef<HTMLInputElement>(null);
  const invitePart1 = inviteBody.slice(0, 4);
  const invitePart2 = inviteBody.slice(4, 8);
  const [inviteStatus, setInviteStatus] = useState<{
    checked: boolean;
    valid: boolean;
    message?: string;
  }>({ checked: false, valid: false });
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const code = inviteCode.trim();
    if (!code) {
      setInviteStatus({ checked: false, valid: false });
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      inviteService
        .verifyInvite(code, email.trim() || undefined)
        .then((res) => {
          if (!active) return;
          if (res.valid) {
            setInviteStatus({
              checked: true,
              valid: true,
              message: `รหัสถูกต้อง (บทบาท: ${res.role})`,
            });
            if (res.email && !email.trim()) {
              setEmail(res.email);
            }
          } else {
            setInviteStatus({
              checked: true,
              valid: false,
              message: res.reason ?? 'รหัสเชิญไม่ถูกต้อง',
            });
          }
        })
        .catch(() => {
          if (active) setInviteStatus({ checked: false, valid: false });
        });
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [inviteCode, email]);

  if (currentUser) {
    return <Navigate to="/" replace />;
  }

  const isInviteInvalid = inviteCode.trim().length > 0 && inviteStatus.checked && !inviteStatus.valid;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isInviteInvalid) {
      setError(inviteStatus.message ?? 'รหัสเชิญนี้ไม่สามารถใช้งานได้');
      return;
    }
    if (password !== confirmPassword) {
      setError('รหัสผ่านไม่ตรงกัน');
      return;
    }
    setIsSubmitting(true);
    try {
      await register({
        email: email.trim(),
        name: name.trim(),
        password,
        inviteCode: inviteCode.trim() || undefined,
      });
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'สมัครสมาชิกไม่สำเร็จ');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden p-4 sm:p-8">
      <div className="pointer-events-none absolute right-0 top-0 h-72 w-72 rounded-full bg-indigo-200/40 blur-3xl" />
      <div className="relative w-full max-w-md animate-scale-in rounded-3xl border border-white/70 bg-white/90 p-8 shadow-xl backdrop-blur-xl sm:p-10">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/30">
            <Layers className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">สมัครสมาชิก</h1>
          <p className="mt-1.5 text-sm text-slate-500">กรอกข้อมูลเพื่อสร้างบัญชี TaskFlow Pro</p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="register-invite" className={`${LABEL_CLASS} flex items-center justify-between`}>
              <span className="inline-flex items-center gap-1.5">
                <KeyRound className="h-3.5 w-3.5 text-indigo-500" />
                รหัสเชิญ (Invite ID)
              </span>
              <span className="font-normal text-slate-400">(ถ้ามี)</span>
            </label>
            <div
              className={`flex items-center justify-center gap-1 rounded-2xl border-2 px-4 py-3 transition ${inviteBody.length > 0 && inviteStatus.checked
                  ? inviteStatus.valid
                    ? 'border-emerald-400 bg-emerald-50/50 text-emerald-800 focus-within:border-emerald-500 focus-within:ring-4 focus-within:ring-emerald-100'
                    : 'border-rose-400 bg-rose-50/50 text-rose-700 focus-within:border-rose-500 focus-within:ring-4 focus-within:ring-rose-100'
                  : 'border-dashed border-indigo-200 bg-indigo-50/40 text-indigo-950 focus-within:border-solid focus-within:border-indigo-400 focus-within:bg-white focus-within:ring-4 focus-within:ring-indigo-100'
                }`}
            >
                <span className="select-none font-mono text-xl font-bold tracking-[0.1em] text-indigo-500 sm:text-2xl">
                  ID-
                </span>
                <input
                  ref={part1Ref}
                  id="register-invite"
                  type="text"
                  inputMode="text"
                  aria-label="รหัสเชิญ 4 ตัวแรก"
                  value={invitePart1}
                  onChange={(e) => {
                    const val = extractInviteBody(e.target.value);
                    if (val.length > 4) {
                      setInviteBody(val);
                      part2Ref.current?.focus();
                    } else {
                      setInviteBody(val + invitePart2);
                      if (val.length === 4) part2Ref.current?.focus();
                    }
                  }}
                  onPaste={(e) => {
                    const pasted = extractInviteBody(e.clipboardData.getData('text'));
                    if (pasted.length > 4) {
                      e.preventDefault();
                      setInviteBody(pasted);
                      part2Ref.current?.focus();
                    }
                  }}
                  placeholder="XXXX"
                  className="w-[4.75rem] bg-transparent text-center font-mono text-xl font-bold uppercase tracking-[0.12em] outline-none placeholder:text-indigo-300 sm:w-[5.5rem] sm:text-2xl"
                />
                <span className="select-none font-mono text-xl font-bold text-indigo-400 sm:text-2xl">
                  -
                </span>
                <input
                  ref={part2Ref}
                  type="text"
                  inputMode="text"
                  aria-label="รหัสเชิญ 4 ตัวหลัง"
                  value={invitePart2}
                  onChange={(e) => {
                    const clean = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
                    setInviteBody(invitePart1.padEnd(4, '').slice(0, 4) + clean);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Backspace' && invitePart2.length === 0) {
                      e.preventDefault();
                      setInviteBody(invitePart1.slice(0, -1));
                      part1Ref.current?.focus();
                    }
                  }}
                  onPaste={(e) => {
                    const pasted = extractInviteBody(e.clipboardData.getData('text'));
                    if (pasted.length > 4) {
                      e.preventDefault();
                      setInviteBody(pasted);
                    }
                  }}
                  placeholder="XXXX"
                  className="w-[4.75rem] bg-transparent text-center font-mono text-xl font-bold uppercase tracking-[0.12em] outline-none placeholder:text-indigo-300 sm:w-[5.5rem] sm:text-2xl"
                />
            </div>
            {inviteStatus.checked && inviteStatus.message && (
              <p
                className={`mt-1.5 flex items-center justify-center gap-1 text-xs font-medium ${inviteStatus.valid ? 'text-emerald-600' : 'text-rose-600'
                  }`}
              >
                {inviteStatus.valid ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5" />
                )}
                {inviteStatus.message}
              </p>
            )}
          </div>

          <div>
            <label htmlFor="register-name" className={LABEL_CLASS}>ชื่อ</label>
            <div className="relative">
              <UserIcon className={ICON_CLASS} />
              <input id="register-name" type="text" required value={name} onChange={(e) => setName(e.target.value)} className={INPUT_CLASS} />
            </div>
          </div>
          <div>
            <label htmlFor="register-email" className={LABEL_CLASS}>อีเมล</label>
            <div className="relative">
              <Mail className={ICON_CLASS} />
              <input id="register-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={INPUT_CLASS} />
            </div>
          </div>
          <div>
            <label htmlFor="register-password" className={LABEL_CLASS}>รหัสผ่าน (อย่างน้อย 8 ตัวอักษร)</label>
            <div className="relative">
              <Lock className={ICON_CLASS} />
              <input id="register-password" type={showPassword ? 'text' : 'password'} required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className={`${INPUT_CLASS} pr-10`} />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-600 focus:outline-none"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="register-confirm" className={LABEL_CLASS}>ยืนยันรหัสผ่าน</label>
            <div className="relative">
              <Lock className={ICON_CLASS} />
              <input
                id="register-confirm"
                type={showConfirmPassword ? 'text' : 'password'}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className={`${INPUT_CLASS} pr-10 ${confirmPassword.length > 0
                  ? password === confirmPassword
                    ? 'border-emerald-400 bg-emerald-50/30 focus:border-emerald-500 focus:ring-emerald-100'
                    : 'border-rose-400 bg-rose-50/30 focus:border-rose-500 focus:ring-rose-100'
                  : ''
                  }`}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                aria-label={showConfirmPassword ? 'ซ่อนยืนยันรหัสผ่าน' : 'แสดงยืนยันรหัสผ่าน'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-600 focus:outline-none"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {confirmPassword.length > 0 && (
              <p
                className={`mt-1 flex items-center gap-1 text-[11px] font-medium ${password === confirmPassword ? 'text-emerald-600' : 'text-rose-600'
                  }`}
              >
                {password === confirmPassword ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    รหัสผ่านตรงกัน
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-3.5 w-3.5" />
                    รหัสผ่านไม่ตรงกัน
                  </>
                )}
              </p>
            )}
          </div>
          <button type="submit" disabled={isSubmitting || isInviteInvalid} className="btn-primary w-full py-3 disabled:cursor-not-allowed disabled:opacity-50">
            {isSubmitting ? 'กำลังสมัคร...' : 'สมัครสมาชิก'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-slate-500">
          มีบัญชีอยู่แล้ว?{' '}
          <Link to="/login" className="font-semibold text-indigo-600 hover:text-indigo-700">
            เข้าสู่ระบบ
          </Link>
        </p>
      </div>
    </div>
  );
}
