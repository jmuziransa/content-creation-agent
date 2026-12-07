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
    for (let i = 0; i < files.length; i++) {
      const version = i + 1;
      if (!existing.has(version)) pending.push({ version, file: files[i] });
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
