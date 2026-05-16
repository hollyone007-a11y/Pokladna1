// =============================================================================
// photos.handler.ts — photo report verification queue
// Callbacks: a:ph:l:{page}:{filter}  a:ph:v:{id}  a:ph:ok:{id}  a:ph:rj:{id}
//            a:ph:flag:{id}
// =============================================================================
import { Markup } from 'telegraf'
import type { BotContext } from '../../context/bot.context'
import { prisma } from '@/lib/prisma'
import { hasRole } from '../../guards/role.guard'
import {
  PAGE_SIZE, fmtDateTime, PHOTO_STATUS, workerName, paginationInfo, truncate,
} from '../utils/format'
import { navRow, BACK_TO_ADMIN, backButton } from '../utils/keyboards'

type PhotoFilter = 'pending' | 'flagged' | 'all'

// ─── Photos list ─────────────────────────────────────────────────────────────

export async function photosList(ctx: BotContext, page = 0, filter: PhotoFilter = 'pending') {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const statusFilter =
    filter === 'pending' ? ['PENDING'] :
    filter === 'flagged' ? ['FLAGGED'] :
    ['PENDING', 'FLAGGED', 'VERIFIED', 'REJECTED']

  const where = {
    user:      { organizationId: ctx.dbOrg.id },
    status:    { in: statusFilter as any[] },
    deletedAt: null as null,
  }

  const [photos, total] = await Promise.all([
    prisma.photo.findMany({
      where,
      orderBy:  { createdAt: 'desc' },
      skip:     page * PAGE_SIZE,
      take:     PAGE_SIZE,
      include:  { user: true, shift: { include: { location: true } } },
    }),
    prisma.photo.count({ where }),
  ])

  const filterBtns = [
    Markup.button.callback(`${filter === 'pending' ? '✅ ' : ''}🕐 Ожидает`, 'a:ph:l:0:pending'),
    Markup.button.callback(`${filter === 'flagged' ? '✅ ' : ''}⚠️ Помечены`, 'a:ph:l:0:flagged'),
    Markup.button.callback(`${filter === 'all'     ? '✅ ' : ''}Все`,          'a:ph:l:0:all'),
  ]

  const lines = photos.map(p => {
    const icon  = PHOTO_STATUS[p.status] ?? p.status
    const name  = workerName(p.user)
    const loc   = p.shift?.location?.name ?? 'б/о'
    const when  = fmtDateTime(p.createdAt)
    const type  = photoTypeLabel(p.type)
    return `${icon} *${name}*\n   ${type} · ${loc} · ${when}`
  }).join('\n\n')

  const photoBtns = photos.map(p =>
    [Markup.button.callback(
      `${PHOTO_STATUS[p.status] ?? '?'} ${workerName(p.user)} — ${photoTypeLabel(p.type)}`,
      `a:ph:v:${p.id}`,
    )],
  )

  const nav = navRow(page, total, 'a:ph:l', filter)

  const pendingCount = await prisma.photo.count({
    where: { user: { organizationId: ctx.dbOrg.id }, status: 'PENDING', deletedAt: null },
  })

  await editOrReply(ctx,
    `📸 *Фотоотчёты* — ${paginationInfo(page, total)}${pendingCount > 0 ? ` (${pendingCount} ожидают)` : ''}\n\n` +
    (lines || '_Нет фотографий_'),
    Markup.inlineKeyboard([
      filterBtns,
      ...photoBtns,
      ...(nav.length ? [nav] : []),
      [Markup.button.callback('🔄 Обновить', `a:ph:l:${page}:${filter}`), BACK_TO_ADMIN],
    ]),
  )
}

// ─── Photo detail (sends actual image) ───────────────────────────────────────

