// =============================================================================
// Bot entry point — Telegraf + middleware + command routing
// =============================================================================
import 'dotenv/config'
import { Telegraf, session, Scenes } from 'telegraf'
import type { BotContext, SessionData } from './context/bot.context'

import { loggingMiddleware }   from './middleware/logging.middleware'
import { rateLimitMiddleware } from './middleware/rate-limit.middleware'
import { authMiddleware }      from './middleware/auth.middleware'

import { handleBotError } from './filters/error.filter'

import { startCommand, handleContactMessage }              from './commands/start.command'
import { shiftCommand, handleShiftStart, handleShiftStop } from './commands/shift.command'
import { salaryCommand }                                   from './commands/salary.command'
import { projectsCommand, projectDetailCallback }          from './commands/projects.command'
import { locationCommand, handleLocationMessage }          from './commands/location.command'
import { advanceCommand }                                  from './commands/advance.command'
import { statsCommand }                                    from './commands/stats.command'
import { adminCommand } from './commands/admin.command'
import { adminMenu, routeAdminCallback } from './admin/index'

// ─── Bot instance ─────────────────────────────────────────────────────────────

const token = process.env.TELEGRAM_BOT_TOKEN
if (!token) {
  console.warn('[bot] TELEGRAM_BOT_TOKEN not set — bot idle.')
  setInterval(() => {}, 1 << 30)
  process.exit(0)
}

const bot = new Telegraf<BotContext>(token, {
  handlerTimeout: 30_000,
})

// ─── Session (in-memory; swap for Redis session store in production) ──────────
bot.use(session({
  defaultSession: (): SessionData => ({
    cursor:  0,
    __scenes: {},
  }),
}))

// ─── Scene manager ────────────────────────────────────────────────────────────
const stage = new Scenes.Stage<BotContext>([])
bot.use(stage.middleware())

// ─── Global middleware (order matters) ────────────────────────────────────────
bot.use(loggingMiddleware)
bot.use(rateLimitMiddleware)
bot.use(authMiddleware)

// ─── Error handler ────────────────────────────────────────────────────────────
bot.catch(handleBotError)

// ─── Commands ─────────────────────────────────────────────────────────────────
bot.command('start',    ctx => startCommand(ctx))
bot.command('shift',    ctx => shiftCommand(ctx))
bot.command('salary',   ctx => salaryCommand(ctx))
bot.command('projects', ctx => projectsCommand(ctx))
bot.command('location', ctx => locationCommand(ctx))
bot.command('advance',  ctx => advanceCommand(ctx))
bot.command('stats',    ctx => statsCommand(ctx))
bot.command('admin',    ctx => adminCommand(ctx))

// ─── Keyboard button text routing ─────────────────────────────────────────────
const TEXT_ROUTES: Record<string, (ctx: BotContext) => Promise<void>> = {
  '🕐 Начать смену':    ctx => shiftCommand(ctx),
  '⏹ Завершить смену': ctx => shiftCommand(ctx),
  '💰 Моя зарплата':   ctx => salaryCommand(ctx),
  '📍 Проекты':        ctx => projectsCommand(ctx),
  '💳 Аванс':          ctx => advanceCommand(ctx),
  '📊 Статистика':     ctx => statsCommand(ctx),
  '⚙️ Администрация':  ctx => adminCommand(ctx),
}

bot.on('text', async ctx => {
  const text = ctx.message.text.trim()

  if (text === '❌ Отмена') {
    ctx.session.shiftData        = undefined
    ctx.session.advanceData      = undefined
    ctx.session.pendingMsgUserId = undefined
    await ctx.reply('Действие отменено.')
    return
  }

  // Admin: forward message to worker
  if (ctx.session.pendingMsgUserId) {
    const targetId = ctx.session.pendingMsgUserId
    ctx.session.pendingMsgUserId = undefined
    const target = await (await import('@/lib/prisma')).prisma.user.findUnique({ where: { id: targetId } })
    if (target?.telegramId) {
      await ctx.telegram.sendMessage(
        target.telegramId.toString(),
        `📨 Сообщение от менеджера:\n\n${text}`,
      )
      await ctx.reply('✅ Сообщение отправлено.')
    } else {
      await ctx.reply('❌ Не удалось отправить — пользователь не привязан к Telegram.')
    }
    return
  }

  const handler = TEXT_ROUTES[text]
  if (handler) {
    await handler(ctx)
    return
  }

  // Advance wizard: collect amount then reason
  if (ctx.session.advanceData !== undefined) {
    const {
      handleAdvanceAmountInput,
      handleAdvanceReasonInput,
      confirmAdvanceRequest,
    } = await import('./commands/advance.command')

    if (text === '✅ Отправить запрос') {
      await confirmAdvanceRequest(ctx)
    } else if (ctx.session.advanceData.amount === undefined) {
      await handleAdvanceAmountInput(ctx, text)
    } else if (ctx.session.advanceData.reason === undefined) {
      await handleAdvanceReasonInput(ctx, text)
    }
  }
})

// ─── Contact & Location ───────────────────────────────────────────────────────
bot.on('contact',  ctx => handleContactMessage(ctx))
bot.on('location', ctx => handleLocationMessage(ctx))

// ─── Callback queries ─────────────────────────────────────────────────────────
bot.on('callback_query', async ctx => {
  if (!('data' in ctx.callbackQuery)) return
  const data = ctx.callbackQuery.data

  // Admin workflow — all 'a:*' callbacks
  if (await routeAdminCallback(ctx, data)) return

  // Worker-facing callbacks
  if (data.startsWith('shift:start:'))    return handleShiftStart(ctx, data.slice(12))
  if (data === 'shift:stop')              return handleShiftStop(ctx)
  if (data.startsWith('project:detail:')) return projectDetailCallback(ctx, data.slice(15))
  if (data === 'project:list')            return projectsCommand(ctx)
  if (data === 'advance:request')         return advanceCommand(ctx)
  if (data === 'admin:menu')              return adminMenu(ctx)

  await ctx.answerCbQuery()
})

// ─── Launch ───────────────────────────────────────────────────────────────────
async function launch(): Promise<void> {
  const mode = process.env.TELEGRAM_MODE ?? 'polling'

  if (mode === 'webhook') {
    const url    = process.env.APP_URL!
    const path   = process.env.TELEGRAM_WEBHOOK_PATH ?? '/api/telegram/webhook'
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET

    await bot.telegram.setWebhook(`${url}${path}`, { secret_token: secret })
    console.log(`[bot] Webhook registered: ${url}${path}`)
    // In webhook mode the Next.js API route drives bot.handleUpdate()
  } else {
    await bot.launch()
    console.log('[bot] Long-polling started')
  }
}

launch().catch(err => {
  console.error('[bot] Fatal:', err)
  process.exit(1)
})

process.once('SIGINT',  () => bot.stop('SIGINT'))
process.once('SIGTERM', () => bot.stop('SIGTERM'))

export { bot }
