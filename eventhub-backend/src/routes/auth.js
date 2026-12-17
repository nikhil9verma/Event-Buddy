import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { singleImage } from '../middleware/upload.js';
import { AppError, badRequest, notFound } from '../utils/errors.js';
import { toAuthResponse, toHostRequestResponse, toUserResponse } from '../utils/mappers.js';
import { ok } from '../utils/response.js';
import { addMinutes, nowLocal } from '../utils/time.js';

const BCRYPT_ROUNDS = 10;
// Compared against when the email is unknown, so login takes the same time either way.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

const email = z.string().trim().toLowerCase().email('Invalid email format').max(255);
const password = z.string().min(8, 'Password must be at least 8 characters').max(128);
const name = z.string().trim().min(2, 'Name must be between 2 and 100 characters').max(100, 'Name must be between 2 and 100 characters');
const nonBlank = (label) => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`);

const schemas = {
  register: z.object({ name, course: nonBlank('Course'), batch: nonBlank('Batch'), email, password }),
  login: z.object({ email, password: nonBlank('Password') }),
  emailAndOtp: z.object({ email, otp: nonBlank('OTP') }),
  emailOnly: z.object({ email }),
  reset: z.object({ email, otp: nonBlank('OTP'), newPassword: password }),
  updateProfile: z.object({ name, course: nonBlank('Course'), batch: nonBlank('Batch') }),
  requestEmailChange: z.object({ newEmail: email }),
  verifyEmailChange: z.object({ newEmail: email, otp: nonBlank('OTP') }),
  changePassword: z.object({ currentPassword: nonBlank('Current password'), newPassword: password }),
};

export function authRoutes({ db, config, tokens, otp, email: mailer, storage, limits }) {
  const router = Router();
  const now = () => nowLocal(config.timezone);

  const findActiveUserByEmail = (address) =>
    db.one('SELECT * FROM users WHERE email = $1 AND deleted = FALSE', [address]);

  async function sendOrFail(promise) {
    try {
      await promise;
    } catch (err) {
      console.error('Email sending failed:', err.message);
      throw new AppError(502, 'Unable to send email right now. Please try again.');
    }
  }

  // ─── Sign-up ───────────────────────────────────────────────────────────────

  router.post('/register', limits.auth, validate(schemas.register), async (req, res) => {
    const { name: userName, course, batch, email: address, password: plain } = req.body;
    if (await db.one('SELECT 1 FROM users WHERE email = $1', [address])) {
      throw badRequest('Email is already registered');
    }
    const code = await otp.issue({
      purpose: 'REGISTER',
      email: address,
      ttlMinutes: 15,
      payload: { name: userName, course, batch, passwordHash: await bcrypt.hash(plain, BCRYPT_ROUNDS) },
    });
    await sendOrFail(mailer.sendRegistrationOtp(address, code));
    ok(res, 'OTP sent to your email. Verify to complete registration.', 'Registration initiated', 201);
  });

  router.post('/verify-registration', limits.otp, validate(schemas.emailAndOtp, 'query'), async (req, res) => {
    const { email: address, otp: code } = req.valid;
    const row = await otp.consume({ purpose: 'REGISTER', email: address, code });
    if (await db.one('SELECT 1 FROM users WHERE email = $1', [address])) {
      throw badRequest('Email is already registered');
    }
    const { name: userName, course, batch, passwordHash } = row.payload;
    const ts = now();
    const user = await db.one(
      `INSERT INTO users (name, email, password, role, course, batch, created_at, updated_at)
       VALUES ($1, $2, $3, 'STUDENT', $4, $5, $6, $6) RETURNING *`,
      [userName, address, passwordHash, course, batch, ts],
    );
    ok(res, toAuthResponse(user, tokens.sign(user.email)), 'Registration complete!');
  });

  // ─── Login & token refresh ────────────────────────────────────────────────

  router.post('/login', limits.auth, validate(schemas.login), async (req, res) => {
    const user = await findActiveUserByEmail(req.body.email);
    const matches = await bcrypt.compare(req.body.password, user?.password ?? DUMMY_HASH);
    // 400, not 401: the frontend treats 401 as an expired session and redirects.
    if (!user || !matches) throw badRequest('Invalid email or password');
    ok(res, toAuthResponse(user, tokens.sign(user.email)), 'Login successful');
  });

  router.post('/refresh', async (req, res) => {
    if (!req.user) throw badRequest('Invalid or expired token');
    ok(res, tokens.sign(req.user.email), 'Token refreshed');
  });

  // ─── Forgot password ──────────────────────────────────────────────────────

  router.post('/forgot-password', limits.otp, validate(schemas.emailOnly, 'query'), async (req, res) => {
    const address = req.valid.email;
    // Same answer whether or not the account exists, so emails can't be probed.
    if (await findActiveUserByEmail(address)) {
      const code = await otp.issue({ purpose: 'RESET_PASSWORD', email: address, ttlMinutes: 10 });
      await sendOrFail(mailer.sendPasswordResetOtp(address, code));
    }
    ok(res, 'If an account exists for this email, a password reset code has been sent.');
  });

  router.post('/reset-password', limits.otp, validate(schemas.reset, 'query'), async (req, res) => {
    const { email: address, otp: code, newPassword } = req.valid;
    await otp.consume({ purpose: 'RESET_PASSWORD', email: address, code });
    const user = await findActiveUserByEmail(address);
    if (!user) throw notFound('User not found');
    await db.exec('UPDATE users SET password = $1, updated_at = $2 WHERE id = $3', [
      await bcrypt.hash(newPassword, BCRYPT_ROUNDS),
      now(),
      user.id,
    ]);
    ok(res, null, 'Password reset successful');
  });

  // ─── Profile (logged in) ──────────────────────────────────────────────────

  router.get('/profile', requireAuth, (req, res) => {
    ok(res, toUserResponse(req.user));
  });

  router.patch('/profile', requireAuth, validate(schemas.updateProfile), async (req, res) => {
    const user = await db.one(
      `UPDATE users SET name = $1, course = $2, batch = $3, updated_at = $4 WHERE id = $5 RETURNING *`,
      [req.body.name, req.body.course, req.body.batch, now(), req.user.id],
    );
    ok(res, toAuthResponse(user, tokens.sign(user.email)), 'Profile updated');
  });

  router.post('/profile/email/request', requireAuth, limits.otp, validate(schemas.requestEmailChange), async (req, res) => {
    const { newEmail } = req.body;
    if (newEmail === req.user.email.toLowerCase()) {
      throw badRequest('This is already your current email address.');
    }
    if (await db.one('SELECT 1 FROM users WHERE email = $1', [newEmail])) {
      throw badRequest('This email is already in use by another account.');
    }
    const code = await otp.issue({ purpose: 'EMAIL_CHANGE', email: newEmail, userId: req.user.id, ttlMinutes: 15 });
    await sendOrFail(mailer.sendEmailChangeOtp(newEmail, code));
    ok(res, 'OTP sent to your new email address. Please verify to complete the change.');
  });

  router.post('/profile/email/verify', requireAuth, limits.otp, validate(schemas.verifyEmailChange), async (req, res) => {
    const { newEmail, otp: code } = req.body;
    await otp.consume({ purpose: 'EMAIL_CHANGE', email: newEmail, code, userId: req.user.id });
    if (await db.one('SELECT 1 FROM users WHERE email = $1', [newEmail])) {
      throw badRequest('This email is already in use by another account.');
    }
    const user = await db.one('UPDATE users SET email = $1, updated_at = $2 WHERE id = $3 RETURNING *', [
      newEmail,
      now(),
      req.user.id,
    ]);
    ok(res, toAuthResponse(user, tokens.sign(user.email)), 'Email successfully updated');
  });

  router.post('/password', requireAuth, validate(schemas.changePassword), async (req, res) => {
    if (!(await bcrypt.compare(req.body.currentPassword, req.user.password))) {
      throw badRequest('Current password is incorrect');
    }
    await db.exec('UPDATE users SET password = $1, updated_at = $2 WHERE id = $3', [
      await bcrypt.hash(req.body.newPassword, BCRYPT_ROUNDS),
      now(),
      req.user.id,
    ]);
    ok(res, null, 'Password changed successfully');
  });

  router.post('/avatar', requireAuth, singleImage, async (req, res) => {
    const url = await storage.upload(req.file, 'avatars');
    const old = req.user.profile_image_url;
    await db.exec('UPDATE users SET profile_image_url = $1, updated_at = $2 WHERE id = $3', [url, now(), req.user.id]);
    if (old) await storage.remove(old);
    ok(res, url, 'Avatar uploaded');
  });

  // ─── Host role request ────────────────────────────────────────────────────

  router.post('/apply-host', requireAuth, async (req, res) => {
    const user = req.user;
    if (user.role === 'HOST' || user.role === 'SUPER_ADMIN') {
      throw badRequest('You are already a host or admin');
    }
    const latest = await db.one(
      'SELECT * FROM host_requests WHERE user_id = $1 ORDER BY requested_at DESC, id DESC LIMIT 1',
      [user.id],
    );
    if (latest?.status === 'PENDING') {
      throw badRequest('You already have a pending host request');
    }
    if (latest?.status === 'REJECTED' && latest.reviewed_at && addMinutes(latest.reviewed_at, 60) > now()) {
      throw badRequest('Your previous request was recently rejected. Please wait 1 hour before reapplying.');
    }
    const reason = typeof req.query.reason === 'string' ? req.query.reason.slice(0, 1000) : null;
    const created = await db.one(
      `INSERT INTO host_requests (user_id, reason, requested_at) VALUES ($1, $2, $3) RETURNING *`,
      [user.id, reason, now()],
    );
    ok(
      res,
      toHostRequestResponse({ ...created, user_name: user.name, user_email: user.email }),
      'Host request submitted! Awaiting admin approval.',
    );
  });

  // ─── Account deletion ─────────────────────────────────────────────────────

  router.delete('/account', requireAuth, async (req, res) => {
    const user = req.user;
    await db.tx(async (t) => {
      // Hide this user's live events; the rows stay for history with host_id cleared.
      await t.exec(
        `UPDATE events SET status = 'SUSPENDED', updated_at = $2 WHERE host_id = $1 AND status = 'ACTIVE'`,
        [user.id, now()],
      );
      // Comments, host requests and OTP codes are removed by ON DELETE CASCADE;
      // events.host_id becomes NULL by ON DELETE SET NULL.
      await t.exec('DELETE FROM users WHERE id = $1', [user.id]);
    });
    if (user.profile_image_url) await storage.remove(user.profile_image_url);
    ok(res, null, 'Account deleted successfully');
  });

  return router;
}
