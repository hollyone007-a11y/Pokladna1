// =============================================================================
// rbac.ts — Role-Based Access Control
// Replaces the minimal src/lib/rbac.ts with full role hierarchy + permission matrix
// =============================================================================
import { type NextRequest, NextResponse } from 'next/server'
import { getSession, type SessionPayload } from '@/lib/auth'
import type { UserRole } from '@prisma/client'
import { prisma } from '@/lib/prisma'

// ─── Role hierarchy ───────────────────────────────────────────────────────────

const ROLE_WEIGHT: Record<UserRole, number> = {
  OWNER:       100,
  ADMIN:       80,
  MANAGER:     60,
  SUPERVISOR:  40,
  ACCOUNTANT:  35,
  WORKER:      10,
}

export function roleAtLeast(role: UserRole, required: UserRole): boolean {
  return (ROLE_WEIGHT[role] ?? 0) >= (ROLE_WEIGHT[required] ?? 0)
}

// ─── Permission matrix ────────────────────────────────────────────────────────

type Resource = 'shift' | 'attendance' | 'user' | 'payroll' | 'advance' | 'project' | 'photo' | 'report' | 'org' | 'log'
type Action   = 'create' | 'read' | 'update' | 'delete' | 'approve' | 'assign' | 'export'

const PERMISSIONS: Record<`${Resource}:${Action}`, UserRole[]> = {
  'shift:create':       ['OWNER', 'ADMIN', 'MANAGER'],
  'shift:read':         ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT', 'WORKER'],
  'shift:update':       ['OWNER', 'ADMIN', 'MANAGER'],
  'shift:delete':       ['OWNER', 'ADMIN', 'MANAGER'],
  'shift:approve':      ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR'],
  'shift:assign':       ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR'],
  'shift:export':       ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'attendance:create':  ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'WORKER'],
  'attendance:read':    ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT'],
  'attendance:update':  ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR'],
  'attendance:delete':  ['OWNER', 'ADMIN', 'MANAGER'],
  'attendance:approve': ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR'],
  'attendance:assign':  ['OWNER', 'ADMIN', 'MANAGER'],
  'attendance:export':  ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'user:create':        ['OWNER', 'ADMIN', 'MANAGER'],
  'user:read':          ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT'],
  'user:update':        ['OWNER', 'ADMIN', 'MANAGER'],
  'user:delete':        ['OWNER', 'ADMIN'],
  'user:approve':       ['OWNER', 'ADMIN'],
  'user:assign':        ['OWNER', 'ADMIN', 'MANAGER'],
  'user:export':        ['OWNER', 'ADMIN', 'ACCOUNTANT'],
  'payroll:create':     ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'payroll:read':       ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'payroll:update':     ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'payroll:delete':     ['OWNER', 'ADMIN'],
  'payroll:approve':    ['OWNER', 'ADMIN', 'MANAGER'],
  'payroll:assign':     ['OWNER', 'ADMIN'],
  'payroll:export':     ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'advance:create':     ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT', 'WORKER'],
  'advance:read':       ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'advance:update':     ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'advance:delete':     ['OWNER', 'ADMIN'],
  'advance:approve':    ['OWNER', 'ADMIN', 'MANAGER'],
  'advance:assign':     ['OWNER', 'ADMIN'],
  'advance:export':     ['OWNER', 'ADMIN', 'ACCOUNTANT'],
  'project:create':     ['OWNER', 'ADMIN', 'MANAGER'],
  'project:read':       ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT', 'WORKER'],
  'project:update':     ['OWNER', 'ADMIN', 'MANAGER'],
  'project:delete':     ['OWNER', 'ADMIN'],
  'project:approve':    ['OWNER', 'ADMIN'],
  'project:assign':     ['OWNER', 'ADMIN', 'MANAGER'],
  'project:export':     ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'photo:create':       ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'WORKER'],
  'photo:read':         ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR'],
  'photo:update':       ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR'],
  'photo:delete':       ['OWNER', 'ADMIN', 'MANAGER'],
  'photo:approve':      ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR'],
  'photo:assign':       ['OWNER', 'ADMIN'],
  'photo:export':       ['OWNER', 'ADMIN', 'MANAGER'],
  'report:create':      ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'report:read':        ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'report:update':      ['OWNER', 'ADMIN'],
  'report:delete':      ['OWNER', 'ADMIN'],
  'report:approve':     ['OWNER', 'ADMIN'],
  'report:assign':      ['OWNER', 'ADMIN'],
  'report:export':      ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'org:create':         ['OWNER'],
  'org:read':           ['OWNER', 'ADMIN', 'MANAGER'],
  'org:update':         ['OWNER', 'ADMIN'],
  'org:delete':         ['OWNER'],
  'org:approve':        ['OWNER'],
  'org:assign':         ['OWNER'],
  'org:export':         ['OWNER', 'ADMIN'],
  'log:create':         ['OWNER', 'ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT', 'WORKER'],
  'log:read':           ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'],
  'log:update':         [],   // immutable
  'log:delete':         [],   // immutable
  'log:approve':        [],
  'log:assign':         [],
  'log:export':         ['OWNER', 'ADMIN'],
}

export function can(role: UserRole, resource: Resource, action: Action): boolean {
  const allowed = PERMISSIONS[`${resource}:${action}`]
  if (!allowed) return false
  return allowed.includes(role)
}

// ─── HTTP route guards ────────────────────────────────────────────────────────

export interface ApiSession extends SessionPayload {
  organizationId: string
  currency:       string
}

export async function requireRole(
  req:      NextRequest,
  atLeast:  UserRole,
): Promise<ApiSession | null> {
  const session = await getSession()
  if (!session) return null

  // Re-read user from DB to get organizationId + latest role
  const user = await prisma.user.findUnique({
    where:   { id: session.userId, deletedAt: null },
    include: { organization: true },
  })

  if (!user || user.status !== 'ACTIVE') return null
  if (!roleAtLeast(user.role, atLeast))  return null

  return {
    ...session,
    role:           user.role,
    organizationId: user.organizationId,
    currency:       user.organization.currency,
  }
}

// ─── Tenant isolation guard ───────────────────────────────────────────────────

/**
 * Checks that the requested resourceOrgId matches the session's organizationId.
 * Prevents cross-org data access.
 */
export function assertSameTenant(
  session:       ApiSession,
  resourceOrgId: string,
): boolean {
  return session.organizationId === resourceOrgId
}

// ─── Legacy compat (old 3-role RANK) ─────────────────────────────────────────
export { roleAtLeast as hasRole }

export class AuthError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message)
  }
}
