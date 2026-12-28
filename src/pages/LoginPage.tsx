import { useState, type FormEvent } from 'react';
import { Spinner } from '../components/ui/Loading';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, Layers, Lock, Mail, AlertCircle, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import { DemoQuickLogin } from '../components/auth/DemoQuickLogin';
import { LoginPlanner } from '../components/auth/LoginPlanner';
import { useLoginMotion } from '../components/auth/useLoginMotion';
import './login.css';

export function LoginPage() {
  const { currentUser, login, loginAsDemoUser } = useAuth();
  const { users } = useWorkspace();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const page = useLoginMotion(error);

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
    <div ref={page} className="login-page">
      <aside className="login-brand">
        <div className="login-wordmark">
          <span><Layers aria-hidden size={24} /></span>
          TaskFlow Pro
        </div>
        <div className="login-art">
          <LoginPlanner />
        </div>
        <div className="login-story">
          <h2>จัดการงานทั้งทีม<br />ให้ชัดเจนในที่เดียว</h2>
          <p>วางแผนบนบอร์ดและไทม์ไลน์ มอบหมายงาน ติดตามความคืบหน้า และรับแจ้งเตือนผ่าน LINE หรือ Telegram</p>
        </div>
        <p className="login-copyright">© {new Date().getFullYear()} TaskFlow Pro</p>
      </aside>

      <div className="login-panel">
        <div className="login-card">
          <div className="login-intro">
            <h1>เข้าสู่ระบบ</h1>
            <p>ใช้อีเมลและรหัสผ่านของบัญชี TaskFlow Pro</p>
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
              <label htmlFor="login-email" className="mb-1.5 block text-sm font-medium text-slate-700">
                อีเมลผู้ใช้งาน
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-email"
                  autoComplete="username"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); if (error) setError(null); }}
                  placeholder="name@taskflow.local"
                  className={`w-full rounded-xl border bg-slate-50/70 py-3 pl-10 pr-3 text-base text-slate-800 placeholder:text-slate-500 outline-none sm:text-sm transition focus:bg-white focus:ring-4 ${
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
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                รหัสผ่าน
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="login-password"
                  autoComplete="current-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); if (error) setError(null); }}
                  placeholder="••••••••"
                  className={`w-full rounded-xl border bg-slate-50/70 py-3 pl-10 pr-10 text-base text-slate-800 placeholder:text-slate-500 outline-none sm:text-sm transition focus:bg-white focus:ring-4 ${
                    passwordHasError
                      ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-100'
                      : 'border-slate-200 focus:border-indigo-400 focus:ring-indigo-100'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 transition hover:text-slate-600 focus-visible:outline-indigo-500"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="btn-primary login-submit w-full py-3"
            >
              {isSubmitting && <Spinner />}
              {isSubmitting ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
              {!isSubmitting && <ArrowRight aria-hidden size={17} />}
            </button>
          </form>

          <p className="mt-4 text-center text-sm text-slate-600">
            ยังไม่มีบัญชีใช่ไหม{' '}
            <Link to="/register" className="font-semibold text-indigo-700 hover:underline">สมัครสมาชิก</Link>
          </p>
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
