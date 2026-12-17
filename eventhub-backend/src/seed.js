import bcrypt from 'bcryptjs';
import { nowLocal } from './utils/time.js';

/**
 * Creates SUPER_ADMIN accounts listed in SUPER_ADMIN_EMAILS, using SUPER_ADMIN_PASSWORD.
 * Does nothing unless both are set. Existing accounts are promoted, never overwritten.
 */
export async function seedSuperAdmins(db, config, log = console) {
  const { emails, password } = config.superAdmin;
  if (!emails.length) return;
  if (!password || password.length < 12) {
    log.warn('SUPER_ADMIN_EMAILS is set but SUPER_ADMIN_PASSWORD is missing or shorter than 12 characters; skipping admin seeding');
    return;
  }
  const hash = await bcrypt.hash(password, 10);
  for (const email of emails) {
    const ts = nowLocal(config.timezone);
    const created = await db.one(
      `INSERT INTO users (name, email, password, role, created_at, updated_at)
       VALUES ($1, $2, $3, 'SUPER_ADMIN', $4, $4)
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      ['Administrator', email, hash, ts],
    );
    if (created) {
      log.info(`Seeded SUPER_ADMIN ${email}`);
    } else {
      const promoted = await db.exec(
        `UPDATE users SET role = 'SUPER_ADMIN', updated_at = $2 WHERE email = $1 AND role <> 'SUPER_ADMIN'`,
        [email, ts],
      );
      if (promoted) log.info(`Promoted existing user ${email} to SUPER_ADMIN`);
    }
  }
}
