import { usePageMotion } from '../hooks/usePageMotion';
import { Bot } from 'lucide-react';
import { useAuth } from '../state/AuthContext';
import { requestTelegramSettings } from '../services/telegramSettings';
import { useBotGroups } from '../hooks/useBotGroups';
import { ConnectCommandPanel } from '../components/admin/ConnectCommandPanel';
import { BotGroupCard } from '../components/admin/BotGroupCard';
import { LineGroupsSection } from './admin/LineGroupsSection';

type GroupMember = { id: number; name: string; username?: string; status: 'member' | 'admin' | 'left'; isBot?: boolean; taskflowName?: string | null };
type TelegramGroup = { id: string; name: string; managedByEnv: boolean; projectIds: string[]; memberCount: number | null; members: GroupMember[] };
type GroupStatus = {
  count: number; groups: TelegramGroup[]; projects: { id: string; name: string }[];
  botConfigured: boolean; aiConfigured: boolean; groupReady: boolean;
};

const membersHint = 'Telegram ไม่อนุญาตให้บอทดึงรายชื่อสมาชิกทั้งหมด บอทจึงรู้จักเฉพาะคนที่เคยพิมพ์ เข้ากลุ่มหลังบอท หรือเป็นแอดมิน (ปิด Privacy Mode ใน BotFather หรือตั้งบอทเป็นแอดมินเพื่อให้เห็นทุกข้อความ)';

const telegramBadges = (member: GroupMember) => <>
  {member.status === 'admin' ? <span className="ml-1 text-xs text-violet-600">แอดมิน</span> : null}
  {member.isBot ? <span className="ml-1 text-xs text-slate-500">บอท</span> : null}
</>;

export function AdminTelegramPage({ pollIntervalMs }: { pollIntervalMs?: number } = {}) {
  const motion = usePageMotion();
  const { currentUser } = useAuth();
  const userId = currentUser?.id ?? '';
  const { status, command, feedback, setFeedback, busy, savingGroups, connect, saveProjects, removeGroup } = useBotGroups<GroupStatus>(
    (action, fields) => requestTelegramSettings(userId, action, fields), userId,
    { pollIntervalMs, removeConfirm: (group) => `ยกเลิกการเชื่อมต่อกลุ่ม "${group.name || group.id}"? รายชื่อสมาชิกและโครงการที่ผูกไว้ของกลุ่มนี้จะถูกลบ` },
  );

  if (!currentUser) return null;

  return (
    <div ref={motion} className="mx-auto max-w-4xl space-y-6 pb-8">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-xl font-semibold"><Bot size={22} className="text-indigo-600" />จัดการบอทกลุ่ม</h1>
        <p className="text-sm text-slate-600">เชื่อมกลุ่ม เลือกโครงการที่บอทใช้ตอบ และดูรายชื่อสมาชิก</p>
      </header>
      <section className="surface space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">กลุ่ม Telegram</h2>
          <span className="text-sm font-medium text-slate-600">{status ? `เชื่อมต่อแล้ว ${status.count} กลุ่ม` : 'กำลังตรวจสอบ…'}</span>
        </div>
        {status && (!status.botConfigured || !status.aiConfigured) && (
          <p className="text-sm text-amber-800">ให้ผู้ดูแลตั้งค่าการเชื่อมต่อบนเซิร์ฟเวอร์ก่อนใช้งาน</p>
        )}
        <details className="space-y-2 text-sm text-slate-600">
          <summary className="font-medium text-indigo-700">วิธีเชื่อมกลุ่มและตั้งค่าบอท</summary>
          <p className="text-sm leading-relaxed text-slate-600">เพิ่มบอทเข้ากลุ่มก่อน แล้วส่งคำสั่งด้านล่างในกลุ่ม ในกลุ่มให้แท็กบอท ตอบกลับข้อความของบอท หรือพิมพ์ "บอท" นำหน้าข้อความ และพิมพ์ /members เพื่อดูรายชื่อสมาชิก</p>
          {status && (!status.botConfigured || !status.aiConfigured) && <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">ตั้งค่า {!status.botConfigured ? 'Telegram Bot Token' : ''}{!status.botConfigured && !status.aiConfigured ? ' และ ' : ''}{!status.aiConfigured ? 'Aimian (AIMIAN_ASSISTANT_ID และ AIMIAN_API_KEY)' : ''} ในเซิร์ฟเวอร์ก่อนใช้งาน</p>}
        </details>
        <ConnectCommandPanel command={command} feedback={feedback} busy={busy} connectLabel="สร้างคำสั่งเชื่อมกลุ่ม" copiedText="คัดลอกแล้ว นำไปส่งในกลุ่ม Telegram" onConnect={() => void connect()} onFeedback={setFeedback} />
      </section>
      {status?.groups.map((group) => <BotGroupCard key={group.id} group={group} projects={status.projects} saving={savingGroups.has(group.id)} membersHint={membersHint}
        envNote={group.managedByEnv ? 'ตั้งค่าผ่าน TELEGRAM_AI_GROUP_IDS ในเซิร์ฟเวอร์' : undefined} memberBadges={telegramBadges}
        onProjects={(projectIds) => void saveProjects(group.id, projectIds)} onRemove={() => void removeGroup(group)} />)}
      <LineGroupsSection pollIntervalMs={pollIntervalMs} />
    </div>
  );
}
