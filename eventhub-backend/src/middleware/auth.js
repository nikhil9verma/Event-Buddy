import { forbidden, unauthorized } from '../utils/errors.js';

function bearerToken(req) {
  const header = req.get('authorization');
  return header && header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

/**
 * Reads the JWT if one is sent and loads the user into req.user.
 * Never rejects: public routes still work, protected ones use requireAuth.
 */
export function loadUser({ db, tokens }) {
  return async (req, _res, next) => {
    req.user = null;
    req.token = bearerToken(req);
    if (!req.token) return next();
    const email = tokens.verify(req.token);
    if (!email) return next();
    req.user = await db.one('SELECT * FROM users WHERE email = $1 AND deleted = FALSE', [email]);
    next();
  };
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}
