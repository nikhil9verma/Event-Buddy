import jwt from 'jsonwebtoken';

export function createTokenService(config) {
  const options = { algorithm: 'HS256' };
  return {
    /** Signs a token whose subject is the user's email (same as the Spring version). */
    sign(email) {
      return jwt.sign({}, config.jwtSecret, {
        ...options,
        subject: email,
        expiresIn: Math.floor(config.jwtExpirationMs / 1000),
      });
    },
    /** Returns the email in a valid token, or null. */
    verify(token) {
      try {
        const payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
        return typeof payload.sub === 'string' ? payload.sub : null;
      } catch {
        return null;
      }
    },
  };
}
