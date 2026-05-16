import type { BotContext } from '../context/bot.context'
import { UNREGISTERED_MSG } from '../guards/role.guard'
import { cancelKeyboard, confirmKeyboard, removeKeyboard } from '../keyboards/main.keyboard'
import { prisma } from '@/lib/prisma'
import { Markup } from 'telegraf'

export async function advanceCommand(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser) {
    await ctx.reply(UNREGISTERED_MSG)
    return
  }

  // Check for existing active advance
  const existing = await prisma.advance.findFirst({
    where: {
      userId:    ctx.dbUser.id,
      status:    { in: ['REQUESTED', 'UNDER_REVIEW', 'APPROVED', 'DISBURSED', 'PARTIALLY_REPAID'] },
      deletedAt: null,
    },
    orderBy: { requestedAt: 'desc' },
  })

  if (existing) {
    const statusLabel: Record<string, string> = {
      REQUESTED:        '🕐 На рассмотрении',
      UNDER_REVIEW:     '🔍 Проверяется',
      APPROVED:         '✅ Одобрен',
      DISBURSED:        '💰 Выдан',
      PARTIALLY_REPAID: '💳 Частично погашен',
    }

    const currency = ctx.dbOrg?.currency ?? 'CZK'
    await ctx.reply(
      `💳 *Активный аванс*\n\n` +
      `Сумма: *${Number(existing.amount).toFixed(2)} ${currency}*\n` +
      `Остаток: *${Number(existing.remainingAmount).toFixed(2)} ${currency}*\n` +
      `Статус: ${statusLabel[existing.status] ?? existing.status}\n` +
      `Дата: ${existing.requestedAt.toLocaleDateString('ru')}\n\n` +
      `_${existing.reason}_`,
      { parse_mode: 'Markdown' },
    )
    return
  }

  await ctx.reply(
    `💳 *Запрос аванса*\n\n` +
    `Введите сумму аванса (${ctx.dbOrg?.currency ?? 'CZK'}):`,
    { parse_mode: 'Markdown', reply_markup: cancelKeyboard.reply_markup },
  )

  ctx.session.advanceData = {}
}

export async function handleAdvanceAmountInput(ctx: BotContext, text: string): Promise<void> {
  if (!ctx.dbUser || !ctx.session.advanceData) return

  const amount = parseFloat(text.replace(',', '.'))

  if (isNaN(amount) || amount <= 0 || amount > 100_000) {
    await ctx.reply('⚠️ Введите корректную сумму (от 1 до 100 000):')
    return
  }

  ctx.session.advanceData.amount = amount

  await ctx.reply(
    `Сумма: *${amount.toFixed(2)} ${ctx.dbOrg?.currency ?? 'CZK'}*\n\n` +
    `Укажите причину запроса:`,
    { parse_mode: 'Markdown' },
  )
}

export async function handleAdvanceReasonInput(ctx: BotContext, text: string): Promise<void> {
  if (!ctx.dbUser || !ctx.session.advanceData?.amount) return

  if (text.trim().length < 10) {
    await ctx.reply('⚠️ Укажите причину подробнее (минимум 10 символов):')
    return
  }

  ctx.session.advanceData.reason = text.trim()
  const { amount, reason } = ctx.session.advanceData
  const currency = ctx.dbOrg?.currency ?? 'CZK'

  await ctx.reply(
    `📋 *Подтвердите запрос аванса:*\n\n` +
    `Сумма: *${amount.toFixed(2)} ${currency}*\n` +
    `Причина: _${reason}_`,
    { parse_mode: 'Markdown', reply_markup: confirmKeyboard('✅ Отправить запрос').reply_markup },
  )
}

export async function confirmAdvanceRequest(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser || !ctx.session.advanceData?.amount || !ctx.session.advanceData?.reason) return

  const { amount, reason } = ctx.session.advanceData

  await prisma.advance.create({
    data: {
      organizationId:  ctx.dbOrg!.id,
      userId:          ctx.dbUser.id,
      amount,
      remainingAmount: amount,
      currency:        ctx.dbOrg?.currency ?? 'CZK',
      reason,
      status:          'REQUESTED',
    },
  })

  ctx.session.advanceData = undefined

  await ctx.reply(
    `✅ Запрос аванса отправлен!\n\nВы получите уведомление после рассмотрения.`,
    removeKeyboard,
  )
}
