import { type MiddlewareFn } from 'telegraf'
import { prisma } from '@/lib/prisma'
import type { BotContext } from '../context/bot.context'

/**
 * Resolves Telegram identity to a DB User + Organization.
 * Attaches dbUser, dbOrg, userRole to ctx.
 * Does NOT block unregistered users — handlers check ctx.dbUser themselves.
 */
export const authMiddleware: MiddlewareFn<BotContext> = async (ctx, next) => {
  const telegramId = ctx.from?.id

  if (!telegramId) {
    ctx.dbUser   = null
    ctx.dbOrg    = null
    ctx.userRole = null
    return next()
  }

  const user = await prisma.user.findUnique({
    where:   { telegramId: BigInt(telegramId), deletedAt: null },
    include: { organization: true },
  })

  ctx.dbUser   = user
  ctx.dbOrg    = user?.organization ?? null
  ctx.userRole = user?.role ?? null

  return next()
}