export async function photoDetail(ctx: BotContext, photoId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const photo = await prisma.photo.findFirst({
    where:   { id: photoId, user: { organizationId: ctx.dbOrg.id } },
    include: { user: true, shift: { include: { location: true, project: true } } },
  })

  if (!photo) { await ctx.answerCbQuery('Фото не найдено'); return }

  const caption = [
    `📸 *${photoTypeLabel(photo.type)}*`,
    `👤 ${workerName(photo.user)}`,
    photo.shift?.location ? `📍 ${photo.shift.location.name}` : null,
    photo.shift?.project  ? `🏗 ${photo.shift.project.name}`  : null,
    `🕐 ${fmtDateTime(photo.createdAt)}`,
    `Статус: ${PHOTO_STATUS[photo.status] ?? photo.status}`,
    photo.latitude && photo.longitude
      ? `\n📍 [Открыть на карте](https://maps.google.com?q=${photo.latitude},${photo.longitude})`
      : null,
  ].filter(Boolean).join('\n')

  const actionBtns: ReturnType<typeof Markup.button.callback>[][] = []

  if (photo.status === 'PENDING' || photo.status === 'FLAGGED') {
    actionBtns.push([
      Markup.button.callback('✅ Принять', `a:ph:ok:${photoId}`),
      Markup.button.callback('❌ Отклонить', `a:ph:rj:${photoId}`),
    ])
  }
  if (photo.status === 'PENDING') {
    actionBtns.push([Markup.button.callback('⚠️ Пометить', `a:ph:flag:${photoId}`)])
  }

  await ctx.answerCbQuery()

  try {
    // Try to send via Telegram file_id (fast, no re-upload)
    const fileId = photo.telegramFileId
    if (fileId) {
      await ctx.replyWithPhoto(fileId, {
        caption,
        parse_mode: 'Markdown',
        reply_markup: Markup.inlineKeyboard([
          ...actionBtns,
          [backButton('a:ph:l:0:pending')],
        ]).reply_markup,
      })
      return
    }

    // No file_id — show text only
    await editOrReply(ctx,
      caption + '\n\n_⚠️ Файл недоступен для предпросмотра_',
      Markup.inlineKeyboard([
        ...actionBtns,
        [backButton('a:ph:l:0:pending')],
      ]),
    )
  } catch {
    await ctx.reply('❌ Не удалось загрузить фото.')
  }
}

// ─── Verify ───────────────────────────────────────────────────────────────────

export async function verifyPhoto(ctx: BotContext, photoId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  await prisma.photo.update({
    where: { id: photoId },
    data:  { status: 'VERIFIED', verifiedById: ctx.dbUser!.id, verifiedAt: new Date() },
  })
  await ctx.answerCbQuery('✅ Фото принято')
  return photosList(ctx, 0, 'pending')
}

export async function rejectPhoto(ctx: BotContext, photoId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  const photo = await prisma.photo.update({
    where:   { id: photoId },
    data:    { status: 'REJECTED', verifiedById: ctx.dbUser!.id, verifiedAt: new Date() },
    include: { user: true },
  })
  await ctx.answerCbQuery('❌ Фото отклонено')

  // Notify worker
  if (photo.user.telegramId) {
    await ctx.telegram.sendMessage(
      photo.user.telegramId.toString(),
      `❌ Ваше фото (${photoTypeLabel(photo.type)}) было отклонено менеджером.\nПожалуйста, отправьте новое фото.`,
    )
  }

  return photosList(ctx, 0, 'pending')
}

export async function flagPhoto(ctx: BotContext, photoId: string) {
  if (!ctx.dbOrg || !hasRole(ctx, 'MANAGER')) return

  await prisma.photo.update({
    where: { id: photoId },
    data:  { status: 'FLAGGED' },
  })
  await ctx.answerCbQuery('⚠️ Помечено для проверки')
  return photosList(ctx, 0, 'pending')
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function photoTypeLabel(type: string): string {
  const map: Record<string, string> = {
    CHECK_IN_SELFIE:  'Селфи (приход)',
    CHECK_OUT_SELFIE: 'Селфи (уход)',
    LOCATION_PROOF:   'Подтверждение места',
    WORK_PROGRESS:    'Ход работ',
    WORK_COMPLETION:  'Завершение работ',
    INCIDENT:         'Инцидент',
    DOCUMENT_SCAN:    'Документ',
  }
  return map[type] ?? type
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
