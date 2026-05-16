// =============================================================================
// env-validation.ts — Strict Zod schema for all environment variables
// Call validateEnv() once at startup — throws on misconfiguration.
// =============================================================================
import { z } from 'zod'

const envSchema = z.object({
  // ─── App ────────────────────────────────────────────────────────────────────
  NODE_ENV:    z.enum(['development', 'test', 'production']).default('production'),
  PORT:        z.coerce.number().int().min(1).max(65535).default(3000),
  APP_URL:     z.string().url('APP_URL must be a valid URL'),

  // ─── Database ───────────────────────────────────────────────────────────────
  DATABASE_URL: z.string().min(10, 'DATABASE_URL is required'),

  // ─── Auth ───────────────────────────────────────────────────────────────────
  AUTH_SECRET: z.string()
    .min(32, 'AUTH_SECRET must be at least 32 characters')
    .refine(s => s !== 'dev-secret-change-me-please-32chars-min', {
      message: 'AUTH_SECRET must not be the default dev value in production',
    }),

  ENCRYPTION_KEY: z.string()
    .regex(/^[0-9a-f]{64}$/, 'ENCRYPTION_KEY must be exactly 64 hex characters (32 bytes)')
    .refine(s => s !== '0'.repeat(64), {
      message: 'ENCRYPTION_KEY must not be all-zeros in production',
    }),

  ALLOW_DEV_LOGIN: z.string()
    .transform(v => v === 'true')
    .default('false'),

  // ─── Telegram ───────────────────────────────────────────────────────────────
  TELEGRAM_BOT_TOKEN:     z.string().optional(),
  TELEGRAM_BOT_USERNAME:  z.string().optional(),
  TELEGRAM_WEBHOOK_SECRET:z.string()
    .min(32, 'TELEGRAM_WEBHOOK_SECRET should be at least 32 chars')
    .optional(),
  TELEGRAM_MODE:          z.enum(['webhook', 'polling']).default('webhook'),
  TELEGRAM_WEBHOOK_PATH:  z.string().default('/api/telegram/webhook'),
  TELEGRAM_ADMIN_CHAT_ID: z.string().optional(),

  // ─── Redis ──────────────────────────────────────────────────────────────────
  REDIS_URL:      z.string().optional(),
  REDIS_PASSWORD: z.string().optional(),

  // ─── Storage ────────────────────────────────────────────────────────────────
  S3_ENDPOINT:   z.string().optional(),
  S3_BUCKET:     z.string().default('workforce-uploads'),
  S3_ACCESS_KEY: z.string().optional(),
  S3_SECRET_KEY: z.string().optional(),
  S3_REGION:     z.string().default('auto'),

  // ─── Rate limiting ──────────────────────────────────────────────────────────
  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60_000),
  RATE_LIMIT_MAX:       z.coerce.number().default(30),

  // ─── Misc ───────────────────────────────────────────────────────────────────
  LOG_LEVEL:          z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  LOG_PRETTY:         z.string().transform(v => v === 'true').default('false'),
  GOOGLE_MAPS_API_KEY:z.string().default(''),
})

export type Env = z.infer<typeof envSchema>

let _validated: Env | null = null

export function validateEnv(): Env {
  if (_validated) return _validated

  const result = envSchema.safeParse(process.env)

  if (!result.success) {
    const issues = result.error.issues
      .map(i => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n')
    throw new Error(`Environment validation failed:\n${issues}`)
  }

  // Production-only checks
  if (result.data.NODE_ENV === 'production') {
    if (result.data.ALLOW_DEV_LOGIN) {
      throw new Error('ALLOW_DEV_LOGIN must be false in production')
    }
  }

  _validated = result.data
  return _validated
}

/** Reset for testing — do not use in production code */
export function _resetEnvCache(): void {
  _validated = null
}
