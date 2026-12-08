import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Layers, Lock, Mail, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { DemoQuickLogin } from '../components/auth/DemoQuickLogin';

export function LoginPage() {
  const { currentUser, login, loginAsDemoUser } = useAuth();
  const { users } = useWorkspace();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (currentUser) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login(email, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickLogin = async (userId: string) => {
    setError(null);
    setIsSubmitting(true);
    try {
      await loginAsDemoUser(userId);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'เข้าสู่ระบบไม่สำเร็จ');
    } finally {
      setIsSubmitting(false);
    }
  };

  const emailHasError = Boolean(error && error.includes('อีเมล'));
  const passwordHasError = Boolean(error && error.includes('รหัสผ่าน'));

  return (
    <div className="relative flex min-h-screen overflow-hidden">
      {/* Brand panel (desktop) */}
      <aside className="relative hidden w-[46%] overflow-hidden bg-gradient-to-br from-indigo-700 via-violet-700 to-fuchsia-700 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -left-24 -top-24 h-96 w-96 animate-float rounded-full bg-white/10 blur-3xl" />
        <div
          className="pointer-events-none absolute -bottom-32 right-0 h-[28rem] w-[28rem] animate-float rounded-full bg-fuchsia-400/30 blur-3xl"
          style={{ animationDelay: '-4s' }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(rgb(255 255 255) 1px, transparent 1px), linear-gradient(90deg, rgb(255 255 255) 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />
        <div className="relative flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 ring-1 ring-white/30 backdrop-blur">
            <Layers className="h-6 w-6" />
          </div>
          <span className="text-lg font-bold tracking-tight">TaskFlow Pro</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-4xl font-bold leading-tight tracking-tight">
            จัดการงานทั้งทีม
            <br />
            <span className="bg-gradient-to-r from-amber-200 to-pink-200 bg-clip-text text-transparent">
              ให้ชัดเจนในที่เดียว
            </span>
          </h2>
          <p className="mt-4 text-base leading-relaxed text-indigo-100/90">
            ติดตามความคืบหน้า มอบหมายงาน วางแผนไทม์ไลน์ และอนุมัติงาน — ครบจบในระบบเดียว
          </p>
          <ul className="mt-8 space-y-3 text-sm text-indigo-50">
            {['คัมบัง & ไทม์ไลน์แบบลากวาง', 'แจ้งเตือนผ่าน Telegram / LINE', 'สิทธิ์การเข้าถึงตามบทบาท (RBAC)'].map(
              (item) => (
                <li key={item} className="flex items-center gap-3">
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 text-xs ring-1 ring-white/25">
                    ✓
                  </span>
                  {item}
                </li>
              ),
            )}
          </ul>
        </div>
        <p className="relative text-xs text-indigo-200/80">© {new Date().getFullYear()} TaskFlow Pro</p>
      </aside>

      {/* Form panel */}
      <div className="relative flex flex-1 items-center justify-center p-4 sm:p-8">
        <div className="pointer-events-none absolute right-0 top-0 h-72 w-72 rounded-full bg-indigo-200/40 blur-3xl lg:hidden" />
      <div className="relative w-full max-w-md animate-scale-in rounded-3xl border border-white/70 bg-white/90 p-8 shadow-xl backdrop-blur-xl sm:p-10">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-white shadow-lg shadow-violet-500/30">
            <Layers className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            TaskFlow{' '}
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-bold text-indigo-600">
              PRO
            </span>
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">ระบบจัดการงานและติดตามโปรเจคสำหรับองค์กร</p>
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
            <label htmlFor="login-email" className="mb-1.5 block text-xs font-semibold text-slate-700">
              อีเมลผู้ใช้งาน
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-email"
                type="email"
                required
                value={email}
                onChange={(e) => { setEmail(e.target.value); if (error) setError(null); }}
                placeholder="name@taskflow.local"
                className={`w-full rounded-xl border bg-slate-50/70 py-3 pl-10 pr-3 text-sm text-slate-800 outline-none transition focus:bg-white focus:ring-4 ${
                  emailHasError
                    ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-100'
                    : 'border-slate-200 focus:border-indigo-400 focus:ring-indigo-100'
                }`}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="mb-1.5 block text-xs font-semibold text-slate-700"
            >
              รหัสผ่าน
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => { setPassword(e.target.value); if (error) setError(null); }}
                placeholder="••••••••"
                className={`w-full rounded-xl border bg-slate-50/70 py-3 pl-10 pr-10 text-sm text-slate-800 outline-none transition focus:bg-white focus:ring-4 ${
                  passwordHasError
                    ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-100'
                    : 'border-slate-200 focus:border-indigo-400 focus:ring-indigo-100'
                }`}
              />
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

          <button
            type="submit"
            disabled={isSubmitting}
            className="btn-primary w-full py-3"
          >
            {isSubmitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
          </button>
        </form>

        <DemoQuickLogin
          users={users}
          isSubmitting={isSubmitting}
          onQuickLogin={handleQuickLogin}
        />
      </div>
      </div>
    </div>
  );
}
