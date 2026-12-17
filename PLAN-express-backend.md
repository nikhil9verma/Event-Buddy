# Plan: rewrite the backend in Node.js + Express

**Scope:** Only the Event-Buddy repo, on branch `claude/intelligent-maxwell-64z792`. Event_Hub is not touched.

**Builds on:** `PLAN-remove-event-registration.md`. The new backend is the slimmed-down version from that plan: no event registration, plus a host-managed **Apply link**. Porting the registration code to Node only to delete it would be wasted work.

**Goal:** Replace the Spring Boot app in `eventhub-backend/` with a Node.js + Express app. It keeps the **same URLs and JSON shapes**, so the React frontend only needs the changes from the registration plan.

---

## 1. Tech stack

| Concern | Spring (old) | Node (new) |
|---|---|---|
| Runtime | Java 21, Spring Boot 4 | Node.js 20+ (ES modules, plain JavaScript) |
| HTTP | Spring MVC | **Express 5** (async errors handled natively) |
| Database | JPA/Hibernate, `ddl-auto=update` | **`pg`** (node-postgres) with plain SQL and numbered **SQL migration files** |
| Validation | Bean Validation (`@NotBlank`, …) | **zod** |
| Auth | Spring Security + jjwt | **jsonwebtoken** (HS256) + **bcryptjs** (reads the existing BCrypt hashes) |
| Uploads | Cloudinary Java SDK | **multer** (in memory, 10 MB) + **cloudinary** |
| Email | JavaMailSender (Gmail SMTP) | **nodemailer** (same Gmail SMTP settings) |
| Scheduled jobs | `@Scheduled` | **node-cron** |
| Security headers / CORS | Spring CORS config | **helmet** + **cors** |
| Rate limiting | Bucket4j (installed, never used) | **express-rate-limit** (actually used) |
| Config | `application.properties` | environment variables (+ **dotenv** locally) |
| Tests | 1 `contextLoads` test | **node:test** + **supertest** against a real Postgres |

No ORM: the schema is small (6 tables), and plain SQL keeps it easy to follow. Prisma was ruled out because it downloads engine binaries at install time.

## 2. Folder layout

```
eventhub-backend/
├── package.json, package-lock.json, .env.example, .gitignore, Dockerfile, .dockerignore
├── src/
│   ├── server.js          # starts HTTP server, runs migrations, seeds admin, starts cron
│   ├── app.js             # builds the Express app (used by server and tests)
│   ├── config.js          # reads + checks env vars in one place
│   ├── db.js              # pg Pool, query(), transaction(), timestamp handling
│   ├── migrate.js         # runs src/migrations/*.sql once each (tracked in schema_migrations)
│   ├── migrations/001_init.sql
│   ├── seed.js            # optional SUPER_ADMIN seeding from env
│   ├── middleware/        # auth (JWT + roles), validate (zod), upload (multer), rate limits, errors
│   ├── routes/            # auth.js, events.js, admin.js, health.js
│   ├── services/          # email.js, storage.js (Cloudinary), otp.js, tokens.js
│   ├── utils/             # ApiResponse helpers, errors, pagination, time, mappers
│   └── jobs/scheduler.js  # mark finished events COMPLETED, delete expired OTPs
└── test/                  # API tests
```

## 3. Database schema (`001_init.sql`)

Table and column names stay close to the Hibernate ones so the code is easy to compare.

- **users**: id, name, email (unique), password (bcrypt), role (`STUDENT|HOST|SUPER_ADMIN`), profile_image_url, deleted, course, batch, created_at, updated_at
- **events**: id, title, description, event_date, event_end_time, venue, category, poster_url, card_image_url, status (`ACTIVE|SUSPENDED|COMPLETED`), host_id → users (SET NULL), contact_email, prizes, **apply_link**, created_at, updated_at, with indexes on (status, event_date) and host_id
- **event_stages**: id, event_id → events (CASCADE), title, description, stage_date
- **comments**: id, user_id → users (CASCADE), event_id → events (CASCADE), message, created_at
- **host_requests**: id, user_id → users (CASCADE), status, reason, requested_at, reviewed_at
- **otp_codes**: id, purpose (`REGISTER|RESET_PASSWORD|EMAIL_CHANGE`), email, user_id, code_hash, attempts, payload (jsonb: name, course, batch, password hash), expires_at, created_at
  - This replaces `verification_tokens`. Each code is tied to one purpose, so a password-reset code can't be used to change an email.

Dropped: `registrations`, `team_members`, `notifications`, and every seat, deadline, reminder, team and legacy column.

**Times:** stored as `timestamp` (no time zone) and returned as `"YYYY-MM-DDTHH:mm:ss"`, exactly as Spring did. "Now" is calculated in `APP_TIMEZONE` (default `Asia/Kolkata`), as the old code did.

**Database:** Event-Buddy needs **its own, new Postgres database** (e.g. a new Neon database). Migrations only create tables; nothing is ever dropped. Pointing it at EventHub's database is not supported.

## 4. API: same paths under `/api`

The response wrapper is unchanged: `{ success, message?, data?, timestamp }`. Validation errors still return `{ success:false, message:"Validation failed", data:{ field: msg } }`.

Paginated data comes back as `{ content, page:{ size, number, totalElements, totalPages } }`, the same as Spring's `via-dto` mode. The flat fields `totalElements`, `totalPages`, `number`, `size`, `first` and `last` are also included, because `MyEventPage` reads `data.totalPages`.

