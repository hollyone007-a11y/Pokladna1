import type { BotContext } from '../context/bot.context'

export async function handleBotError(err: unknown, ctx: BotContext): Promise<void> {
  const requestId = ctx.requestId ?? 'unknown'
  const userId    = ctx.from?.id

  console.error(JSON.stringify({
    level:     'error',
    requestId,
    userId,
    updateType: ctx.updateType,
    error:     err instanceof Error ? { message: err.message, stack: err.stack } : String(err),
  }))

  try {
    await ctx.reply(
      '❌ Произошла ошибка. Попробуйте ещё раз или напишите /start для перезапуска.',
    )
  } catch {
    // ignore — chat may be unavailable
  }
}
