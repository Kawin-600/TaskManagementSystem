import { useAuth } from '../../state/AuthContext';
import { requestLineGroups } from '../../services/lineGroups';
import { useBotGroups } from '../../hooks/useBotGroups';
import { ConnectCommandPanel } from '../../components/admin/ConnectCommandPanel';
import { BotGroupCard, type BotGroup, type BotGroupMember } from '../../components/admin/BotGroupCard';

type LineGroup = BotGroup<BotGroupMember>;
type LineStatus = { count: number; groups: LineGroup[]; projects: { id: string; name: string }[]; botConfigured: boolean; aiConfigured: boolean };

const membersHint = 'LINE ไม่อนุญาตให้บอทดึงรายชื่อสมาชิกทั้งหมด บอทจึงรู้จักเฉพาะคนที่เคยพิมพ์หรือเข้ากลุ่มหลังบอท';
export function LineGroupsSection({ pollIntervalMs }: { pollIntervalMs?: number } = {}) {
  const { currentUser } = useAuth();
  const userId = currentUser?.id ?? '';
  const { status, command, feedback, setFeedback, busy, savingGroups, connect, saveProjects, removeGroup } = useBotGroups<LineStatus>(
    (action, fields) => requestLineGroups(userId, action, fields), userId,
    { pollIntervalMs, removeConfirm: (group) => `ยกเลิกการเชื่อมต่อกลุ่ม "${group.name || group.id}"? บอทจะออกจากกลุ่ม LINE นี้ รายชื่อสมาชิกและโครงการที่ผูกไว้จะถูกลบ หากต้องการใช้อีกต้องเชิญบอทเข้ากลุ่มใหม่` },
  );

  if (!currentUser) return null;

  return (
    <div className="space-y-6">
      <section className="surface space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">กลุ่ม LINE</h2>
          <span className="text-sm font-medium text-slate-600">{status ? `เชื่อมต่อแล้ว ${status.count} กลุ่ม` : 'กำลังตรวจสอบ…'}</span>
        </div>
        {status && (!status.botConfigured || !status.aiConfigured) && (
          <p className="text-sm text-amber-800">ให้ผู้ดูแลตั้งค่าการเชื่อมต่อบนเซิร์ฟเวอร์ก่อนใช้งาน</p>
        )}
        <details className="space-y-2 text-sm text-slate-600">
          <summary className="font-medium text-indigo-700">วิธีเชื่อมกลุ่มและตั้งค่าบอท</summary>
          <p className="text-sm leading-relaxed text-slate-600">เชิญบอทเข้ากลุ่ม LINE ก่อน (เปิด "Allow bot to join group chats" ใน LINE Official Account Manager) แล้วส่งคำสั่งด้านล่างในกลุ่ม ในกลุ่มให้แท็กบอท ตอบกลับข้อความของบอท หรือพิมพ์ "บอท" นำหน้าข้อความ และพิมพ์ /members เพื่อดูรายชื่อสมาชิก</p>
          {status && (!status.botConfigured || !status.aiConfigured) && <p className="rounded-xl border border-amber-200/80 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">ตั้งค่า {!status.botConfigured ? 'LINE Channel Access Token' : ''}{!status.botConfigured && !status.aiConfigured ? ' และ ' : ''}{!status.aiConfigured ? 'Aimian (AIMIAN_ASSISTANT_ID และ AIMIAN_API_KEY)' : ''} ในเซิร์ฟเวอร์ก่อนใช้งาน</p>}
        </details>
        <ConnectCommandPanel command={command} feedback={feedback} busy={busy} connectLabel="สร้างคำสั่งเชื่อมกลุ่ม LINE" copiedText="คัดลอกแล้ว นำไปส่งในกลุ่ม LINE" onConnect={() => void connect()} onFeedback={setFeedback} />
      </section>
      {status?.groups.map((group) => <BotGroupCard key={group.id} group={group} projects={status.projects} saving={savingGroups.has(group.id)} membersHint={membersHint}
        onProjects={(projectIds) => void saveProjects(group.id, projectIds)} onRemove={() => void removeGroup(group)} />)}
    </div>
  );
}
