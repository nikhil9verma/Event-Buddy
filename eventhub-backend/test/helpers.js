import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDb, createPool } from '../src/db.js';
import { runMigrations } from '../src/migrate.js';
import { seedSuperAdmins } from '../src/seed.js';
import { addMinutes, nowLocal } from '../src/utils/time.js';

export const ADMIN_EMAIL = 'admin@test.local';
export const ADMIN_PASSWORD = 'admin-password-123';

const quiet = { info() {}, warn() {}, error() {} };

/**
 * Fresh app + empty database for one test file.
 * Uses TEST_DATABASE_URL (default: local Postgres on port 5433). The database is wiped.
 */
export async function setup({ rateLimit = false } = {}) {
  const config = loadConfig({
    DATABASE_URL: process.env.TEST_DATABASE_URL || 'postgres://postgres@127.0.0.1:5433/eventbuddy_test',
    JWT_SECRET: 'test-secret-that-is-at-least-32-characters-long',
    NODE_ENV: 'test',
    APP_TIMEZONE: 'Asia/Kolkata',
    SUPER_ADMIN_EMAILS: ADMIN_EMAIL,
    SUPER_ADMIN_PASSWORD: ADMIN_PASSWORD,
    RATE_LIMIT_ENABLED: rateLimit ? 'true' : 'false',
  });
  const db = createDb(createPool(config));
  await db.exec('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await runMigrations(db, quiet);
  await seedSuperAdmins(db, config, quiet);

  // Fake email: remembers the last code sent to each address instead of sending.
  const sent = [];
  const email = {
    configured: true,
    sent,
    lastCode: (to) => [...sent].reverse().find((m) => m.to === to)?.code,
    async sendRegistrationOtp(to, code) { sent.push({ to, code, kind: 'register' }); },
    async sendPasswordResetOtp(to, code) { sent.push({ to, code, kind: 'reset' }); },
    async sendEmailChangeOtp(to, code) { sent.push({ to, code, kind: 'email-change' }); },
    async sendEventCreated(host, event) { sent.push({ to: host.email, kind: 'event-created', title: event.title }); },
  };
  // Fake storage: returns predictable URLs.
  let uploads = 0;
  const storage = {
    configured: true,
    removed: [],
    async upload(_file, folder) { uploads += 1; return `https://img.test/eventhub/${folder}/img${uploads}.png`; },
    async remove(url) { storage.removed.push(url); },
  };

  const { app } = createApp({ config, db, services: { email, storage }, log: quiet });
  const api = request(app);

  async function signUp(name, address, password = 'password123') {
    await api.post('/api/auth/register').send({ name, email: address, password, course: 'B.Tech', batch: '2025' }).expect(201);
    const res = await api
      .post(`/api/auth/verify-registration?email=${encodeURIComponent(address)}&otp=${email.lastCode(address)}`)
      .expect(200);
    return res.body.data; // AuthResponse
  }

  async function login(address, password) {
    const res = await api.post('/api/auth/login').send({ email: address, password }).expect(200);
    return res.body.data.token;
  }

  /** Signs up a student, has them apply for host, and approves it. Returns a HOST token. */
  async function makeHost(name, address) {
    const student = await signUp(name, address);
    await api.post('/api/auth/apply-host').set(auth(student.token)).expect(200);
    const adminToken = await login(ADMIN_EMAIL, ADMIN_PASSWORD);
    const pending = await api.get('/api/admin/host-requests').set(auth(adminToken)).expect(200);
    const reqId = pending.body.data.find((r) => r.userEmail === address).id;
    await api.post(`/api/admin/host-requests/${reqId}/approve`).set(auth(adminToken)).expect(200);
    return { token: await login(address, 'password123'), userId: student.userId };
  }

  return {
    api,
    db,
    config,
    email,
    storage,
    signUp,
    login,
    makeHost,
    close: () => db.end(),
    /** "YYYY-MM-DDTHH:mm:ss" this many days from now (app time zone). */
    inDays: (days) => addMinutes(nowLocal(config.timezone), Math.round(days * 24 * 60)),
  };
}

export const auth = (token) => ({ Authorization: `Bearer ${token}` });

export function eventBody(ctx, overrides = {}) {
  return {
    title: 'Campus Hackathon 2027',
    description: 'A 24 hour hackathon for every student on campus.',
    eventDate: ctx.inDays(10).slice(0, 16),
    eventEndTime: ctx.inDays(11).slice(0, 16),
    venue: 'Main Auditorium',
    category: 'Technology',
    contactEmail: 'host@campus.test',
    prizes: 'Trophies',
    applyLink: 'https://forms.example.com/hackathon',
    stages: [{ title: 'Round 1', description: 'Online quiz', stageDate: ctx.inDays(5).slice(0, 16) }],
    ...overrides,
  };
}
