import pg from 'pg';

// Return `timestamp without time zone` values as plain strings
// ("YYYY-MM-DDTHH:mm:ss") instead of JS Dates, so no time zone shifting happens.
const TIMESTAMP_OID = 1114;
pg.types.setTypeParser(TIMESTAMP_OID, (value) => formatTimestamp(value));
// BIGINT / COUNT(*) → number (ids and counts stay well below 2^53).
pg.types.setTypeParser(20, (value) => Number(value));

function formatTimestamp(value) {
  if (value === null) return null;
  // Postgres sends "2026-12-17 10:30:00" or "2026-12-17 10:30:00.123456"
  return value.replace(' ', 'T').replace(/\.\d+$/, '');
}

export function createPool(config, log = console) {
  const pool = new pg.Pool({
    connectionString: config.databaseUrl,
    ssl: config.databaseSsl ? { rejectUnauthorized: false } : undefined,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 20_000,
  });
  // An idle connection can be closed by the server (Neon does this, so do restarts).
  // Without this listener pg re-emits it as an uncaught error and the process exits.
  pool.on('error', (err) => log.error('Idle database connection lost:', err.message));
  return pool;
}

/**
 * Small wrapper around a pg Pool.
 * `db.query(sql, params)` returns rows; `db.one` returns the first row or null;
 * `db.tx(fn)` runs fn(client) inside a transaction.
 */
export function createDb(pool) {
  const wrap = (runner) => ({
    async query(sql, params = []) {
      const res = await runner.query(sql, params);
      return res.rows;
    },
    async one(sql, params = []) {
      const res = await runner.query(sql, params);
      return res.rows[0] ?? null;
    },
    async exec(sql, params = []) {
      const res = await runner.query(sql, params);
      return res.rowCount;
    },
  });

  return {
    pool,
    ...wrap(pool),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(wrap(client));
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    end: () => pool.end(),
  };
}
