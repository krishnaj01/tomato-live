import { z } from 'zod';
import { locationSchema } from '../../lib/geo.js';

export const roleSchema = z.enum(['customer', 'restaurant', 'rider', 'admin']);
export type Role = z.infer<typeof roleSchema>;

const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: emailSchema,
  password: z.string().min(8).max(128),
});

/** Riders and restaurants need profile data that dispatch depends on. */
export const createUserSchema = z.discriminatedUnion('role', [
  registerSchema.extend({ role: z.literal('customer') }),
  registerSchema.extend({ role: z.literal('admin') }),
  registerSchema.extend({
    role: z.literal('rider'),
    capacity: z.number().int().min(1).max(10).default(2),
  }),
  registerSchema.extend({ role: z.literal('restaurant'), location: locationSchema }),
]);
export type NewUser = z.infer<typeof createUserSchema>;

export const userSchema = z.object({
  id: z.uuid(),
  role: roleSchema,
  name: z.string(),
  email: z.string(),
});
export type User = z.infer<typeof userSchema>;

export const sessionSchema = z.object({ token: z.string(), user: userSchema });
