/**
 * Zod validation schemas for forms.
 */

import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().trim().email('please enter a valid email'),
  password: z.string().min(8, 'password must be at least 8 characters'),
});

export const signupSchema = z
  .object({
    name: z.string().trim().min(1, 'name is required').max(100, 'name is too long'),
    email: z.string().trim().email('please enter a valid email'),
    password: z.string().min(8, 'password must be at least 8 characters'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'passwords do not match',
    path: ['confirmPassword'],
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('please enter a valid email'),
});

export const otpSchema = z.object({
  otp: z
    .string()
    .trim()
    .length(6, 'OTP must be 6 digits')
    .regex(/^\d+$/, 'OTP must be numbers only'),
});

export const resetPasswordSchema = z
  .object({
    password: z.string().min(8, 'password must be at least 8 characters'),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'passwords do not match',
    path: ['confirmPassword'],
  });

export const subjectSchema = z.object({
  name: z.string().trim().min(1, 'subject name is required').max(100),
  teacher: z.string().max(100),
  room: z.string().max(50),
  target: z.number().min(0, 'target must be 0–100').max(100, 'target must be 0–100'),
  type: z.enum(['lecture', 'lab', 'tutorial']),
  color: z.string(),
  colorTint: z.string(),
  initialPresent: z.number().min(0, 'must be 0 or more'),
  initialAbsent: z.number().min(0, 'must be 0 or more'),
  startDate: z.string().nullable(),
});

export const offsetSchema = z
  .object({
    classesHeld: z.number().min(0, 'must be 0 or more'),
    classesPresent: z.number().min(0, 'must be 0 or more'),
    classesAbsent: z.number().min(0, 'must be 0 or more'),
  })
  .refine((data) => data.classesPresent + data.classesAbsent <= data.classesHeld, {
    message: 'present + absent cannot exceed classes held',
    path: ['classesAbsent'],
  });

export const holidaySchema = z
  .object({
    startDate: z.string().min(1, 'start date is required'),
    endDate: z.string().min(1, 'end date is required'),
    reason: z.string().max(200),
  })
  .refine((data) => data.startDate <= data.endDate, {
    message: 'end date must be after start date',
    path: ['endDate'],
  });

export type LoginFormData = z.infer<typeof loginSchema>;
export type SignupFormData = z.infer<typeof signupSchema>;
export type ForgotPasswordFormData = z.infer<typeof forgotPasswordSchema>;
export type OtpFormData = z.infer<typeof otpSchema>;
export type ResetPasswordFormData = z.infer<typeof resetPasswordSchema>;
export type SubjectFormData = z.infer<typeof subjectSchema>;
export type OffsetFormData = z.infer<typeof offsetSchema>;
export type HolidayFormData = z.infer<typeof holidaySchema>;
