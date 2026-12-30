import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  password: z.string().min(8, "Password must contain at least 8 characters."),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  code: z.string().regex(/^\d{6}$/, "Enter the six-digit verification code."),
  password: z.string().min(10, "Password must contain at least 10 characters.").max(128, "Password is too long."),
  confirmPassword: z.string(),
}).refine((input) => input.password === input.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"],
});

export type RegisterInput = z.infer<typeof registerSchema>;

export const adminSetupSchema = z
  .object({
    email: z.string().trim().email("Enter a valid email address."),
    password: z
      .string()
      .min(12, "Admin password must contain at least 12 characters.")
      .max(128, "Password is too long."),
    confirmPassword: z.string(),
    setupToken: z.string().max(256, "Setup token is too long.").optional(),
  })
  .refine((input) => input.password === input.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export type AdminSetupInput = z.infer<typeof adminSetupSchema>;
