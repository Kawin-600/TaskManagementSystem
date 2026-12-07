import type { UserRole } from '../types/models';

export type InviteStatus = 'pending' | 'used' | 'revoked' | 'expired';
export type EmailProviderMode = 'smtp' | 'mock';

export interface InviteEmailDelivery {
  status: 'sent' | 'mocked' | 'failed';
  provider: EmailProviderMode;
  sentAt?: string;
  lastError?: string;
  attempts: number;
}

export interface InviteCodeItem {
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
  emailDelivery: InviteEmailDelivery;
}

export interface SentEmailPreview {
  to: string;
  subject: string;
  text: string;
  html: string;
  registrationUrl: string;
  sentAt: string;
  provider: EmailProviderMode;
}

export interface ListInvitesResponse {
  emailMode: EmailProviderMode;
  invites: InviteCodeItem[];
}

export interface CreateInvitePayload {
  email: string;
  role: UserRole;
  expiresInHours: number;
  note?: string;
  createdBy?: string;
}

export interface CreateInviteResponse {
  invite: InviteCodeItem;
  preview?: SentEmailPreview;
}

export interface VerifyInviteResponse {
  valid: true;
  code: string;
  email: string;
  role: UserRole;
  expiresAt: string;
}

async function parseJsonOrThrow<T>(res: Response, fallback: string): Promise<T> {
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const msg =
      typeof data === 'object' && data !== null && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : fallback;
    throw new Error(msg);
  }
  return data as T;
}

export async function listInvites(params?: {
  status?: InviteStatus | '';
  search?: string;
}): Promise<ListInvitesResponse> {
  const qs = new URLSearchParams();
  if (params?.status) qs.set('status', params.status);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const res = await fetch(`/api/admin/invites${suffix}`);
  return parseJsonOrThrow<ListInvitesResponse>(res, 'ไม่สามารถโหลดรายการรหัสเชิญได้');
}

export async function createInvite(payload: CreateInvitePayload): Promise<CreateInviteResponse> {
  const res = await fetch('/api/admin/invites', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<CreateInviteResponse>(res, 'ไม่สามารถสร้างและส่งรหัสเชิญได้');
}

export async function resendInvite(code: string): Promise<CreateInviteResponse> {
  const res = await fetch(`/api/admin/invites/${encodeURIComponent(code)}/resend`, {
    method: 'POST',
  });
  return parseJsonOrThrow<CreateInviteResponse>(res, 'ไม่สามารถส่งอีเมลซ้ำได้');
}

export async function revokeInvite(code: string): Promise<{ invite: InviteCodeItem }> {
  const res = await fetch(`/api/admin/invites/${encodeURIComponent(code)}/revoke`, {
    method: 'POST',
  });
  return parseJsonOrThrow<{ invite: InviteCodeItem }>(res, 'ไม่สามารถยกเลิกรหัสเชิญได้');
}

export async function verifyInviteCode(code: string, email?: string): Promise<VerifyInviteResponse> {
  const qs = new URLSearchParams({ code: code.trim() });
  if (email?.trim()) qs.set('email', email.trim());
  const res = await fetch(`/api/auth/invites/verify?${qs.toString()}`);
  return parseJsonOrThrow<VerifyInviteResponse>(res, 'รหัสเชิญไม่ถูกต้อง');
}
