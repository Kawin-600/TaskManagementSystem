import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { usePageMotion } from '../../hooks/usePageMotion';
import { X } from 'lucide-react';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerAccent?: string;
  size?: 'md' | 'lg';
  children: ReactNode;
}

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  headerAccent,
  size = 'lg',
  children,
}: ModalProps) {
  const motion = usePageMotion({ cards: ':scope > [role="dialog"]', view: isOpen ? 'open' : 'closed' });
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !(e.target instanceof HTMLOptionElement)) onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const widthClass = size === 'md' ? 'max-w-lg' : 'max-w-2xl';

  return createPortal(
    <div
      data-testid="modal-backdrop"
      ref={motion}
      onClick={onClose}
      className="fixed inset-0 z-50 flex animate-fade-in items-center justify-center bg-slate-950/50 p-4 backdrop-blur-md"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={e=>{
          if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!e.nativeEvent.isComposing){
            const form=(e.target as HTMLElement).closest('form');
            if(form){e.preventDefault();form.requestSubmit();}
          }
        }}
        className={`relative flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-white/60 bg-white shadow-2xl ring-1 ring-slate-900/5 ${widthClass}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1"
          style={{ background: headerAccent ?? 'linear-gradient(90deg, #6366f1, #8b5cf6, #d946ef)' }}
        />
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-b from-slate-50/80 to-white px-6 pb-4 pt-5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {headerAccent && (
                <span
                  className="h-3 w-3 shrink-0 rounded-full"
                  style={{ backgroundColor: headerAccent }}
                />
              )}
              <h3 className="truncate text-lg font-bold tracking-tight text-slate-900">{title}</h3>
            </div>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            aria-label="ปิดหน้าต่าง"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:rotate-90 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
