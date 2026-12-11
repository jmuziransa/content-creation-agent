import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Migration runner (plan §4.6): one file per version, applied in a
// transaction, recorded in schema_migrations. Pending migrations with
// --check just report; --auto-migrate applies.
export async function runMigrations({ databaseUrl = config.databaseUrl, auto = true, check = false } = {}) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    // Bootstrap bookkeeping table (idempotent)
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);

    const files = fs.readdirSync(path.join(__dirname, 'migrations'))
      .filter(f => f.endsWith('.mjs'))
      .sort();

    const existing = new Map(
      (await client.query('SELECT version, name FROM schema_migrations ORDER BY version')).rows
        .map(r => [Number(r.version), r.name])
    );

    const pending = [];
    for (const file of files) {
      // Version comes from the numeric filename prefix, NOT the position in
      // the sorted list: a file inserted between existing versions (say
      // 004b_fix.mjs) used to inherit a version that already existed and
      // was silently skipped on every already-migrated database. With this
      // rule an out-of-order file fails loudly instead.
      const m = /^(\d+)_/.exec(file);
      if (!m) throw new Error(`migration file ${file} must be named NNN_description.mjs (sequential number first)`);
      const version = Number(m[1]);
      if (!existing.has(version)) pending.push({ version, file });
    }

    if (!pending.length) {
      return { applied: [], pending: [] };
    }

    if (check && !auto) {
      return { applied: [], pending: pending.map(p => p.file) };
    }

    const applied = [];
    for (const { version, file } of pending) {
      const mod = await import(path.join(__dirname, 'migrations', file));
      console.log(`→ migrating ${version}: ${mod.name || file}`);
      await client.query('BEGIN');
      try {
        // Each migration gets raw tagged-template sql via the client
        const statement = (strings, ...vals) => {
          const text = strings.reduce((acc, s, i) => (i === 0 ? s : acc + '$' + i + s), '');
          return client.query({ text, values: vals });
        };
        await mod.up({ sql: statement, client });
        await client.query('INSERT INTO schema_migrations (version, name) VALUES ($1, $2)', [version, mod.name || file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`Migration ${version} (${file}) failed: ${err.message}`);
      }
    }
    return { applied, pending: [] };
  } finally {
    await client.end();
  }
}

// Roll back migrations newer than `to` (exclusive), newest first. Data
// migrations that transformed values in place (e.g. 008's path rewrite)
// document what is irreversible in their own down().
export async function runDown({ databaseUrl = config.databaseUrl, to = 0 } = {}) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const { rows } = await client.query('SELECT version, name FROM schema_migrations ORDER BY version DESC');
    const targets = rows.filter(r => Number(r.version) > Number(to));
    if (!targets.length) return { rolledBack: [] };
    const rolledBack = [];
    for (const t of targets) {
      const files = fs.readdirSync(path.join(__dirname, 'migrations')).filter(f => f.endsWith('.mjs'));
      const file = files.find(f => Number(/^(\d+)_/.exec(f)?.[1]) === Number(t.version));
      if (!file) throw new Error(`schema_migrations has version ${t.version} (${t.name}) but no matching NNN_*.mjs file — refusing to roll back blind`);
      const mod = await import(path.join(__dirname, 'migrations', file));
      if (!mod.down) throw new Error(`migration ${file} has no down() — forward-only`);
      console.log(`← rolling back ${t.version}: ${t.name}`);
      await client.query('BEGIN');
      try {
        const statement = (strings, ...vals) => {
          const text = strings.reduce((acc, s, i) => (i === 0 ? s : acc + '$' + i + s), '');
          return client.query({ text, values: vals });
        };
        await mod.down({ sql: statement, client });
        await client.query('DELETE FROM schema_migrations WHERE version=$1', [Number(t.version)]);
        await client.query('COMMIT');
        rolledBack.push(file);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`Rollback ${t.version} (${file}) failed: ${err.message}`);
      }
    }
    return { rolledBack };
  } finally {
    await client.end();
  }
}
