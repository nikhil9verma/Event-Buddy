import { AppError } from '../utils/errors.js';
import { fail } from '../utils/response.js';

export function notFoundHandler(req, res) {
  fail(res, 404, `No endpoint ${req.method} ${req.originalUrl}`);
}

export function createErrorHandler(log = console) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, _next) => {
    if (err instanceof AppError) {
      return fail(res, err.status, err.message, err.data);
    }
    // Malformed JSON body
    if (err?.type === 'entity.parse.failed') {
      return fail(res, 400, 'Malformed request payload');
    }
    if (err?.type === 'entity.too.large') {
      return fail(res, 413, 'Request body is too large');
    }
    // Unique-constraint race (e.g. two sign-ups with the same email at once)
    if (err?.code === '23505') {
      return fail(res, 400, 'This record already exists');
    }
    log.error(`Unexpected error on ${req.method} ${req.originalUrl}:`, err);
    return fail(res, 500, 'An unexpected error occurred. Please try again later.');
  };
}
