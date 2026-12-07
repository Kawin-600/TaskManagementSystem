import { randomInt } from 'node:crypto';
import type { UserRole } from '../src/types/models';
import type { EmailProviderMode, EmailService, SentEmailPreview } from './emailService';
import {
  isDuplicateKeyError,
  type EffectiveInviteStatus,
  type InviteCodeRecord,
  type InviteCodeStore,
  type InviteCodeView,
} from './inviteCodeStore';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_ROLES = new Set<UserRole>(['admin', 'supervisor', 'executive', 'staff']);
const DEFAULT_EXPIRES_IN_HOURS = 24 * 7;
const MIN_EXPIRES_IN_HOURS = 1;
const MAX_EXPIRES_IN_HOURS = 24 * 30;

export class InviteError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'InviteError';
    this.status = status;
  }
}

export function normalizeInviteCode(code: string): string {
  return String(code ?? '').trim().toUpperCase();
}

export function generateInviteCode(prefix = 'ID'): string {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'ID';
  const part = () =>
    Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)]).join('');
  return `${cleanPrefix}-${part()}-${part()}`;
}

export function toInviteView(record: InviteCodeRecord, now: Date = new Date()): InviteCodeView {
  let status: EffectiveInviteStatus = record.status;
  if (record.status === 'pending' && new Date(record.expiresAt).getTime() <= now.getTime()) {
    status = 'expired';
  }
  return {
    ...record,
    status,
  };
}

export interface CreateInviteInput {
  email: string;
  role?: UserRole;
  expiresInHours?: number;
  note?: string;
  createdBy?: string;
}

export interface CreateInviteResult {
  invite: InviteCodeView;
  preview?: SentEmailPreview;
}

export interface VerifyInviteResult {
  valid: true;
  code: string;
  email: string;
  role: UserRole;
  expiresAt: string;
}

export interface InviteServiceDeps {
  store: InviteCodeStore;
  emailService: EmailService;
  now?: () => Date;
  generateCode?: () => string;
}

