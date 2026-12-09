import { randomInt } from 'node:crypto';
import type { UserRole } from '../src/types/models';
import type { EmailService } from './emailService';
import type {
  EffectiveInviteStatus,
  InviteCodeRecord,
  InviteCodeStore,
} from './inviteCodeStore';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES: ReadonlySet<UserRole> = new Set(['admin', 'supervisor', 'executive', 'staff']);

export class InviteError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'InviteError';
    this.status = status;
  }
}

export interface InviteView extends Omit<InviteCodeRecord, 'status'> {
  status: EffectiveInviteStatus;
  registerUrl: string;
}

export interface CreateInviteInput {
  email: string;
  role?: string;
  expiresInHours?: number;
  note?: string;
  createdBy?: string;
}

export function generateInviteCode(prefix = 'ID'): string {
  const part = (len: number) =>
    Array.from({ length: len }, () => CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)]).join('');
  return `${prefix}-${part(4)}-${part(4)}`;
}

export function normalizeInviteCode(raw: string): string {
  return String(raw ?? '').trim().toUpperCase();
}

export function computeEffectiveStatus(record: InviteCodeRecord, nowMs = Date.now()): EffectiveInviteStatus {
  if (record.status === 'pending' && Date.parse(record.expiresAt) <= nowMs) {
    return 'expired';
  }
  return record.status;
}

