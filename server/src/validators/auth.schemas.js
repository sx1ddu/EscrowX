import { z } from 'zod';
import { objectId } from './common.js';

const otpCode = z
  .string({ required_error: 'OTP is required' })
  .regex(/^\d{6}$/, 'OTP must be a 6-digit code');

const emailField = z.string().trim().toLowerCase().email('Valid email is required').max(254);

const passwordField = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password cannot exceed 128 characters');

export const registerBody = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: emailField,
    password: passwordField,
    role: z.enum(['buyer', 'seller']).optional().default('buyer'),
  })
  .strict()
  .refine((d) => d.password.toLowerCase() !== d.email.toLowerCase(), {
    message: 'Password cannot be the same as email',
    path: ['password'],
  });

export const verifyOtpBody = z
  .object({
    userId: objectId,
    otp: otpCode,
  })
  .strict();

export const resendOtpBody = z
  .object({
    email: emailField,
    purpose: z.enum(['verify_email', 'reset_password']),
  })
  .strict();

export const loginBody = z
  .object({
    email: emailField,
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const forgotBody = z
  .object({
    email: emailField,
  })
  .strict();

export const resetPasswordBody = z
  .object({
    email: emailField,
    otp: otpCode,
    newPassword: passwordField,
  })
  .strict()
  .refine((d) => d.newPassword.toLowerCase() !== d.email.toLowerCase(), {
    message: 'Password cannot be the same as email',
    path: ['newPassword'],
  });
