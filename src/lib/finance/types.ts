// =============================================================================
// Finance system types
// =============================================================================

export interface ShiftSummary {
  shiftId:         string
  date:            Date
  regularMinutes:  number
  overtimeMinutes: number
  nightMinutes:    number
  holidayMinutes:  number
  totalMinutes:    number
  hourlyRate:      number
  overtimeRate:    number
  earnings:        number
  penaltyAmount:   number
}

export interface PayrollInput {
  userId:         string
  organizationId: string
  periodStart:    Date
  periodEnd:      Date
  currency:       string
  shiftIds?:      string[]    // if empty — auto-collect from DB
}

export interface GrossCalculation {
  regularHours:    number
  overtimeHours:   number
  nightHours:      number
  holidayHours:    number
  totalHours:      number
  baseAmount:      number    // regular hours × rate
  overtimeAmount:  number
  nightBonus:      number
  holidayBonus:    number
  bonuses:         number    // extra bonuses added manually
  penalties:       number    // deductions / fines
  grossAmount:     number    // sum before taxes
  items:           PayrollLineItem[]
}

export interface TaxBreakdown {
  type:      string
  name:      string
  rate:      number
  base:      number
  amount:    number
  party:     'employee' | 'employer'
}

export interface NetCalculation {
  grossAmount:     number
  employeeTaxes:   TaxBreakdown[]
  employerTaxes:   TaxBreakdown[]
  totalEmployeeTax: number
  totalEmployerTax: number
  advanceDeducted: number
  netAmount:       number
}

export interface PayrollLineItem {
  shiftId?:    string
  date:        Date
  description: string
  hours:       number
  rate:        number
  multiplier:  number
  amount:      number
  isBonus:     boolean
  isDeduction: boolean
}

export interface PayrollReport {
  periodLabel:   string
  workerName:    string
  gross:         GrossCalculation
  net:           NetCalculation
  currency:      string
}

// Shift type multipliers for pay calculation
export const SHIFT_MULTIPLIERS = {
  REGULAR:  1.0,
  OVERTIME: 1.5,
  NIGHT:    1.25,
  WEEKEND:  1.5,
  HOLIDAY:  2.0,
  REMOTE:   1.0,
  ON_CALL:  1.25,
} as const

export const REGULAR_DAY_HOURS = 8
export const MAX_DAILY_HOURS   = 12
