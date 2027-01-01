import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

export const emailSchema = z
  .string({ message: "Email is required." })
  .trim()
  .toLowerCase()
  .min(1, "Email is required.")
  .max(254, "Email must be 254 characters or fewer.")
  .pipe(z.email("Please enter a valid email address."));

export const nameSchema = z
  .string({ message: "Name is required." })
  .trim()
  .min(2, "Name must be at least 2 characters.")
  .max(100, "Name must be 100 characters or fewer.");

export const newPasswordSchema = z
  .string({ message: "Password is required." })
  .min(
    PASSWORD_MIN_LENGTH,
    `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`
  )
  .max(
    PASSWORD_MAX_LENGTH,
    `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`
  )
  .regex(/[a-z]/, "Password must include at least one lowercase letter.")
  .regex(/[A-Z]/, "Password must include at least one uppercase letter.")
  .regex(/[0-9]/, "Password must include at least one number.");

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: newPasswordSchema
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z
    .string({ message: "Password is required." })
    .min(1, "Password is required.")
    .max(PASSWORD_MAX_LENGTH, "Invalid password length.")
});

export const publicUserSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.email(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime()
});

export const authSessionResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    user: publicUserSchema,
    csrfToken: z.string().min(1)
  }),
  timestamp: z.iso.datetime()
});

export const currentUserResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    user: publicUserSchema
  }),
  timestamp: z.iso.datetime()
});

export const csrfTokenResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    csrfToken: z.string().min(1)
  }),
  timestamp: z.iso.datetime()
});

export const logoutResponseSchema = z.object({
  success: z.literal(true),
  data: z.object({
    loggedOut: z.literal(true)
  }),
  timestamp: z.iso.datetime()
});
