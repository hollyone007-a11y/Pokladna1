// =============================================================================
// shifts.handler.ts — active shifts + history + force close
// Callbacks: a:s:l:{page}   a:s:h:{page}   a:s:v:{shiftId}   a:s:fc:{shiftId}
// =============================================================================
import { Markup } from 'telegraf'
import type { BotContext } from '../../context/bot.context'
import { prisma } from '@/lib/prisma'
import { hasRole } from '../../guards/role.guard'
import {
  PAGE_SIZE, duration, elapsed, fmtDateTime, fmtDate, fmtTime,
  SHIFT_STATUS, money, workerName, paginationInfo,
} from '../utils/format'
import { navRow, BACK_TO_ADMIN, backButton, confirmRow } from '../utils/keyboards'

// ─── Active shifts (live) ─────────────────────────────────────────────────────

export async function activeShiftsList(ctx: BotContext, page = 0) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const where  = { organizationId: ctx.dbOrg.id, status: 'IN_PROGRESS' as const, deletedAt: null as null }
  const [shifts, total] = await Promise.all([
    prisma.shift.findMany({
      where,
      orderBy:  { actualStart: 'asc' },
      skip:     page * PAGE_SIZE,
      take:     PAGE_SIZE,
      include:  { worker: true, location: true, project: true },
    }),
    prisma.shift.count({ where }),
  ])

  const lines = shifts.map((s, i) => {
    const name   = workerName(s.worker)
    const loc    = s.location?.name ?? 'б/о'
    const since  = elapsed(s.actualStart)
    const late   = s.lateMinutes > 0 ? ` ⚠️${s.lateMinutes}м` : ''
    return `${i + 1 + page * PAGE_SIZE}. 🔵 *${name}*\n   📍 ${loc} · ⏱ ${since}${late}`
  }).join('\n\n')

  const shiftBtns = shifts.map(s =>
    [Markup.button.callback(
      `🔵 ${workerName(s.worker)} — ${s.location?.name ?? 'б/о'}`,
      `a:s:v:${s.id}`,
    )],
  )

  const nav = navRow(page, total, 'a:s:l')

  await editOrReply(ctx,
    `🔵 *Активные смены* — ${paginationInfo(page, total)}\n\n${lines || '_Нет активных смен_'}`,
    Markup.inlineKeyboard([
      ...shiftBtns,
      ...(nav.length ? [nav] : []),
      [Markup.button.callback('🔄 Обновить', `a:s:l:${page}`),
       Markup.button.callback('📋 История', 'a:s:h:0')],
      [BACK_TO_ADMIN],
    ]),
  )
}

// ─── Shift history ────────────────────────────────────────────────────────────

export async function shiftsHistory(ctx: BotContext, page = 0) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const today = new Date()
  today.setHours(0, 0, 0, 0)

  const where = {
    organizationId: ctx.dbOrg.id,
    status:         { in: ['COMPLETED', 'AUTO_CLOSED', 'NO_SHOW'] as const },
    actualEnd:      { gte: new Date(today.getTime() - 7 * 86400_000) },
    deletedAt:      null as null,
  }

  const [shifts, total] = await Promise.all([
    prisma.shift.findMany({
      where,
      orderBy:  { actualEnd: 'desc' },
      skip:     page * PAGE_SIZE,
      take:     PAGE_SIZE,
      include:  { worker: true, location: true },
    }),
    prisma.shift.count({ where }),
  ])

  const lines = shifts.map(s => {
    const icon  = s.status === 'COMPLETED' ? '✅' : s.status === 'NO_SHOW' ? '🚫' : '🔒'
    const date  = fmtDate(s.actualEnd ?? s.scheduledEnd)
    const name  = workerName(s.worker)
    const loc   = s.location?.name ?? 'б/о'
    return `${icon} ${date} *${name}* · ${loc} · ${duration(s.totalMinutes)}`
  }).join('\n')

  const nav = navRow(page, total, 'a:s:h')

  await editOrReply(ctx,
    `📋 *История смен* (7 дней) — ${paginationInfo(page, total)}\n\n${lines || '_Нет записей_'}`,
    Markup.inlineKeyboard([
      ...(nav.length ? [nav] : []),
      [Markup.button.callback('🔵 Активные', 'a:s:l:0'), BACK_TO_ADMIN],
    ]),
  )
}

// ─── Single shift detail ──────────────────────────────────────────────────────

