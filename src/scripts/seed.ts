import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import { createDatabase } from '../db/postgres.js';
import { roleSchema } from '../modules/auth/auth.schemas.js';
import { hashPassword } from '../modules/auth/password.js';

/** Creates one demo login per role. Running it again resets their passwords. */
const password = z
  .string({ error: 'SEED_PASSWORD is required' })
  .min(8)
  .parse(process.env.SEED_PASSWORD);
const db = createDatabase({ connectionString: loadEnv().DATABASE_URL, max: 1 });
try {
  for (const role of roleSchema.options) {
    const email = `${role}@tomato.test`;
    await db.query(
      `INSERT INTO users (role, name, email, password_hash) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash`,
      [role, `Demo ${role}`, email, await hashPassword(password)],
    );
    console.log(`Seeded ${email}`);
  }
} finally {
  await db.end();
}
