// =============================================================================
// stats.handler.ts — org statistics: summary, per-period, per-project
// Callbacks: a:st:m   a:st:d:{days}   a:st:p:{projectId}   a:st:top
// =============================================================================
import { Markup } from 'telegraf'
import type { BotContext } from '../../context/bot.context'
import { prisma } from '@/lib/prisma'
import { hasRole } from '../../guards/role.guard'
import { money, duration, workerName } from '../utils/format'
import { BACK_TO_ADMIN } from '../utils/keyboards'

// ─── Main stats dashboard ─────────────────────────────────────────────────────

export async function statsMain(ctx: BotContext) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const orgId = ctx.dbOrg.id
  const now   = new Date()
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())

  const [
    activeShifts,
    checkedInToday,
    absentToday,
    lateToday,
    monthShifts,
    monthHours,
    monthEarnings,
    pendingAdvances,
    unpaidPayrolls,
    totalWorkers,
  ] = await Promise.all([
    prisma.shift.count({ where: { organizationId: orgId, status: 'IN_PROGRESS', deletedAt: null } }),
    prisma.attendance.count({
      where: { user: { organizationId: orgId }, checkInAt: { gte: todayStart }, status: { in: ['CHECKED_IN', 'CHECKED_OUT'] } },
    }),
    prisma.attendance.count({
      where: { user: { organizationId: orgId }, status: 'ABSENT', shift: { scheduledStart: { gte: todayStart } } },
    }),
    prisma.attendance.count({
      where: { user: { organizationId: orgId }, status: 'LATE', shift: { scheduledStart: { gte: todayStart } } },
    }),
    prisma.shift.count({ where: { organizationId: orgId, status: 'COMPLETED', actualEnd: { gte: monthStart }, deletedAt: null } }),
    prisma.shift.aggregate({
      where:  { organizationId: orgId, status: 'COMPLETED', actualEnd: { gte: monthStart }, deletedAt: null },
      _sum:   { totalMinutes: true },
    }),
    prisma.shift.aggregate({
      where:  { organizationId: orgId, status: 'COMPLETED', actualEnd: { gte: monthStart }, deletedAt: null },
      _sum:   { earnings: true },
    }),
    prisma.advance.count({ where: { organizationId: orgId, status: { in: ['REQUESTED', 'UNDER_REVIEW'] } } }),
    prisma.payroll.count({ where: { organizationId: orgId, status: { in: ['CALCULATED', 'APPROVED'] }, deletedAt: null } }),
    prisma.user.count({ where: { organizationId: orgId, status: 'ACTIVE', deletedAt: null } }),
  ])

  const totalMin  = monthShifts._sum.totalMinutes ?? 0
  const currency  = ctx.dbOrg.currency
  const monthName = monthStart.toLocaleDateString('ru', { month: 'long' })

  const alerts: string[] = []
  if (pendingAdvances)  alerts.push(`⚠️ Авансов ожидает: ${pendingAdvances}`)
  if (unpaidPayrolls)   alerts.push(`💰 Зарплат к выплате: ${unpaidPayrolls}`)
  if (lateToday > 0)    alerts.push(`⏰ Опозданий сегодня: ${lateToday}`)
  if (absentToday > 0)  alerts.push(`🚫 Отсутствуют: ${absentToday}`)

  const text = [
    `📊 *Статистика компании*`,
    '',
    `*Сегодня:*`,
    `🔵 На смене: *${activeShifts}*`,
    `✅ Отметились: *${checkedInToday}* из ${totalWorkers}`,
    alerts.length ? '\n🔔 *Требуют внимания:*\n' + alerts.join('\n') : null,
    '',
    `*${monthName}:*`,
    `📋 Смен выполнено: ${monthShifts}`,
    `⏱ Всего часов: ${duration(totalMin)}`,
    `💰 Начислено: *${money(Number(monthShifts._sum ? monthEarnings._sum.earnings : 0), currency)}*`,
  ].filter(Boolean).join('\n')

  await editOrReply(ctx, text,
    Markup.inlineKeyboard([
      [
        Markup.button.callback('7 дней',  'a:st:d:7'),
        Markup.button.callback('30 дней', 'a:st:d:30'),
        Markup.button.callback('90 дней', 'a:st:d:90'),
      ],
      [Markup.button.callback('🏆 Топ работников', 'a:st:top'),
       Markup.button.callback('🏗 По проектам',   'a:st:p:all')],
      [Markup.button.callback('🔄 Обновить', 'a:st:m'), BACK_TO_ADMIN],
    ]),
  )
}

