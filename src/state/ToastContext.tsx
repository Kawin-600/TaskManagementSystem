import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { CheckCircle2, XCircle, AlertTriangle, Info } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
}

interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TOAST_STYLES: Record<ToastType, string> = {
  success: 'border-emerald-600 text-emerald-700',
  error: 'border-rose-600 text-rose-700',
  warning: 'border-amber-500 text-amber-700',
  info: 'border-indigo-600 text-indigo-700',
};

function ToastIcon({ type }: { type: ToastType }) {
  switch (type) {
    case 'success':
      return <CheckCircle2 className="h-4 w-4 shrink-0" />;
    case 'error':
      return <XCircle className="h-4 w-4 shrink-0" />;
    case 'warning':
      return <AlertTriangle className="h-4 w-4 shrink-0" />;
    default:
      return <Info className="h-4 w-4 shrink-0" />;
  }
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3500);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 top-[4.5rem] z-[60] flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:max-w-md"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`flex w-full items-start gap-2.5 rounded-xl border-l-4 bg-white px-4 py-3.5 text-sm font-medium shadow-lg ring-1 ring-slate-900/10 motion-safe:animate-scale-in sm:w-auto ${TOAST_STYLES[toast.type]}`}
          >
            <span className="mt-0.5"><ToastIcon type={toast.type} /></span>
            <span className="text-slate-800 [overflow-wrap:anywhere]">{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
