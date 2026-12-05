import type { BotContext } from '../context/bot.context'
import { UNREGISTERED_MSG, FORBIDDEN_MSG } from '../guards/role.guard'
import { shareLocationKeyboard, cancelKeyboard, removeKeyboard } from '../keyboards/main.keyboard'
import { prisma } from '@/lib/prisma'
import { Markup } from 'telegraf'

export async function shiftCommand(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser) {
    await ctx.reply(UNREGISTERED_MSG)
    return
  }

  // Find any active (IN_PROGRESS) shift for this user
  const activeShift = await prisma.shift.findFirst({
    where: {
      workerId:  ctx.dbUser.id,
      status:    'IN_PROGRESS',
      deletedAt: null,
    },
    include: { location: true, project: true },
  })

  if (activeShift) {
    const started = activeShift.actualStart!
    const elapsed = Math.round((Date.now() - started.getTime()) / 60_000)
    const hours   = Math.floor(elapsed / 60)
    const mins    = elapsed % 60

    await ctx.reply(
      `⏱ Активная смена:\n` +
      `📍 ${activeShift.location?.name ?? 'Без объекта'}\n` +
      `🏗 ${activeShift.project?.name ?? 'Без проекта'}\n` +
      `⏰ Начало: ${started.toLocaleTimeString('ru')}\n` +
      `🕐 Прошло: ${hours}ч ${mins}мин\n\n` +
      `Что хотите сделать?`,
      Markup.inlineKeyboard([
        [Markup.button.callback('⏹ Завершить смену', 'shift:stop')],
        [Markup.button.callback('📸 Отправить фото', 'shift:photo')],
        [Markup.button.callback('ℹ️ Детали', `shift:detail:${activeShift.id}`)],
      ]),
    )
    return
  }

  // No active shift — find today's scheduled shifts
  const todayStart = new Date()
  todayStart.setHours(0, 0, 0, 0)
  const todayEnd = new Date()
  todayEnd.setHours(23, 59, 59, 999)

  const scheduled = await prisma.shift.findMany({
    where: {
      workerId:       ctx.dbUser.id,
      status:         { in: ['PUBLISHED', 'DRAFT'] },
      scheduledStart: { gte: todayStart, lte: todayEnd },
      deletedAt:      null,
    },
    include: { location: true, project: true },
    take:    5,
    orderBy: { scheduledStart: 'asc' },
  })

  if (scheduled.length === 0) {
    await ctx.reply(
      '📋 На сегодня смен не запланировано.\n\nОбратитесь к менеджеру.',
    )
    return
  }

  const buttons = scheduled.map(s => [
    Markup.button.callback(
      `▶️ ${s.location?.name ?? s.title ?? 'Смена'} ${s.scheduledStart.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}`,
      `shift:start:${s.id}`,
    ),
  ])

  await ctx.reply(
    `📋 Ваши смены на сегодня (${scheduled.length}):\n\nВыберите смену для начала:`,
    Markup.inlineKeyboard(buttons),
  )
}

export async function handleShiftStart(ctx: BotContext, shiftId: string): Promise<void> {
  if (!ctx.dbUser) return

  const shift = await prisma.shift.findUnique({
    where: { id: shiftId },
    include: { location: true },
  })

  if (!shift || shift.workerId !== ctx.dbUser.id) {
    await ctx.answerCbQuery('Смена не найдена')
    return
  }

  if (shift.requireLocation) {
    // Store pending shift ID in session, request location
    ctx.session.shiftData = { ...ctx.session.shiftData }
    await ctx.editMessageText(
      `📍 Для начала смены "${shift.location?.name}" требуется геолокация.\n\n` +
      `Нажмите кнопку ниже для отправки местоположения:`,
    )
    await ctx.reply('📍 Отправьте геолокацию:', shareLocationKeyboard)
    return
  }

  await doStartShift(ctx, shift.id, null, null)
}

export async function handleShiftStop(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser) return

  const active = await prisma.shift.findFirst({
    where: { workerId: ctx.dbUser.id, status: 'IN_PROGRESS', deletedAt: null },
    include: { attendance: true },
  })

  if (!active) {
    await ctx.answerCbQuery('Активная смена не найдена')
    return
  }

  if (active.requirePhoto) {
    await ctx.editMessageText(
      '📸 Для завершения смены необходимо отправить фото с объекта:',
    )
    await ctx.reply('📸 Отправьте фото:', cancelKeyboard)
    ctx.session.shiftData = { ...ctx.session.shiftData }
    return
  }

  await doStopShift(ctx, active.id, null)
}

export async function doStartShift(
  ctx: BotContext,
  shiftId: string,
  lat: number | null,
  lng: number | null,
): Promise<void> {
  const now = new Date()

  await prisma.$transaction([
    prisma.shift.update({
      where: { id: shiftId },
      data: {
        status:      'IN_PROGRESS',
        actualStart: now,
        startLat:    lat !== null ? String(lat) as unknown as never : undefined,
        startLng:    lng !== null ? String(lng) as unknown as never : undefined,
      },
    }),
    prisma.attendance.upsert({
      where:  { shiftId },
      create: { shiftId, userId: ctx.dbUser!.id, status: 'CHECKED_IN', checkInAt: now },
      update: { status: 'CHECKED_IN', checkInAt: now },
    }),
  ])

  await ctx.reply(
    `✅ Смена начата в ${now.toLocaleTimeString('ru')}\n\nУдачной работы!`,
    removeKeyboard,
  )
}

export async function doStopShift(
  ctx: BotContext,
  shiftId: string,
  photoFileId: string | null,
): Promise<void> {
  const shift = await prisma.shift.findUnique({
    where: { id: shiftId },
    include: { attendance: true },
  })
  if (!shift) return

  const now      = new Date()
  const start    = shift.actualStart ?? shift.scheduledStart
  const totalMin = Math.round((now.getTime() - start.getTime()) / 60_000)
  const breakMin = shift.breakMinutes
  const netMin   = Math.max(0, totalMin - breakMin)
  const rate     = Number(shift.hourlyRate ?? ctx.dbUser?.hourlyRate ?? 0)
  const earnings = (netMin / 60) * rate

  await prisma.$transaction([
    prisma.shift.update({
      where: { id: shiftId },
      data: {
        status:      'COMPLETED',
        actualEnd:   now,
        totalMinutes: netMin,
        earnings:    earnings.toFixed(2) as unknown as never,
      },
    }),
    prisma.attendance.update({
      where: { shiftId },
      data:  { status: 'CHECKED_OUT', checkOutAt: now },
    }),
  ])

  const hours = Math.floor(netMin / 60)
  const mins  = netMin % 60

  await ctx.reply(
    `✅ Смена завершена!\n\n` +
    `⏱ Отработано: ${hours}ч ${mins}мин\n` +
    `💰 Начислено: ${earnings.toFixed(2)} ${ctx.dbOrg?.currency ?? ''}`,
    removeKeyboard,
  )
}
