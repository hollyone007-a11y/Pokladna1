// =============================================================================
// gps.handler.ts — GPS tracking: last known locations + live map links
// Callbacks: a:g:l:{page}   a:g:v:{userId}   a:g:shift:{shiftId}
// =============================================================================
import { Markup } from 'telegraf'
import type { BotContext } from '../../context/bot.context'
import { prisma } from '@/lib/prisma'
import { hasRole } from '../../guards/role.guard'
import {
  PAGE_SIZE, elapsed, fmtDateTime, workerName, paginationInfo,
} from '../utils/format'
import { navRow, BACK_TO_ADMIN, backButton } from '../utils/keyboards'

// ─── Workers GPS overview ─────────────────────────────────────────────────────

export async function gpsList(ctx: BotContext, page = 0) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  // Workers currently on shift with a recent ping
  const since = new Date(Date.now() - 2 * 3600_000)   // last 2 hours

  const pings = await prisma.locationPing.findMany({
    where: {
      user: { organizationId: ctx.dbOrg.id },
      pinggedAt: { gte: since },
    },
    orderBy:  { pinggedAt: 'desc' },
    distinct: ['userId'],
    take:     50,
    include:  { user: true, location: true },
  })

  const activeShiftUserIds = new Set(
    (await prisma.shift.findMany({
      where:  { organizationId: ctx.dbOrg.id, status: 'IN_PROGRESS', deletedAt: null },
      select: { workerId: true },
    })).map(s => s.workerId),
  )

  const totalOnline = pings.length
  const page_pings  = pings.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)

  const lines = page_pings.map((p, i) => {
    const name   = workerName(p.user)
    const onShift = activeShiftUserIds.has(p.userId)
    const icon   = onShift ? '🔵' : '⚫'
    const zone   = p.isInZone ? '✅' : '⚠️'
    const ago    = elapsed(p.pinggedAt)
    return `${icon} *${name}*\n   ${zone} ${p.location?.name ?? 'вне зоны'} · ${ago} назад`
  }).join('\n\n')

  const workerBtns = page_pings.map(p =>
    [Markup.button.callback(
      `${activeShiftUserIds.has(p.userId) ? '🔵' : '⚫'} ${workerName(p.user)}`,
      `a:g:v:${p.userId}`,
    )],
  )

  const nav = navRow(page, totalOnline, 'a:g:l')

  await editOrReply(ctx,
    `📍 *GPS мониторинг* — ${totalOnline} активных\n\n` +
    (lines || '_Нет данных за последние 2 часа_'),
    Markup.inlineKeyboard([
      ...workerBtns,
      ...(nav.length ? [nav] : []),
      [Markup.button.callback('🔄 Обновить', `a:g:l:${page}`), BACK_TO_ADMIN],
    ]),
  )
}

// ─── Single worker last location ─────────────────────────────────────────────

export async function gpsWorkerDetail(ctx: BotContext, userId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const [user, lastPings] = await Promise.all([
    prisma.user.findFirst({ where: { id: userId, organizationId: ctx.dbOrg.id } }),
    prisma.locationPing.findMany({
      where:   { userId },
      orderBy: { pinggedAt: 'desc' },
      take:    5,
      include: { location: true },
    }),
  ])

  if (!user) { await ctx.answerCbQuery('Не найдено'); return }

  const latest = lastPings[0]

  if (!latest) {
    await editOrReply(ctx,
      `📍 *${workerName(user)}* — нет GPS данных`,
      Markup.inlineKeyboard([[backButton('a:g:l:0')]]),
    )
    return
  }

  const accuracy = latest.accuracy ? ` ±${Math.round(latest.accuracy)}м` : ''
  const zone     = latest.isInZone ? `✅ В зоне: ${latest.location?.name}` : `⚠️ Вне зоны (${latest.distanceM ? Math.round(latest.distanceM) + 'м от ' + (latest.location?.name ?? 'ближ. объекта') : 'объект неизвестен'})`

  // История пингов
  const history = lastPings.map(p =>
    `  ${elapsed(p.pinggedAt)} · ${p.isInZone ? '✅' : '⚠️'} ${p.location?.name ?? `${Number(p.latitude).toFixed(4)}, ${Number(p.longitude).toFixed(4)}`}`,
  ).join('\n')

  const infoText = [
    `📍 *GPS: ${workerName(user)}*`,
    `Последнее: ${elapsed(latest.pinggedAt)} назад`,
    zone,
    `Точность:${accuracy}`,
    '',
    `*История (последние 5):*`,
    history,
  ].join('\n')

  await editOrReply(ctx, infoText,
    Markup.inlineKeyboard([
      [Markup.button.callback('🗺 Открыть карту', `a:g:map:${userId}`)],
      [backButton('a:g:l:0'), backButton(`a:w:v:${userId}`, '👤 Профиль')],
    ]),
  )
}

// ─── Send actual location message (Telegram native) ───────────────────────────

export async function sendWorkerLocationMsg(ctx: BotContext, userId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const ping = await prisma.locationPing.findFirst({
    where:   { userId },
    orderBy: { pinggedAt: 'desc' },
  })

  if (!ping) { await ctx.answerCbQuery('GPS данных нет'); return }

  await ctx.answerCbQuery()
  await ctx.replyWithLocation(Number(ping.latitude), Number(ping.longitude))

  const user = await prisma.user.findUnique({ where: { id: userId } })
  await ctx.reply(
    `📍 Последнее известное положение: *${user ? workerName(user) : userId}*\n` +
    `🕐 ${fmtDateTime(ping.pinggedAt)}`,
    {
      parse_mode:   'Markdown',
      reply_markup: Markup.inlineKeyboard([
        [backButton(`a:g:v:${userId}`)],
      ]).reply_markup,
    },
  )
}

// ─── Shift start location ─────────────────────────────────────────────────────

export async function sendShiftStartLocation(ctx: BotContext, shiftId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const shift = await prisma.shift.findFirst({
    where:   { id: shiftId, organizationId: ctx.dbOrg.id },
    include: { worker: true },
  })

  if (!shift?.startLat || !shift?.startLng) {
    await ctx.answerCbQuery('Координаты не записаны')
    return
  }

  await ctx.answerCbQuery()
  await ctx.replyWithLocation(Number(shift.startLat), Number(shift.startLng))
  await ctx.reply(
    `📍 Место начала смены: *${workerName(shift.worker)}*\n${fmtDateTime(shift.actualStart)}`,
    {
      parse_mode:   'Markdown',
      reply_markup: Markup.inlineKeyboard([
        [backButton(`a:s:v:${shiftId}`)],
      ]).reply_markup,
    },
  )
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