**Auth `/api/auth`:**
- Public: `POST /register`, `POST /verify-registration?email&otp`, `POST /login`, `POST /forgot-password?email`, `POST /reset-password?email&otp&newPassword`, `POST /refresh`
- Logged in: `GET /profile`, `PATCH /profile`, `POST /profile/email/request`, `POST /profile/email/verify`, `POST /password`, `POST /avatar`, `POST /apply-host`, `DELETE /account`

**Events `/api/events`:**
- Public: `GET /` (filters: `search`, `category`, `dateFrom`, `dateTo`, `page`, `size`), `GET /:id`, `GET /:id/comments`
- Host/admin: `GET /my-events`, `POST /`, `PUT /:id`, `DELETE /:id` (soft delete, sets SUSPENDED), `POST /:id/poster`, `POST /:id/card-image`
- Logged in: `POST /:id/comments` (open to any logged-in user)

**Admin `/api/admin` (SUPER_ADMIN only):** `GET /host-requests`, `POST /host-requests/:id/approve`, `POST /host-requests/:id/reject`, `GET /hosts`, `POST /users/:id/demote`, `DELETE /users/purge?email`

**Health:** `GET /api/health` and `GET /api/actuator/health`. The second one keeps Render's health check working.

**Removed endpoints:** everything for registration, teams, attendees, CSV export, analytics, `/registrations/my` and notifications. These now return 404.

**Event JSON:** id, title, description, eventDate, eventEndTime, venue, category, posterUrl, cardImageUrl, status, hostId, hostName, hostImageUrl, contactEmail, prizes, stages, **applyLink**, createdAt, updatedAt.

**Event create/update rules** (same as before, minus the registration rules):
- Required: title, description, venue, category.
- eventDate must be in the future. eventEndTime is optional; if given it must be after eventDate, otherwise it defaults to +2 hours.
- Each stage needs a title and a date, and the date can't be in the past.
- **applyLink is required**, up to 2048 characters, and must be an `http://` or `https://` URL.
- Completed or suspended events can't be edited.
- Only the event's host or a SUPER_ADMIN can manage an event. An event whose host was deleted can only be managed by an admin; this fixes the old crash.

**Event list order:** events that haven't finished come first, newest first, then completed ones. That's the old order without the deadline step. Suspended events are hidden from the list.

## 5. Behavior changes on purpose (security fixes from the analysis)
1. **OTP codes are never sent back in API responses.** Locally, when email isn't configured, the code is only printed in the server log.
2. **OTP codes are stored hashed** and allow at most **5 wrong attempts**. Each code is tied to one purpose, and email-change codes to one user.
3. **Rate limits:**
   - login and register: 20 tries per 15 minutes per IP
   - sending or checking OTP codes: 10 tries per 15 minutes per IP
   - everything else: 300 requests per minute per IP
4. **No built-in admin password.** A SUPER_ADMIN is created only if `SUPER_ADMIN_EMAILS` and `SUPER_ADMIN_PASSWORD` are set.
5. **No secret defaults.** The server refuses to start without `DATABASE_URL` and `JWT_SECRET`, which must be at least 32 characters. Cloudinary and email are optional: without them, uploads return a clear "not configured" error and emails are only logged.
6. **Failed login returns HTTP 400**, not 401. With 401 the frontend's auto-refresh would reload the login page and hide the error message.

## 6. Environment variables (`.env.example`)
`PORT` (5000), `DATABASE_URL`, `DATABASE_SSL` (true for Neon), `JWT_SECRET`, `JWT_EXPIRATION_MS` (2400000), `FRONTEND_URL`, `APP_TIMEZONE` (Asia/Kolkata), `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM`, `SUPER_ADMIN_EMAILS`, `SUPER_ADMIN_PASSWORD`

## 7. Frontend changes (from the registration plan)
- Remove the registration UI, pages, types and API calls.
- Add the **Apply link** field to the create/edit form, and the **Apply** button on event cards and the event detail page.
- Change the Vite dev proxy target from `8080` to `5000`.
- **Test:** `tsc` and `npm run build` pass.

## 8. Deployment and repo files
- `eventhub-backend/Dockerfile`: `node:22-alpine`, `npm ci --omit=dev`, `node src/server.js`, port 5000.
- `docker-compose.yml`: add a `postgres:16` service and point the backend at it, with a sample `JWT_SECRET` for local use only.
- `.github/workflows/ci.yml`: the backend job runs `npm ci` and `npm test` against a Postgres service container. The Maven job is removed.
- `README.md`: Node stack, setup, environment variables, the real endpoint list and the Apply link feature.
- `vercel.json` is unchanged. It still forwards `/api/*` to the Render backend, which now runs `npm start` instead of Docker/Java (a Render setting).

## 9. Testing
Tests run against a local Postgres 16 that is set up and taken down by the test script:
- register → verify OTP (the code is read from the database) → login → profile
- forgot password and reset; wrong codes are blocked after 5 attempts; the OTP never appears in a response
- apply for host → admin approves → host creates an event with an applyLink → list, get, update, soft-delete
- applyLink missing, invalid, or `javascript:` → 400; past eventDate → 400; a non-owner editing → 400
- comments: any logged-in user can comment; anonymous → 401
- a student hitting a host route gets 403; removed endpoints return 404
- the scheduler marks finished events COMPLETED

Then start the backend and frontend together and click through home, event detail (Apply button), create event and profile in a headless browser.

## 10. Order of work
1. Backend: config, db and migrations, utilities and middleware, then auth, events, admin, scheduler, server.
2. Tests, fixed until they pass.
3. Frontend changes, then `tsc` and the build.
4. Docker, CI and README; end-to-end browser check.
5. Commit and push to `claude/intelligent-maxwell-64z792`. No pull request unless you ask.
