import type { BotContext } from '../context/bot.context'
import { UNREGISTERED_MSG, hasRole, FORBIDDEN_MSG } from '../guards/role.guard'
import { prisma } from '@/lib/prisma'

export async function statsCommand(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser) {
    await ctx.reply(UNREGISTERED_MSG)
    return
  }

  const now        = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

  if (hasRole(ctx, 'MANAGER')) {
    await managerStats(ctx, monthStart, now)
  } else {
    await workerStats(ctx, monthStart, now)
  }
}

async function workerStats(ctx: BotContext, from: Date, to: Date): Promise<void> {
  const [shifts, attendance] = await Promise.all([
    prisma.shift.aggregate({
      where: {
        workerId:  ctx.dbUser!.id,
        status:    'COMPLETED',
        actualEnd: { gte: from, lte: to },
        deletedAt: null,
      },
      _sum:   { totalMinutes: true, overtimeMinutes: true, earnings: true },
      _count: { id: true },
    }),
    prisma.attendance.count({
      where: {
        userId:    ctx.dbUser!.id,
        status:    'ABSENT',
        shift: { scheduledStart: { gte: from, lte: to } },
      },
    }),
  ])

  const totalMin  = shifts._sum.totalMinutes ?? 0
  const overtMin  = shifts._sum.overtimeMinutes ?? 0
  const earned    = Number(shifts._sum.earnings ?? 0)
  const currency  = ctx.dbOrg?.currency ?? 'CZK'

  await ctx.reply(
    `📊 *Статистика за ${monthLabel(from)}*\n\n` +
    `✅ Смен выполнено: ${shifts._count.id}\n` +
    `⏱ Отработано: ${fmtMin(totalMin)}\n` +
    `⚡️ Сверхурочных: ${fmtMin(overtMin)}\n` +
    `❌ Пропусков: ${attendance}\n` +
    `💰 Заработано: *${earned.toFixed(2)} ${currency}*`,
    { parse_mode: 'Markdown' },
  )
}

async function managerStats(ctx: BotContext, from: Date, to: Date): Promise<void> {
  const orgId = ctx.dbOrg!.id

  const [activeShifts, todayAttendance, pendingAdvances, lateCount] = await Promise.all([
    prisma.shift.count({
      where: { organizationId: orgId, status: 'IN_PROGRESS', deletedAt: null },
    }),
    prisma.attendance.count({
      where: {
        user: { organizationId: orgId },
        checkInAt: { gte: startOfToday() },
        status: 'CHECKED_IN',
      },
    }),
    prisma.advance.count({
      where: { organizationId: orgId, status: { in: ['REQUESTED', 'UNDER_REVIEW'] } },
    }),
    prisma.attendance.count({
      where: {
        user:   { organizationId: orgId },
        status: 'LATE',
        shift:  { scheduledStart: { gte: from, lte: to } },
      },
    }),
  ])

  await ctx.reply(
    `📊 *Статистика компании*\n\n` +
    `🟢 Сейчас на смене: *${activeShifts}*\n` +
    `✅ Отмечено сегодня: *${todayAttendance}*\n` +
    `⏰ Опозданий за месяц: *${lateCount}*\n` +
    `💳 Ожидают аванс: *${pendingAdvances}*`,
    { parse_mode: 'Markdown' },
  )
}

function fmtMin(min: number): string {
  return `${Math.floor(min / 60)}ч ${min % 60}мин`
}

function monthLabel(d: Date): string {
  return d.toLocaleDateString('ru', { month: 'long', year: 'numeric' })
}

function startOfToday(): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}
