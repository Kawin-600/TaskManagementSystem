import { STORAGE_KEYS } from '../config/appConfig';
import type { UserRole } from '../types/models';

export type InviteStatus = 'pending' | 'used' | 'revoked' | 'expired';
export type EmailProviderMode = 'smtp' | 'mock';

export interface InviteRecordView {
  code: string;
  email: string;
  role: UserRole;
  note?: string;
  status: InviteStatus;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  usedAt?: string;
  usedByUserId?: string;
  revokedAt?: string;
  registerUrl: string;
  emailDelivery: {
    status: 'sent' | 'mocked' | 'failed';
    provider: EmailProviderMode;
    sentAt?: string;
    lastError?: string;
    attempts: number;
  };
}

export interface VerifyInviteResult {
  valid: boolean;
  code: string;
  email?: string;
  role?: UserRole;
  expiresAt?: string;
  reason?: string;
}

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(typeof data.error === 'string' ? data.error : 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง');
  }
  return data;
}

function getAdminHeaders(extra?: Record<string, string>): Record<string, string> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.session);
    if (raw) {
      const parsed = JSON.parse(raw) as { userId?: unknown };
      if (typeof parsed.userId === 'string' && parsed.userId) {
        headers['X-TaskFlow-User-Id'] = parsed.userId;
      }
    }
  } catch {
    /* ignore storage errors */
  }
  return headers;
}

export const inviteService = {
  async listInvites(params?: { status?: string; search?: string }): Promise<{
    emailMode: EmailProviderMode;
    invites: InviteRecordView[];
  }> {
    const query = new URLSearchParams();
    if (params?.status && params.status !== 'all') query.set('status', params.status);
    if (params?.search?.trim()) query.set('search', params.search.trim());
    const qs = query.toString();
    const res = await fetch(`/api/admin/invites${qs ? `?${qs}` : ''}`, {
      headers: getAdminHeaders(),
    });
    return parseJson(res);
  },

  async createInvite(input: {
    email: string;
    role: UserRole;
    expiresInHours: number;
    note?: string;
    createdBy?: string;
  }): Promise<{ invite: InviteRecordView; emailError?: string }> {
    const res = await fetch('/api/admin/invites', {
      method: 'POST',
      headers: getAdminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(input),
    });
    return parseJson(res);
  },

  async resendInvite(code: string): Promise<{ invite: InviteRecordView; emailError?: string }> {
    const res = await fetch(`/api/admin/invites/${encodeURIComponent(code)}/resend`, {
      method: 'POST',
      headers: getAdminHeaders(),
    });
    return parseJson(res);
  },

  async revokeInvite(code: string): Promise<{ invite: InviteRecordView }> {
    const res = await fetch(`/api/admin/invites/${encodeURIComponent(code)}/revoke`, {
      method: 'POST',
      headers: getAdminHeaders(),
    });
    return parseJson(res);
  },

  async deleteInvite(code: string): Promise<{ deleted: boolean }> {
    const res = await fetch(`/api/admin/invites/${encodeURIComponent(code)}`, {
      method: 'DELETE',
      headers: getAdminHeaders(),
    });
    return parseJson(res);
  },

  async verifyInvite(code: string, email?: string): Promise<VerifyInviteResult> {
    const query = new URLSearchParams({ code });
    if (email?.trim()) query.set('email', email.trim());
    const res = await fetch(`/api/auth/invites/verify?${query.toString()}`);
    return parseJson(res);
  },
};
