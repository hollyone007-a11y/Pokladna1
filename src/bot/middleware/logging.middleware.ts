import { type MiddlewareFn } from 'telegraf'
import { randomUUID } from 'crypto'
import type { BotContext } from '../context/bot.context'

export const loggingMiddleware: MiddlewareFn<BotContext> = async (ctx, next) => {
  const requestId = randomUUID()
  ctx.requestId   = requestId

  const start      = Date.now()
  const updateType = ctx.updateType
  const userId     = ctx.from?.id
  const text       = 'message' in ctx.update ? (ctx.update.message as { text?: string }).text : undefined

  try {
    await next()
  } finally {
    const ms = Date.now() - start
    if (process.env.LOG_LEVEL === 'debug' || ms > 3000) {
      console.log(JSON.stringify({
        requestId,
        updateType,
        userId,
        command: text?.split(' ')[0],
        durationMs: ms,
      }))
    }
  }
}
