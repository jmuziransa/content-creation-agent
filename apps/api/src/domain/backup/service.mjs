import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../config.mjs';
import { query, withTransaction } from '../../db/pool.mjs';
import { encrypt, decrypt } from '../../security/crypto.mjs';

// Backup / restore (plan §20.8). A backup is one JSON file with the rows of
// every public table except `schema_migrations`; restore is transactional and
// truncates before inserting. The file body is encrypted with the app
// envelope key (it contains password hashes and provider ciphertext — still
// not something to leave lying around as plaintext JSON). Media files under
// data/ are NOT included — copy the data directory for full disaster
// recovery.

const DUMP_FORMAT = 'cca-backup';
const DUMP_VERSION = 2;
const SKIP_TABLES = new Set(['schema_migrations']);
const MAX_BACKUPS = 20;

function backupsDir() {
  return path.join(config.dataDir, 'backups');
}

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

async function listTables() {
  const { rows } = await query({
    text: `SELECT c.relname AS name
             FROM pg_class c
             JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r'
            ORDER BY c.relname`
  });
  return rows.map(r => r.name).filter(name => !SKIP_TABLES.has(name));
}

// Insert parents before children so foreign keys hold with FK checks on.
async function dependencyOrder(tables) {
  const { rows } = await query({
    text: `SELECT child.relname AS child, parent.relname AS parent
             FROM pg_constraint c
             JOIN pg_class child ON child.oid = c.conrelid
             JOIN pg_class parent ON parent.oid = c.confrelid
             JOIN pg_namespace n ON n.oid = child.relnamespace
            WHERE c.contype = 'f' AND n.nspname = 'public'`
  });

  const known = new Set(tables);
  const parents = new Map(tables.map(t => [t, new Set()]));
  for (const { child, parent } of rows) {
    if (known.has(child) && known.has(parent) && child !== parent) parents.get(child).add(parent);
  }

  const ordered = [];
  const placed = new Set();
  while (ordered.length < tables.length) {
    const ready = tables.filter(t => !placed.has(t) && [...parents.get(t)].every(p => placed.has(p) || p === t));
    if (ready.length === 0) {
      // Cyclic FKs: fall back to the remaining tables in name order.
      ordered.push(...tables.filter(t => !placed.has(t)));
      break;
    }
    for (const t of ready) { ordered.push(t); placed.add(t); }
  }
  return ordered;
}

async function pruneOldBackups() {
  const files = await listBackups();
  for (const file of files.slice(MAX_BACKUPS)) {
    await fs.promises.rm(path.join(backupsDir(), file.name), { force: true }).catch(() => {});
  }
}

// The in-memory dump: everything a restore needs. Exported so tests and the
// pre-restore snapshot can roundtrip without touching disk.
export async function dumpDatabase() {
  const tables = await listTables();
  const dump = {
    format: DUMP_FORMAT,
    version: DUMP_VERSION,
    createdAt: new Date().toISOString(),
    tableCounts: {},
    rows: 0,
    tables: {}
  };
  for (const table of tables) {
    const { rows } = await query({ text: `SELECT * FROM ${quoteIdent(table)}` });
    dump.tables[table] = rows;
    dump.tableCounts[table] = rows.length;
    dump.rows += rows.length;
  }
  return dump;
}

export async function writeBackup() {
  const dir = backupsDir();
  await fs.promises.mkdir(dir, { recursive: true });

  const dump = await dumpDatabase();
  const stamp = dump.createdAt.replace(/[:.]/g, '-');
  const name = `cca-backup-${stamp}.json`;
  const file = path.join(dir, name);
  // Encrypted envelope: the dump holds password hashes and provider/token
  // ciphertext; plaintext JSON in the data dir is a credential store with a
  // friendly extension. Requires APP_ENCRYPTION_KEY to restore.
  const body = JSON.stringify({ format: `${DUMP_FORMAT}+enc`, payload: encrypt(JSON.stringify(dump)) });
  await fs.promises.writeFile(file, body, { mode: 0o600 });
  await pruneOldBackups();

  return {
    ok: true,
    name,
    file: path.relative(config.dataDir, file),
    createdAt: dump.createdAt,
    tables: Object.keys(dump.tables).length,
    rows: dump.rows,
    bytes: Buffer.byteLength(body),
    encrypted: true
  };
}

