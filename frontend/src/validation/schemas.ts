import { z } from 'zod';

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'Full name must be at least 2 characters.')
  .max(120, 'Full name is too long.');

export const e164PhoneSchema = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{9,14}$/, 'Enter a valid international mobile number (e.g. +919876543210).');

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'OTP must be exactly 6 digits.');

export const emergencyContactSchema = z.object({
  name: fullNameSchema,
  phone_number: e164PhoneSchema,
  relationship: z.string().trim().max(60).optional(),
});

export const medicineReminderSchema = z.object({
  medicine_name: z.string().trim().min(1, 'Medicine name is required.').max(120),
  reminder_time: z.string().trim().min(3, 'Reminder time is required.').max(20),
  frequency: z.enum(['daily', 'twice_daily', 'weekly', 'once']),
  start_date: z.string().trim().min(8, 'Start date is required.'),
  end_date: z.string().trim().nullable().optional(),
});

export const driverRegistrationSchema = z.object({
  full_name: fullNameSchema,
  license_number: z.string().trim().min(4, 'License number is required.').max(40),
  vehicle_number: z.string().trim().min(4, 'Vehicle number is required.').max(30),
});
