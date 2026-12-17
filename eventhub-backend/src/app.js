import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { loadUser } from './middleware/auth.js';
import { createErrorHandler, notFoundHandler } from './middleware/errors.js';
import { createRateLimits } from './middleware/rateLimits.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { eventRoutes } from './routes/events.js';
import { createEmailService } from './services/email.js';
import { createOtpService } from './services/otp.js';
import { createStorageService } from './services/storage.js';
import { createTokenService } from './services/tokens.js';
import { ok } from './utils/response.js';

/**
 * Builds the Express app. Services can be overridden (tests pass fakes for email/storage).
 * Everything is served under /api, like the old Spring context path.
 */
export function createApp({ config, db, services = {}, log = console }) {
  const deps = {
    config,
    db,
    tokens: services.tokens ?? createTokenService(config),
    otp: services.otp ?? createOtpService(db, config),
    email: services.email ?? createEmailService(config, log),
    storage: services.storage ?? createStorageService(config, log),
    limits: createRateLimits(config),
  };

  const app = express();
  app.disable('x-powered-by');
  // Render / Vercel sit in front of the app; trust one proxy hop for client IPs (rate limits).
  app.set('trust proxy', 1);
  app.use(helmet());

  const origins = [config.frontendUrl, 'http://localhost:5173', 'http://127.0.0.1:5173'].filter(Boolean);
  app.use(
    cors({
      origin: origins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  const api = express.Router();
  api.use(deps.limits.general);

  const health = async (_req, res) => {
    await db.one('SELECT 1');
    res.json({ status: 'UP' });
  };
  api.get('/health', health);
  api.get('/actuator/health', health); // same path the Spring app exposed

  api.use(loadUser(deps));
  api.use('/auth', authRoutes(deps));
  api.use('/events', eventRoutes(deps));
  api.use('/admin', adminRoutes(deps));
  api.get('/', (_req, res) => ok(res, { name: 'Event Buddy API' }));

  app.use('/api', api);
  app.use(notFoundHandler);
  app.use(createErrorHandler(log));
  return { app, deps };
}
