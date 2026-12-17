import cron from 'node-cron';
import { nowLocal } from '../utils/time.js';

/** Marks ACTIVE events whose end time has passed as COMPLETED. Returns how many changed. */
export async function markFinishedEventsCompleted(db, config) {
  const now = nowLocal(config.timezone);
  return db.exec(
    `UPDATE events SET status = 'COMPLETED', updated_at = $1 WHERE status = 'ACTIVE' AND event_end_time < $1`,
    [now],
  );
}

/** Starts background jobs. Returns a function that stops them. */
export function startScheduler({ db, config, otp }, log = console) {
  const run = (name, fn) => async () => {
    try {
      const changed = await fn();
      if (changed) log.info(`[job] ${name}: ${changed} row(s) updated`);
    } catch (err) {
      log.error(`[job] ${name} failed:`, err);
    }
  };

  const complete = run('mark finished events completed', () => markFinishedEventsCompleted(db, config));
  const cleanOtps = run('delete expired OTP codes', () => otp.deleteExpired());

  const tasks = [
    cron.schedule('*/15 * * * *', complete, { timezone: config.timezone }), // every 15 minutes
    cron.schedule('0 3 * * *', cleanOtps, { timezone: config.timezone }), // daily at 03:00
  ];
  complete(); // catch up right away after a restart

  return () => tasks.forEach((t) => t.stop());
}
