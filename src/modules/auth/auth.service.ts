import { type Database, type Queryable, withTransaction } from '../../db/postgres.js';
import { AppError } from '../../lib/errors.js';
import type { NewUser, User } from './auth.schemas.js';
import { hashPassword, verifyPassword } from './password.js';

// Checked when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = await hashPassword('no such user');

/** Creates the account and, for riders and restaurants, their profile, atomically. */
export async function createUser(db: Database, input: NewUser): Promise<User> {
  const passwordHash = await hashPassword(input.password);
  return withTransaction(db, async (tx) => {
    const { rows } = await tx.query<User>(
      `INSERT INTO users (role, name, email, password_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO NOTHING
       RETURNING id, role, name, email`,
      [input.role, input.name, input.email, passwordHash],
    );
    const user = rows[0];
    if (!user) throw new AppError(409, 'EMAIL_TAKEN', 'This email is already registered');

    if (input.role === 'rider') {
      await tx.query('INSERT INTO riders (id, capacity) VALUES ($1, $2)', [
        user.id,
        input.capacity,
      ]);
    } else if (input.role === 'restaurant') {
      await tx.query('INSERT INTO restaurants (id, lat, lng) VALUES ($1, $2, $3)', [
        user.id,
        input.location.lat,
        input.location.lng,
      ]);
    }
    return user;
  });
}

export async function authenticate(db: Queryable, email: string, password: string): Promise<User> {
  const { rows } = await db.query<User & { password_hash: string | null }>(
    'SELECT id, role, name, email, password_hash FROM users WHERE email = $1',
    [email],
  );
  const row = rows[0];
  // Token-only accounts have no password hash and can never log in this way.
  const valid = await verifyPassword(password, row?.password_hash ?? DUMMY_HASH);
  if (!row?.password_hash || !valid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
  }
  return { id: row.id, role: row.role, name: row.name, email: row.email };
}

export async function getUser(db: Queryable, id: string): Promise<User> {
  const { rows } = await db.query<User>('SELECT id, role, name, email FROM users WHERE id = $1', [
    id,
  ]);
  if (!rows[0]) throw new AppError(404, 'USER_NOT_FOUND', 'User does not exist');
  return rows[0];
}
