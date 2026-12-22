import { z } from 'zod';

const checkoutId = z.string().regex(/^[a-f0-9]{64}$/);

export const createCheckoutSchema = z.object({
  fullName: z.string().trim().min(1).max(150),
  phoneNumber: z.string().trim().min(8).max(32).optional(),
  email: z.string().trim().max(254).optional(),
  channel: z.enum(['PHONE', 'EMAIL', 'AUTO']),
}).strict().superRefine((input, ctx) => {
  if (
    input.channel === 'AUTO' &&
    !input.phoneNumber &&
    !input.email
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['email'],
      message: 'Enter your email or mobile number.',
    });
  }

  if (input.channel === 'PHONE' && !input.phoneNumber) {
    ctx.addIssue({
      code: 'custom',
      path: ['phoneNumber'],
      message: 'Mobile number is required.',
    });
  }

  if (input.channel === 'EMAIL' && !input.email) {
    ctx.addIssue({
      code: 'custom',
      path: ['email'],
      message: 'Email address is required.',
    });
  }
});

export const checkoutSendOtpSchema = z.object({
  checkoutId,
  channel: z.enum(['PHONE', 'EMAIL']),
}).strict();

export const checkoutVerifyOtpSchema = z.object({
  checkoutId,
  channel: z.enum(['PHONE', 'EMAIL']),
  otp: z.string().regex(/^\d{6}$/),
}).strict();

export const checkoutCompleteSchema = z.object({
  checkoutId,
}).strict();
