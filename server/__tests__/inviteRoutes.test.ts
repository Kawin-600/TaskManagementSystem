import express from 'express';
import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { createEmailService, emailConfigFromEnv } from '../emailService';
import { createMemoryInviteStore } from './helpers/memoryInviteStore';
import { createInviteCodeService } from '../inviteCodeService';
import { inviteRouter } from '../inviteRoutes';


describe('inviteRoutes', () => {
  it('supports create, list, verify, resend, and revoke over HTTP', async () => {
    const service = createInviteCodeService({
      store: createMemoryInviteStore(),
      emailService: createEmailService(emailConfigFromEnv({ EMAIL_MODE: 'mock' })),
    });
    const app = express();
    app.use(inviteRouter({ inviteService: service }));

    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    const baseUrl = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;

    try {
      const createRes = await fetch(`${baseUrl}/api/admin/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'new@example.com', role: 'staff', expiresInHours: 24 }),
      });
      expect(createRes.status).toBe(201);
      const created = (await createRes.json()) as { invite: { code: string; email: string } };
      expect(created.invite.email).toBe('new@example.com');

      const verifyRes = await fetch(
        `${baseUrl}/api/auth/invites/verify?code=${encodeURIComponent(created.invite.code)}`,
      );
      expect(verifyRes.status).toBe(200);
      const verified = (await verifyRes.json()) as { valid: boolean; email: string };
      expect(verified.valid).toBe(true);
      expect(verified.email).toBe('new@example.com');

      const listRes = await fetch(`${baseUrl}/api/admin/invites`);
      expect(listRes.status).toBe(200);
      const listed = (await listRes.json()) as { emailMode: string; invites: unknown[] };
      expect(listed.emailMode).toBe('mock');
      expect(listed.invites).toHaveLength(1);

      const resendRes = await fetch(
        `${baseUrl}/api/admin/invites/${encodeURIComponent(created.invite.code)}/resend`,
        { method: 'POST' },
      );
      expect(resendRes.status).toBe(200);

      const revokeRes = await fetch(
        `${baseUrl}/api/admin/invites/${encodeURIComponent(created.invite.code)}/revoke`,
        { method: 'POST' },
      );
      expect(revokeRes.status).toBe(200);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
