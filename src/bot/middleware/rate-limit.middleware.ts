import { type MiddlewareFn } from 'telegraf'
import type { BotContext } from '../context/bot.context'

// In-memory sliding window — replace with Redis for multi-instance deployments
const windows = new Map<number, number[]>()

const WINDOW_MS  = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000)
const MAX_EVENTS = Number(process.env.RATE_LIMIT_MAX ?? 30)

export const rateLimitMiddleware: MiddlewareFn<BotContext> = async (ctx, next) => {
  const userId = ctx.from?.id
  if (!userId) return next()

  const now  = Date.now()
  const hits = (windows.get(userId) ?? []).filter(t => now - t < WINDOW_MS)
  hits.push(now)
  windows.set(userId, hits)

  if (hits.length > MAX_EVENTS) {
    await ctx.reply('⏳ Too many requests. Please slow down.')
    return
  }

  return next()
}