export function createInviteCodeService(deps: {
  store: InviteCodeStore;
  emailService: EmailService;
  findUserByEmail?: (email: string) => Promise<{ id: string } | null>;
  isInviteCodeUsedByUser?: (code: string) => Promise<boolean>;
  now?: () => Date;
}) {
  const getNow = deps.now ?? (() => new Date());

  const toView = (record: InviteCodeRecord): InviteView => {
    const base = deps.emailService.appBaseUrl.replace(/\/+$/, '');
    return {
      ...record,
      status: computeEffectiveStatus(record, getNow().getTime()),
      registerUrl: `${base}/register?code=${encodeURIComponent(record.code)}&email=${encodeURIComponent(record.email)}`,
    };
  };

  return {
    getEmailMode() {
      return deps.emailService.mode;
    },

    async createAndSendInvite(input: CreateInviteInput): Promise<{
      invite: InviteView;
      emailError?: string;
    }> {
      const email = String(input.email ?? '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        throw new InviteError(400, 'รูปแบบอีเมลไม่ถูกต้อง');
      }

      if (deps.findUserByEmail && (await deps.findUserByEmail(email))) {
        throw new InviteError(409, 'อีเมลนี้สมัครสมาชิกอยู่ในระบบแล้ว ไม่สามารถส่งคำเชิญซ้ำได้');
      }

      const roleRaw = String(input.role ?? 'staff').trim().toLowerCase() as UserRole;
      if (!VALID_ROLES.has(roleRaw)) {
        throw new InviteError(400, 'บทบาท (Role) ไม่ถูกต้อง');
      }

      const hours = input.expiresInHours == null ? 168 : Number(input.expiresInHours);
      if (!Number.isFinite(hours) || hours < 1 || hours > 720) {
        throw new InviteError(400, 'อายุการใช้งานต้องอยู่ระหว่าง 1 ถึง 720 ชั่วโมง');
      }

      const note = input.note ? String(input.note).trim().slice(0, 200) : undefined;
      const createdBy = String(input.createdBy ?? 'admin').trim() || 'admin';

      const now = getNow();
      const createdAt = now.toISOString();
      const expiresAt = new Date(now.getTime() + hours * 3600_000).toISOString();

      const existingActive = await deps.store.findActiveByEmail(email, createdAt);
      if (existingActive) {
        throw new InviteError(
          409,
          `อีเมลนี้มีรหัสเชิญที่รอใช้งานอยู่แล้ว (${existingActive.code}) กรุณาใช้ปุ่มส่งซ้ำหรือยกเลิกรหัสเดิมก่อน`,
        );
      }

      let code = '';
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = generateInviteCode('ID');
        const existing = await deps.store.findByCode(candidate);
        const usedByUser = deps.isInviteCodeUsedByUser
          ? await deps.isInviteCodeUsedByUser(candidate)
          : false;
        if (!existing && !usedByUser) {
          code = candidate;
          break;
        }
      }
      if (!code) {
        throw new InviteError(500, 'ไม่สามารถสร้างรหัสที่ไม่ซ้ำได้ กรุณาลองใหม่');
      }

      const record: InviteCodeRecord = {
        code,
        email,
        role: roleRaw,
        note,
        status: 'pending',
        createdBy,
        createdAt,
        expiresAt,
        emailDelivery: {
          status: 'failed',
          provider: deps.emailService.mode,
          attempts: 0,
        },
      };

      await deps.store.insert(record);

      let emailError: string | undefined;
      try {
        const result = await deps.emailService.sendInviteEmail({
          to: email,
          code,
          role: roleRaw,
          expiresAt,
          note,
        });
        const updated = await deps.store.updateDelivery(code, {
          status: result.status,
          provider: result.provider,
          sentAt: result.sentAt,
          attempts: 1,
        });
        return { invite: toView(updated ?? record) };
      } catch (err) {
        emailError = err instanceof Error ? err.message : 'ส่งอีเมลไม่สำเร็จ';
        const updated = await deps.store.updateDelivery(code, {
          status: 'failed',
          provider: deps.emailService.mode,
          lastError: emailError,
          attempts: 1,
        });
        return { invite: toView(updated ?? record), emailError };
      }
    },

    async purgeExpiredInvites(retentionHours = 24): Promise<number> {
      const cutoffIso = new Date(getNow().getTime() - retentionHours * 3600_000).toISOString();
      return deps.store.deleteExpiredBefore(cutoffIso);
    },

    async listInvites(filter?: { status?: string; search?: string; limit?: number }): Promise<InviteView[]> {
      await this.purgeExpiredInvites(24);
      const records = await deps.store.list(filter?.limit ?? 200);
      const views = records.map(toView);
      const statusFilter = filter?.status?.trim().toLowerCase();
      const search = filter?.search?.trim().toLowerCase();

      return views.filter((item) => {
        if (statusFilter && statusFilter !== 'all' && item.status !== statusFilter) {
          return false;
        }
        if (search) {
          const hay = `${item.code} ${item.email} ${item.role} ${item.note ?? ''}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      });
    },

    async resendInvite(rawCode: string): Promise<{ invite: InviteView; emailError?: string }> {
      const code = normalizeInviteCode(rawCode);
      const record = await deps.store.findByCode(code);
      if (!record) {
        throw new InviteError(404, 'ไม่พบรหัสเชิญนี้ในระบบ');
      }
      const effective = computeEffectiveStatus(record, getNow().getTime());
      if (effective !== 'pending') {
        throw new InviteError(400, 'สามารถส่งซ้ำได้เฉพาะรหัสที่รอใช้งานและยังไม่หมดอายุเท่านั้น');
      }

      const attempts = (record.emailDelivery?.attempts ?? 0) + 1;
      try {
        const result = await deps.emailService.sendInviteEmail({
          to: record.email,
          code: record.code,
          role: record.role,
          expiresAt: record.expiresAt,
          note: record.note,
        });
        const updated = await deps.store.updateDelivery(code, {
          status: result.status,
          provider: result.provider,
          sentAt: result.sentAt,
          attempts,
        });
        return { invite: toView(updated ?? record) };
      } catch (err) {
        const emailError = err instanceof Error ? err.message : 'ส่งอีเมลไม่สำเร็จ';
        const updated = await deps.store.updateDelivery(code, {
          status: 'failed',
          provider: deps.emailService.mode,
          lastError: emailError,
          attempts,
        });
        return { invite: toView(updated ?? record), emailError };
      }
    },

    async revokeInvite(rawCode: string): Promise<InviteView> {
      const code = normalizeInviteCode(rawCode);
      const record = await deps.store.findByCode(code);
      if (!record) {
        throw new InviteError(404, 'ไม่พบรหัสเชิญนี้ในระบบ');
      }
      const effective = computeEffectiveStatus(record, getNow().getTime());
      if (effective !== 'pending') {
        throw new InviteError(400, 'ไม่สามารถยกเลิกรหัสนี้ได้ (ถูกใช้งาน หมดอายุ หรือยกเลิกไปแล้ว)');
      }
      const updated = await deps.store.revoke(code, getNow().toISOString());
      if (!updated) {
        throw new InviteError(409, 'ไม่สามารถยกเลิกรหัสนี้ได้');
      }
      return toView(updated);
    },

    async deleteInvite(rawCode: string): Promise<void> {
      const code = normalizeInviteCode(rawCode);
      const deleted = await deps.store.deleteByCode(code);
      if (!deleted) {
        throw new InviteError(404, 'ไม่พบรหัสเชิญนี้ในระบบ');
      }
    },

    async verifyInvite(rawCode: string, email?: string): Promise<{
      valid: boolean;
      code: string;
      email?: string;
      role?: UserRole;
      expiresAt?: string;
      reason?: string;
    }> {
      const code = normalizeInviteCode(rawCode);
      if (!code) {
        return { valid: false, code, reason: 'กรุณากรอกรหัสเชิญ' };
      }
      const record = await deps.store.findByCode(code);
      if (!record) {
        return { valid: false, code, reason: 'ไม่พบรหัสเชิญนี้ในระบบ' };
      }
      const effective = computeEffectiveStatus(record, getNow().getTime());
      if (effective === 'used') {
        return { valid: false, code, reason: 'รหัสเชิญนี้ถูกใช้งานไปแล้ว' };
      }
      if (effective === 'revoked') {
        return { valid: false, code, reason: 'รหัสเชิญนี้ถูกยกเลิกแล้ว' };
      }
      if (effective === 'expired') {
        return { valid: false, code, reason: 'รหัสเชิญนี้หมดอายุแล้ว' };
      }
      if (email && record.email !== email.trim().toLowerCase()) {
        return { valid: false, code, reason: 'รหัสเชิญนี้ไม่ตรงกับอีเมลที่ระบุ' };
      }
      return {
        valid: true,
        code: record.code,
        email: record.email,
        role: record.role,
        expiresAt: record.expiresAt,
      };
    },

    async consumeInvite(rawCode: string, email: string, userId: string): Promise<InviteCodeRecord> {
      const code = normalizeInviteCode(rawCode);
      const normalizedEmail = email.trim().toLowerCase();
      const consumed = await deps.store.consumeAtomically(
        code,
        normalizedEmail,
        userId,
        getNow().toISOString(),
      );
      if (!consumed) {
        const check = await this.verifyInvite(code, normalizedEmail);
        throw new InviteError(400, check.reason ?? 'รหัสเชิญไม่สามารถใช้งานได้');
      }
      return consumed;
    },
  };
}

export type InviteCodeService = ReturnType<typeof createInviteCodeService>;
