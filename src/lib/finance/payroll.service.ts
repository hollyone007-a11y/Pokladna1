// =============================================================================
// PayrollService — core payroll calculation engine
// =============================================================================
import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import {
  type GrossCalculation,
  type NetCalculation,
  type PayrollInput,
  type PayrollLineItem,
  type ShiftSummary,
  type TaxBreakdown,
  SHIFT_MULTIPLIERS,
  REGULAR_DAY_HOURS,
} from './types'

// ─── Gross calculation ────────────────────────────────────────────────────────

export function calculateShiftEarnings(
  scheduledMinutes: number,
  actualMinutes:    number,
  breakMinutes:     number,
  hourlyRate:       number,
  shiftType:        keyof typeof SHIFT_MULTIPLIERS,
): ShiftSummary['earnings'] {
  const netMin     = Math.max(0, actualMinutes - Math.max(0, breakMinutes))
  const regularMin = Math.min(netMin, REGULAR_DAY_HOURS * 60)
  const otMin      = Math.max(0, netMin - REGULAR_DAY_HOURS * 60)
  const multiplier = SHIFT_MULTIPLIERS[shiftType] ?? 1.0
  const otRate     = hourlyRate * 1.5

  return round2(
    (regularMin / 60) * hourlyRate * multiplier +
    (otMin      / 60) * otRate      * multiplier,
  )
}

export async function buildGrossCalculation(
  input: PayrollInput,
  userId: string,
): Promise<GrossCalculation> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } })

  const shifts = await prisma.shift.findMany({
    where: {
      workerId:   userId,
      status:     'COMPLETED',
      actualEnd:  { gte: input.periodStart, lte: input.periodEnd },
      deletedAt:  null,
      ...(input.shiftIds?.length ? { id: { in: input.shiftIds } } : {}),
    },
    orderBy: { actualStart: 'asc' },
  })

  const items: PayrollLineItem[] = []
  let regularHours  = 0
  let overtimeHours = 0
  let nightHours    = 0
  let holidayHours  = 0
  let baseAmount    = 0
  let overtimeAmount = 0

  for (const shift of shifts) {
    const actualMin  = shift.totalMinutes
    const breakMin   = shift.breakMinutes
    const netMin     = Math.max(0, actualMin - breakMin)
    const regMin     = Math.min(netMin, REGULAR_DAY_HOURS * 60)
    const otMin      = Math.max(0, netMin - REGULAR_DAY_HOURS * 60)
    const rate       = Number(shift.hourlyRate ?? user.hourlyRate ?? 0)
    const multiplier = SHIFT_MULTIPLIERS[shift.type as keyof typeof SHIFT_MULTIPLIERS] ?? 1.0
    const otRate     = Number(shift.overtimeRate ?? rate * 1.5)

    const regEarnings = (regMin / 60) * rate * multiplier
    const otEarnings  = (otMin  / 60) * otRate * multiplier

    regularHours  += regMin / 60
    overtimeHours += otMin  / 60
    if (shift.type === 'NIGHT')    nightHours   += netMin / 60
    if (shift.type === 'HOLIDAY')  holidayHours += netMin / 60
    baseAmount    += regEarnings
    overtimeAmount += otEarnings

    items.push({
      shiftId:    shift.id,
      date:       shift.actualStart ?? shift.scheduledStart,
      description: `${shiftTypeLabel(shift.type)} — ${shift.title ?? formatDate(shift.actualStart ?? shift.scheduledStart)}`,
      hours:       round2(netMin / 60),
      rate,
      multiplier,
      amount:      round2(regEarnings + otEarnings),
      isBonus:     false,
      isDeduction: false,
    })
  }

  const grossAmount = round2(baseAmount + overtimeAmount)

  return {
    regularHours:   round2(regularHours),
    overtimeHours:  round2(overtimeHours),
    nightHours:     round2(nightHours),
    holidayHours:   round2(holidayHours),
    totalHours:     round2(regularHours + overtimeHours),
    baseAmount:     round2(baseAmount),
    overtimeAmount: round2(overtimeAmount),
    nightBonus:     0,
    holidayBonus:   0,
    bonuses:        0,
    penalties:      0,
    grossAmount,
    items,
  }
}

// ─── Monthly fixed salary ─────────────────────────────────────────────────────

