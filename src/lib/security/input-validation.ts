// =============================================================================
// input-validation.ts — Production Zod schemas for all API boundaries
// =============================================================================
import { z } from 'zod'

// ─── Primitives ───────────────────────────────────────────────────────────────

const cuid   = z.string().regex(/^c[a-z0-9]{24}$/, 'Invalid ID')
const money  = z.coerce.number().min(0).max(10_000_000).multipleOf(0.01)
const phone  = z.string().regex(/^\+?[0-9\s\-\(\)]{6,20}$/, 'Invalid phone number')
const coord  = z.object({
  lat:      z.number().min(-90).max(90),
  lng:      z.number().min(-180).max(180),
  accuracy: z.number().nonnegative().max(10_000).optional(),
  mocked:   z.literal(false).optional(),   // never accept mocked coordinates
})
const dateStr = z.string().datetime()
const period  = z.object({ year: z.coerce.number().min(2020).max(2100), month: z.coerce.number().min(1).max(12) })

// ─── Auth ─────────────────────────────────────────────────────────────────────

export const telegramLoginSchema = z.object({
  id:         z.number().int().positive(),
  first_name: z.string().max(255).optional(),
  last_name:  z.string().max(255).optional(),
  username:   z.string().max(255).optional(),
  photo_url:  z.string().url().optional(),
  auth_date:  z.number().int().positive(),
  hash:       z.string().length(64).regex(/^[0-9a-f]+$/),
})

export const devLoginSchema = z.object({
  username: z.string().min(1).max(100),
})

// ─── Users ────────────────────────────────────────────────────────────────────

export const createWorkerSchema = z.object({
  firstName:    z.string().min(1).max(255),
  lastName:     z.string().max(255).optional(),
  phone:        phone.optional(),
  email:        z.string().email().optional(),
  position:     z.string().max(255).optional(),
  hourlyRate:   money.optional(),
  monthlyRate:  money.optional(),
  role:         z.enum(['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT', 'WORKER']).default('WORKER'),
})

export const updateWorkerSchema = createWorkerSchema.partial()

// ─── Shifts ───────────────────────────────────────────────────────────────────

export const createShiftSchema = z.object({
  workerId:       cuid,
  projectId:      cuid.optional(),
  locationId:     cuid.optional(),
  title:          z.string().max(255).optional(),
  type:           z.enum(['REGULAR', 'OVERTIME', 'NIGHT', 'WEEKEND', 'HOLIDAY', 'REMOTE', 'ON_CALL']).default('REGULAR'),
  scheduledStart: dateStr,
  scheduledEnd:   dateStr,
  hourlyRate:     money.optional(),
  requirePhoto:   z.boolean().default(false),
  requireLocation:z.boolean().default(true),
  notes:          z.string().max(2000).optional(),
}).refine(
  d => new Date(d.scheduledEnd) > new Date(d.scheduledStart),
  { message: 'scheduledEnd must be after scheduledStart', path: ['scheduledEnd'] },
)

export const startShiftSchema = z.object({
  shiftId: cuid,
  geo:     coord,
  photoFileId: z.string().max(255).optional(),
})

export const stopShiftSchema = z.object({
  shiftId:     cuid,
  breakMinutes: z.number().int().min(0).max(600).default(0),
  geo:          coord.optional(),
  photoFileId:  z.string().max(255).optional(),
  notes:        z.string().max(1000).optional(),
})

// ─── Locations ────────────────────────────────────────────────────────────────

export const createLocationSchema = z.object({
  name:        z.string().min(1).max(255),
  type:        z.enum(['OFFICE', 'WAREHOUSE', 'CONSTRUCTION_SITE', 'REMOTE', 'CLIENT_SITE', 'CUSTOM']).default('CONSTRUCTION_SITE'),
  address:     z.string().max(1000).optional(),
  city:        z.string().max(100).optional(),
  country:     z.string().max(10).default('CZ'),
  latitude:    z.number().min(-90).max(90).optional(),
  longitude:   z.number().min(-180).max(180).optional(),
  radiusMeters:z.number().int().min(20).max(10_000).default(150),
  timezone:    z.string().max(50).default('UTC'),
})

