import fs from 'node:fs';
import path from 'node:path';
import { config } from '../../config.mjs';
import { query, withTransaction } from '../../db/pool.mjs';

// Backup / restore (plan §20.8). A backup is one JSON file with the rows of
// every public table except `schema_migrations`; restore is transactional and
// truncates before inserting. Media files under data/ are NOT included — copy
// the data directory for full disaster recovery.

const DUMP_VERSION = 1;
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

export async function writeBackup() {
  const dir = backupsDir();
  await fs.promises.mkdir(dir, { recursive: true });

  const tables = await listTables();
  const dump = { version: DUMP_VERSION, createdAt: new Date().toISOString(), tables: {} };
  let rowCount = 0;

  for (const table of tables) {
    const { rows } = await query({ text: `SELECT * FROM ${quoteIdent(table)}` });
    dump.tables[table] = rows;
    rowCount += rows.length;
  }

  const stamp = dump.createdAt.replace(/[:.]/g, '-');
  const name = `cca-backup-${stamp}.json`;
  const file = path.join(dir, name);
  const body = JSON.stringify(dump);
  await fs.promises.writeFile(file, body, { mode: 0o600 });
  await pruneOldBackups();

  return {
    ok: true,
    name,
    file: path.relative(config.dataDir, file),
    createdAt: dump.createdAt,
    tables: tables.length,
    rows: rowCount,
    bytes: Buffer.byteLength(body)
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
  return JSON.parse(fs.readFileSync(abs, 'utf8'));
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

export async function restoreDatabase({ file = null, dump = null } = {}) {
  const parsed = readDump({ file, dump });
  const tables = parsed?.tables || parsed;
  if (!tables || typeof tables !== 'object') throw new Error('dump has no tables');

  const names = Object.keys(tables).filter(name => !SKIP_TABLES.has(name));
  if (!names.length) throw new Error('dump contains no restorable tables');

  const existing = new Set(await listTables());
  const targets = names.filter(name => existing.has(name));
  const ignored = names.filter(name => !existing.has(name));
  if (!targets.length) throw new Error('no table in the dump exists in this database');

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
