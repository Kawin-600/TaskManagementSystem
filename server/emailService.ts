import nodemailer, { type Transporter } from 'nodemailer';
import type { UserRole } from '../src/types/models';

export type EmailProviderMode = 'smtp' | 'mock';

export interface EmailConfig {
  mode: EmailProviderMode;
  smtpHost?: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser?: string;
  smtpPass?: string;
  from: string;
  appBaseUrl: string;
}

export interface SendInviteEmailInput {
  to: string;
  code: string;
  role: UserRole;
  expiresAt: string;
  note?: string;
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

export interface SendEmailResult {
  provider: EmailProviderMode;
  status: 'sent' | 'mocked';
  sentAt: string;
  messageId?: string;
  preview?: SentEmailPreview;
}

export interface EmailService {
  readonly mode: EmailProviderMode;
  readonly appBaseUrl: string;
  sendInviteEmail(input: SendInviteEmailInput): Promise<SendEmailResult>;
  getRecentMockEmails(): SentEmailPreview[];
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'ผู้ดูแลระบบ (Admin)',
  supervisor: 'หัวหน้างาน (Supervisor)',
  executive: 'ผู้บริหาร (Executive)',
  staff: 'พนักงาน (Staff)',
};

export function emailConfigFromEnv(env: NodeJS.ProcessEnv): EmailConfig {
  const smtpHost = env.SMTP_HOST?.trim() || undefined;
  const requestedMode = env.EMAIL_MODE?.trim().toLowerCase();
  const mode: EmailProviderMode =
    requestedMode === 'smtp'
      ? 'smtp'
      : requestedMode === 'mock'
        ? 'mock'
        : smtpHost
          ? 'smtp'
          : 'mock';

  const parsedPort = Number(env.SMTP_PORT || 587);
  const smtpPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const smtpSecure = env.SMTP_SECURE === 'true' || smtpPort === 465;
  const smtpUser = env.SMTP_USER?.trim() || undefined;
  const smtpPass = env.SMTP_PASS?.trim() || undefined;
  const from = env.SMTP_FROM?.trim() || smtpUser || 'TaskFlow Pro <no-reply@taskflow.local>';
  const appBaseUrl = (env.APP_BASE_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '');

  return {
    mode,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    from,
    appBaseUrl,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildInviteEmailContent(
  input: SendInviteEmailInput,
  appBaseUrl: string,
): { subject: string; text: string; html: string; registrationUrl: string } {
  const params = new URLSearchParams({
    code: input.code,
    email: input.to,
  });
  const registrationUrl = `${appBaseUrl}/register?${params.toString()}`;
  const roleLabel = ROLE_LABELS[input.role] ?? input.role;
  const expiresDisplay = new Date(input.expiresAt).toLocaleString('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  });

  const subject = `[TaskFlow Pro] รหัสเชิญสมัครสมาชิกของคุณ: ${input.code}`;
  const noteText = input.note ? `\nหมายเหตุ: ${input.note}\n` : '';
  const text = [
    'สวัสดีครับ,',
    '',
    'คุณได้รับรหัสเชิญสำหรับสมัครสมาชิก TaskFlow Pro',
    `รหัสเชิญ (Invite ID): ${input.code}`,
    `บทบาทที่ได้รับ: ${roleLabel}`,
    `ใช้ได้ถึง: ${expiresDisplay}`,
    noteText.trim(),
    '',
    `สมัครสมาชิกได้ที่: ${registrationUrl}`,
    '',
    'รหัสนี้สามารถใช้งานได้เพียงครั้งเดียวและผูกกับอีเมลนี้เท่านั้น',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const noteHtml = input.note
    ? `<p style="margin:12px 0 0;font-size:13px;color:#475569;"><strong>หมายเหตุ:</strong> ${escapeHtml(input.note)}</p>`
    : '';

  const html = `<!doctype html>
<html lang="th">
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;">
    <h1 style="margin:0 0 8px;font-size:20px;color:#1e1b4b;">รหัสเชิญสมัครสมาชิก TaskFlow Pro</h1>
    <p style="margin:0 0 20px;font-size:14px;color:#475569;">คุณได้รับเชิญให้สร้างบัญชีผู้ใช้งานในระบบ สามารถใช้รหัสเชิญด้านล่างเพื่อสมัครสมาชิกได้ทันที</p>
    <div style="background:#eef2ff;border:1px dashed #6366f1;border-radius:12px;padding:18px;text-align:center;margin:0 0 20px;">
      <div style="font-size:11px;font-weight:600;letter-spacing:0.08em;color:#4f46e5;text-transform:uppercase;">Invite ID</div>
      <div style="margin-top:6px;font-size:26px;font-weight:700;letter-spacing:0.12em;color:#1e1b4b;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${escapeHtml(input.code)}</div>
    </div>
    <p style="margin:0 0 6px;font-size:13px;color:#334155;"><strong>บทบาท:</strong> ${escapeHtml(roleLabel)}</p>
    <p style="margin:0 0 6px;font-size:13px;color:#334155;"><strong>ใช้ได้ถึง:</strong> ${escapeHtml(expiresDisplay)}</p>
    ${noteHtml}
    <div style="margin-top:24px;text-align:center;">
      <a href="${escapeHtml(registrationUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:10px;">สมัครสมาชิกเลย</a>
    </div>
    <p style="margin:24px 0 0;font-size:12px;color:#94a3b8;">หากปุ่มด้านบนใช้งานไม่ได้ กรุณาคัดลอกลิงก์นี้ไปเปิดในเบราว์เซอร์:<br /><a href="${escapeHtml(registrationUrl)}" style="color:#4f46e5;word-break:break-all;">${escapeHtml(registrationUrl)}</a></p>
  </div>
</body>
</html>`;

  return { subject, text, html, registrationUrl };
}

export function createEmailService(
  config: EmailConfig,
  deps: { createTransport?: typeof nodemailer.createTransport } = {},
): EmailService {
  const recentMocks: SentEmailPreview[] = [];
  let transporter: Transporter | null = null;

  if (config.mode === 'smtp') {
    if (!config.smtpHost) {
      throw new Error('SMTP_HOST is required when EMAIL_MODE=smtp');
    }
    const factory = deps.createTransport ?? nodemailer.createTransport;
    transporter = factory({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      auth: config.smtpUser && config.smtpPass ? { user: config.smtpUser, pass: config.smtpPass } : undefined,
    });
  }

  return {
    mode: config.mode,
    appBaseUrl: config.appBaseUrl,
    async sendInviteEmail(input: SendInviteEmailInput): Promise<SendEmailResult> {
      const content = buildInviteEmailContent(input, config.appBaseUrl);
      const sentAt = new Date().toISOString();

      if (config.mode === 'mock' || !transporter) {
        const preview: SentEmailPreview = {
          to: input.to,
          subject: content.subject,
          text: content.text,
          html: content.html,
          registrationUrl: content.registrationUrl,
          sentAt,
          provider: 'mock',
        };
        recentMocks.unshift(preview);
        if (recentMocks.length > 50) recentMocks.length = 50;
        console.log(`[EmailService:mock] To=${input.to} Code=${input.code} URL=${content.registrationUrl}`);
        return {
          provider: 'mock',
          status: 'mocked',
          sentAt,
          preview,
        };
      }

      const info = await transporter.sendMail({
        from: config.from,
        to: input.to,
        subject: content.subject,
        text: content.text,
        html: content.html,
      });

      return {
        provider: 'smtp',
        status: 'sent',
        sentAt,
        messageId: info.messageId,
      };
    },
    getRecentMockEmails(): SentEmailPreview[] {
      return [...recentMocks];
    },
  };
}
