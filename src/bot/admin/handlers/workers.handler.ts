// =============================================================================
// workers.handler.ts — worker list, profile, status management
// Callbacks: a:w:l:{page}:{filter}  a:w:v:{id}  a:w:sus:{id}  a:w:act:{id}
//            a:w:msg:{id}           a:w:pay:{id}  a:w:sh:{id}:{page}
// =============================================================================
import { Markup } from 'telegraf'
import type { BotContext } from '../../context/bot.context'
import { prisma } from '@/lib/prisma'
import { hasRole } from '../../guards/role.guard'
import {
  PAGE_SIZE, money, duration, fmtDateTime, USER_STATUS,
  ROLE_LABEL, truncate, workerName, paginationInfo,
} from '../utils/format'
import { navRow, BACK_TO_ADMIN, backButton } from '../utils/keyboards'

type WorkerFilter = 'all' | 'active' | 'shift' | 'suspended'

// ─── List ─────────────────────────────────────────────────────────────────────

export async function workersList(ctx: BotContext, page = 0, filter: WorkerFilter = 'all') {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const where = buildWhere(ctx.dbOrg.id, filter)
  const [workers, total] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy:  [{ lastName: 'asc' }, { firstName: 'asc' }],
      skip:     page * PAGE_SIZE,
      take:     PAGE_SIZE,
      include:  { shifts: { where: { status: 'IN_PROGRESS' }, take: 1 } },
    }),
    prisma.user.count({ where }),
  ])

  const filterBtns = [
    ['all', '👥 Все'], ['active', '🟢 Активные'], ['shift', '🔵 На смене'], ['suspended', '🔴 Блок'],
  ].map(([val, label]) =>
    Markup.button.callback(
      `${filter === val ? '✅ ' : ''}${label}`,
      `a:w:l:0:${val}`,
    ),
  )

  const workerBtns = workers.map(w => {
    const onShift = w.shifts.length > 0
    const icon    = onShift ? '🔵' : w.status === 'ACTIVE' ? '🟢' : '🔴'
    return [Markup.button.callback(
      `${icon} ${workerName(w)} — ${w.role}`,
      `a:w:v:${w.id}`,
    )]
  })

  const nav = navRow(page, total, 'a:w:l', filter)

  await editOrReply(ctx,
    `👥 *Сотрудники* — ${paginationInfo(page, total)}\n\n` +
    workers.map((w, i) => {
      const onShift = w.shifts.length > 0
      const icon = onShift ? '🔵' : w.status === 'ACTIVE' ? '🟢' : w.status === 'SUSPENDED' ? '🔴' : '⚫'
      return `${icon} ${workerName(w)} · ${ROLE_LABEL[w.role] ?? w.role}`
    }).join('\n') +
    (workers.length === 0 ? '_Сотрудники не найдены_' : ''),
    Markup.inlineKeyboard([
      filterBtns,
      ...workerBtns,
      ...(nav.length ? [nav] : []),
      [BACK_TO_ADMIN],
    ]),
  )
}

// ─── Worker detail ────────────────────────────────────────────────────────────

export async function workerDetail(ctx: BotContext, userId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const user = await prisma.user.findFirst({
    where:   { id: userId, organizationId: ctx.dbOrg.id, deletedAt: null },
    include: {
      shifts:   { where: { status: 'IN_PROGRESS' }, include: { location: true }, take: 1 },
      _count:   { select: { shifts: { where: { status: 'COMPLETED' } } } },
    },
  })

  if (!user) { await ctx.answerCbQuery('Сотрудник не найден'); return }

  const currency    = ctx.dbOrg.currency
  const activeShift = user.shifts[0]

  const lines = [
    `👤 *${workerName(user)}*`,
    `${ROLE_LABEL[user.role] ?? user.role} · ${USER_STATUS[user.status] ?? user.status}`,
    user.position ? `💼 ${user.position}` : null,
    user.phone    ? `📱 \`${user.phone}\`` : null,
    '',
    `💰 Ставка: ${user.hourlyRate ? money(Number(user.hourlyRate), currency) + '/ч' : user.monthlyRate ? money(Number(user.monthlyRate), currency) + '/мес' : 'не задана'}`,
    `✅ Смен выполнено: ${user._count.shifts}`,
    '',
    activeShift
      ? `🔵 На смене: ${activeShift.location?.name ?? 'без объекта'} (с ${new Date(activeShift.actualStart!).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })})`
      : `⚫ Не на смене`,
    user.lastSeenAt ? `\n👁 Последняя активность: ${fmtDateTime(user.lastSeenAt)}` : null,
  ].filter(Boolean).join('\n')

  const statusActions = user.status === 'SUSPENDED'
    ? [Markup.button.callback('✅ Разблокировать', `a:w:act:${userId}`)]
    : [Markup.button.callback('🔴 Заблокировать', `a:w:sus:${userId}`)]

  await editOrReply(ctx, lines, Markup.inlineKeyboard([
    [Markup.button.callback('📊 Смены', `a:w:sh:${userId}:0`),
     Markup.button.callback('💰 Зарплата', `a:w:pay:${userId}`)],
    [Markup.button.callback('📍 GPS', `a:g:v:${userId}`),
     Markup.button.callback('💬 Написать', `a:w:msg:${userId}`)],
    statusActions,
    [backButton('a:w:l:0:all')],
  ]))
}

