// =============================================================================
// payments.handler.ts — payroll management + advances
// Callbacks: a:py:l:{page}:{ym}  a:py:v:{id}  a:py:ap:{id}  a:py:pay:{id}
//            a:py:calc:{uid}:{ym}
//            a:adv:l:{page}  a:adv:ap:{id}  a:adv:rj:{id}
// =============================================================================
import { Markup } from 'telegraf'
import type { BotContext } from '../../context/bot.context'
import { prisma } from '@/lib/prisma'
import { hasRole } from '../../guards/role.guard'
import {
  PAGE_SIZE, money, fmtDate, PAYROLL_STATUS, ADVANCE_STATUS,
  workerName, paginationInfo,
} from '../utils/format'
import { navRow, BACK_TO_ADMIN, backButton, confirmRow } from '../utils/keyboards'
import { computeAndSavePayroll } from '@/lib/finance/payroll.service'
import { getPayrollReport } from '@/lib/finance/report.service'

function currentYM() {
  const d = new Date()
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`
}

function parseYM(ym: string): { year: number; month: number } {
  return { year: Number(ym.slice(0, 4)), month: Number(ym.slice(4)) }
}

// ─── Payroll list ──────────────────────────────────────────────────────────────

export async function payrollList(ctx: BotContext, page = 0, ym = currentYM()) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const { year, month } = parseYM(ym)
  const periodStart = new Date(year, month - 1, 1)
  const periodEnd   = new Date(year, month, 0, 23, 59, 59)

  const where = { organizationId: ctx.dbOrg.id, periodStart: { gte: periodStart }, periodEnd: { lte: periodEnd }, deletedAt: null as null }
  const [payrolls, total] = await Promise.all([
    prisma.payroll.findMany({
      where,
      orderBy:  [{ user: { lastName: 'asc' } }],
      skip:     page * PAGE_SIZE,
      take:     PAGE_SIZE,
      include:  { user: true },
    }),
    prisma.payroll.count({ where }),
  ])

  const currency = ctx.dbOrg.currency
  const label    = periodStart.toLocaleDateString('ru', { month: 'long', year: 'numeric' })

  // Month navigation
  const prevYM = prevMonth(year, month)
  const nextYM = nextMonth(year, month)
  const monthNav = [
    Markup.button.callback('⬅️ ' + monthName(parseYM(prevYM).month), `a:py:l:0:${prevYM}`),
    Markup.button.callback(monthName(month), `a:py:l:0:${ym}`),
    Markup.button.callback(monthName(parseYM(nextYM).month) + ' ➡️', `a:py:l:0:${nextYM}`),
  ]

  const lines = payrolls.map(p => {
    const icon = p.status === 'PAID' ? '✅' : p.status === 'APPROVED' ? '🕐' : p.status === 'CALCULATED' ? '🔢' : '📝'
    return `${icon} *${workerName(p.user)}* — ${money(Number(p.netAmount), currency)}`
  }).join('\n')

  const payrollBtns = payrolls.map(p =>
    [Markup.button.callback(
      `${p.status === 'PAID' ? '✅' : p.status === 'APPROVED' ? '🕐' : '📝'} ${workerName(p.user)} — ${money(Number(p.netAmount), currency)}`,
      `a:py:v:${p.id}`,
    )],
  )

  const nav = navRow(page, total, 'a:py:l', ym)

  await editOrReply(ctx,
    `💰 *Зарплата — ${label}*\n${paginationInfo(page, total)}\n\n${lines || '_Нет расчётов за этот период_'}`,
    Markup.inlineKeyboard([
      monthNav,
      ...payrollBtns,
      ...(nav.length ? [nav] : []),
      [Markup.button.callback('💰 Авансы', 'a:adv:l:0'), BACK_TO_ADMIN],
    ]),
  )
}

// ─── Payroll detail ────────────────────────────────────────────────────────────

export async function payrollDetail(ctx: BotContext, payrollId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const report = await getPayrollReport(payrollId)
  const payroll = await prisma.payroll.findUnique({ where: { id: payrollId } })
  if (!payroll || payroll.organizationId !== ctx.dbOrg.id) {
    await ctx.answerCbQuery('Не найдено'); return
  }

  const c = report.currency
  const { gross, net } = report

  const taxLines = net.employeeTaxes
    .map(t => `  ${t.name}: -${money(t.amount, c)}`)
    .join('\n')

  const text = [
    `💰 *Расчётный лист*`,
    `👤 ${report.workerName}`,
    `📅 ${report.periodLabel} · ${PAYROLL_STATUS[payroll.status] ?? payroll.status}`,
    '',
    `⏱ Часов: ${gross.totalHours} (сверх: ${gross.overtimeHours})`,
    `📊 Брутто: *${money(gross.grossAmount, c)}*`,
    gross.bonuses    ? `  + Бонусы: ${money(gross.bonuses, c)}`    : null,
    gross.penalties  ? `  − Штрафы: ${money(gross.penalties, c)}`  : null,
    taxLines         ? `\nНалоги (работник):\n${taxLines}`          : null,
    net.advanceDeducted ? `  − Аванс: ${money(net.advanceDeducted, c)}` : null,
    `\n💵 *Нетто: ${money(net.netAmount, c)}*`,
  ].filter(Boolean).join('\n')

  const actionBtns: ReturnType<typeof Markup.button.callback>[][] = []

  if (payroll.status === 'CALCULATED') {
    actionBtns.push([Markup.button.callback('✅ Одобрить', `a:py:ap:${payrollId}`)])
  }
  if (payroll.status === 'APPROVED') {
    actionBtns.push([Markup.button.callback('💰 Выплатить', `a:py:pay:${payrollId}`)])
  }

  const ym = `${payroll.periodStart.getFullYear()}${String(payroll.periodStart.getMonth() + 1).padStart(2, '0')}`

  await editOrReply(ctx, text,
    Markup.inlineKeyboard([
      ...actionBtns,
      [Markup.button.callback('📄 Расчётный лист', `a:py:pdf:${payrollId}`)],
      [backButton(`a:py:l:0:${ym}`)],
    ]),
  )
}

// ─── Approve / Pay ────────────────────────────────────────────────────────────

export async function approvePayroll(ctx: BotContext, payrollId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  await prisma.payroll.update({
    where: { id: payrollId },
    data:  { status: 'APPROVED', approvedById: ctx.dbUser!.id, approvedAt: new Date() },
  })
  await ctx.answerCbQuery('✅ Зарплата одобрена')
  return payrollDetail(ctx, payrollId)
}

export async function markPayrollPaid(ctx: BotContext, payrollId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const payroll = await prisma.payroll.update({
    where:   { id: payrollId },
    data:    { status: 'PAID', paidAt: new Date() },
    include: { user: true },
  })

  await ctx.answerCbQuery('✅ Отмечено как выплачено')

  if (payroll.user.telegramId) {
    await ctx.telegram.sendMessage(
      payroll.user.telegramId.toString(),
      `✅ Ваша зарплата за ${payroll.periodStart.toLocaleDateString('ru', { month: 'long', year: 'numeric' })} выплачена!\n💵 *${money(Number(payroll.netAmount), payroll.currency)}*`,
      { parse_mode: 'Markdown' },
    )
  }

  return payrollDetail(ctx, payrollId)
}

// ─── Send text payslip ────────────────────────────────────────────────────────

export async function sendPayslip(ctx: BotContext, payrollId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const { exportPayrollToPdfText } = await import('@/lib/finance/report.service')
  const text = await exportPayrollToPdfText(payrollId)

  await ctx.answerCbQuery()
  await ctx.replyWithDocument(
    { source: Buffer.from(text, 'utf-8'), filename: `payslip-${payrollId.slice(0, 8)}.txt` },
    { caption: '📄 Расчётный лист' },
  )
}

// ─── Advances list ────────────────────────────────────────────────────────────

export async function advancesList(ctx: BotContext, page = 0) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const where = {
    organizationId: ctx.dbOrg.id,
    status:         { in: ['REQUESTED', 'UNDER_REVIEW'] as const },
    deletedAt:      null as null,
  }
  const [advances, total] = await Promise.all([
    prisma.advance.findMany({
      where,
      orderBy:  { requestedAt: 'asc' },
      skip:     page * PAGE_SIZE,
      take:     PAGE_SIZE,
      include:  { user: true },
    }),
    prisma.advance.count({ where }),
  ])

  const currency = ctx.dbOrg.currency
  const lines = advances.map(a => {
    const ago = Math.floor((Date.now() - new Date(a.requestedAt).getTime()) / 3600_000)
    return `🕐 *${workerName(a.user)}* · ${money(Number(a.amount), currency)}\n   _${a.reason.slice(0, 60)}_ · ${ago}ч назад`
  }).join('\n\n')

  const advBtns = advances.map(a =>
    [
      Markup.button.callback(`✅ ${workerName(a.user)} ${money(Number(a.amount), currency)}`, `a:adv:ap:${a.id}`),
      Markup.button.callback('❌', `a:adv:rj:${a.id}`),
    ],
  )

  const nav = navRow(page, total, 'a:adv:l')

  await editOrReply(ctx,
    `💳 *Запросы авансов* — ${paginationInfo(page, total)}\n\n${lines || '_Нет запросов_'}`,
    Markup.inlineKeyboard([
      ...advBtns,
      ...(nav.length ? [nav] : []),
      [Markup.button.callback('💰 Зарплата', `a:py:l:0:${currentYM()}`), BACK_TO_ADMIN],
    ]),
  )
}

export async function approveAdvance(ctx: BotContext, advanceId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const advance = await prisma.advance.update({
    where:   { id: advanceId },
    data:    { status: 'APPROVED', approvedById: ctx.dbUser!.id, approvedAt: new Date(), reviewedAt: new Date() },
    include: { user: true },
  })

  await ctx.answerCbQuery('✅ Одобрен')

  if (advance.user.telegramId) {
    await ctx.telegram.sendMessage(
      advance.user.telegramId.toString(),
      `✅ Ваш аванс на *${money(Number(advance.amount), advance.currency)}* одобрен!\nОжидайте выплату.`,
      { parse_mode: 'Markdown' },
    )
  }

  return advancesList(ctx, 0)
}

export async function rejectAdvance(ctx: BotContext, advanceId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const advance = await prisma.advance.update({
    where:   { id: advanceId },
    data:    { status: 'REJECTED', reviewedAt: new Date() },
    include: { user: true },
  })

  await ctx.answerCbQuery('❌ Отклонён')

  if (advance.user.telegramId) {
    await ctx.telegram.sendMessage(
      advance.user.telegramId.toString(),
      `❌ Ваш запрос аванса на *${money(Number(advance.amount), advance.currency)}* отклонён.\nОбратитесь к менеджеру.`,
      { parse_mode: 'Markdown' },
    )
  }

  return advancesList(ctx, 0)
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function prevMonth(y: number, m: number): string {
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`
}

function nextMonth(y: number, m: number): string {
  const d = new Date(y, m, 1)
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`
}

function monthName(m: number): string {
  return new Date(2024, m - 1, 1).toLocaleDateString('ru', { month: 'short' })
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
