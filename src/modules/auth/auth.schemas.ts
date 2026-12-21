import { z } from 'zod';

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

export const createUserSchema = registerSchema.extend({ role: roleSchema });
export type NewUser = z.infer<typeof createUserSchema>;

export const userSchema = z.object({
  id: z.uuid(),
  role: roleSchema,
  name: z.string(),
  email: z.string(),
});
export type User = z.infer<typeof userSchema>;

export const sessionSchema = z.object({ token: z.string(), user: userSchema });
