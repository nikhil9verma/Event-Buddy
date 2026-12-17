// Same envelope as the old Spring ApiResponse: { success, message?, data?, timestamp }.

export function ok(res, data, message, status = 200) {
  const body = { success: true };
  if (message) body.message = message;
  if (data !== undefined && data !== null) body.data = data;
  body.timestamp = new Date().toISOString();
  return res.status(status).json(body);
}

export function fail(res, status, message, data) {
  const body = { success: false, message };
  if (data !== undefined && data !== null) body.data = data;
  body.timestamp = new Date().toISOString();
  return res.status(status).json(body);
}

/** Reads ?page & ?size with sane bounds. */
export function pageParams(query, defaultSize = 10) {
  const page = Math.max(0, Number.parseInt(query.page, 10) || 0);
  const rawSize = Number.parseInt(query.size, 10);
  const size = Math.min(100, Math.max(1, Number.isFinite(rawSize) ? rawSize : defaultSize));
  return { page, size, offset: page * size };
}

/**
 * Page shape the frontend understands: Spring's "via DTO" layout
 * ({ content, page: {...} }) plus the flat fields older pages read.
 */
export function toPage(content, { page, size }, totalElements) {
  const totalPages = size > 0 ? Math.ceil(totalElements / size) : 0;
  return {
    content,
    page: { size, number: page, totalElements, totalPages },
    totalElements,
    totalPages,
    number: page,
    size,
    first: page === 0,
    last: page >= totalPages - 1,
  };
}
