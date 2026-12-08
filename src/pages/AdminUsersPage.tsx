import { useState } from 'react';
import { UserPlus, Trash2, RotateCcw, AlertTriangle } from 'lucide-react';
import { ENABLE_DEMO_AUTH } from '../config/appConfig';
import { canAccessAdmin, canDeleteUser, canModifyUserRole } from '../domain/rbac';
import { useAuth } from '../state/AuthContext';
import { useWorkspace } from '../state/WorkspaceContext';
import type { User, UserRole } from '../types/models';
import { AvatarCircle, getThaiRoleName } from '../components/ui/Badges';
import { Modal } from '../components/ui/Modal';

interface AdminUsersPageProps {
  onOpenCreateUser: () => void;
}

export function AdminUsersPage({ onOpenCreateUser }: AdminUsersPageProps) {
  const { currentUser } = useAuth();
  const { users, projects, tasks, updateUserRole, deleteUser, resetSampleData } = useWorkspace();

  const [pendingDemotion, setPendingDemotion] = useState<{
    user: User;
    newRole: UserRole;
    supervisedProjectNames: string[];
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<User | null>(null);
  const [confirmingReset, setConfirmingReset] = useState(false);

  if (!currentUser) return null;

  const handleRoleSelect = async (user: User, nextRole: UserRole) => {
    if (!canModifyUserRole(currentUser, user.id) || user.role === nextRole) return;
    const supervised = projects.filter((p) => p.supervisorId === user.id);

    if (nextRole === 'staff' && supervised.length > 0) {
      setPendingDemotion({
        user,
        newRole: nextRole,
        supervisedProjectNames: supervised.map((p) => p.name),
      });
      return;
    }

    await updateUserRole(user.id, nextRole);
  };

  const handleConfirmDemotion = async () => {
    if (!pendingDemotion) return;
    await updateUserRole(pendingDemotion.user.id, pendingDemotion.newRole);
    setPendingDemotion(null);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    await deleteUser(pendingDelete.id);
    setPendingDelete(null);
  };

  const handleConfirmReset = async () => {
    await resetSampleData();
    setConfirmingReset(false);
  };

  const deleteSupervisedCount = pendingDelete
    ? projects.filter((p) => p.supervisorId === pendingDelete.id).length
    : 0;
  const deleteAssignedCount = pendingDelete
    ? tasks.filter((t) => t.assigneeId === pendingDelete.id).length
    : 0;

  return (
    <div className="space-y-6">
      <div className="surface animate-fade-up overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-indigo-50/60 via-white to-violet-50/40 px-6 py-5">
          <div>
            <h3 className="section-title">
              ผู้ใช้งานทั้งหมดในระบบ ({users.length})
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              จัดการสิทธิ์บทบาทและบัญชีเข้าสู่ระบบสำหรับสมาชิกในองค์กร
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenCreateUser}
            className="btn-primary"
          >
            <UserPlus className="h-4 w-4" />
            <span>เพิ่มผู้ใช้งานใหม่</span>
          </button>
        </div>

        <div className="divide-y divide-slate-100/80">
          {users.map((u) => {
            const isSelf = u.id === currentUser.id;
            const roleEditable = canModifyUserRole(currentUser, u.id);
            const deletable = canDeleteUser(currentUser, u.id);

            return (
              <div
                key={u.id}
                className="group flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 transition-colors hover:bg-indigo-50/40"
              >
                <div className="flex items-center gap-3">
                  <AvatarCircle avatar={u.avatar} color={u.color} size="md" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-800 transition-colors group-hover:text-indigo-700">{u.name}</p>
                      {u.inviteCode && (
                        <span
                          className="rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700"
                          title="Invite ID ถาวรของผู้ใช้"
                        >
                          {u.inviteCode}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">{u.email}</p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <select
                    aria-label={`เปลี่ยนบทบาท ${u.name}`}
                    value={u.role}
                    disabled={!roleEditable}
                    onChange={(e) => handleRoleSelect(u, e.target.value as UserRole)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm outline-none focus:border-indigo-400 focus:ring-4 focus:ring-indigo-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 disabled:shadow-none"
                  >
                    <option value="admin">Admin</option>
                    <option value="supervisor">หัวหน้างาน</option>
                    <option value="executive">ผู้บริหาร</option>
                    <option value="staff">เจ้าหน้าที่</option>
                  </select>

                  {isSelf ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-100">
                      บัญชีปัจจุบัน
                    </span>
                  ) : (
                    deletable && (
                      <button
                        type="button"
                        aria-label={`ลบผู้ใช้ ${u.name}`}
                        title="ลบผู้ใช้งาน"
                        onClick={() => setPendingDelete(u)}
                        className="rounded-xl p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 hover:ring-1 hover:ring-rose-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Discreet Demo Maintenance Panel */}
      {ENABLE_DEMO_AUTH && canAccessAdmin(currentUser) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-300 bg-white/60 p-4 text-xs backdrop-blur">
          <div>
            <p className="font-semibold text-slate-700">โหมดข้อมูลตัวอย่าง (Local Demo Storage)</p>
            <p className="text-slate-500">
              รีเซ็ตผู้ใช้งาน โปรเจค และงานทั้งหมดกลับเป็นชุดข้อมูลตัวอย่างเริ่มต้นอิงวันที่ปัจจุบัน
            </p>
          </div>
          <button
            type="button"
            onClick={() => setConfirmingReset(true)}
            className="btn-secondary text-xs hover:border-rose-300 hover:bg-rose-50 hover:text-rose-600"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>รีเซ็ตข้อมูลตัวอย่าง</span>
          </button>
        </div>
      )}

      {/* Demotion Confirmation Modal */}
      <Modal
        isOpen={Boolean(pendingDemotion)}
        onClose={() => setPendingDemotion(null)}
        title="ยืนยันการเปลี่ยนบทบาทหัวหน้าโปรเจค"
        size="md"
      >
        <div className="space-y-5 text-sm">
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200/80 bg-gradient-to-br from-amber-50 to-orange-50/60 p-4 text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="space-y-1">
              <p className="font-semibold">
                {pendingDemotion?.user.name} กำลังเป็นหัวหน้าดูแลอยู่{' '}
                {pendingDemotion?.supervisedProjectNames.length} โปรเจค
              </p>
              <p>
                การเปลี่ยนบทบาทเป็น {pendingDemotion ? getThaiRoleName(pendingDemotion.newRole) : ''}{' '}
                จะทำการโอนสิทธิ์ดูแลโปรเจคต่อไปนี้ให้คุณ ({currentUser.name}) โดยอัตโนมัติ (และยังเก็บ{' '}
                {pendingDemotion?.user.name} ไว้เป็นสมาชิกในโปรเจคเดิม):
              </p>
              <ul className="list-disc pl-5 font-medium">
                {pendingDemotion?.supervisedProjectNames.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setPendingDemotion(null)}
              className="btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={handleConfirmDemotion}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-amber-500/25 transition hover:from-amber-400 hover:to-orange-400"
            >
              ยืนยันเปลี่ยนบทบาท
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete User Confirmation Modal */}
      <Modal
        isOpen={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        title="ยืนยันการลบผู้ใช้งาน"
        size="md"
      >
        <div className="space-y-5 text-sm">
          <p className="text-slate-600">
            คุณต้องการลบผู้ใช้งาน <strong className="text-slate-900">{pendingDelete?.name}</strong>{' '}
            ออกจากระบบใช่หรือไม่?
          </p>
          {(deleteSupervisedCount > 0 || deleteAssignedCount > 0) && (
            <div className="rounded-2xl border border-amber-200/80 bg-amber-50 p-4 text-amber-900">
              ระบบจะโอนสิทธิ์ดูแลโปรเจค ({deleteSupervisedCount} โปรเจค) ให้คุณ และโอนงานที่ค้าง (
              {deleteAssignedCount} งาน) ให้หัวหน้าของแต่ละโปรเจคโดยอัตโนมัติ
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setPendingDelete(null)}
              className="btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={handleConfirmDelete}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-rose-600/25 transition hover:from-rose-500 hover:to-pink-500"
            >
              ยืนยันลบผู้ใช้งาน
            </button>
          </div>
        </div>
      </Modal>

      {/* Demo Reset Confirmation Modal */}
      <Modal
        isOpen={confirmingReset}
        onClose={() => setConfirmingReset(false)}
        title="ยืนยันการรีเซ็ตข้อมูลตัวอย่าง"
        size="md"
      >
        <div className="space-y-5 text-sm">
          <p className="text-slate-600">
            ข้อมูลผู้ใช้งาน โปรเจค และงานทั้งหมดที่แก้ไขไว้ในเครื่องนี้จะถูกล้างและกลับเป็นชุดข้อมูลตัวอย่างเริ่มต้น
          </p>
          <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => setConfirmingReset(false)}
              className="btn-secondary"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={handleConfirmReset}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-pink-600 px-4 py-2 text-sm font-semibold text-white shadow-md shadow-rose-600/25 transition hover:from-rose-500 hover:to-pink-500"
            >
              รีเซ็ตข้อมูล
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
