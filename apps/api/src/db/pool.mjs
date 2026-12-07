import pg from 'pg';
import { config } from '../config.mjs';

// Postgres pool. With embedded Postgres (PGlite dev server) the pool is
// pinned to a single connection; against a real Postgres server
// DATABASE_POOL_MAX can be raised freely.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: config.databasePoolMax,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

pool.on('error', err => {
  console.error('[db] idle client error:', err.message);
});

// Tagged-template helper: sql`...` => { text, values }
export function sql(strings, ...values) {
  const text = strings.reduce((acc, s, i) => (i === 0 ? s : acc + '$' + i + s), '');
  return { text, values };
}

// One-shot query helper (with diagnostic logging on error)
export async function query(statement) {
  try {
    const res = await pool.query(statement.text, statement.values);
    return res;
  } catch (err) {
    console.error('[db:query-error]', err.message, '|| SQL:', String(statement.text).slice(0, 300).replace(/\s+/g, ' '), '|| VALUES:', JSON.stringify(statement.values)?.slice(0, 200));
    throw err;
  }
}

function diag(err, statement) {
  console.error('[db:query-error]', err.message, '|| SQL:', String(statement.text).slice(0, 400).replace(/\s+/g, ' '), '|| VALUES:', JSON.stringify(statement.values)?.slice(0, 200));
}

export async function one(statement) {
  try {
    const res = await pool.query(statement.text, statement.values);
    return res.rows[0] || null;
  } catch (err) { diag(err, statement); throw err; }
}

export async function many(statement) {
  try {
    const res = await pool.query(statement.text, statement.values);
    return res.rows;
  } catch (err) { diag(err, statement); throw err; }
}

// Transaction helper: BEGIN … fn(client) … COMMIT / ROLLBACK
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn({
      query: async statement => {
        const res = await client.query(statement.text, statement.values);
        return res;
      },
      one: async statement => {
        const res = await client.query(statement.text, statement.values);
        return res.rows[0] || null;
      },
      many: async statement => {
        const res = await client.query(statement.text, statement.values);
        return res.rows;
      }
    });
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
