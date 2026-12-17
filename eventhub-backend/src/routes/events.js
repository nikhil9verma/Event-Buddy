import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { singleImage } from '../middleware/upload.js';
import { badRequest, notFound } from '../utils/errors.js';
import { toCommentResponse, toEventResponse } from '../utils/mappers.js';
import { ok, pageParams, toPage } from '../utils/response.js';
import { addMinutes, normalizeLocalDateTime, nowLocal } from '../utils/time.js';

// ─── Validation ──────────────────────────────────────────────────────────────

const required = (label, max = 255) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const localDateTime = (label) =>
  z
    .string({ error: `${label} is required` })
    .transform((value, ctx) => {
      const normalized = normalizeLocalDateTime(value);
      if (!normalized) {
        ctx.addIssue({ code: 'custom', message: `${label} must look like 2026-12-31T18:30` });
        return z.NEVER;
      }
      return normalized;
    });

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Only http(s) links, so a host can't store a `javascript:` URL behind the Apply button. */
export const applyLinkSchema = z
  .string({ error: 'Apply link is required' })
  .trim()
  .min(1, 'Apply link is required')
  .max(2048, 'Apply link must be at most 2048 characters')
  .refine((value) => {
    try {
      const url = new URL(value);
      return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
    } catch {
      return false;
    }
  }, 'Apply link must be a valid http:// or https:// URL');

const eventSchema = z.object({
  title: required('Title'),
  description: required('Description', 5000),
  eventDate: localDateTime('Event date'),
  eventEndTime: localDateTime('Event end time').nullish(),
  venue: required('Venue'),
  category: required('Category', 100),
  contactEmail: z
    .string()
    .trim()
    .nullish()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || z.string().email().safeParse(v).success, 'Contact email must be a valid email'),
  prizes: optionalText(5000),
  applyLink: applyLinkSchema,
  stages: z
    .array(
      z.object({
        title: required('Stage title'),
        description: optionalText(5000),
        stageDate: localDateTime('Stage date'),
      }),
    )
    .max(50)
    .nullish(),
});

const commentSchema = z.object({
  message: z
    .string({ error: 'Message is required' })
    .trim()
    .min(1, 'Message is required')
    .max(1000, 'Comment must be between 1 and 1000 characters'),
});

