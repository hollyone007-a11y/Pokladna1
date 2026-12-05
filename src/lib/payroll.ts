// Legacy exports preserved for backward compat — new code uses src/lib/finance/
export { SHIFT_MULTIPLIERS, REGULAR_DAY_HOURS } from './finance/types'
export { computeAndSavePayroll, formatPeriod }  from './finance/payroll.service'
export { getPayrollReport, exportPayrollToExcel } from './finance/report.service'

/** Standard work day before overtime kicks in. */
export const REGULAR_DAY_MINUTES = 8 * 60;
export const OVERTIME_MULTIPLIER = 1.5;

export interface PayrollResult {
  totalMinutes: number;
  regularMinutes: number;
  overtimeMinutes: number;
  earnings: number;
}

/**
 * Computes worked time and earnings for a shift.
 * @param hourlyRate pay per hour in the company currency.
 */
export function computePayroll(
  startAt: Date,
  endAt: Date,
  breakMinutes: number,
  hourlyRate: number,
): PayrollResult {
  const grossMinutes = Math.max(
    0,
    Math.round((endAt.getTime() - startAt.getTime()) / 60000),
  );
  const totalMinutes = Math.max(0, grossMinutes - Math.max(0, breakMinutes));
  const regularMinutes = Math.min(totalMinutes, REGULAR_DAY_MINUTES);
  const overtimeMinutes = Math.max(0, totalMinutes - REGULAR_DAY_MINUTES);

  const earnings =
    (regularMinutes / 60) * hourlyRate +
    (overtimeMinutes / 60) * hourlyRate * OVERTIME_MULTIPLIER;

  return {
    totalMinutes,
    regularMinutes,
    overtimeMinutes,
    earnings: Math.round(earnings * 100) / 100,
  };
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${h}ч ${m.toString().padStart(2, "0")}м`;
}
