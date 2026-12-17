import { useEffect, useState } from 'react';
import { CheckCircle2, Sparkles } from 'lucide-react';
import type { User } from '../../types/models';
import {
  getRoleWelcomeInfo,
  readOnboardingState,
  updateOnboardingState,
} from '../../domain/onboarding';
import { getThaiRoleName, RoleBadge } from '../ui/Badges';
import { Modal } from '../ui/Modal';

export interface WelcomeModalProps {
  user: User;
  onStart?: () => void;
  onSkip?: () => void;
}

export function WelcomeModal({ user, onStart, onSkip }: WelcomeModalProps) {
  const [isOpen, setIsOpen] = useState(() => !readOnboardingState(user.id).welcomeSeen);

  useEffect(() => {
    setIsOpen(!readOnboardingState(user.id).welcomeSeen);
  }, [user.id]);

  const roleInfo = getRoleWelcomeInfo(user.role);

  const handleStart = () => {
    updateOnboardingState(user.id, { welcomeSeen: true });
    setIsOpen(false);
    onStart?.();
  };

  const handleSkip = () => {
    updateOnboardingState(user.id, { welcomeSeen: true });
    setIsOpen(false);
    onSkip?.();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleSkip}
      title="ยินดีต้อนรับสู่ TaskFlow Pro"
      subtitle={`สวัสดีคุณ ${user.name}`}
      size="md"
    >
      <div className="space-y-5">
        <div className="flex items-start gap-3 rounded-2xl bg-gradient-to-br from-indigo-50 via-violet-50/70 to-white p-4 ring-1 ring-indigo-100">
          <span className="icon-chip bg-indigo-600 text-white shadow-sm shadow-indigo-600/30">
            <Sparkles className="h-5 w-5" />
          </span>
          <div className="space-y-1 text-sm text-slate-600">
            <p className="font-semibold text-slate-800">ระบบจัดการโปรเจคและติดตามงานสำหรับทีม</p>
            <p className="text-xs leading-relaxed text-slate-600">
              จัดการโปรเจค มอบหมายงาน ติดตามความคืบหน้าผ่าน Kanban, รายการ, ไทม์ไลน์ และรับการแจ้งเตือนผ่าน Telegram / LINE
            </p>
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-slate-700">
              บทบาทของคุณ: {getThaiRoleName(user.role)}
            </span>
            <RoleBadge role={user.role} />
          </div>
          <p className="text-xs leading-relaxed text-slate-600">{roleInfo.summary}</p>
          <ul className="space-y-2 pt-1">
            {roleInfo.highlights.map((item) => (
              <li key={item} className="flex items-start gap-2 text-xs text-slate-700">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 pt-4">
          <button type="button" onClick={handleSkip} className="btn-secondary text-xs">
            ข้าม
          </button>
          <button type="button" onClick={handleStart} className="btn-primary px-5 text-xs">
            เริ่มเลย
          </button>
        </div>
      </div>
    </Modal>
  );
}
