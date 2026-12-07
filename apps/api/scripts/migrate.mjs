#!/usr/bin/env node
// Apply pending database migrations.
import { runMigrations } from '../src/db/migrate.mjs';

const args = new Set(process.argv.slice(2));

runMigrations({ auto: !args.has('--check'), check: args.has('--check') })
  .then(({ applied, pending }) => {
    if (applied.length) console.log(`applied ${applied.length} migration(s): ${applied.join(', ')}`);
    if (pending.length) {
      console.log(`PENDING migrations: ${pending.join(', ')}`);
      process.exit(1);
    }
    console.log('database schema is up to date');
    process.exit(0);
  })
  .catch(err => { console.error(err.message); process.exit(1); });
