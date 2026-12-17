import { rateLimit } from 'express-rate-limit';
import { fail } from '../utils/response.js';

function limiter(enabled, windowMs, limit) {
  if (!enabled) return (_req, _res, next) => next();
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => fail(res, 429, 'Too many requests. Please try again later.'),
  });
}

export function createRateLimits(config) {
  const on = config.rateLimit.enabled;
  return {
    /** Everything under /api. */
    general: limiter(on, 60 * 1000, 300),
    /** Login and sign-up. */
    auth: limiter(on, 15 * 60 * 1000, 20),
    /** Anything that sends or checks a one-time code. */
    otp: limiter(on, 15 * 60 * 1000, 10),
  };
}
