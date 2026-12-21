import { loadEnv } from '../config/env.js';
import { migrate } from '../db/migrate.js';
import { createDatabase } from '../db/postgres.js';

const db = createDatabase({ connectionString: loadEnv().DATABASE_URL, max: 1 });
try {
  const applied = await migrate(db);
  console.log(applied.length > 0 ? `Applied: ${applied.join(', ')}` : 'Schema is up to date');
} finally {
  await db.end();
}
