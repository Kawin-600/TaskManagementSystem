import express from 'express';
import type { UserRole } from '../src/types/models';
import type { EffectiveInviteStatus } from './inviteCodeStore';
import { InviteError, type InviteCodeService } from './inviteCodeService';

const VALID_STATUSES = new Set<EffectiveInviteStatus>(['pending', 'used', 'revoked', 'expired']);
const GENERIC_ERROR = 'เกิดข้อผิดพลาดของระบบ กรุณาลองใหม่อีกครั้ง';

export function inviteRouter(service: InviteCodeService): express.Router {
  const router = express.Router();
  const json = express.json({ limit: '100kb' });

  const handleError = (error: unknown, res: express.Response) => {
    if (error instanceof InviteError) {
      res.status(error.status).json({ error: error.message });
      return;
    }
    console.error('Invite request failed:', error);
    if (!res.headersSent) {
      res.status(500).json({ error: GENERIC_ERROR });
    }
  };

  router.get('/api/admin/invites', async (req, res) => {
    try {
      const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const status = VALID_STATUSES.has(rawStatus as EffectiveInviteStatus)
        ? (rawStatus as EffectiveInviteStatus)
        : undefined;
      const search = typeof req.query.search === 'string' ? req.query.search : undefined;
      const invites = await service.listInvites({ status, search });
      res.json({
        emailMode: service.emailMode(),
        invites,
      });
    } catch (error) {
      handleError(error, res);
    }
  });

  router.post('/api/admin/invites', (req, res) => {
    json(req, res, (parseError?: unknown) => {
      if (parseError) {
        res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง' });
        return;
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      void service
        .createAndSendInvite({
          email: String(body.email ?? ''),
          role: body.role ? (String(body.role) as UserRole) : undefined,
          expiresInHours:
            body.expiresInHours !== undefined && body.expiresInHours !== ''
              ? Number(body.expiresInHours)
              : undefined,
          note: body.note !== undefined ? String(body.note) : undefined,
          createdBy: body.createdBy !== undefined ? String(body.createdBy) : undefined,
        })
        .then((result) => {
          res.status(201).json(result);
        })
        .catch((error) => handleError(error, res));
    });
  });

  router.post('/api/admin/invites/:code/resend', async (req, res) => {
    try {
      const result = await service.resendInvite(req.params.code);
      res.json(result);
    } catch (error) {
      handleError(error, res);
    }
  });

  router.post('/api/admin/invites/:code/revoke', async (req, res) => {
    try {
      const invite = await service.revokeInvite(req.params.code);
      res.json({ invite });
    } catch (error) {
      handleError(error, res);
    }
  });

  router.get('/api/auth/invites/verify', async (req, res) => {
    try {
      const code = typeof req.query.code === 'string' ? req.query.code : '';
      const email = typeof req.query.email === 'string' ? req.query.email : undefined;
      const result = await service.verifyInvite(code, email);
      res.json(result);
    } catch (error) {
      handleError(error, res);
    }
  });

  return router;
}
