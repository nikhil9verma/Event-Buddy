import { badRequest } from '../utils/errors.js';

/**
 * Validates req.body (or req.query) with a zod schema and replaces it with the parsed value.
 * Errors use the old Spring shape: 400 { message: "Validation failed", data: { field: message } }.
 */
export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      const errors = {};
      for (const issue of result.error.issues) {
        const field = issue.path.length ? issue.path.join('.') : source;
        if (!errors[field]) errors[field] = issue.message;
      }
      return next(badRequest('Validation failed', errors));
    }
    if (source === 'body') req.body = result.data;
    else req.valid = result.data;
    next();
  };
}