export function createInviteCodeService(deps: InviteServiceDeps) {
  const now = deps.now ?? (() => new Date());
  const generateCode = deps.generateCode ?? (() => generateInviteCode('ID'));

  return {
    emailMode(): EmailProviderMode {
      return deps.emailService.mode;
    },

    async createAndSendInvite(input: CreateInviteInput): Promise<CreateInviteResult> {
      const email = String(input.email ?? '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        throw new InviteError(400, 'รูปแบบอีเมลไม่ถูกต้อง');
      }

      const role: UserRole = input.role ?? 'staff';
      if (!VALID_ROLES.has(role)) {
        throw new InviteError(400, 'บทบาทผู้ใช้งานไม่ถูกต้อง');
      }

      const rawHours = input.expiresInHours ?? DEFAULT_EXPIRES_IN_HOURS;
      const expiresInHours = Number(rawHours);
      if (
        !Number.isFinite(expiresInHours) ||
        expiresInHours < MIN_EXPIRES_IN_HOURS ||
        expiresInHours > MAX_EXPIRES_IN_HOURS
      ) {
        throw new InviteError(400, 'ระยะเวลาหมดอายุต้องอยู่ระหว่าง 1 ชั่วโมง ถึง 30 วัน');
      }

      const note = input.note ? String(input.note).trim().slice(0, 200) : undefined;
      const createdBy = String(input.createdBy ?? 'Admin').trim() || 'Admin';
      const createdDate = now();
      const expiresDate = new Date(createdDate.getTime() + expiresInHours * 60 * 60 * 1000);

      let record: InviteCodeRecord | null = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate: InviteCodeRecord = {
          code: generateCode(),
          email,
          role,
          note,
          status: 'pending',
          createdBy,
          createdAt: createdDate.toISOString(),
          expiresAt: expiresDate.toISOString(),
          emailDelivery: {
            status: 'failed',
            provider: deps.emailService.mode,
            attempts: 0,
          },
        };
        try {
          await deps.store.insert(candidate);
          record = candidate;
          break;
        } catch (error) {
          if (!isDuplicateKeyError(error)) throw error;
        }
      }

      if (!record) {
        throw new InviteError(500, 'ไม่สามารถสร้างรหัสเชิญที่ไม่ซ้ำได้ กรุณาลองใหม่');
      }

      let preview: SentEmailPreview | undefined;
      try {
        const result = await deps.emailService.sendInviteEmail({
          to: record.email,
          code: record.code,
          role: record.role,
          expiresAt: record.expiresAt,
          note: record.note,
        });
        preview = result.preview;
        record.emailDelivery = {
          status: result.status,
          provider: result.provider,
          sentAt: result.sentAt,
          attempts: 1,
        };
      } catch (error) {
        record.emailDelivery = {
          status: 'failed',
          provider: deps.emailService.mode,
          lastError: error instanceof Error ? error.message : 'ส่งอีเมลไม่สำเร็จ',
          attempts: 1,
        };
      }

      await deps.store.updateEmailDelivery(record.code, record.emailDelivery);
      return {
        invite: toInviteView(record, createdDate),
        preview,
      };
    },

    async listInvites(filter?: { status?: EffectiveInviteStatus; search?: string }): Promise<InviteCodeView[]> {
      const current = now();
      const records = await deps.store.listAll();
      let views = records.map((r) => toInviteView(r, current));
      if (filter?.status) {
        views = views.filter((v) => v.status === filter.status);
      }
      if (filter?.search) {
        const q = filter.search.trim().toLowerCase();
        if (q) {
          views = views.filter(
            (v) =>
              v.code.toLowerCase().includes(q) ||
              v.email.toLowerCase().includes(q) ||
              (v.note?.toLowerCase().includes(q) ?? false),
          );
        }
      }
      return views;
    },

    async resendInvite(rawCode: string): Promise<CreateInviteResult> {
      const code = normalizeInviteCode(rawCode);
      const record = await deps.store.findByCode(code);
      if (!record) {
        throw new InviteError(404, 'ไม่พบรหัสเชิญนี้ในระบบ');
      }
      const current = now();
      const view = toInviteView(record, current);
      if (view.status !== 'pending') {
        throw new InviteError(400, 'สามารถส่งซ้ำได้เฉพาะรหัสที่ยังรอใช้งานและยังไม่หมดอายุเท่านั้น');
      }

      const nextAttempts = (record.emailDelivery?.attempts ?? 0) + 1;
      let preview: SentEmailPreview | undefined;
      try {
        const result = await deps.emailService.sendInviteEmail({
          to: record.email,
          code: record.code,
          role: record.role,
          expiresAt: record.expiresAt,
          note: record.note,
        });
        preview = result.preview;
        record.emailDelivery = {
          status: result.status,
          provider: result.provider,
          sentAt: result.sentAt,
          attempts: nextAttempts,
        };
      } catch (error) {
        record.emailDelivery = {
          status: 'failed',
          provider: deps.emailService.mode,
          lastError: error instanceof Error ? error.message : 'ส่งอีเมลไม่สำเร็จ',
          attempts: nextAttempts,
        };
      }

      await deps.store.updateEmailDelivery(record.code, record.emailDelivery);
      return {
        invite: toInviteView(record, current),
        preview,
      };
    },

    async revokeInvite(rawCode: string): Promise<InviteCodeView> {
      const code = normalizeInviteCode(rawCode);
      const existing = await deps.store.findByCode(code);
      if (!existing) {
        throw new InviteError(404, 'ไม่พบรหัสเชิญนี้ในระบบ');
      }
      const current = now();
      const view = toInviteView(existing, current);
      if (view.status !== 'pending') {
        throw new InviteError(400, 'ไม่สามารถยกเลิกรหัสที่ถูกใช้งาน หมดอายุ หรือยกเลิกไปแล้ว');
      }
      const updated = await deps.store.revoke(code, current.toISOString());
      if (!updated) {
        throw new InviteError(409, 'รหัสเชิญถูกเปลี่ยนสถานะไปแล้ว');
      }
      return toInviteView(updated, current);
    },

    async verifyInvite(rawCode: string, email?: string): Promise<VerifyInviteResult> {
      const code = normalizeInviteCode(rawCode);
      if (!code) {
        throw new InviteError(400, 'กรุณากรอกรหัสเชิญ');
      }
      const record = await deps.store.findByCode(code);
      if (!record) {
        throw new InviteError(404, 'ไม่พบรหัสเชิญนี้ในระบบ');
      }
      const view = toInviteView(record, now());
      if (view.status === 'used') {
        throw new InviteError(400, 'รหัสเชิญนี้ถูกใช้งานไปแล้ว');
      }
      if (view.status === 'revoked') {
        throw new InviteError(400, 'รหัสเชิญนี้ถูกยกเลิกแล้ว');
      }
      if (view.status === 'expired') {
        throw new InviteError(400, 'รหัสเชิญนี้หมดอายุแล้ว');
      }
      if (email && record.email !== email.trim().toLowerCase()) {
        throw new InviteError(400, 'อีเมลไม่ตรงกับรหัสเชิญที่ได้รับ');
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
        now().toISOString(),
      );
      if (!consumed) {
        // Re-check to give a clear error message
        await this.verifyInvite(code, normalizedEmail);
        throw new InviteError(409, 'รหัสเชิญนี้ไม่สามารถใช้งานได้แล้ว');
      }
      return consumed;
    },
  };
}

export type InviteCodeService = ReturnType<typeof createInviteCodeService>;