export async function buildFixedSalaryGross(
  input: PayrollInput,
  userId: string,
): Promise<GrossCalculation> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } })
  const monthlyRate = Number(user.monthlyRate ?? 0)

  if (monthlyRate === 0) return buildGrossCalculation(input, userId)

  // Count working days in period
  const workingDays = countWorkingDays(input.periodStart, input.periodEnd)
  const totalDays   = daysInMonth(input.periodStart)
  const prorated    = (monthlyRate * workingDays) / totalDays

  const items: PayrollLineItem[] = [{
    date:        input.periodStart,
    description: `Оклад за ${formatMonth(input.periodStart)}`,
    hours:       workingDays * 8,
    rate:        monthlyRate / (totalDays * 8),
    multiplier:  1,
    amount:      round2(prorated),
    isBonus:     false,
    isDeduction: false,
  }]

  return {
    regularHours:   workingDays * 8,
    overtimeHours:  0,
    nightHours:     0,
    holidayHours:   0,
    totalHours:     workingDays * 8,
    baseAmount:     round2(prorated),
    overtimeAmount: 0,
    nightBonus:     0,
    holidayBonus:   0,
    bonuses:        0,
    penalties:      0,
    grossAmount:    round2(prorated),
    items,
  }
}

// ─── Tax calculation ──────────────────────────────────────────────────────────

export async function calculateTaxes(
  organizationId: string,
  grossAmount:    number,
  periodLabel:    string,
): Promise<{ employee: TaxBreakdown[]; employer: TaxBreakdown[] }> {
  const rules = await prisma.taxRule.findMany({
    where: {
      organizationId,
      isActive:      true,
      effectiveFrom: { lte: new Date() },
      OR: [
        { effectiveTo: null },
        { effectiveTo: { gte: new Date() } },
      ],
    },
    orderBy: { type: 'asc' },
  })

  const employee: TaxBreakdown[] = []
  const employer: TaxBreakdown[] = []

  for (const rule of rules) {
    const base = clamp(grossAmount, Number(rule.minBase ?? 0), Number(rule.maxBase ?? Infinity))
    if (base <= 0) continue

    const entry: TaxBreakdown = {
      type:   rule.type,
      name:   rule.name,
      rate:   Number(rule.rate),
      base,
      amount: round2(base * Number(rule.rate)),
      party:  rule.party === 'EMPLOYER' ? 'employer' : 'employee',
    }

    if (rule.party === 'EMPLOYER') employer.push(entry)
    else                           employee.push(entry)
  }

  return { employee, employer }
}

// ─── Net calculation ──────────────────────────────────────────────────────────

export function calculateNet(
  gross:          GrossCalculation,
  taxes:          { employee: TaxBreakdown[]; employer: TaxBreakdown[] },
  advanceRepaid:  number,
): NetCalculation {
  const totalEmployeeTax = round2(taxes.employee.reduce((s, t) => s + t.amount, 0))
  const totalEmployerTax = round2(taxes.employer.reduce((s, t) => s + t.amount, 0))

  const netAmount = round2(
    gross.grossAmount + gross.bonuses - gross.penalties - totalEmployeeTax - advanceRepaid,
  )

  return {
    grossAmount:      gross.grossAmount,
    employeeTaxes:    taxes.employee,
    employerTaxes:    taxes.employer,
    totalEmployeeTax,
    totalEmployerTax,
    advanceDeducted:  advanceRepaid,
    netAmount:        Math.max(0, netAmount),
  }
}

// ─── Full payroll computation (saves to DB) ───────────────────────────────────

