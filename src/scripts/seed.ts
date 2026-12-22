import { z } from 'zod';
import { loadEnv } from '../config/env.js';
import { createDatabase, withTransaction } from '../db/postgres.js';
import { roleSchema } from '../modules/auth/auth.schemas.js';
import { hashPassword } from '../modules/auth/password.js';

/** Bengaluru city centre. Demo actors are placed here. */
const DEMO_LOCATION = { lat: 12.9716, lng: 77.5946 };

/** Creates one demo login per role. Running it again resets their passwords. */
const password = z
  .string({ error: 'SEED_PASSWORD is required' })
  .min(8)
  .parse(process.env.SEED_PASSWORD);
const db = createDatabase({ connectionString: loadEnv().DATABASE_URL, max: 1 });
try {
  for (const role of roleSchema.options) {
    const email = `${role}@tomato.test`;
    const passwordHash = await hashPassword(password);
    await withTransaction(db, async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO users (role, name, email, password_hash) VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
         RETURNING id`,
        [role, `Demo ${role}`, email, passwordHash],
      );
      const id = rows[0]?.id;
      if (role === 'rider') {
        await tx.query('INSERT INTO riders (id, capacity) VALUES ($1, 2) ON CONFLICT DO NOTHING', [
          id,
        ]);
      } else if (role === 'restaurant') {
        await tx.query(
          'INSERT INTO restaurants (id, lat, lng) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [id, DEMO_LOCATION.lat, DEMO_LOCATION.lng],
        );
      }
    });
    console.log(`Seeded ${email}`);
  }
} finally {
  await db.end();
}