function filterDate(value, endOfDay) {
  if (typeof value !== 'string' || !value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return normalizeLocalDateTime(`${value}T${endOfDay ? '23:59:59' : '00:00:00'}`);
  }
  return normalizeLocalDateTime(value);
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// ─── Routes ──────────────────────────────────────────────────────────────────

const EVENT_SELECT = `
  SELECT e.*, u.name AS host_name, u.profile_image_url AS host_image_url
  FROM events e LEFT JOIN users u ON u.id = e.host_id`;

export function eventRoutes({ db, config, email: mailer, storage }) {
  const router = Router();
  const now = () => nowLocal(config.timezone);

  async function withStages(rows) {
    if (!rows.length) return [];
    const stages = await db.query(
      'SELECT * FROM event_stages WHERE event_id = ANY($1) ORDER BY stage_date, id',
      [rows.map((r) => r.id)],
    );
    return rows.map((r) => toEventResponse(r, stages.filter((s) => s.event_id === r.id)));
  }

  async function getEventResponse(id) {
    const row = await db.one(`${EVENT_SELECT} WHERE e.id = $1`, [id]);
    return row ? (await withStages([row]))[0] : null;
  }

  function parseId(raw) {
    if (!/^\d{1,15}$/.test(String(raw))) throw notFound(`Event not found with id: ${raw}`);
    return Number(raw);
  }

  async function findEvent(id) {
    const event = await db.one('SELECT * FROM events WHERE id = $1', [id]);
    if (!event) throw notFound(`Event not found with id: ${id}`);
    return event;
  }

  /** Only the event's host or a SUPER_ADMIN may manage it. Events whose host was deleted: admins only. */
  async function findManagedEvent(rawId, user) {
    const event = await findEvent(parseId(rawId));
    if (user.role !== 'SUPER_ADMIN' && event.host_id !== user.id) {
      throw badRequest('You are not authorized to manage this event');
    }
    return event;
  }

  /** Rules that need more than one field, or the current time. */
  function checkEventRules(body, { isCreate }) {
    const current = now();
    if (body.eventDate <= current) {
      throw badRequest('Validation failed', { eventDate: 'Event date must be in the future' });
    }
    if (body.eventEndTime && body.eventEndTime <= body.eventDate) {
      throw badRequest('Event end time must be after the event start time.');
    }
    if (isCreate) {
      for (const stage of body.stages ?? []) {
        if (stage.stageDate < current) {
          throw badRequest(`Stage '${stage.title}' has a date in the past.`);
        }
      }
    }
    return body.eventEndTime ?? addMinutes(body.eventDate, 120);
  }

  async function insertStages(t, eventId, stages) {
    for (const s of stages ?? []) {
      await t.exec(
        'INSERT INTO event_stages (event_id, title, description, stage_date) VALUES ($1, $2, $3, $4)',
        [eventId, s.title, s.description, s.stageDate],
      );
    }
  }

  // ─── Public: browse ───────────────────────────────────────────────────────

  router.get('/', async (req, res) => {
    const paging = pageParams(req.query, 10);
    const where = [`e.status <> 'SUSPENDED'`];
    const params = [];
    const add = (sql, value) => {
      params.push(value);
      where.push(sql.replace('?', `$${params.length}`));
    };

    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    if (search) add(`e.title ILIKE ? ESCAPE '\\'`, `%${escapeLike(search)}%`);
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    if (category) add('e.category = ?', category);
    const dateFrom = filterDate(req.query.dateFrom, false);
    if (dateFrom) add('e.event_date >= ?', dateFrom);
    const dateTo = filterDate(req.query.dateTo, true);
    if (dateTo) add('e.event_date <= ?', dateTo);

    const whereSql = `WHERE ${where.join(' AND ')}`;
    const total = (await db.one(`SELECT COUNT(*) AS n FROM events e ${whereSql}`, params)).n;
    const rows = await db.query(
      `${EVENT_SELECT} ${whereSql}
       ORDER BY (e.status = 'COMPLETED') ASC, e.created_at DESC, e.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, paging.size, paging.offset],
    );
    ok(res, toPage(await withStages(rows), paging, total));
  });

  // Must come before "/:id".
  router.get('/my-events', requireRole('HOST', 'SUPER_ADMIN'), async (req, res) => {
    const paging = pageParams(req.query, 10);
    const total = (
      await db.one(`SELECT COUNT(*) AS n FROM events WHERE host_id = $1 AND status <> 'SUSPENDED'`, [req.user.id])
    ).n;
    const rows = await db.query(
      `${EVENT_SELECT} WHERE e.host_id = $1 AND e.status <> 'SUSPENDED'
       ORDER BY e.created_at DESC, e.id DESC LIMIT $2 OFFSET $3`,
      [req.user.id, paging.size, paging.offset],
    );
    ok(res, toPage(await withStages(rows), paging, total));
  });

  router.get('/:id', async (req, res) => {
    const id = parseId(req.params.id);
    const event = await getEventResponse(id);
    if (!event) throw notFound(`Event not found with id: ${id}`);
    ok(res, event);
  });

  // ─── Hosts: create & manage ───────────────────────────────────────────────

  router.post('/', requireRole('HOST', 'SUPER_ADMIN'), validate(eventSchema), async (req, res) => {
    const body = req.body;
    const endTime = checkEventRules(body, { isCreate: true });
    const ts = now();
    const id = await db.tx(async (t) => {
      const row = await t.one(
        `INSERT INTO events (title, description, event_date, event_end_time, venue, category,
                             status, host_id, contact_email, prizes, apply_link, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7, $8, $9, $10, $11, $11) RETURNING id`,
        [body.title, body.description, body.eventDate, endTime, body.venue, body.category,
          req.user.id, body.contactEmail, body.prizes, body.applyLink, ts],
      );
      await insertStages(t, row.id, body.stages);
      return row.id;
    });
    const event = await getEventResponse(id);
    mailer.sendEventCreated(req.user, event).catch((err) => console.error('Event-created email failed:', err.message));
    ok(res, event, 'Event created', 201);
  });

  router.put('/:id', requireRole('HOST', 'SUPER_ADMIN'), validate(eventSchema), async (req, res) => {
    const event = await findManagedEvent(req.params.id, req.user);
    if (event.status === 'COMPLETED' || event.status === 'SUSPENDED') {
      throw badRequest('Cannot edit a completed or suspended event');
    }
    const body = req.body;
    const endTime = checkEventRules(body, { isCreate: false });
    await db.tx(async (t) => {
      await t.exec(
        `UPDATE events SET title = $1, description = $2, event_date = $3, event_end_time = $4,
                venue = $5, category = $6, contact_email = $7, prizes = $8, apply_link = $9, updated_at = $10
         WHERE id = $11`,
        [body.title, body.description, body.eventDate, endTime, body.venue, body.category,
          body.contactEmail, body.prizes, body.applyLink, now(), event.id],
      );
      // Stages are replaced only when the request includes them.
      if (Array.isArray(body.stages)) {
        await t.exec('DELETE FROM event_stages WHERE event_id = $1', [event.id]);
        await insertStages(t, event.id, body.stages);
      }
    });
    ok(res, await getEventResponse(event.id), 'Event updated');
  });

  // Soft delete: the event is hidden (SUSPENDED), its comments are kept.
  router.delete('/:id', requireRole('HOST', 'SUPER_ADMIN'), async (req, res) => {
    const event = await findManagedEvent(req.params.id, req.user);
    await db.exec(`UPDATE events SET status = 'SUSPENDED', updated_at = $1 WHERE id = $2`, [now(), event.id]);
    ok(res, null, 'Event deleted successfully');
  });

  for (const [path, column, folder, message] of [
    ['poster', 'poster_url', 'posters', 'Poster uploaded'],
    ['card-image', 'card_image_url', 'cards', 'Card image uploaded'],
  ]) {
    router.post(`/:id/${path}`, requireRole('HOST', 'SUPER_ADMIN'), singleImage, async (req, res) => {
      const event = await findManagedEvent(req.params.id, req.user);
      const url = await storage.upload(req.file, folder);
      await db.exec(`UPDATE events SET ${column} = $1, updated_at = $2 WHERE id = $3`, [url, now(), event.id]);
      if (event[column]) await storage.remove(event[column]);
      ok(res, await getEventResponse(event.id), message);
    });
  }

  // ─── Comments ─────────────────────────────────────────────────────────────

  router.get('/:id/comments', async (req, res) => {
    const id = parseId(req.params.id);
    const paging = pageParams(req.query, 20);
    const total = (await db.one('SELECT COUNT(*) AS n FROM comments WHERE event_id = $1', [id])).n;
    const rows = await db.query(
      `SELECT c.*, u.name AS user_name, u.profile_image_url AS user_image_url
       FROM comments c JOIN users u ON u.id = c.user_id
       WHERE c.event_id = $1 ORDER BY c.created_at DESC, c.id DESC LIMIT $2 OFFSET $3`,
      [id, paging.size, paging.offset],
    );
    ok(res, toPage(rows.map(toCommentResponse), paging, total));
  });

  // Any logged-in user can join the discussion.
  router.post('/:id/comments', requireAuth, validate(commentSchema), async (req, res) => {
    const event = await findEvent(parseId(req.params.id));
    if (event.status === 'SUSPENDED') throw badRequest('Discussion is disabled for suspended events.');
    const row = await db.one(
      'INSERT INTO comments (user_id, event_id, message, created_at) VALUES ($1, $2, $3, $4) RETURNING *',
      [req.user.id, event.id, req.body.message, now()],
    );
    ok(
      res,
      toCommentResponse({ ...row, user_name: req.user.name, user_image_url: req.user.profile_image_url }),
      'Comment added',
      201,
    );
  });

  return router;
}