export async function computeAndSavePayroll(
  input:      PayrollInput,
  createdBy?: string,
): Promise<{ payrollId: string; net: NetCalculation; gross: GrossCalculation }> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: input.userId } })

  const gross = user.monthlyRate
    ? await buildFixedSalaryGross(input, input.userId)
    : await buildGrossCalculation(input, input.userId)

  const taxes = await calculateTaxes(input.organizationId, gross.grossAmount, formatPeriod(input.periodStart))

  // Calculate advance deduction for this period
  const advances = await prisma.advance.findMany({
    where: {
      userId:    input.userId,
      status:    { in: ['DISBURSED', 'PARTIALLY_REPAID'] },
      deletedAt: null,
    },
  })

  const advanceDeduction = advances.reduce((sum, a) => {
    const monthly = Number(a.autoDeductMonthly ?? 0)
    const remaining = Number(a.remainingAmount)
    return sum + Math.min(monthly > 0 ? monthly : remaining, remaining)
  }, 0)

  const net = calculateNet(gross, taxes, round2(advanceDeduction))

  // Upsert payroll record
  const payroll = await prisma.$transaction(async tx => {
    const existing = await tx.payroll.findFirst({
      where: {
        organizationId: input.organizationId,
        userId:         input.userId,
        periodStart:    input.periodStart,
        periodEnd:      input.periodEnd,
        status:         { in: ['DRAFT', 'CALCULATED'] },
      },
    })

    const data: Prisma.PayrollUncheckedCreateInput = {
      organizationId:  input.organizationId,
      userId:          input.userId,
      period:          'MONTHLY',
      periodStart:     input.periodStart,
      periodEnd:       input.periodEnd,
      status:          'CALCULATED',
      regularHours:    gross.regularHours,
      overtimeHours:   gross.overtimeHours,
      nightHours:      gross.nightHours,
      holidayHours:    gross.holidayHours,
      totalHours:      gross.totalHours,
      grossAmount:     gross.grossAmount,
      bonuses:         gross.bonuses,
      deductions:      gross.penalties,
      advanceRepaid:   net.advanceDeducted,
      taxAmount:       net.totalEmployeeTax,
      netAmount:       net.netAmount,
      currency:        input.currency,
      calculatedAt:    new Date(),
      calculatedBy:    createdBy,
      createdBy,
    }

    const p = existing
      ? await tx.payroll.update({ where: { id: existing.id }, data })
      : await tx.payroll.create({ data })

    // Recreate line items
    await tx.payrollItem.deleteMany({ where: { payrollId: p.id } })
    if (gross.items.length > 0) {
      await tx.payrollItem.createMany({
        data: gross.items.map(item => ({
          payrollId:   p.id,
          shiftId:     item.shiftId,
          description: item.description,
          date:        item.date,
          hours:       item.hours,
          rate:        item.rate,
          multiplier:  item.multiplier,
          amount:      item.amount,
          isBonus:     item.isBonus,
          isDeduction: item.isDeduction,
        })),
      })
    }

    // Save tax records
    await tx.tax.deleteMany({ where: { payrollId: p.id } })
    const allTaxes = [...taxes.employee, ...taxes.employer]
    if (allTaxes.length > 0) {
      await tx.tax.createMany({
        data: allTaxes.map(t => ({
          organizationId: input.organizationId,
          payrollId:      p.id,
          userId:         input.userId,
          type:           t.type as never,
          party:          t.party === 'employer' ? 'EMPLOYER' : 'EMPLOYEE' as never,
          name:           t.name,
          rate:           t.rate,
          baseAmount:     t.base,
          taxAmount:      t.amount,
          currency:       input.currency,
          period:         formatPeriod(input.periodStart),
        })),
      })
    }

    // Deduct from advances
    for (const adv of advances) {
      const monthly   = Number(adv.autoDeductMonthly ?? 0)
      const remaining = Number(adv.remainingAmount)
      const deduction = Math.min(monthly > 0 ? monthly : remaining, remaining)
      if (deduction <= 0) continue

      const newRemaining = round2(remaining - deduction)
      const newStatus    = newRemaining <= 0 ? 'FULLY_REPAID' : 'PARTIALLY_REPAID'

      await tx.advance.update({
        where: { id: adv.id },
        data:  { remainingAmount: newRemaining, totalRepaid: { increment: deduction }, status: newStatus },
      })

      await tx.advanceRepayment.create({
        data: { advanceId: adv.id, payrollId: p.id, amount: deduction },
      })
    }

    return p
  })

  return { payrollId: payroll.id, net, gross }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val))
}

function countWorkingDays(from: Date, to: Date): number {
  let count = 0
  const d = new Date(from)
  while (d <= to) {
    const day = d.getDay()
    if (day !== 0 && day !== 6) count++
    d.setDate(d.getDate() + 1)
  }
  return count
}

function daysInMonth(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
}

function formatDate(d: Date): string {
  return d.toLocaleDateString('ru', { day: '2-digit', month: '2-digit' })
}

function formatMonth(d: Date): string {
  return d.toLocaleDateString('ru', { month: 'long', year: 'numeric' })
}

export function formatPeriod(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function shiftTypeLabel(type: string): string {
  const map: Record<string, string> = {
    REGULAR:  'Стандартная смена',
    OVERTIME: 'Сверхурочная',
    NIGHT:    'Ночная смена',
    WEEKEND:  'Выходной день',
    HOLIDAY:  'Праздничный день',
    REMOTE:   'Удалённая работа',
    ON_CALL:  'Дежурство',
  }
  return map[type] ?? type
}
