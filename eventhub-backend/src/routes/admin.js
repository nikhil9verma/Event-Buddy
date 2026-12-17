import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { badRequest, notFound } from '../utils/errors.js';
import { toHostRequestResponse, toUserResponse } from '../utils/mappers.js';
import { ok } from '../utils/response.js';
import { nowLocal } from '../utils/time.js';

function parseId(raw, what) {
  if (!/^\d{1,15}$/.test(String(raw))) throw notFound(`${what} not found`);
  return Number(raw);
}

/** SUPER_ADMIN only. */
export function adminRoutes({ db, config, storage }) {
  const router = Router();
  router.use(requireRole('SUPER_ADMIN'));
  const now = () => nowLocal(config.timezone);

  router.get('/host-requests', async (_req, res) => {
    const rows = await db.query(
      `SELECT h.*, u.name AS user_name, u.email AS user_email
       FROM host_requests h JOIN users u ON u.id = h.user_id
       WHERE h.status = 'PENDING' ORDER BY h.requested_at ASC, h.id ASC`,
    );
    ok(res, rows.map(toHostRequestResponse));
  });

  async function review(rawId, decision) {
    return db.tx(async (t) => {
      const request = await t.one('SELECT * FROM host_requests WHERE id = $1 FOR UPDATE', [
        parseId(rawId, 'Request'),
      ]);
      if (!request) throw notFound('Request not found');
      if (request.status !== 'PENDING') throw badRequest('Request has already been reviewed');
      await t.exec('UPDATE host_requests SET status = $1, reviewed_at = $2 WHERE id = $3', [
        decision,
        now(),
        request.id,
      ]);
      if (decision === 'APPROVED') {
        // Only students are promoted; an admin who somehow has a request keeps their role.
        const promoted = await t.one(
          `UPDATE users SET role = 'HOST', updated_at = $1
           WHERE id = $2 AND role = 'STUDENT' RETURNING *`,
          [now(), request.user_id],
        );
        return promoted ?? (await t.one('SELECT * FROM users WHERE id = $1', [request.user_id]));
      }
      return null;
    });
  }

  router.post('/host-requests/:id/approve', async (req, res) => {
    const user = await review(req.params.id, 'APPROVED');
    ok(res, toUserResponse(user), 'Host approved');
  });

  router.post('/host-requests/:id/reject', async (req, res) => {
    await review(req.params.id, 'REJECTED');
    ok(res, null, 'Request rejected');
  });

  router.get('/hosts', async (_req, res) => {
    const rows = await db.query(
      `SELECT * FROM users WHERE role IN ('HOST', 'SUPER_ADMIN') AND deleted = FALSE ORDER BY role DESC, name ASC`,
    );
    ok(res, rows.map(toUserResponse));
  });

  router.post('/users/:id/demote', async (req, res) => {
    const id = parseId(req.params.id, 'User');
    const user = await db.one('SELECT * FROM users WHERE id = $1 AND deleted = FALSE', [id]);
    if (!user) throw notFound('User not found');
    if (user.role === 'SUPER_ADMIN') {
      throw badRequest('Cannot demote a Super Admin. Change Super Admin roles directly in the database.');
    }
    const updated = await db.one(
      `UPDATE users SET role = 'STUDENT', updated_at = $1 WHERE id = $2 RETURNING *`,
      [now(), id],
    );
    ok(res, toUserResponse(updated), 'User demoted to Student');
  });

  // Permanently deletes a user (comments and host requests go with it; their events keep existing without a host).
  router.delete(
    '/users/purge',
    validate(z.object({ email: z.string().trim().toLowerCase().email('Invalid email format') }), 'query'),
    async (req, res) => {
      const { email } = req.valid;
      if (email === req.user.email.toLowerCase()) {
        throw badRequest('Use account deletion to remove your own account.');
      }
      const user = await db.one('DELETE FROM users WHERE email = $1 RETURNING *', [email]);
      if (user?.profile_image_url) await storage.remove(user.profile_image_url);
      ok(res, null, 'User permanently deleted');
    },
  );

  return router;
}
