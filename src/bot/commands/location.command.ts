import type { BotContext } from '../context/bot.context'
import { UNREGISTERED_MSG } from '../guards/role.guard'
import { shareLocationKeyboard, removeKeyboard } from '../keyboards/main.keyboard'
import { prisma } from '@/lib/prisma'
import { Markup } from 'telegraf'

export async function locationCommand(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser) {
    await ctx.reply(UNREGISTERED_MSG)
    return
  }

  await ctx.reply(
    '📍 Отправьте геолокацию для определения ближайшего объекта:',
    shareLocationKeyboard,
  )
}

export async function handleLocationMessage(ctx: BotContext): Promise<void> {
  if (!ctx.dbUser || !('message' in ctx.update)) return
  const msg = ctx.update.message
  if (!('location' in msg)) return

  const { latitude, longitude } = msg.location

  // Find all active locations for this org
  const locations = await prisma.location.findMany({
    where: {
      organizationId: ctx.dbOrg!.id,
      isActive:       true,
      deletedAt:      null,
      latitude:       { not: null },
      longitude:      { not: null },
    },
  })

  // Compute distances (Haversine)
  const withDist = locations
    .map(loc => ({
      loc,
      dist: haversineMeters(
        latitude, longitude,
        Number(loc.latitude), Number(loc.longitude),
      ),
    }))
    .sort((a, b) => a.dist - b.dist)

  // Log the ping
  const nearest = withDist[0]
  await prisma.locationPing.create({
    data: {
      userId:    ctx.dbUser.id,
      locationId: nearest?.loc.id,
      latitude:  String(latitude) as unknown as never,
      longitude: String(longitude) as unknown as never,
      isInZone:  nearest ? nearest.dist <= nearest.loc.radiusMeters : false,
      distanceM: nearest?.dist,
      deviceInfo: {},
    },
  })

  if (!nearest) {
    await ctx.reply('📍 Объекты не настроены.', removeKeyboard)
    return
  }

  const inZone = nearest.dist <= nearest.loc.radiusMeters
  const distLabel = nearest.dist < 1000
    ? `${Math.round(nearest.dist)} м`
    : `${(nearest.dist / 1000).toFixed(1)} км`

  let text = inZone
    ? `✅ Вы на объекте *${nearest.loc.name}*`
    : `📍 Ближайший объект: *${nearest.loc.name}*\n   Расстояние: ${distLabel}`

  if (nearest.loc.address) text += `\n📮 ${nearest.loc.address}`

  await ctx.reply(text, {
    parse_mode:   'Markdown',
    reply_markup: removeKeyboard.reply_markup,
  })

  // If there's an active shift waiting for location — start it
  const pendingShiftId = ctx.session.shiftData?.locationId
  if (pendingShiftId && inZone) {
    const { doStartShift } = await import('./shift.command')
    await doStartShift(ctx, pendingShiftId, latitude, longitude)
    ctx.session.shiftData = {}
  }
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R   = 6_371_000
  const phi1 = (lat1 * Math.PI) / 180
  const phi2 = (lat2 * Math.PI) / 180
  const dPhi = ((lat2 - lat1) * Math.PI) / 180
  const dLam = ((lon2 - lon1) * Math.PI) / 180

  const a = Math.sin(dPhi / 2) ** 2 + Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLam / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}
