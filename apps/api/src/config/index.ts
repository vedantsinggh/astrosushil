import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod/v3';

// Load environment variables from .env file if available
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const configSchema = z.object({
  CHECKOUT_OTP_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),

  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().url('DATABASE_URL must be a valid connection string'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters long for security'),
  JWT_ACCESS_EXPIRES_IN: z.string().default(process.env.ACCESS_TOKEN_EXPIRES_IN || process.env.JWT_ACCESS_EXPIRES_IN || '30m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default(process.env.REFRESH_TOKEN_EXPIRES_IN || process.env.JWT_REFRESH_EXPIRES_IN || '60d'),
  // Staff (admin) sessions end after this long with no activity; each refresh extends it (owner decision 2026-12-04).
  STAFF_SESSION_IDLE_TIMEOUT: z.string().regex(/^\d+[smhd]$/, 'STAFF_SESSION_IDLE_TIMEOUT must look like 24h').default('24h'),
  AUTH_COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('lax'),
  AUTH_COOKIE_SECURE: z.string().optional().transform((value) => value === undefined ? undefined : value === 'true' || value === '1'),
  AUTH_COOKIE_DOMAIN: z.string().optional(),

  // Development Master OTP Configuration
  DEV_MASTER_OTP: z.string().optional().default('4444'),
  ALLOW_DEV_MASTER_OTP: z
    .string()
    .optional()
    .transform((val) => val === 'true' || val === '1'),

  // Email Transport Configuration
  EMAIL_HOST: z.string().optional(),
  EMAIL_PORT: z.coerce.number().int().optional(),
  EMAIL_USER: z.string().optional(),
  EMAIL_PASSWORD: z.string().optional(),
  EMAIL_FROM: z.string().default('Astro Sushil <noreply@astrosushil.com>'),

  // Google Sign-In: comma-separated OAuth client IDs whose ID tokens this API accepts
  // (the `aud` claim). Include the Web client ID used as `serverClientId` on Android
  // and the iOS client ID. Required in production; Google sign-in is refused without it.
  GOOGLE_OAUTH_CLIENT_IDS: z.string().optional().default(''),

  // Google Merchant API v1. Writes are opt-in and remain dry-run until explicitly enabled.
  GOOGLE_MERCHANT_ENABLED: z.string().optional().default('false').transform((value) => value === 'true'),
  GOOGLE_MERCHANT_DRY_RUN: z.string().optional().default('true').transform((value) => value !== 'false'),
  GOOGLE_MERCHANT_ACCOUNT_ID: z.string().optional().default('5718303495'),
  GOOGLE_MERCHANT_DATA_SOURCE_ID: z.string().optional().default(''),
  GOOGLE_MERCHANT_CREDENTIALS_FILE: z.string().optional().default(''),
  GOOGLE_MERCHANT_SYNC_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(300),
  GOOGLE_MERCHANT_RECONCILIATION_ENABLED: z.string().optional().default('false').transform((value) => value === 'true'),

  // Firebase Cloud Messaging (FCM) Push Notifications
  FCM_SERVER_KEY: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),

  // OpenRouter & Jyoti AI Assistant Configuration
  LLM_PROVIDER: z.string().default('openrouter'),
  OPENROUTER_API_KEY: z.string().optional().default(''),
  OPENROUTER_MODEL: z.string().default('poolside/laguna-s-2.1:free'),
  JYOTI_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(20),
  JYOTI_DAILY_LIMIT: z.coerce.number().int().positive().default(200),

  // Automated PDF Quality Assurance Gate Configuration (true by default in production, set false in dev)
  REPORT_PDF_QA_ENABLED: z
    .string()
    .optional()
    .transform((val) => val === undefined || val.toLowerCase().trim() !== 'false'),
});

export type Config = z.infer<typeof configSchema>;

function loadConfig(): Config {
  const result = configSchema.safeParse(process.env);

  if (!result.success) {
    console.error('❌ Invalid environment variable configuration:');
    const formattedErrors = result.error.format();
    for (const [key, value] of Object.entries(formattedErrors)) {
      if (key !== '_errors' && value && '_errors' in value && Array.isArray(value._errors) && value._errors.length > 0) {
        console.error(`  - ${key}: ${value._errors.join(', ')}`);
      }
    }
    throw new Error('Environment variable validation failed. Application cannot start.');
  }

  const authCookieSecure = result.data.AUTH_COOKIE_SECURE ?? result.data.NODE_ENV === 'production';
  if (result.data.NODE_ENV === 'production' && !authCookieSecure) {
    throw new Error('AUTH_COOKIE_SECURE must be true in production');
  }
  if (result.data.AUTH_COOKIE_SAME_SITE === 'none' && !authCookieSecure) {
    throw new Error('AUTH_COOKIE_SECURE must be true when AUTH_COOKIE_SAME_SITE=none');
  }

  return { ...result.data, AUTH_COOKIE_SECURE: authCookieSecure };
}

export const config = loadConfig();
