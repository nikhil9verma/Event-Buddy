export class AppError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/** 400: a business rule was broken (same as Spring's BusinessException). */
export const badRequest = (message, data) => new AppError(400, message, data);
export const unauthorized = (message = 'Authentication required') => new AppError(401, message);
export const forbidden = (message = 'Access denied: insufficient permissions') => new AppError(403, message);
export const notFound = (message = 'Resource not found') => new AppError(404, message);
export const serviceUnavailable = (message) => new AppError(503, message);
