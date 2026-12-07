import { describe, expect, it, vi } from 'vitest';
import {
  buildInviteEmailContent,
  createEmailService,
  emailConfigFromEnv,
} from '../emailService';

describe('emailService', () => {
  it('defaults to mock mode when SMTP_HOST is not configured', () => {
    const cfg = emailConfigFromEnv({});
    expect(cfg.mode).toBe('mock');
    expect(cfg.appBaseUrl).toBe('http://localhost:3000');
  });

  it('builds HTML and text invite content with registration link', () => {
    const content = buildInviteEmailContent(
      {
        to: 'user@example.com',
        code: 'ID-ABCD-2345',
        role: 'supervisor',
        expiresAt: '2026-12-14T10:00:00.000Z',
        note: 'ทีมพัฒนา',
      },
      'https://app.example.com',
    );
    expect(content.subject).toContain('ID-ABCD-2345');
    expect(content.registrationUrl).toBe(
      'https://app.example.com/register?code=ID-ABCD-2345&email=user%40example.com',
    );
    expect(content.text).toContain('ID-ABCD-2345');
    expect(content.text).toContain('ทีมพัฒนา');
    expect(content.html).toContain('ID-ABCD-2345');
  });

  it('records mocked emails in memory when in mock mode', async () => {
    const service = createEmailService(emailConfigFromEnv({ EMAIL_MODE: 'mock' }));
    const res = await service.sendInviteEmail({
      to: 'dev@example.com',
      code: 'ID-TEST-9999',
      role: 'staff',
      expiresAt: '2026-12-20T00:00:00.000Z',
    });
    expect(res.status).toBe('mocked');
    expect(res.provider).toBe('mock');
    expect(res.preview?.to).toBe('dev@example.com');
    expect(service.getRecentMockEmails()).toHaveLength(1);
  });

  it('sends via nodemailer transporter in smtp mode', async () => {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg-123' });
    const createTransport = vi.fn().mockReturnValue({ sendMail });
    const service = createEmailService(
      emailConfigFromEnv({
        EMAIL_MODE: 'smtp',
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '587',
        SMTP_USER: 'bot@example.com',
        SMTP_PASS: 'secret',
      }),
      { createTransport: createTransport as never },
    );

    const res = await service.sendInviteEmail({
      to: 'member@example.com',
      code: 'ID-SMTP-1234',
      role: 'staff',
      expiresAt: '2026-12-20T00:00:00.000Z',
    });

    expect(res.status).toBe('sent');
    expect(res.messageId).toBe('msg-123');
    expect(sendMail).toHaveBeenCalledOnce();
  });
});
