// =============================================================================
// audit.ts — Immutable audit log service (writes to Log model)
// The Log table has a DB-level trigger preventing UPDATE/DELETE.
// This service is the single write path — never use prisma.log.update/delete.
// =============================================================================
import { prisma } from '@/lib/prisma'
import type { LogAction, LogLevel } from '@prisma/client'

export interface AuditEvent {
  organizationId?: string
  actorId?:        string
  action:          LogAction
  level?:          LogLevel
  resource:        string
  resourceId?:     string
  description?:    string
  before?:         Record<string, unknown>
  after?:          Record<string, unknown>
  diff?:           Record<string, unknown>
  ipAddress?:      string
  userAgent?:      string
  requestId?:      string
  sessionId?:      string
  telegramUpdateId?: bigint
  durationMs?:     number
  errorCode?:      string
  errorMessage?:   string
  metadata?:       Record<string, unknown>
}

/**
 * Writes an audit log entry. Never throws — audit must never break request flow.
 * Returns the created log ID on success, null on failure.
 */
export async function writeAuditLog(event: AuditEvent): Promise<string | null> {
  try {
    const log = await prisma.log.create({
      data: {
        organizationId:  event.organizationId,
        actorId:         event.actorId,
        action:          event.action,
        level:           event.level ?? 'INFO',
        resource:        event.resource,
        resourceId:      event.resourceId,
        description:     event.description,
        before:          sanitize(event.before),
        after:           sanitize(event.after),
        diff:            sanitize(event.diff),
        ipAddress:       event.ipAddress,
        userAgent:       event.userAgent?.slice(0, 500),
        requestId:       event.requestId,
        sessionId:       event.sessionId,
        telegramUpdateId: event.telegramUpdateId,
        durationMs:      event.durationMs,
        errorCode:       event.errorCode,
        errorMessage:    event.errorMessage?.slice(0, 2000),
        metadata:        event.metadata ?? {},
      },
    })
    return log.id
  } catch (err) {
    // Never propagate — log to stderr only
    console.error('[audit] failed to write log:', err)
    return null
  }
}

// Shorthand aliases
export const audit = {
  create: (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'CREATE' }),
  update: (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'UPDATE' }),
  delete: (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'SOFT_DELETE' }),
  login:  (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'LOGIN' }),
  logout: (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'LOGOUT' }),
  approve:(e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'APPROVE' }),
  reject: (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'REJECT' }),
  export: (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'EXPORT' }),
  checkin:(e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'CHECK_IN' }),
  checkout:(e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'CHECK_OUT' }),
  system: (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'SYSTEM', level: 'WARN' }),
  error:  (e: Omit<AuditEvent, 'action'>) => writeAuditLog({ ...e, action: 'SYSTEM', level: 'ERROR' }),
}

// ─── Diff helper ──────────────────────────────────────────────────────────────

/**
 * Computes a shallow diff between before/after snapshots.
 * Only includes changed keys.
 */
export function computeDiff(
  before: Record<string, unknown>,
  after:  Record<string, unknown>,
): Record<string, { from: unknown; to: unknown }> {
  const result: Record<string, { from: unknown; to: unknown }> = {}
  const keys = new Set([...Object.keys(before), ...Object.keys(after)])

  for (const key of keys) {
    if (SENSITIVE_KEYS.has(key)) continue
    if (before[key] !== after[key]) {
      result[key] = { from: before[key], to: after[key] }
    }
  }

  return result
}

// ─── PII sanitization ─────────────────────────────────────────────────────────

const SENSITIVE_KEYS = new Set([
  'password', 'passwordHash', 'secret', 'token', 'refreshToken',
  'phone', 'taxId', 'bankAccount', 'hash', 'authKey',
  'encryptedData', 'privateKey',
])

function sanitize(obj: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!obj) return undefined
  const result: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    result[k] = SENSITIVE_KEYS.has(k) ? '[REDACTED]' : v
  }
  return result
}
