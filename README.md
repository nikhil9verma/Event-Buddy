# Event Buddy 🎓

**Event Buddy** is a campus event showcase. Hosts publish events (hackathons, workshops, fests, talks) and every event carries an **Apply** button that sends students to the host's own application link: a Google Form, Unstop page, Devfolio page or any other http(s) URL.

Event Buddy does not take registrations itself. It shows events, and the host manages applications wherever they like.

---

## ✨ Features

### Everyone
- 🔍 **Search & discover**: search, category tabs and a date range filter
- 🟢 **Apply button** on every event card and event page; it opens the host's link in a new tab
- 💬 **Discussion**: logged-in users can comment on events
- 👤 **Profile**: name, course, batch, profile photo, email change (OTP verified), password change

### Hosts (HOST)
- ✨ **Create, edit and delete events** with poster, card image, stages, prizes and schedule
- 🔗 **Apply link** (required): set while creating the event and change it at any time from Edit
- 📋 **My Events**: the host's own events, each showing its apply link

### Admins (SUPER_ADMIN)
- ✅ Approve or reject host requests
- 👥 List hosts, demote a host, permanently delete a user

Events move from **ACTIVE** to **COMPLETED** automatically once they end. Deleting an event marks it **SUSPENDED**.

---

## 🏗️ Project layout

```
Event-Buddy/
├── EventHub_Frontend/        # React 19 + Vite + TypeScript SPA
│   └── src/
│       ├── api/              # Axios API layer (Endpoints.ts)
│       ├── components/
│       │   ├── event/        # EventCard, ApplyButton, DeleteEventModal
│       │   └── layout/       # Layout (navbar, footer)
│       ├── pages/            # Home, EventDetail, CreateEvent, MyEvents, Profile, Admin, auth pages
│       ├── store/            # Zustand auth store
│       ├── types/            # TypeScript interfaces
│       └── utils/            # applyLink (safe URL check)
│
└── eventhub-backend/         # Node.js + Express 5 REST API
    ├── src/
    │   ├── server.js         # Start-up: migrate, seed admins, listen, schedule jobs
    │   ├── app.js            # Express app (helmet, CORS, rate limits, routes)
    │   ├── config.js         # Environment variables
    │   ├── db.js, migrate.js # pg pool + SQL migrations (src/migrations/*.sql)
    │   ├── routes/           # auth, events, admin
    │   ├── middleware/       # JWT auth, validation (zod), uploads, errors
    │   ├── services/         # tokens, OTP, email, Cloudinary storage
    │   ├── jobs/             # node-cron: complete finished events, clear old OTPs
    │   └── utils/
    └── test/                 # node:test + supertest against a real Postgres
```

---

## 🛠️ Tech stack

| Frontend | Backend |
|---|---|
| React 19 + TypeScript, Vite 7 | Node.js 22, Express 5 (ES modules) |
| Tailwind CSS v4 | PostgreSQL via `pg`, plain SQL migrations |
| TanStack Query v5, React Router v7 | JWT (`jsonwebtoken`), `bcryptjs` |
| Zustand, React Hook Form + Zod | `zod` validation, `helmet`, `express-rate-limit` |
| MUI (select components), date-fns | Cloudinary (images), Nodemailer (Gmail SMTP), `node-cron` |

---

## 🚀 Getting started

### Option 1: Docker Compose

```bash
docker compose up --build
```

This starts Postgres, the API and the frontend:
- Frontend: http://localhost
- API: http://localhost:5000/api (health check: `/api/health`)

The compose file has local-only credentials. Image upload and email are off unless you add the Cloudinary and Mail variables to the `backend` service.

### Option 2: Run it yourself

Prerequisites: Node.js 22+ and PostgreSQL 14+ (local, or a hosted database such as Neon).

**Backend**

```bash
cd eventhub-backend
npm install
cp .env.example .env
```

Fill in `.env`; at minimum `DATABASE_URL` and `JWT_SECRET` (32+ characters). Then:

```bash
npm run dev
```

The API runs at http://localhost:5000/api. Migrations run on start-up (or on their own with `npm run migrate`).

> ⚠️ Give Event Buddy its **own** database. Do not point it at another project's database.

Without Mail settings, emails (including OTP codes) are written to the server log in development, so you can still sign up locally.

**Frontend**

```bash
cd EventHub_Frontend
npm install
npm run dev
```

The app runs at http://localhost:5173. By default it calls `http://localhost:5000/api`; set `VITE_API_BASE_URL` to change that.