export async function shiftDetail(ctx: BotContext, shiftId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const shift = await prisma.shift.findFirst({
    where:   { id: shiftId, organizationId: ctx.dbOrg.id },
    include: {
      worker:     true,
      location:   true,
      project:    true,
      attendance: true,
      photos:     { where: { deletedAt: null }, take: 3 },
    },
  })

  if (!shift) { await ctx.answerCbQuery('Смена не найдена'); return }

  const currency = ctx.dbOrg.currency
  const att      = shift.attendance
  const isActive = shift.status === 'IN_PROGRESS'

  const lines = [
    `📋 *Смена — ${SHIFT_STATUS[shift.status] ?? shift.status}*`,
    `👤 ${workerName(shift.worker)}`,
    shift.location ? `📍 ${shift.location.name}` : null,
    shift.project  ? `🏗 ${shift.project.name}`  : null,
    '',
    `🗓 ${fmtDate(shift.scheduledStart)}`,
    `⏰ Запланировано: ${fmtTime(shift.scheduledStart)} – ${fmtTime(shift.scheduledEnd)}`,
    att?.checkInAt  ? `✅ Начало:  ${fmtTime(att.checkInAt)}` : null,
    att?.checkOutAt ? `✅ Конец:   ${fmtTime(att.checkOutAt)}` : null,
    '',
    shift.totalMinutes  ? `⏱ Отработано: ${duration(shift.totalMinutes)}` : null,
    shift.lateMinutes   ? `⚠️ Опоздание: ${shift.lateMinutes}м` : null,
    shift.overtimeMinutes ? `⚡ Сверхурочно: ${duration(shift.overtimeMinutes)}` : null,
    Number(shift.earnings) > 0 ? `💰 Начислено: ${money(Number(shift.earnings), currency)}` : null,
    shift.isSuspicious  ? `\n🚨 Подозрительно: _${shift.suspicionReason ?? 'см. GPS'}_` : null,
    shift.photos.length ? `\n📸 Фото: ${shift.photos.length}` : null,
  ].filter(Boolean).join('\n')

  const actionBtns: ReturnType<typeof Markup.button.callback>[][] = []

  if (isActive) {
    actionBtns.push([
      Markup.button.callback('🔒 Принудительно закрыть', `a:s:fc:${shiftId}`),
    ])
  }

  if (shift.photos.length > 0) {
    actionBtns.push([
      Markup.button.callback('📸 Смотреть фото', `a:ph:l:0:shift:${shiftId}`),
    ])
  }

  if (shift.startLat && shift.startLng) {
    actionBtns.push([
      Markup.button.callback('📍 Место начала', `a:g:shift:${shiftId}`),
    ])
  }

  const backCb = isActive ? 'a:s:l:0' : 'a:s:h:0'

  await editOrReply(ctx, lines,
    Markup.inlineKeyboard([
      ...actionBtns,
      [backButton(backCb)],
    ]),
  )
}

// ─── Force close shift ────────────────────────────────────────────────────────

export async function confirmForceClose(ctx: BotContext, shiftId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  await editOrReply(ctx,
    '⚠️ Принудительно закрыть смену?\n\nСмена будет помечена как AUTO\\_CLOSED.',
    Markup.inlineKeyboard([
      confirmRow(`a:s:fcy:${shiftId}`, `a:s:v:${shiftId}`),
    ]),
  )
}

export async function forceCloseShift(ctx: BotContext, shiftId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const shift = await prisma.shift.findFirst({
    where:   { id: shiftId, organizationId: ctx.dbOrg.id, status: 'IN_PROGRESS' },
    include: { worker: true, attendance: true },
  })
  if (!shift) { await ctx.answerCbQuery('Смена уже закрыта'); return }

  const now    = new Date()
  const start  = shift.actualStart ?? shift.scheduledStart
  const netMin = Math.max(0, Math.round((now.getTime() - start.getTime()) / 60_000) - shift.breakMinutes)

  await prisma.$transaction([
    prisma.shift.update({
      where: { id: shiftId },
      data: {
        status:       'AUTO_CLOSED',
        actualEnd:    now,
        totalMinutes: netMin,
        updatedBy:    ctx.dbUser?.id,
      },
    }),
    prisma.attendance.update({
      where: { shiftId },
      data:  { status: 'CHECKED_OUT', checkOutAt: now },
    }),
  ])

  await ctx.answerCbQuery('Смена закрыта')

  // Notify worker
  if (shift.worker.telegramId) {
    await ctx.telegram.sendMessage(
      shift.worker.telegramId.toString(),
      `⚠️ Ваша смена была принудительно закрыта менеджером в ${fmtTime(now)}.\nОбратитесь к менеджеру за деталями.`,
    )
  }

  await activeShiftsList(ctx, 0)
}

// ─── Helper ───────────────────────────────────────────────────────────────────

async function editOrReply(
  ctx:      BotContext,
  text:     string,
  keyboard: ReturnType<typeof Markup.inlineKeyboard>,
) {
  const opts = { parse_mode: 'Markdown' as const, reply_markup: keyboard.reply_markup }
  try { await ctx.editMessageText(text, opts) }
  catch { await ctx.reply(text, opts) }
}