// ─── Period stats ─────────────────────────────────────────────────────────────

export async function statsByPeriod(ctx: BotContext, days: number) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const orgId = ctx.dbOrg.id
  const since = new Date(Date.now() - days * 86400_000)
  const currency = ctx.dbOrg.currency

  const [completedShifts, noShows, lateCount, totalShiftAgg, earningsAgg] = await Promise.all([
    prisma.shift.count({ where: { organizationId: orgId, status: 'COMPLETED', actualEnd: { gte: since }, deletedAt: null } }),
    prisma.shift.count({ where: { organizationId: orgId, status: 'NO_SHOW', scheduledStart: { gte: since }, deletedAt: null } }),
    prisma.attendance.count({ where: { user: { organizationId: orgId }, status: 'LATE', shift: { scheduledStart: { gte: since } } } }),
    prisma.shift.aggregate({
      where: { organizationId: orgId, status: 'COMPLETED', actualEnd: { gte: since }, deletedAt: null },
      _sum:   { totalMinutes: true, overtimeMinutes: true },
      _avg:   { totalMinutes: true },
    }),
    prisma.shift.aggregate({
      where: { organizationId: orgId, status: 'COMPLETED', actualEnd: { gte: since }, deletedAt: null },
      _sum:  { earnings: true },
    }),
  ])

  const text = [
    `📊 *Статистика за ${days} дней*`,
    '',
    `✅ Смен выполнено: ${completedShifts}`,
    `🚫 Неявок: ${noShows}`,
    `⏰ Опозданий: ${lateCount}`,
    '',
    `⏱ Всего часов: ${duration(totalShiftAgg._sum.totalMinutes ?? 0)}`,
    `⚡ Сверхурочных: ${duration(totalShiftAgg._sum.overtimeMinutes ?? 0)}`,
    totalShiftAgg._avg.totalMinutes
      ? `📏 Средняя смена: ${duration(Math.round(totalShiftAgg._avg.totalMinutes))}`
      : null,
    `💰 Начислено: *${money(Number(earningsAgg._sum.earnings ?? 0), currency)}*`,
  ].filter(Boolean).join('\n')

  await editOrReply(ctx, text,
    Markup.inlineKeyboard([
      [
        Markup.button.callback(`${days === 7 ? '✅ ' : ''}7д`,  'a:st:d:7'),
        Markup.button.callback(`${days === 30 ? '✅ ' : ''}30д`, 'a:st:d:30'),
        Markup.button.callback(`${days === 90 ? '✅ ' : ''}90д', 'a:st:d:90'),
      ],
      [backButton('a:st:m', '◀️ Сводка'), BACK_TO_ADMIN],
    ]),
  )
}

// ─── Top workers ──────────────────────────────────────────────────────────────

export async function statsTopWorkers(ctx: BotContext) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const orgId    = ctx.dbOrg.id
  const currency = ctx.dbOrg.currency
  const since    = new Date(new Date().getFullYear(), new Date().getMonth(), 1)

  const agg = await prisma.shift.groupBy({
    by:    ['workerId'],
    where: { organizationId: orgId, status: 'COMPLETED', actualEnd: { gte: since }, deletedAt: null },
    _sum:  { totalMinutes: true, earnings: true },
    _count: { id: true },
    orderBy: { _sum: { totalMinutes: 'desc' } },
    take:  10,
  })

  const userIds = agg.map(a => a.workerId)
  const users   = await prisma.user.findMany({ where: { id: { in: userIds } } })
  const byId    = Object.fromEntries(users.map(u => [u.id, u]))

  const lines = agg.map((a, i) => {
    const u = byId[a.workerId]
    const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`
    return `${medal} *${u ? workerName(u) : '?'}* — ${duration(a._sum.totalMinutes ?? 0)} · ${money(Number(a._sum.earnings ?? 0), currency)}`
  }).join('\n')

  await editOrReply(ctx,
    `🏆 *Топ работников* (текущий месяц)\n\n${lines || '_Нет данных_'}`,
    Markup.inlineKeyboard([[backButton('a:st:m', '◀️ Сводка'), BACK_TO_ADMIN]]),
  )
}

// ─── Stats by project ────────────────────────────────────────────────────────

export async function statsByProject(ctx: BotContext, projectId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const orgId    = ctx.dbOrg.id
  const currency = ctx.dbOrg.currency
  const since    = new Date(Date.now() - 30 * 86400_000)

  if (projectId === 'all') {
    const projects = await prisma.project.findMany({
      where:   { organizationId: orgId, status: 'ACTIVE', deletedAt: null },
      include: {
        _count: { select: { workers: { where: { isActive: true } } } },
        shifts: { where: { status: 'COMPLETED', actualEnd: { gte: since }, deletedAt: null },
                  select: { totalMinutes: true, earnings: true } },
      },
      take: 10,
    })

    const lines = projects.map(p => {
      const min     = p.shifts.reduce((s, sh) => s + (sh.totalMinutes ?? 0), 0)
      const earned  = p.shifts.reduce((s, sh) => s + Number(sh.earnings ?? 0), 0)
      return `🏗 *${p.name}*\n   👥 ${p._count.workers} · ⏱ ${duration(min)} · 💰 ${money(earned, currency)}`
    }).join('\n\n')

    await editOrReply(ctx,
      `📊 *По проектам* (30 дней)\n\n${lines || '_Нет активных проектов_'}`,
      Markup.inlineKeyboard([[backButton('a:st:m', '◀️ Сводка'), BACK_TO_ADMIN]]),
    )
    return
  }

  const project = await prisma.project.findFirst({
    where:   { id: projectId, organizationId: orgId },
    include: {
      workers: { where: { isActive: true }, include: { user: true } },
      shifts:  { where: { status: 'COMPLETED', actualEnd: { gte: since }, deletedAt: null },
                 select: { totalMinutes: true, earnings: true, workerId: true } },
    },
  })

  if (!project) { await ctx.answerCbQuery('Проект не найден'); return }

  const totalMin    = project.shifts.reduce((s, sh) => s + (sh.totalMinutes ?? 0), 0)
  const totalEarned = project.shifts.reduce((s, sh) => s + Number(sh.earnings ?? 0), 0)

  await editOrReply(ctx,
    `🏗 *${project.name}* — статистика (30 дней)\n\n` +
    `👥 Работников: ${project.workers.length}\n` +
    `⏱ Всего часов: ${duration(totalMin)}\n` +
    `💰 Начислено: ${money(totalEarned, currency)}`,
    Markup.inlineKeyboard([[backButton('a:st:p:all', '◀️ Все проекты'), BACK_TO_ADMIN]]),
  )
}

// ─── Helper ───────────────────────────────────────────────────────────────────

function backButton(cb: string, label = '◀️ Назад') {
  return Markup.button.callback(label, cb)
}

async function editOrReply(
  ctx:      BotContext,
  text:     string,
  keyboard: ReturnType<typeof Markup.inlineKeyboard>,
) {
  const opts = { parse_mode: 'Markdown' as const, reply_markup: keyboard.reply_markup }
  try { await ctx.editMessageText(text, opts) }
  catch { await ctx.reply(text, opts) }
}
