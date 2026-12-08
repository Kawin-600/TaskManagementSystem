import express from 'express';
import { InviteError, type InviteCodeService } from './inviteCodeService';

export interface InviteRoutesDeps {
  inviteService: InviteCodeService;
}

const GENERIC_ERROR = 'เกิดข้อผิดพลาดของระบบ กรุณาลองใหม่อีกครั้ง';

export function inviteRouter(deps: InviteRoutesDeps): express.Router {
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

  router.get('/api/admin/invites', (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    deps.inviteService
      .listInvites({ status, search })
      .then((invites) => {
        res.json({
          emailMode: deps.inviteService.getEmailMode(),
          invites,
        });
      })
      .catch((err) => handleError(err, res));
  });

  router.post('/api/admin/invites', (req, res) => {
    json(req, res, (parseError?: unknown) => {
      if (parseError) {
        res.status(400).json({ error: 'ข้อมูลไม่ถูกต้อง' });
        return;
      }
      const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
      deps.inviteService
        .createAndSendInvite({
          email: String(b.email ?? ''),
          role: b.role != null ? String(b.role) : undefined,
          expiresInHours: b.expiresInHours != null ? Number(b.expiresInHours) : undefined,
          note: b.note != null ? String(b.note) : undefined,
          createdBy: b.createdBy != null ? String(b.createdBy) : undefined,
        })
        .then((result) => {
          res.status(201).json(result);
        })
        .catch((err) => handleError(err, res));
    });
  });

  router.post('/api/admin/invites/:code/resend', (req, res) => {
    deps.inviteService
      .resendInvite(req.params.code)
      .then((result) => res.json(result))
      .catch((err) => handleError(err, res));
  });

  router.post('/api/admin/invites/:code/revoke', (req, res) => {
    deps.inviteService
      .revokeInvite(req.params.code)
      .then((invite) => res.json({ invite }))
      .catch((err) => handleError(err, res));
  });

  router.delete('/api/admin/invites/:code', (req, res) => {
    deps.inviteService
      .deleteInvite(req.params.code)
      .then(() => res.json({ deleted: true }))
      .catch((err) => handleError(err, res));
  });

  router.get('/api/auth/invites/verify', (req, res) => {
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const email = typeof req.query.email === 'string' ? req.query.email : undefined;
    deps.inviteService
      .verifyInvite(code, email)
      .then((result) => {
        res.json(result);
      })
      .catch((err) => handleError(err, res));
  });

  return router;
}
