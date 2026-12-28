import { usePageMotion } from '../hooks/usePageMotion';
import { useEffect, useState, type FormEvent } from 'react';
import { Spinner } from '../components/ui/Loading';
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

export function RegisterPage() {
  const motion = usePageMotion({ header: ':scope > :first-child', cards: 'form > *, :scope > p' });
  const { currentUser, register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [name, setName] = useState('');
  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [inviteCode, setInviteCode] = useState(searchParams.get('code') ?? '');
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
    <div ref={motion} className="surface relative w-full max-w-md p-5 sm:p-9">
        <div className="mb-5 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-600 text-white">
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
            <label htmlFor="register-invite" className={LABEL_CLASS}>
              รหัสเชิญ (Invite ID) <span className="font-normal text-slate-400">(ถ้ามี)</span>
            </label>
            <div className="relative">
              <KeyRound className={ICON_CLASS} />
              <input
                id="register-invite"
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="ID-XXXX-XXXX"
                className={`${INPUT_CLASS} font-mono uppercase`}
              />
            </div>
            {inviteStatus.checked && inviteStatus.message && (
              <p
                className={`mt-1 flex items-center gap-1 text-[11px] font-medium ${
                  inviteStatus.valid ? 'text-emerald-600' : 'text-rose-600'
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
                className={`${INPUT_CLASS} pr-10 ${
                  confirmPassword.length > 0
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
                className={`mt-1 flex items-center gap-1 text-[11px] font-medium ${
                  password === confirmPassword ? 'text-emerald-600' : 'text-rose-600'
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
          <button type="submit" aria-busy={isSubmitting} disabled={isSubmitting || isInviteInvalid} className="btn-primary w-full py-3 disabled:cursor-not-allowed disabled:opacity-50">
            {isSubmitting && <Spinner />}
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
