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

// Audit BE-08: failing queries used to dump their raw parameter values —
// token hashes, invite tokens, user PII — into the error log, the one place
// nobody scrubs. Log the shape, never the value.
function redactValues(values = []) {
  return (values || []).map(v => {
    if (v == null) return v;
    if (typeof v === 'number' || typeof v === 'boolean') return v;
    const s = String(v);
    if (s.length > 40 || /^[0-9a-f]{64}$/.test(s) || /^v\d+:/.test(s)) return `<${typeof v}:${s.length}>`;
    return s.slice(0, 40);
  });
}

// One-shot query helper (with diagnostic logging on error)
export async function query(statement) {
  try {
    const res = await pool.query(statement.text, statement.values);
    return res;
  } catch (err) {
    console.error('[db:query-error]', err.message, '|| SQL:', String(statement.text).slice(0, 300).replace(/\s+/g, ' '), '|| VALUES:', JSON.stringify(redactValues(statement.values)));
    throw err;
  }
}

export async function one(statement) {
  try {
    const res = await pool.query(statement.text, statement.values);
    return res.rows[0] || null;
  } catch (err) { console.error('[db:query-error]', err.message, '|| SQL:', String(statement.text).slice(0, 300).replace(/\s+/g, ' '), '|| VALUES:', JSON.stringify(redactValues(statement.values))); throw err; }
}

export async function many(statement) {
  try {
    const res = await pool.query(statement.text, statement.values);
    return res.rows;
  } catch (err) { console.error('[db:query-error]', err.message, '|| SQL:', String(statement.text).slice(0, 300).replace(/\s+/g, ' '), '|| VALUES:', JSON.stringify(redactValues(statement.values))); throw err; }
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
