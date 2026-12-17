-- Event Buddy initial schema.
-- All timestamps are local times in APP_TIMEZONE, written by the app (defaults are only a fallback).
-- Use a dedicated database for Event Buddy; this file only creates tables.

CREATE TABLE IF NOT EXISTS users (
    id                BIGSERIAL PRIMARY KEY,
    name              VARCHAR(100) NOT NULL,
    email             VARCHAR(255) NOT NULL UNIQUE,
    password          VARCHAR(255) NOT NULL,
    role              VARCHAR(20)  NOT NULL DEFAULT 'STUDENT'
                      CHECK (role IN ('STUDENT', 'HOST', 'SUPER_ADMIN')),
    profile_image_url TEXT,
    deleted           BOOLEAN      NOT NULL DEFAULT FALSE,
    course            VARCHAR(100),
    batch             VARCHAR(50),
    created_at        TIMESTAMP    NOT NULL DEFAULT LOCALTIMESTAMP,
    updated_at        TIMESTAMP    NOT NULL DEFAULT LOCALTIMESTAMP
);

CREATE TABLE IF NOT EXISTS events (
    id              BIGSERIAL PRIMARY KEY,
    title           VARCHAR(255) NOT NULL,
    description     TEXT         NOT NULL,
    event_date      TIMESTAMP    NOT NULL,
    event_end_time  TIMESTAMP    NOT NULL,
    venue           VARCHAR(255) NOT NULL,
    category        VARCHAR(100) NOT NULL,
    poster_url      TEXT,
    card_image_url  TEXT,
    status          VARCHAR(20)  NOT NULL DEFAULT 'ACTIVE'
                    CHECK (status IN ('ACTIVE', 'SUSPENDED', 'COMPLETED')),
    host_id         BIGINT       REFERENCES users(id) ON DELETE SET NULL,
    contact_email   VARCHAR(255),
    prizes          TEXT,
    apply_link      VARCHAR(2048),
    created_at      TIMESTAMP    NOT NULL DEFAULT LOCALTIMESTAMP,
    updated_at      TIMESTAMP    NOT NULL DEFAULT LOCALTIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_event_status_date ON events (status, event_date);
CREATE INDEX IF NOT EXISTS idx_event_host ON events (host_id);

CREATE TABLE IF NOT EXISTS event_stages (
    id          BIGSERIAL PRIMARY KEY,
    event_id    BIGINT       NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    title       VARCHAR(255) NOT NULL,
    description TEXT,
    stage_date  TIMESTAMP    NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stage_event ON event_stages (event_id);

CREATE TABLE IF NOT EXISTS comments (
    id         BIGSERIAL PRIMARY KEY,
    user_id    BIGINT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_id   BIGINT    NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    message    TEXT      NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT LOCALTIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_comment_event ON comments (event_id, created_at DESC);

CREATE TABLE IF NOT EXISTS host_requests (
    id           BIGSERIAL PRIMARY KEY,
    user_id      BIGINT      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status       VARCHAR(20) NOT NULL DEFAULT 'PENDING'
                 CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reason       TEXT,
    requested_at TIMESTAMP   NOT NULL DEFAULT LOCALTIMESTAMP,
    reviewed_at  TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_host_request_user ON host_requests (user_id);

-- One-time codes for sign-up, password reset and email change.
-- Codes are stored hashed and tied to a single purpose.
CREATE TABLE IF NOT EXISTS otp_codes (
    id         BIGSERIAL PRIMARY KEY,
    purpose    VARCHAR(30)  NOT NULL
               CHECK (purpose IN ('REGISTER', 'RESET_PASSWORD', 'EMAIL_CHANGE')),
    email      VARCHAR(255) NOT NULL,
    user_id    BIGINT       REFERENCES users(id) ON DELETE CASCADE,
    code_hash  VARCHAR(128) NOT NULL,
    attempts   INTEGER      NOT NULL DEFAULT 0,
    payload    JSONB,
    expires_at TIMESTAMP    NOT NULL,
    created_at TIMESTAMP    NOT NULL DEFAULT LOCALTIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_otp_lookup ON otp_codes (purpose, email);
