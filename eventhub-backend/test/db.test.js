import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPool } from '../src/db.js';

test('pool survives a dropped idle connection (has an error listener)', async () => {
  const logged = [];
  const pool = createPool({ databaseUrl: 'postgres://localhost/unused' }, { error: (...a) => logged.push(a) });
  assert.equal(pool.listenerCount('error'), 1);
  pool.emit('error', new Error('Connection terminated unexpectedly'));
  assert.match(logged[0][1], /terminated/);
  await pool.end();
});