// ─── Worker shifts history ────────────────────────────────────────────────────

export async function workerShifts(ctx: BotContext, userId: string, page = 0) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId: ctx.dbOrg.id },
  })
  if (!user) { await ctx.answerCbQuery('Не найдено'); return }

  const [shifts, total] = await Promise.all([
    prisma.shift.findMany({
      where:   { workerId: userId, deletedAt: null },
      orderBy: { scheduledStart: 'desc' },
      skip:    page * PAGE_SIZE,
      take:    PAGE_SIZE,
      include: { location: true, attendance: true },
    }),
    prisma.shift.count({ where: { workerId: userId, deletedAt: null } }),
  ])

  const lines = shifts.map(s => {
    const date = s.scheduledStart.toLocaleDateString('ru', { day: '2-digit', month: '2-digit' })
    const att  = s.attendance
    const icon = s.status === 'COMPLETED' ? '✅' : s.status === 'IN_PROGRESS' ? '🔵' : s.status === 'NO_SHOW' ? '🚫' : '📋'
    return `${icon} ${date} ${s.location?.name ?? 'б/о'} · ${duration(s.totalMinutes)}`
  }).join('\n')

  const nav = navRow(page, total, 'a:w:sh', userId)

  await editOrReply(ctx,
    `📋 *Смены: ${workerName(user)}*\n${paginationInfo(page, total)}\n\n${lines || '_Нет смен_'}`,
    Markup.inlineKeyboard([
      ...(nav.length ? [nav] : []),
      [backButton(`a:w:v:${userId}`)],
    ]),
  )
}

// ─── Status change ────────────────────────────────────────────────────────────

export async function suspendWorker(ctx: BotContext, userId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return
  await prisma.user.update({ where: { id: userId }, data: { status: 'SUSPENDED' } })
  await ctx.answerCbQuery('Сотрудник заблокирован')
  return workerDetail(ctx, userId)
}

export async function activateWorker(ctx: BotContext, userId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return
  await prisma.user.update({ where: { id: userId }, data: { status: 'ACTIVE' } })
  await ctx.answerCbQuery('Сотрудник разблокирован')
  return workerDetail(ctx, userId)
}

// ─── Message worker ───────────────────────────────────────────────────────────

export async function messageWorker(ctx: BotContext, userId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const target = await prisma.user.findFirst({
    where: { id: userId, organizationId: ctx.dbOrg.id },
  })
  if (!target?.telegramId) {
    await ctx.answerCbQuery('У сотрудника нет Telegram аккаунта')
    return
  }

  // Store pending message target in session
  ;(ctx.session as any).pendingMsgUserId = userId
  await ctx.answerCbQuery('Введите сообщение:')
  await ctx.reply(
    `✏️ Введите сообщение для *${workerName(target)}*:\n_(или /cancel для отмены)_`,
    { parse_mode: 'Markdown' },
  )
}

// ─── Payroll summary for worker ───────────────────────────────────────────────

export async function workerPayrollSummary(ctx: BotContext, userId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId: ctx.dbOrg.id },
  })
  if (!user) { await ctx.answerCbQuery('Не найдено'); return }

  const payrolls = await prisma.payroll.findMany({
    where:   { userId, deletedAt: null },
    orderBy: { periodEnd: 'desc' },
    take:    6,
  })

  const currency = ctx.dbOrg.currency
  const lines = payrolls.map(p => {
    const label  = p.periodStart.toLocaleDateString('ru', { month: 'short', year: '2-digit' })
    const status = p.status === 'PAID' ? '✅' : p.status === 'APPROVED' ? '🕐' : '📝'
    return `${status} ${label}: ${money(Number(p.netAmount), currency)}`
  }).join('\n')

  await editOrReply(ctx,
    `💰 *Выплаты: ${workerName(user)}*\n\n${lines || '_Нет данных_'}`,
    Markup.inlineKeyboard([
      [backButton(`a:w:v:${userId}`)],
    ]),
  )
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildWhere(orgId: string, filter: WorkerFilter) {
  const base = { organizationId: orgId, deletedAt: null as null }
  if (filter === 'active')    return { ...base, status: 'ACTIVE' as const }
  if (filter === 'suspended') return { ...base, status: 'SUSPENDED' as const }
  if (filter === 'shift')     return { ...base, shifts: { some: { status: 'IN_PROGRESS' as const } } }
  return base
}

async function editOrReply(
  ctx:      BotContext,
  text:     string,
  keyboard: ReturnType<typeof Markup.inlineKeyboard>,
) {
  const opts = { parse_mode: 'Markdown' as const, reply_markup: keyboard.reply_markup }
  try {
    await ctx.editMessageText(text, opts)
  } catch {
    await ctx.reply(text, opts)
  }
}
