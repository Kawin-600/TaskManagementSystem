import nodemailer, { type Transporter } from 'nodemailer';

export type EmailProviderMode = 'smtp' | 'mock';

export interface EmailConfig {
  mode: EmailProviderMode;
  from: string;
  appBaseUrl: string;
  smtp?: {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
  };
}

export interface InviteEmailPayload {
  to: string;
  code: string;
  role: string;
  expiresAt: string;
  note?: string;
}

export interface EmailSendResult {
  provider: EmailProviderMode;
  status: 'sent' | 'mocked';
  sentAt: string;
  registerUrl: string;
  preview?: {
    to: string;
    subject: string;
    text: string;
    registerUrl: string;
  };
}

export interface EmailService {
  readonly mode: EmailProviderMode;
  readonly appBaseUrl: string;
  sendInviteEmail(payload: InviteEmailPayload): Promise<EmailSendResult>;
}

export function emailConfigFromEnv(env: NodeJS.ProcessEnv = process.env): EmailConfig {
  const host = String(env.SMTP_HOST ?? '').trim();
  const explicitMode = String(env.EMAIL_MODE ?? '').trim().toLowerCase();
  const mode: EmailProviderMode =
    explicitMode === 'smtp' || (explicitMode !== 'mock' && host !== '')
      ? 'smtp'
      : 'mock';

  const port = Number(env.SMTP_PORT || 587);
  const secure = String(env.SMTP_SECURE ?? '').trim().toLowerCase() === 'true' || port === 465;
  const user = String(env.SMTP_USER ?? '').trim() || undefined;
  const pass = String(env.SMTP_PASS ?? '').trim() || undefined;
  const from = String(env.SMTP_FROM ?? '').trim() || 'TaskFlow Pro <no-reply@taskflow.local>';
  const appBaseUrl = String(env.APP_BASE_URL ?? 'http://localhost:3000').trim().replace(/\/+$/, '');

  return {
    mode,
    from,
    appBaseUrl,
    smtp: host
      ? {
          host,
          port: Number.isFinite(port) && port > 0 ? port : 587,
          secure,
          user,
          pass,
        }
      : undefined,
  };
}

export function buildInviteEmailContent(
  payload: InviteEmailPayload,
  appBaseUrl: string,
): { subject: string; text: string; html: string; registerUrl: string } {
  const base = appBaseUrl.replace(/\/+$/, '');
  const registerUrl = `${base}/register?code=${encodeURIComponent(payload.code)}&email=${encodeURIComponent(payload.to)}`;
  const expiresLabel = new Date(payload.expiresAt).toLocaleString('th-TH', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const subject = `[TaskFlow Pro] รหัสเชิญสำหรับสมัครสมาชิก (${payload.code})`;
  const noteLineText = payload.note ? `\nหมายเหตุ: ${payload.note}` : '';
  const text = [
    'สวัสดีครับ,',
    '',
    'คุณได้รับรหัสเชิญ (Invite ID) สำหรับสมัครใช้งานระบบ TaskFlow Pro',
    `รหัสเชิญ: ${payload.code}`,
    `บทบาท (Role): ${payload.role}`,
    `ใช้ได้ถึง: ${expiresLabel}`,
    noteLineText,
    '',
    `สมัครสมาชิกได้ที่ลิงก์นี้: ${registerUrl}`,
    '',
    'รหัสนี้สามารถใช้งานได้เพียงครั้งเดียว หากคุณไม่ได้ร้องขอสามารถละเว้นอีเมลนี้ได้',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');

  const noteHtml = payload.note
    ? `<p style="margin:0 0 16px;color:#475569;font-size:14px;"><strong>หมายเหตุ:</strong> ${escapeHtml(payload.note)}</p>`
    : '';

  const html = `<!doctype html>
<html lang="th">
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:32px;">
    <h2 style="margin:0 0 8px;font-size:20px;color:#0f172a;">คำเชิญเข้าร่วมใช้งาน TaskFlow Pro</h2>
    <p style="margin:0 0 20px;color:#475569;font-size:14px;">คุณได้รับรหัสเชิญ (Invite ID) สำหรับลงทะเบียนเข้าใช้งานระบบ</p>
    <div style="background:#eef2ff;border:1px dashed #6366f1;border-radius:12px;padding:18px;text-align:center;margin-bottom:20px;">
      <div style="font-size:12px;color:#4f46e5;font-weight:600;margin-bottom:6px;">INVITE ID</div>
      <div style="font-size:26px;font-weight:700;letter-spacing:2px;color:#1e1b4b;font-family:monospace;">${escapeHtml(payload.code)}</div>
    </div>
    <p style="margin:0 0 8px;color:#475569;font-size:14px;"><strong>บทบาท (Role):</strong> ${escapeHtml(payload.role)}</p>
    <p style="margin:0 0 16px;color:#475569;font-size:14px;"><strong>หมดอายุ:</strong> ${escapeHtml(expiresLabel)}</p>
    ${noteHtml}
    <div style="text-align:center;margin:24px 0;">
      <a href="${escapeHtml(registerUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:10px;">สมัครสมาชิกเลย</a>
    </div>
    <p style="margin:0;color:#94a3b8;font-size:12px;">รหัสนี้ใช้ได้เพียงครั้งเดียวและผูกกับอีเมล ${escapeHtml(payload.to)} เท่านั้น</p>
  </div>
</body>
</html>`;

  return { subject, text, html, registerUrl };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function createEmailService(
  config: EmailConfig,
  customTransporter?: Pick<Transporter, 'sendMail'>,
): EmailService {
  let transporter: Pick<Transporter, 'sendMail'> | null = customTransporter ?? null;

  if (config.mode === 'smtp' && !transporter) {
    if (!config.smtp?.host) {
      throw new Error('SMTP_HOST is required when EMAIL_MODE=smtp');
    }
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth: config.smtp.user
        ? { user: config.smtp.user, pass: config.smtp.pass ?? '' }
        : undefined,
    });
  }

  return {
    mode: config.mode,
    appBaseUrl: config.appBaseUrl,
    async sendInviteEmail(payload: InviteEmailPayload): Promise<EmailSendResult> {
      const { subject, text, html, registerUrl } = buildInviteEmailContent(payload, config.appBaseUrl);
      const sentAt = new Date().toISOString();

      if (config.mode === 'mock' || !transporter) {
        console.log(`[EmailService:mock] To: ${payload.to} | Subject: ${subject} | Code: ${payload.code} | Link: ${registerUrl}`);
        return {
          provider: 'mock',
          status: 'mocked',
          sentAt,
          registerUrl,
          preview: {
            to: payload.to,
            subject,
            text,
            registerUrl,
          },
        };
      }

      await transporter.sendMail({
        from: config.from,
        to: payload.to,
        subject,
        text,
        html,
      });

      return {
        provider: 'smtp',
        status: 'sent',
        sentAt,
        registerUrl,
      };
    },
  };
}