export function listBackups() {
  const dir = backupsDir();
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter(name => name.endsWith('.json'))
    .map(name => {
      const stat = fs.statSync(path.join(dir, name));
      return { name, bytes: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function readDump({ file, dump }) {
  if (dump && typeof dump === 'object') return dump;
  if (!file) throw new Error('restore needs either a dump file or an inline dump');
  const abs = path.resolve(file);
  if (!abs.startsWith(path.resolve(backupsDir()) + path.sep)) {
    throw new Error('restore file must live under data/backups');
  }
  if (!fs.existsSync(abs)) throw new Error(`backup file not found: ${path.basename(abs)}`);
  const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
  // Encrypted envelope (v2+ backups): decrypt with the app key.
  if (parsed?.format === `${DUMP_FORMAT}+enc`) {
    const plaintext = decrypt(parsed.payload);
    if (!plaintext) throw new Error('backup could not be decrypted — APP_ENCRYPTION_KEY differs from the one used at write time');
    return JSON.parse(plaintext);
  }
  return parsed;
}

async function columnTypes(tables) {
  const { rows } = await query({
    text: `SELECT table_name, column_name, udt_name
             FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
    values: [tables]
  });
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.table_name)) map.set(row.table_name, new Map());
    map.get(row.table_name).set(row.column_name, row.udt_name);
  }
  return map;
}

async function insertRows(tx, table, rows, types) {
  if (!rows.length) return 0;

  const columns = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const typeMap = types || new Map();
  // pg serialises JS arrays as `{...}` array literals, which is wrong for JSON
  // columns — send those as JSON text instead.
  const normalize = (column, value) => {
    if (value === undefined || value === null) return null;
    const udt = typeMap.get(column);
    if ((udt === 'json' || udt === 'jsonb') && typeof value === 'object') return JSON.stringify(value);
    return value;
  };

  // Postgres caps a statement at 65535 parameters; chunk accordingly.
  const perStatement = Math.max(1, Math.floor(60000 / columns.length));
  let inserted = 0;

  for (let start = 0; start < rows.length; start += perStatement) {
    const chunk = rows.slice(start, start + perStatement);
    const values = [];
    const tuples = chunk.map(row => {
      const placeholders = columns.map(column => {
        values.push(normalize(column, row[column]));
        return `$${values.length}`;
      });
      return `(${placeholders.join(', ')})`;
    });

    await tx.query({
      text: `INSERT INTO ${quoteIdent(table)} (${columns.map(quoteIdent).join(', ')}) VALUES ${tuples.join(', ')}`,
      values
    });
    inserted += chunk.length;
  }
  return inserted;
}

export async function restoreDatabase({ file = null, dump = null, snapshot = true } = {}) {
  const parsed = readDump({ file, dump });
  const tables = parsed?.tables || parsed;
  if (!tables || typeof tables !== 'object') throw new Error('dump has no tables');
  if (parsed?.format && parsed.format !== DUMP_FORMAT) {
    throw new Error(`unknown backup format: ${parsed.format} (expected ${DUMP_FORMAT})`);
  }
  if (parsed?.version && Number(parsed.version) > DUMP_VERSION) {
    throw new Error(`backup was written by a newer version (${parsed.version}) — upgrade first`);
  }
  // Integrity: the per-table counts in the header must match the arrays. A
  // truncated or hand-edited file fails here, before any TRUNCATE runs.
  if (parsed?.tableCounts) {
    for (const [table, count] of Object.entries(parsed.tableCounts)) {
      const rows = tables[table];
      if (!Array.isArray(rows) || rows.length !== count) {
        throw new Error(`backup integrity check failed for table ${table}: header says ${count}, file holds ${Array.isArray(rows) ? rows.length : 'garbage'}`);
      }
    }
  }

  const names = Object.keys(tables).filter(name => !SKIP_TABLES.has(name));
  if (!names.length) throw new Error('dump contains no restorable tables');

  const existing = new Set(await listTables());
  const targets = names.filter(name => existing.has(name));
  const ignored = names.filter(name => !existing.has(name));
  if (!targets.length) throw new Error('no table in the dump exists in this database');

  // The restore must not strand the instance with zero owners: the API has
  // no path that creates an owner role, so a restore whose users rows hold
  // no `role='owner'` would make every owner-only operation unreachable
  // until someone edits the database by hand. Refuse here, before any
  // TRUNCATE.
  if (targets.includes('users')) {
    const rows = Array.isArray(tables.users) ? tables.users : [];
    if (!rows.some(u => u?.role === 'owner')) {
      throw new Error('refusing to restore: the users table in this dump contains no owner account, and the API cannot create one afterwards');
    }
  }

  // Pre-restore snapshot: a restore that turns out wrong must be undoable.
  // Written before anything is truncated; refuses to continue if it fails.
  if (snapshot) {
    try {
      const pre = await dumpDatabase();
      const dir = backupsDir();
      await fs.promises.mkdir(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const body = JSON.stringify({ format: `${DUMP_FORMAT}+enc`, payload: encrypt(JSON.stringify(pre)) });
      await fs.promises.writeFile(path.join(dir, `pre-restore-${stamp}.json`), body, { mode: 0o600 });
    } catch (e) {
      throw new Error(`pre-restore snapshot failed, refusing to restore: ${e.message}`);
    }
  }

  const restored = {};

  // Metadata reads must happen before the transaction grabs the (possibly
  // single) pooled connection — a pool query inside it would deadlock.
  const order = await dependencyOrder(targets);
  const types = await columnTypes(targets);

  await withTransaction(async tx => {
    // CASCADE keeps tables outside the dump from holding stale references.
    await tx.query({ text: `TRUNCATE TABLE ${targets.map(quoteIdent).join(', ')} CASCADE` });

    for (const table of order) {
      const rows = Array.isArray(tables[table]) ? tables[table] : [];
      restored[table] = await insertRows(tx, table, rows, types.get(table));
    }
  });

  if (ignored.length) console.warn('[backup] restore ignored unknown tables:', ignored.join(', '));
  return restored;
}
