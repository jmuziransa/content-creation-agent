#!/usr/bin/env node
// Apply pending database migrations, or roll back (--down <version> rolls
// back everything newer than <version>, newest first).
import { runMigrations, runDown } from '../src/db/migrate.mjs';

const argv = process.argv.slice(2);
const args = new Set(argv.filter(a => a.startsWith('--')));
const downArg = argv.indexOf('--down');

if (downArg !== -1) {
  const to = Number(argv[downArg + 1]);
  if (!Number.isInteger(to) || to < 0) {
    console.error('usage: migrate.mjs --down <version>   (rolls back every migration newer than <version>)');
    process.exit(1);
  }
  runDown({ to })
    .then(({ rolledBack }) => {
      console.log(rolledBack.length ? `rolled back ${rolledBack.length} migration(s): ${rolledBack.join(', ')}` : 'nothing to roll back');
      process.exit(0);
    })
    .catch(err => { console.error(err.message); process.exit(1); });
} else {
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
}
