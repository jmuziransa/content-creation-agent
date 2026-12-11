#!/usr/bin/env node
// check-tenancy.mjs — the scoped-table guard (audit TE-05).
//
// The old CI guard hardcoded five table names, so every table it did not
// know about (source_imports, inspiration_targets, webhooks, …) shipped with
// no tenancy at all. This version derives its own table list from the
// migrations, then checks the property that matters at statement level:
//
//   every SELECT/UPDATE/DELETE touching a scoped table filters by
//   channel_id (or user_id for user-scoped tables), or carries an explicit
//   `/* unscoped: reason */` marker so the exemption is greppable.
//
// It also checks that route files which take a channelId AND register
// mutating routes use requireRole/requireChannelAccess somewhere.
//
// Exit 1 with a violation list, exit 0 clean.

import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const MIGRATIONS = path.join(ROOT, 'apps/api/src/db/migrations');
const SRC = path.join(ROOT, 'apps/api/src');

// ── 1. Derive the scoped tables from the schema itself ─────────────────────
function deriveScopedTables() {
  const scoped = new Map(); // table → 'channel' | 'user' | 'channel+user'
  for (const file of fs.readdirSync(MIGRATIONS).filter(f => f.endsWith('.mjs'))) {
    const src = fs.readFileSync(path.join(MIGRATIONS, file), 'utf8');
    const re = /CREATE TABLE (?:IF NOT EXISTS )?([a-z_][a-z0-9_]*)\s*\(([\s\S]*?)\n\s*\)/g;
    let m;
    while ((m = re.exec(src))) {
      const [, table, block] = m;
      const hasChannel = /\bchannel_id\b/.test(block);
      const hasUser = /\buser_id\b/.test(block);
      if (hasChannel && hasUser) scoped.set(table, 'channel+user'); // notifications: either column scopes it
      else if (hasChannel) scoped.set(table, 'channel');
      else if (hasUser) scoped.set(table, 'user');
    }
    // ALTER TABLE ... ADD COLUMN channel_id/user_id: source_imports got its
    // scope added this way (migration 008), and a table scoped only via
    // ALTER used to be invisible to this guard — a future unscoped query
    // against it would pass CI silently.
    const alter = /ALTER TABLE (?:IF EXISTS )?([a-z_][a-z0-9_]*)\s+ADD COLUMN (?:IF NOT EXISTS )?([a-z_][a-z0-9_]*)/g;
    while ((m = alter.exec(src))) {
      const [, table, column] = m;
      const isChannel = column === 'channel_id';
      const isUser = column === 'user_id';
      if (!isChannel && !isUser) continue;
      const existing = scoped.get(table);
      if (existing === 'channel+user') continue;
      if (existing === 'channel' && isUser) scoped.set(table, 'channel+user');
      else if (existing === 'user' && isChannel) scoped.set(table, 'channel+user');
      else if (!existing) scoped.set(table, isChannel ? 'channel' : 'user');
    }
  }
  return scoped;
}

// ── 2. Statement-level SQL scan over template literals ─────────────────────
function sqlStatements(src) {
  // every SQL template in this codebase is a backtick literal. INSERTs are
  // skipped: they write their scope as parameterized values, invisible in
  // the SQL text — flagging them would be a false positive by design.
  const out = [];
  const re = /`([^`]*)`/gs;
  let m;
  while ((m = re.exec(src))) {
    const body = m[1];
    if (/\b(SELECT|UPDATE|DELETE)\b/.test(body)) out.push(body);
  }
  return out;
}

function scanServices(scoped) {
  const violations = [];
  const files = [];
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.mjs') && /domain|workers|pipeline/.test(full)) files.push(full);
    }
  };
  walk(path.join(SRC, 'domain'));
  walk(path.join(SRC, 'workers'));
  walk(path.join(SRC, 'pipeline'));
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    for (const sql of sqlStatements(src)) {
      for (const [table, kind] of scoped) {
        if (!new RegExp(`\\b${table}\\b`).test(sql)) continue;
        const scopeCols = kind === 'channel' ? [/channel_id/]
          : kind === 'user' ? [/user_id/]
          : [/channel_id/, /user_id/]; // channel+user tables: either column scopes it
        if (scopeCols.some(re => re.test(sql))) continue;
        if (/\/\*\s*unscoped:/i.test(sql)) continue; // explicit, reviewable exemption
        const where = sql.match(new RegExp(`\\b(FROM|INTO|UPDATE)\\s+[a-z_.,\\s]*\\b${table}\\b`));
        if (!where) continue; // mentioned in a comment/CTE name — not the target
        violations.push(`${path.relative(ROOT, file)}: statement on ${table} has no ${kind === 'channel' ? 'channel_id' : 'user_id'} filter`);
      }
    }
  }
  return violations;
}

// ── 3. Route files with mutating channel routes must gate by role ──────────
function scanRoutes() {
  const violations = [];
  const dir = path.join(SRC, 'http/routes');
  for (const file of fs.readdirSync(dir).filter(f => f.endsWith('.mjs'))) {
    const full = path.join(dir, file);
    const src = fs.readFileSync(full, 'utf8');
    const takesChannel = /:channelId|req\.body\.channelId|body\?\.channelId/.test(src);
    if (!takesChannel) continue;
    const mutating = /router\.(post|put|delete|patch)\(/.test(src);
    if (!mutating) continue;
    if (/requireRole|requireChannelAccess/.test(src)) continue;
    violations.push(`${path.relative(ROOT, full)}: mutating channel routes with no requireRole/requireChannelAccess`);
  }
  return violations;
}

const scoped = deriveScopedTables();
const v1 = scanServices(scoped);
const v2 = scanRoutes();
const all = [...v1, ...v2];

console.log(`scoped tables derived from migrations: ${scoped.size}`);
console.log([...scoped.keys()].sort().join(', '));
if (all.length) {
  console.error(`\n✘ ${all.length} tenancy violation(s):`);
  for (const v of all) console.error(`  - ${v}`);
  process.exit(1);
}
console.log('✓ no tenancy violations');
