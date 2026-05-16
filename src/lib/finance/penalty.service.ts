// =============================================================================
// PenaltyService — late arrivals, early departures, absences
// =============================================================================
import { prisma } from '@/lib/prisma'

export interface PenaltyConfig {
  latePenaltyPerMinute:    number   // CZK per minute late
  earlyLeavePenaltyPerMin: number
  absencePenaltyPerDay:    number
  maxDailyPenalty:         number   // cap per shift
}

export interface PenaltySummary {
  shiftId:     string
  date:        Date
  type:        'LATE' | 'EARLY_LEAVE' | 'ABSENT' | 'NO_SHOW'
  minutes:     number
  amount:      number
  description: string
}

const DEFAULT_CONFIG: PenaltyConfig = {
  latePenaltyPerMinute:    0,    // disabled by default — enable per org
  earlyLeavePenaltyPerMin: 0,
  absencePenaltyPerDay:    0,
  maxDailyPenalty:         Infinity,
}

export async function calculatePenalties(
  userId:         string,
  organizationId: string,
  periodStart:    Date,
  periodEnd:      Date,
): Promise<{ penalties: PenaltySummary[]; totalPenalty: number }> {
  const config: PenaltyConfig = {
    ...DEFAULT_CONFIG,
    ...((await getOrgPenaltyConfig(organizationId)) ?? {}),
  }

  const shifts = await prisma.shift.findMany({
    where: {
      workerId:       userId,
      organizationId,
      scheduledStart: { gte: periodStart, lte: periodEnd },
      status:         { in: ['COMPLETED', 'NO_SHOW', 'CANCELLED'] },
      deletedAt:      null,
    },
    include: { attendance: true },
  })

  const penalties: PenaltySummary[] = []

  for (const shift of shifts) {
    const att = shift.attendance

    if (shift.status === 'NO_SHOW' || (shift.status === 'CANCELLED' && !att)) {
      if (config.absencePenaltyPerDay > 0) {
        penalties.push({
          shiftId:     shift.id,
          date:        shift.scheduledStart,
          type:        'NO_SHOW',
          minutes:     480,
          amount:      Math.min(config.absencePenaltyPerDay, config.maxDailyPenalty),
          description: 'Неявка на смену',
        })
      }
      continue
    }

    if (!att) continue

    // Late arrival
    if (att.checkInAt && config.latePenaltyPerMinute > 0) {
      const lateMin = Math.max(0,
        Math.round((att.checkInAt.getTime() - shift.scheduledStart.getTime()) / 60_000),
      )
      if (lateMin > 5) { // 5-minute grace period
        const amount = Math.min(lateMin * config.latePenaltyPerMinute, config.maxDailyPenalty)
        penalties.push({
          shiftId:     shift.id,
          date:        shift.scheduledStart,
          type:        'LATE',
          minutes:     lateMin,
          amount:      round2(amount),
          description: `Опоздание ${lateMin} мин`,
        })
      }
    }

    // Early leave
    if (att.checkOutAt && config.earlyLeavePenaltyPerMin > 0) {
      const earlyMin = Math.max(0,
        Math.round((shift.scheduledEnd.getTime() - att.checkOutAt.getTime()) / 60_000),
      )
      if (earlyMin > 5) {
        const amount = Math.min(earlyMin * config.earlyLeavePenaltyPerMin, config.maxDailyPenalty)
        penalties.push({
          shiftId:     shift.id,
          date:        shift.scheduledStart,
          type:        'EARLY_LEAVE',
          minutes:     earlyMin,
          amount:      round2(amount),
          description: `Ранний уход ${earlyMin} мин`,
        })
      }
    }
  }

  const totalPenalty = round2(penalties.reduce((s, p) => s + p.amount, 0))
  return { penalties, totalPenalty }
}

async function getOrgPenaltyConfig(organizationId: string): Promise<Partial<PenaltyConfig> | null> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId } })
  const settings = org?.settings as Record<string, unknown> | null
  if (!settings?.penalties) return null
  return settings.penalties as Partial<PenaltyConfig>
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}
