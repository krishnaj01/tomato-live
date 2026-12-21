import { expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/modules/auth/password.js';

it('verifies only the original password and salts each hash', async () => {
  const [first, second] = await Promise.all([hashPassword('correct'), hashPassword('correct')]);
  expect(first).not.toBe(second);
  expect(await verifyPassword('correct', first)).toBe(true);
  expect(await verifyPassword('wrong', first)).toBe(false);
});
