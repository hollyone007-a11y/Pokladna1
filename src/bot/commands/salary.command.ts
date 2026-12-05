import type { BotContext } from '../context/bot.context'
import { UNREGISTERED_MSG } from '../guards/role.guard'
import { prisma } from '@/lib/prisma'
import { Markup } from 'telegraf'

export async function salaryCommand(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser) {
    await ctx.reply(UNREGISTERED_MSG)
    return
  }

  const now        = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const monthEnd   = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59)

  const [payrolls, currentShifts, advance] = await Promise.all([
    // Last 3 payrolls
    prisma.payroll.findMany({
      where:   { userId: ctx.dbUser.id, deletedAt: null },
      orderBy: { periodEnd: 'desc' },
      take:    3,
    }),
    // Current month stats (completed shifts)
    prisma.shift.aggregate({
      where: {
        workerId:  ctx.dbUser.id,
        status:    'COMPLETED',
        actualEnd: { gte: monthStart, lte: monthEnd },
        deletedAt: null,
      },
      _sum:   { totalMinutes: true, earnings: true },
      _count: { id: true },
    }),
    // Active advances
    prisma.advance.findFirst({
      where: {
        userId:    ctx.dbUser.id,
        status:    { in: ['DISBURSED', 'PARTIALLY_REPAID'] },
        deletedAt: null,
      },
      orderBy: { disbursedAt: 'desc' },
    }),
  ])

  const currency    = ctx.dbOrg?.currency ?? 'CZK'
  const totalMin    = currentShifts._sum.totalMinutes ?? 0
  const totalEarned = Number(currentShifts._sum.earnings ?? 0)
  const shiftCount  = currentShifts._count.id
  const hours       = Math.floor(totalMin / 60)
  const mins        = totalMin % 60

  let text = `💰 *Зарплата*\n\n`
  text += `📅 Текущий месяц (${monthLabel(now)}):\n`
  text += `  Смен: ${shiftCount}\n`
  text += `  Отработано: ${hours}ч ${mins}мин\n`
  text += `  Начислено: *${totalEarned.toFixed(2)} ${currency}*\n`

  if (advance) {
    text += `\n⚠️ Активный аванс: *${Number(advance.remainingAmount).toFixed(2)} ${currency}*\n`
    text += `  (осталось погасить)\n`
  }

  if (payrolls.length > 0) {
    text += `\n📋 Последние выплаты:\n`
    for (const p of payrolls) {
      const label = monthLabel(p.periodEnd)
      const net   = Number(p.netAmount).toFixed(2)
      const emoji = p.status === 'PAID' ? '✅' : p.status === 'APPROVED' ? '🕐' : '📝'
      text += `  ${emoji} ${label}: ${net} ${currency}\n`
    }
  }

  await ctx.reply(text, {
    parse_mode:   'Markdown',
    reply_markup: Markup.inlineKeyboard([
      [Markup.button.callback('💳 Запросить аванс', 'advance:request')],
      [Markup.button.callback('📊 Детальный отчёт', 'salary:detail')],
    ]).reply_markup,
  })
}

function monthLabel(date: Date): string {
  return date.toLocaleDateString('ru', { month: 'long', year: 'numeric' })
}