**Tests**

The backend tests need a Postgres database they may wipe:

```bash
cd eventhub-backend
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/eventbuddy_test npm test
```

---

## 📡 API reference

Base URL: `http://localhost:5000/api`. Responses use `{ success, message, data, timestamp }`.

### Auth: `/api/auth`
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| POST | `/register` | Start sign-up; emails an OTP | Public |
| POST | `/verify-registration?email=&otp=` | Finish sign-up, returns tokens | Public |
| POST | `/login` | Log in, returns tokens | Public |
| POST | `/refresh` | New access token from a refresh token | Public |
| POST | `/forgot-password` | Email a reset OTP | Public |
| POST | `/reset-password` | Reset the password with the OTP | Public |
| GET / PATCH | `/profile` | Read / update own profile | User |
| POST | `/profile/email/request`, `/profile/email/verify` | Change email with an OTP | User |
| POST | `/password` | Change password | User |
| POST | `/avatar` | Upload profile photo | User |
| POST | `/apply-host` | Ask to become a host | User |
| DELETE | `/account` | Delete own account | User |

### Events: `/api/events`
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| GET | `/` | List events (`search`, `category`, `dateFrom`, `dateTo`, `page`, `size`) | Public |
| GET | `/:id` | Event details, including `applyLink` | Public |
| GET | `/my-events` | The host's own events | HOST |
| POST | `/` | Create an event (`applyLink` required) | HOST |
| PUT | `/:id` | Update an event (owner or admin) | HOST |
| DELETE | `/:id` | Delete (suspend) an event | HOST |
| POST | `/:id/poster`, `/:id/card-image` | Upload images | HOST |
| GET | `/:id/comments` | List comments | Public |
| POST | `/:id/comments` | Add a comment | User |

### Admin: `/api/admin`
| Method | Endpoint | Description | Auth |
|---|---|---|---|
| GET | `/host-requests` | List host requests | SUPER_ADMIN |
| POST | `/host-requests/:id/approve`, `/host-requests/:id/reject` | Decide a request | SUPER_ADMIN |
| GET | `/hosts` | List hosts | SUPER_ADMIN |
| POST | `/users/:id/demote` | Demote a host to student | SUPER_ADMIN |
| DELETE | `/users/purge?email=` | Permanently delete a user | SUPER_ADMIN |

---

## 🔐 Roles

| Role | Can |
|---|---|
| `STUDENT` | Browse, apply through event links, comment, manage profile |
| `HOST` | Everything above + create and manage their own events |
| `SUPER_ADMIN` | Everything above + manage any event, approve hosts, manage users |

To become a host, a user requests it from their profile and a SUPER_ADMIN approves. SUPER_ADMIN accounts are created at start-up from `SUPER_ADMIN_EMAILS` and `SUPER_ADMIN_PASSWORD`.

---

## ⚙️ Environment variables

### Backend (`eventhub-backend/.env`, see `.env.example`)
| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | ✅ | Postgres connection string for Event Buddy's own database |
| `DATABASE_SSL` | | `true` for Neon / hosted Postgres |
| `JWT_SECRET` | ✅ | 32+ random characters |
| `JWT_EXPIRATION_MS` | | Default `2400000` (40 minutes) |
| `PORT` | | Default `5000` |
| `NODE_ENV` | | `production` on the server |
| `FRONTEND_URL` | | CORS origin, e.g. `https://your-app.vercel.app` |
| `APP_TIMEZONE` | | Default `Asia/Kolkata` |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | | Image uploads |
| `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM` | | Gmail SMTP (App Password) |
| `SUPER_ADMIN_EMAILS`, `SUPER_ADMIN_PASSWORD` | | Admin accounts to create; password 12+ characters |
| `RATE_LIMIT_ENABLED` | | Default `true` |

### Frontend
| Variable | Notes |
|---|---|
| `VITE_API_BASE_URL` | API base **including** `/api`, e.g. `https://your-api.onrender.com/api` |

Never commit real secrets. `.env` files are git-ignored.

---

## 🌐 Deployment

- **Frontend (Vercel):** `vercel.json` has the SPA rewrite. Set `VITE_API_BASE_URL`.
- **Backend (Render, Railway, Fly.io, ...):** either build `eventhub-backend/Dockerfile`, or use a Node service with build command `npm ci` and start command `npm start`. Set the environment variables above. Migrations run on every start.

---

## 📄 License

This project is for educational and portfolio purposes.
