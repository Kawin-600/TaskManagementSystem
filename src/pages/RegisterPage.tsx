import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Layers, Lock, Mail, User as UserIcon, KeyRound, AlertCircle } from 'lucide-react';
import { useAuth } from '../state/AuthContext';

const RESEND_SECONDS = 60;
const INPUT_CLASS =
  'w-full rounded-xl border border-slate-200 bg-slate-50/70 py-3 pl-10 pr-3 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:bg-white focus:ring-4 focus:ring-indigo-100';
const LABEL_CLASS = 'mb-1.5 block text-xs font-semibold text-slate-700';
const ICON_CLASS = 'pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400';

export function RegisterPage() {
  const { currentUser, requestRegistration, verifyRegistration } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<'form' | 'otp'>('form');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);

  const isCountingDown = secondsLeft > 0;
  useEffect(() => {
    if (!isCountingDown) return;
    const timer = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [isCountingDown]);

  if (currentUser) {
    return <Navigate to="/" replace />;
  }

  const sendCode = async () => {
    await requestRegistration({ email: email.trim(), name: name.trim(), password });
    setSecondsLeft(RESEND_SECONDS);
  };

  const handleRequest = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('รหัสผ่านไม่ตรงกัน');
      return;
    }
    setIsSubmitting(true);
    try {
      await sendCode();
      setOtp('');
      setStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งรหัส OTP ไม่สำเร็จ');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResend = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      await sendCode();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ส่งรหัส OTP ไม่สำเร็จ');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await verifyRegistration(email.trim(), otp);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ยืนยันรหัส OTP ไม่สำเร็จ');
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
          <p className="mt-1.5 text-sm text-slate-500">
            {step === 'form'
              ? 'กรอกข้อมูลเพื่อสร้างบัญชี TaskFlow Pro'
              : `เราส่งรหัส OTP 6 หลักไปที่ ${email.trim()}`}
          </p>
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

        {step === 'form' ? (
          <form onSubmit={handleRequest} className="space-y-4">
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
              <label htmlFor="register-password" className={LABEL_CLASS}>รหัสผ่าน</label>
              <div className="relative">
                <Lock className={ICON_CLASS} />
                <input id="register-password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className={INPUT_CLASS} />
              </div>
            </div>
            <div>
              <label htmlFor="register-confirm" className={LABEL_CLASS}>ยืนยันรหัสผ่าน</label>
              <div className="relative">
                <Lock className={ICON_CLASS} />
                <input id="register-confirm" type="password" required value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="••••••••" className={INPUT_CLASS} />
              </div>
            </div>
            <button type="submit" disabled={isSubmitting} className="btn-primary w-full py-3">
              {isSubmitting ? 'กำลังส่งรหัส...' : 'ขอรหัส OTP'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label htmlFor="register-otp" className={LABEL_CLASS}>รหัส OTP</label>
              <div className="relative">
                <KeyRound className={ICON_CLASS} />
                <input
                  id="register-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className={`${INPUT_CLASS} tracking-[0.4em]`}
                />
              </div>
            </div>
            <button type="submit" disabled={isSubmitting || otp.length !== 6} className="btn-primary w-full py-3">
              {isSubmitting ? 'กำลังตรวจสอบ...' : 'ยืนยันและสมัครสมาชิก'}
            </button>
            <button
              type="button"
              onClick={handleResend}
              disabled={secondsLeft > 0 || isSubmitting}
              className="w-full text-center text-xs font-semibold text-indigo-600 hover:text-indigo-700 disabled:cursor-not-allowed disabled:text-slate-400"
            >
              {secondsLeft > 0 ? `ส่งรหัสอีกครั้ง (${secondsLeft} วินาที)` : 'ส่งรหัสอีกครั้ง'}
            </button>
          </form>
        )}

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
