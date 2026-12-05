import type { BotContext } from '../context/bot.context'
import type { UserRole } from '@prisma/client'

const ROLE_WEIGHT: Record<UserRole, number> = {
  OWNER:                 5,
  ADMIN:                 4,
  MANAGER:               3,
  SUPERVISOR:            2,
  ACCOUNTANT:            2,
  WORKER:                1,
}

/**
 * Returns true when the context user has at least the required role.
 * Usage: if (!hasRole(ctx, 'MANAGER')) return ctx.reply(FORBIDDEN_MSG)
 */
export function hasRole(ctx: BotContext, required: UserRole): boolean {
  const role = ctx.userRole as UserRole | null
  if (!role) return false
  return (ROLE_WEIGHT[role] ?? 0) >= (ROLE_WEIGHT[required] ?? 0)
}

export const FORBIDDEN_MSG =
  '🚫 У вас нет доступа к этой команде. Обратитесь к администратору.'

export const UNREGISTERED_MSG =
  '⚠️ Вы не зарегистрированы в системе. Используйте /start для регистрации.'
