import { describe, expect, it, vi } from 'vitest';
import {
  buildInviteEmailContent,
  createEmailService,
  emailConfigFromEnv,
} from '../emailService';

describe('emailService', () => {
  it('defaults to mock mode when SMTP_HOST is not set', () => {
    const cfg = emailConfigFromEnv({});
    expect(cfg.mode).toBe('mock');
    expect(cfg.appBaseUrl).toBe('http://localhost:3000');
  });

  it('switches to smtp mode when SMTP_HOST is set', () => {
    const cfg = emailConfigFromEnv({
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: '465',
      SMTP_USER: 'bot@example.com',
      SMTP_PASS: 'secret',
      APP_BASE_URL: 'https://tasks.example.com/',
    });
    expect(cfg.mode).toBe('smtp');
    expect(cfg.smtp?.secure).toBe(true);
    expect(cfg.appBaseUrl).toBe('https://tasks.example.com');
  });

  it('builds invite email with code and registration link', () => {
    const content = buildInviteEmailContent(
      {
        to: 'alice@example.com',
        code: 'ID-A8K9-2X4P',
        role: 'staff',
        expiresAt: '2026-12-31T10:00:00.000Z',
        note: 'ทีมการตลาด',
      },
      'https://tasks.example.com',
    );
    expect(content.subject).toContain('ID-A8K9-2X4P');
    expect(content.registerUrl).toBe(
      'https://tasks.example.com/register?code=ID-A8K9-2X4P&email=alice%40example.com',
    );
    expect(content.html).toContain('ID-A8K9-2X4P');
    expect(content.html).toContain('ทีมการตลาด');
  });

  it('sends mocked email without transporter', async () => {
    const service = createEmailService({
      mode: 'mock',
      from: 'TaskFlow <no-reply@taskflow.local>',
      appBaseUrl: 'http://localhost:3000',
    });
    const res = await service.sendInviteEmail({
      to: 'bob@example.com',
      code: 'ID-2233-4455',
      role: 'staff',
      expiresAt: '2026-12-31T10:00:00.000Z',
    });
    expect(res.provider).toBe('mock');
    expect(res.status).toBe('mocked');
    expect(res.preview?.to).toBe('bob@example.com');
  });

  it('uses custom transporter in smtp mode', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'm1' });
    const service = createEmailService(
      {
        mode: 'smtp',
        from: 'TaskFlow <no-reply@example.com>',
        appBaseUrl: 'https://tasks.example.com',
        smtp: { host: 'smtp.example.com', port: 587, secure: false },
      },
      { sendMail },
    );

    const res = await service.sendInviteEmail({
      to: 'carol@example.com',
      code: 'ID-9988-7766',
      role: 'admin',
      expiresAt: '2026-12-31T10:00:00.000Z',
    });
    expect(res.status).toBe('sent');
    expect(sendMail).toHaveBeenCalledOnce();
    expect(sendMail.mock.calls[0][0].to).toBe('carol@example.com');
  });
});
