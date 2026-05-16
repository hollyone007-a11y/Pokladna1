import type { BotContext } from '../context/bot.context'
import { UNREGISTERED_MSG, hasRole, FORBIDDEN_MSG } from '../guards/role.guard'
import { prisma } from '@/lib/prisma'
import { Markup } from 'telegraf'

export async function adminCommand(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser) {
    await ctx.reply(UNREGISTERED_MSG)
    return
  }

  if (!hasRole(ctx, 'MANAGER')) {
    await ctx.reply(FORBIDDEN_MSG)
    return
  }

  const orgId = ctx.dbOrg!.id

  const [pendingAdvances, suspicious, missingCheckouts] = await Promise.all([
    prisma.advance.count({
      where: { organizationId: orgId, status: { in: ['REQUESTED', 'UNDER_REVIEW'] } },
    }),
    prisma.shift.count({
      where: { organizationId: orgId, isSuspicious: true, status: 'IN_PROGRESS', deletedAt: null },
    }),
    prisma.shift.count({
      where: {
        organizationId: orgId,
        status:         'IN_PROGRESS',
        actualStart:    { lt: new Date(Date.now() - 12 * 3600_000) },
        deletedAt:      null,
      },
    }),
  ])

  const alerts: string[] = []
  if (pendingAdvances)   alerts.push(`⚠️ Авансов ожидает: *${pendingAdvances}*`)
  if (suspicious)        alerts.push(`🚨 Подозрительных смен: *${suspicious}*`)
  if (missingCheckouts)  alerts.push(`⏰ Забыли отметиться: *${missingCheckouts}*`)

  const alertBlock = alerts.length > 0
    ? `\n🔔 *Требуют внимания:*\n${alerts.join('\n')}\n`
    : '\n✅ Нет срочных задач\n'

  await ctx.reply(
    `⚙️ *Панель администратора*\n${alertBlock}`,
    {
      parse_mode: 'Markdown',
      reply_markup: Markup.inlineKeyboard([
        [Markup.button.callback('👥 Сотрудники онлайн', 'admin:online')],
        [Markup.button.callback('💳 Авансы', 'admin:advances'), Markup.button.callback('📊 Отчёт', 'admin:report')],
        [Markup.button.callback('📍 Смены сегодня', 'admin:shifts_today')],
        ...(hasRole(ctx, 'OWNER') ? [[Markup.button.callback('⚙️ Настройки', 'admin:settings')]] : []),
      ]).reply_markup,
    },
  )
}

export async function adminOnlineCallback(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser || !hasRole(ctx, 'MANAGER')) return

  const activeShifts = await prisma.shift.findMany({
    where: {
      organizationId: ctx.dbOrg!.id,
      status:         'IN_PROGRESS',
      deletedAt:      null,
    },
    include: { worker: true, location: true },
    orderBy: { actualStart: 'asc' },
    take:    20,
  })

  if (activeShifts.length === 0) {
    await ctx.editMessageText('👥 Сейчас никто не на смене.')
    return
  }

  let text = `👥 *На смене сейчас (${activeShifts.length}):*\n\n`
  for (const s of activeShifts) {
    const elapsed = Math.round((Date.now() - s.actualStart!.getTime()) / 60_000)
    const h = Math.floor(elapsed / 60)
    const m = elapsed % 60
    text += `• ${s.worker.firstName} ${s.worker.lastName ?? ''} — ${h}ч ${m}мин\n`
    if (s.location) text += `  📍 ${s.location.name}\n`
  }

  await ctx.editMessageText(text, {
    parse_mode:   'Markdown',
    reply_markup: Markup.inlineKeyboard([
      [Markup.button.callback('🔄 Обновить', 'admin:online')],
      [Markup.button.callback('◀️ Меню', 'admin:menu')],
    ]).reply_markup,
  })
}

export async function adminAdvancesCallback(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser || !hasRole(ctx, 'MANAGER')) return

  const advances = await prisma.advance.findMany({
    where: {
      organizationId: ctx.dbOrg!.id,
      status:         { in: ['REQUESTED', 'UNDER_REVIEW'] },
      deletedAt:      null,
    },
    include: { user: true },
    orderBy: { requestedAt: 'asc' },
    take:    10,
  })

  if (advances.length === 0) {
    await ctx.editMessageText('💳 Нет запросов на аванс.')
    return
  }

  const currency = ctx.dbOrg?.currency ?? 'CZK'
  let text = `💳 *Запросы на аванс (${advances.length}):*\n\n`

  for (const a of advances) {
    text += `👤 ${a.user.firstName} ${a.user.lastName ?? ''}\n`
    text += `   💰 ${Number(a.amount).toFixed(2)} ${currency}\n`
    text += `   📝 ${a.reason.slice(0, 60)}${a.reason.length > 60 ? '…' : ''}\n\n`
  }

  const buttons = advances.slice(0, 5).map(a => [
    Markup.button.callback(`✅ ${a.user.firstName} — ${Number(a.amount).toFixed(0)}`, `admin:advance:approve:${a.id}`),
    Markup.button.callback('❌', `admin:advance:reject:${a.id}`),
  ])

  await ctx.editMessageText(text, {
    parse_mode:   'Markdown',
    reply_markup: Markup.inlineKeyboard([...buttons, [Markup.button.callback('◀️ Меню', 'admin:menu')]]).reply_markup,
  })
}

export async function advanceApproveCallback(ctx: BotContext, advanceId: string): Promise<void> {
  if (!ctx.dbUser || !hasRole(ctx, 'MANAGER')) return

  const advance = await prisma.advance.findUnique({
    where: { id: advanceId },
    include: { user: true },
  })

  if (!advance || advance.organizationId !== ctx.dbOrg!.id) {
    await ctx.answerCbQuery('Аванс не найден')
    return
  }

  await prisma.advance.update({
    where: { id: advanceId },
    data: {
      status:      'APPROVED',
      approvedById: ctx.dbUser.id,
      approvedAt:  new Date(),
      reviewedAt:  new Date(),
    },
  })

  await ctx.answerCbQuery('✅ Аванс одобрен')

  // Notify worker
  if (advance.user.telegramId) {
    await ctx.telegram.sendMessage(
      advance.user.telegramId.toString(),
      `✅ Ваш аванс на *${Number(advance.amount).toFixed(2)} ${ctx.dbOrg?.currency ?? 'CZK'}* одобрен!\n\nОжидайте выплату.`,
      { parse_mode: 'Markdown' },
    )
  }

  await adminAdvancesCallback(ctx)
}
