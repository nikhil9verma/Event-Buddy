import 'dotenv/config';

function bool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function list(value) {
  return (value || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** Reads configuration from the environment. Throws if a required value is missing. */
export function loadConfig(env = process.env) {
  const config = {
    port: int(env.PORT, 5000),
    nodeEnv: env.NODE_ENV || 'development',
    databaseUrl: env.DATABASE_URL,
    databaseSsl: bool(env.DATABASE_SSL, false),
    jwtSecret: env.JWT_SECRET,
    jwtExpirationMs: int(env.JWT_EXPIRATION_MS, 2_400_000),
    frontendUrl: (env.FRONTEND_URL || '').trim(),
    timezone: env.APP_TIMEZONE || 'Asia/Kolkata',
    cloudinary: {
      cloudName: env.CLOUDINARY_CLOUD_NAME,
      apiKey: env.CLOUDINARY_API_KEY,
      apiSecret: env.CLOUDINARY_API_SECRET,
    },
    mail: {
      username: env.MAIL_USERNAME,
      password: env.MAIL_PASSWORD,
      from: env.MAIL_FROM || (env.MAIL_USERNAME ? `Event Buddy <${env.MAIL_USERNAME}>` : 'Event Buddy <no-reply@localhost>'),
    },
    superAdmin: {
      emails: list(env.SUPER_ADMIN_EMAILS),
      password: env.SUPER_ADMIN_PASSWORD,
    },
    rateLimit: {
      enabled: bool(env.RATE_LIMIT_ENABLED, true),
    },
  };

  const missing = [];
  if (!config.databaseUrl) missing.push('DATABASE_URL');
  if (!config.jwtSecret) missing.push('JWT_SECRET');
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
  if (config.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters long');
  }
  return config;
}
