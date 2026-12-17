import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { badRequest } from '../utils/errors.js';
import { addMinutes, nowLocal } from '../utils/time.js';

export const MAX_OTP_ATTEMPTS = 5;

function hash(code) {
  return createHash('sha256').update(code).digest('hex');
}

function sameHash(a, b) {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * One-time codes. Each code belongs to one purpose (REGISTER, RESET_PASSWORD,
 * EMAIL_CHANGE) and one email, is stored only as a hash, expires, and is
 * locked after MAX_OTP_ATTEMPTS wrong guesses.
 */
export function createOtpService(db, config) {
  return {
    /** Replaces any earlier code for this purpose + email and returns the new plain code. */
    async issue({ purpose, email, userId = null, payload = null, ttlMinutes }, runner = db) {
      const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const now = nowLocal(config.timezone);
      await runner.exec('DELETE FROM otp_codes WHERE purpose = $1 AND email = $2', [purpose, email]);
      await runner.exec(
        `INSERT INTO otp_codes (purpose, email, user_id, code_hash, payload, expires_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [purpose, email, userId, hash(code), payload, addMinutes(now, ttlMinutes), now],
      );
      return code;
    },

    /**
     * Checks a code. On success the code is deleted and its row returned.
     * Wrong codes count towards the attempt limit; nothing is consumed on failure.
     */
    async consume({ purpose, email, code, userId }) {
      const row = await db.one(
        'SELECT * FROM otp_codes WHERE purpose = $1 AND email = $2 ORDER BY id DESC LIMIT 1',
        [purpose, email],
      );
      if (!row) throw badRequest('Invalid or expired OTP');
      if (userId !== undefined && row.user_id !== userId) throw badRequest('Invalid or expired OTP');
      if (row.expires_at < nowLocal(config.timezone)) {
        await db.exec('DELETE FROM otp_codes WHERE id = $1', [row.id]);
        throw badRequest('OTP has expired. Please request a new one.');
      }
      if (row.attempts >= MAX_OTP_ATTEMPTS) {
        throw badRequest('Too many incorrect attempts. Please request a new OTP.');
      }
      if (typeof code !== 'string' || !/^\d{6}$/.test(code) || !sameHash(hash(code), row.code_hash)) {
        await db.exec('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [row.id]);
        throw badRequest('Invalid or expired OTP');
      }
      await db.exec('DELETE FROM otp_codes WHERE id = $1', [row.id]);
      return row;
    },

    async deleteExpired() {
      return db.exec('DELETE FROM otp_codes WHERE expires_at < $1', [nowLocal(config.timezone)]);
    },
  };
}