// ─── Projects ─────────────────────────────────────────────────────────────────

export const createProjectSchema = z.object({
  name:        z.string().min(1).max(255),
  code:        z.string().max(50).regex(/^[A-Z0-9\-_]+$/).optional(),
  description: z.string().max(5000).optional(),
  locationId:  cuid.optional(),
  managerId:   cuid.optional(),
  startDate:   z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  endDate:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  budget:      money.optional(),
  currency:    z.string().length(3).default('CZK'),
  clientName:  z.string().max(255).optional(),
})

// ─── Payroll ──────────────────────────────────────────────────────────────────

export const computePayrollSchema = z.object({
  userId: cuid,
  ...period.shape,
})

export const payrollActionSchema = z.object({
  action:        z.enum(['approve', 'pay']),
  paymentMethod: z.enum(['BANK_TRANSFER', 'CASH', 'CRYPTO', 'CARD', 'OTHER']).optional(),
  paymentRef:    z.string().max(255).optional(),
})

// ─── Advances ─────────────────────────────────────────────────────────────────

export const requestAdvanceSchema = z.object({
  amount:           money.min(1, 'Amount must be positive'),
  reason:           z.string().min(10, 'Please provide a reason (min 10 chars)').max(1000),
  repayInPeriods:   z.number().int().min(1).max(24).optional(),
  autoDeductMonthly:money.optional(),
})

// ─── Tax rules ────────────────────────────────────────────────────────────────

export const createTaxRuleSchema = z.object({
  type:          z.enum(['INCOME_TAX', 'SOCIAL_SECURITY', 'PENSION', 'HEALTH_INSURANCE', 'UNEMPLOYMENT', 'LOCAL_TAX', 'VAT', 'OTHER']),
  party:         z.enum(['EMPLOYEE', 'EMPLOYER']).default('EMPLOYEE'),
  name:          z.string().min(1).max(255),
  rate:          z.number().min(0).max(1, 'Rate must be between 0 and 1 (e.g. 0.15 for 15%)'),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  effectiveTo:   z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  minBase:       money.optional(),
  maxBase:       money.optional(),
})

// ─── Photos ───────────────────────────────────────────────────────────────────

export const uploadPhotoSchema = z.object({
  shiftId:       cuid.optional(),
  type:          z.enum(['CHECK_IN_SELFIE', 'CHECK_OUT_SELFIE', 'LOCATION_PROOF', 'WORK_PROGRESS', 'WORK_COMPLETION', 'INCIDENT', 'DOCUMENT_SCAN', 'OTHER']),
  latitude:      z.number().min(-90).max(90).optional(),
  longitude:     z.number().min(-180).max(180).optional(),
  telegramFileId:z.string().max(255).optional(),
})

// ─── Notifications ────────────────────────────────────────────────────────────

export const sendNotificationSchema = z.object({
  userIds:  z.array(cuid).min(1).max(500),
  type:     z.enum(['SYSTEM_ANNOUNCEMENT', 'CUSTOM', 'SHIFT_REMINDER']).default('CUSTOM'),
  channel:  z.enum(['TELEGRAM', 'EMAIL', 'SMS']).default('TELEGRAM'),
  title:    z.string().max(500).optional(),
  body:     z.string().min(1).max(4000),
  payload:  z.record(z.unknown()).optional(),
})

// ─── Report export ────────────────────────────────────────────────────────────

export const exportReportSchema = z.object({
  ...period.shape,
  format:    z.enum(['xlsx', 'csv', 'text']).default('xlsx'),
  projectId: cuid.optional(),
})

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function parseBody<T>(schema: z.ZodSchema<T>, data: unknown): { data: T; error: null } | { data: null; error: string } {
  const result = schema.safeParse(data)
  if (!result.success) {
    const msg = result.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ')
    return { data: null, error: msg }
  }
  return { data: result.data, error: null }
}
