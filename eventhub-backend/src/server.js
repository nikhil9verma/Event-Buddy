import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb, createPool } from './db.js';
import { startScheduler } from './jobs/scheduler.js';
import { runMigrations } from './migrate.js';
import { seedSuperAdmins } from './seed.js';

const config = loadConfig();
const db = createDb(createPool(config));

await runMigrations(db);
await seedSuperAdmins(db, config);

const { app, deps } = createApp({ config, db });
const stopJobs = startScheduler(deps);

if (!deps.email.configured) console.warn('MAIL_USERNAME / MAIL_PASSWORD not set: emails will only be logged');
if (!deps.storage.configured) console.warn('Cloudinary not configured: image uploads are disabled');

const server = app.listen(config.port, () => {
  console.info(`Event Buddy API listening on http://localhost:${config.port}/api`);
});

async function shutdown(signal) {
  console.info(`${signal} received, shutting down`);
  stopJobs();
  server.close(async () => {
    await db.end();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
