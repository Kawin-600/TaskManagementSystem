import { participatesInTask } from '../domain/rbac';
import { getTodayStr, isTaskOverdue } from '../domain/dates';
import { useWorkspace } from '../state/WorkspaceContext';
import { AvatarCircle, RoleBadge } from '../components/ui/Badges';

export function TeamWorkloadPage() {
  const { visibleTeamUsers, visibleTasks } = useWorkspace();
  const todayStr = getTodayStr();

  if (visibleTeamUsers.length === 0) {
    return (
      <div className="empty-state animate-fade-up py-14">
        ยังไม่มีข้อมูลสมาชิกในขอบเขตโปรเจคของคุณ
      </div>
    );
  }

  return (
    <div className="grid animate-fade-up grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
      {visibleTeamUsers.map((member) => {
        const memberTasks = visibleTasks.filter((t) => participatesInTask(t, member.id));
        const completed = memberTasks.filter((t) => t.status === 'completed').length;
        const inProgress = memberTasks.filter((t) => t.status === 'in_progress').length;
        const review = memberTasks.filter((t) => t.status === 'review').length;
        const overdue = memberTasks.filter((t) => isTaskOverdue(t, todayStr)).length;
        const completionPct =
          memberTasks.length > 0 ? Math.round((completed / memberTasks.length) * 100) : 0;

        return (
          <div
            key={member.id}
            data-testid={`team-card-${member.id}`}
            className="surface surface-hover relative flex flex-col justify-between space-y-4 overflow-hidden p-5"
          >
            <div className="flex items-center gap-3.5">
              <AvatarCircle avatar={member.avatar} color={member.color} size="lg" />
              <div className="min-w-0 space-y-1">
                <h4 className="truncate text-sm font-bold text-slate-800">{member.name}</h4>
                <RoleBadge role={member.role} />
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-slate-500">
                <span>อัตราความสำเร็จ</span>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-bold text-indigo-700">{completionPct}%</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 shadow-inner">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 shadow-sm shadow-indigo-500/30 transition-all duration-500"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>

            <div className="space-y-2 border-t border-slate-100 pt-4 text-[13px]">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-600">
                <span>ภาระงานทั้งหมด:</span>
                <strong data-testid="total-tasks" className="font-bold text-slate-800">
                  {memberTasks.length} งาน
                </strong>
              </div>
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1 text-slate-700">
                <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-slate-400" />รอดำเนินการ:</span>
                <strong>{memberTasks.filter(t => t.status === 'todo').length} งาน</strong>
              </div>
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1 text-slate-700">
                <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />เสร็จสิ้นแล้ว:</span>
                <strong className="font-bold">{completed} งาน</strong>
              </div>
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1 text-slate-700">
                <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-indigo-500" />กำลังทำ:</span>
                <strong className="font-bold">{inProgress} งาน</strong>
              </div>
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1 text-slate-700">
                <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-amber-500" />รอตรวจสอบ:</span>
                <strong className="font-bold">{review} งาน</strong>
              </div>
              <div className="flex items-center justify-between rounded-lg px-2.5 py-1 border-t border-slate-100 pt-3" style={{ color: overdue ? '#be123c' : '#475569' }}>
                <span className="flex items-center gap-1.5"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-rose-500" />ในจำนวนนี้เลยกำหนด:</span>
                <strong className="font-bold">{overdue} งาน</strong>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
