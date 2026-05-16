// =============================================================================
// ReportService — monthly payroll reports (JSON → Excel → PDF)
// =============================================================================
import { prisma } from '@/lib/prisma'
import { formatPeriod } from './payroll.service'
import type { PayrollReport } from './types'

// ─── Fetch report data ────────────────────────────────────────────────────────

export async function getPayrollReport(payrollId: string): Promise<PayrollReport> {
  const payroll = await prisma.payroll.findUniqueOrThrow({
    where:   { id: payrollId },
    include: {
      user:  true,
      items: { orderBy: { date: 'asc' } },
      taxes: true,
    },
  })

  const employeeTaxes = payroll.taxes
    .filter(t => t.party === 'EMPLOYEE')
    .map(t => ({
      type:   t.type,
      name:   t.name,
      rate:   Number(t.rate),
      base:   Number(t.baseAmount),
      amount: Number(t.taxAmount),
      party:  'employee' as const,
    }))

  const employerTaxes = payroll.taxes
    .filter(t => t.party === 'EMPLOYER')
    .map(t => ({
      type:   t.type,
      name:   t.name,
      rate:   Number(t.rate),
      base:   Number(t.baseAmount),
      amount: Number(t.taxAmount),
      party:  'employer' as const,
    }))

  return {
    periodLabel: formatPeriod(payroll.periodStart),
    workerName:  `${payroll.user.firstName} ${payroll.user.lastName ?? ''}`.trim(),
    currency:    payroll.currency,
    gross: {
      regularHours:   Number(payroll.regularHours),
      overtimeHours:  Number(payroll.overtimeHours),
      nightHours:     Number(payroll.nightHours),
      holidayHours:   Number(payroll.holidayHours),
      totalHours:     Number(payroll.totalHours),
      baseAmount:     Number(payroll.grossAmount) - Number(payroll.bonuses),
      overtimeAmount: 0,
      nightBonus:     0,
      holidayBonus:   0,
      bonuses:        Number(payroll.bonuses),
      penalties:      Number(payroll.deductions),
      grossAmount:    Number(payroll.grossAmount),
      items:          payroll.items.map(i => ({
        shiftId:     i.shiftId ?? undefined,
        date:        i.date,
        description: i.description,
        hours:       Number(i.hours),
        rate:        Number(i.rate),
        multiplier:  Number(i.multiplier),
        amount:      Number(i.amount),
        isBonus:     i.isBonus,
        isDeduction: i.isDeduction,
      })),
    },
    net: {
      grossAmount:       Number(payroll.grossAmount),
      employeeTaxes,
      employerTaxes,
      totalEmployeeTax:  Number(payroll.taxAmount),
      totalEmployerTax:  employerTaxes.reduce((s, t) => s + t.amount, 0),
      advanceDeducted:   Number(payroll.advanceRepaid),
      netAmount:         Number(payroll.netAmount),
    },
  }
}

export async function getMonthlyOrgReport(
  organizationId: string,
  year:  number,
  month: number,
): Promise<{
  period:    string
  workers:   PayrollReport[]
  totals: {
    workers:     number
    totalHours:  number
    grossTotal:  number
    taxTotal:    number
    netTotal:    number
    currency:    string
  }
}> {
  const periodStart = new Date(year, month - 1, 1)
  const periodEnd   = new Date(year, month, 0, 23, 59, 59)

  const payrolls = await prisma.payroll.findMany({
    where: {
      organizationId,
      periodStart: { gte: periodStart },
      periodEnd:   { lte: periodEnd },
      status:      { in: ['CALCULATED', 'APPROVED', 'PAID'] },
      deletedAt:   null,
    },
    include: {
      user:  true,
      items: { orderBy: { date: 'asc' } },
      taxes: true,
    },
    orderBy: [{ user: { lastName: 'asc' } }, { user: { firstName: 'asc' } }],
  })

  const workers = await Promise.all(payrolls.map(p => getPayrollReport(p.id)))

  const totals = {
    workers:    payrolls.length,
    totalHours: workers.reduce((s, w) => s + w.gross.totalHours, 0),
    grossTotal: workers.reduce((s, w) => s + w.gross.grossAmount, 0),
    taxTotal:   workers.reduce((s, w) => s + w.net.totalEmployeeTax + w.net.totalEmployerTax, 0),
    netTotal:   workers.reduce((s, w) => s + w.net.netAmount, 0),
    currency:   payrolls[0]?.currency ?? 'CZK',
  }

  return {
    period: `${year}-${String(month).padStart(2, '0')}`,
    workers,
    totals,
  }
}

// ─── Excel export ─────────────────────────────────────────────────────────────

export async function exportPayrollToExcel(
  organizationId: string,
  year:  number,
  month: number,
): Promise<Buffer> {
  // Dynamic import — xlsx is a large dependency
  const XLSX = await import('xlsx')
  const report = await getMonthlyOrgReport(organizationId, year, month)

  const wb = XLSX.utils.book_new()

  // ── Sheet 1: Summary ──────────────────────────────────────────────────────
  const summaryRows = [
    ['Сотрудник', 'Часов', 'Сверхурочных', 'Брутто', 'Налог (работник)', 'Аванс', 'Нетто', 'Валюта'],
    ...report.workers.map(w => [
      w.workerName,
      r2(w.gross.totalHours),
      r2(w.gross.overtimeHours),
      r2(w.gross.grossAmount),
      r2(w.net.totalEmployeeTax),
      r2(w.net.advanceDeducted),
      r2(w.net.netAmount),
      w.currency,
    ]),
    [],
    ['ИТОГО', r2(report.totals.totalHours), '', r2(report.totals.grossTotal), '', '', r2(report.totals.netTotal), report.totals.currency],
  ]

  const summaryWs = XLSX.utils.aoa_to_sheet(summaryRows)
  summaryWs['!cols'] = [{ wch: 25 }, ...Array(7).fill({ wch: 14 })]
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Сводка')

  // ── Sheet 2: Detail per worker ────────────────────────────────────────────
  for (const worker of report.workers) {
    const rows = [
      [`Расчётный лист: ${worker.workerName}`, `Период: ${worker.periodLabel}`],
      [],
      ['Дата', 'Описание', 'Часы', 'Ставка', 'Коэф.', 'Сумма'],
      ...worker.gross.items.map(i => [
        formatDate(i.date),
        i.description,
        r2(i.hours),
        r2(i.rate),
        r2(i.multiplier),
        r2(i.amount),
      ]),
      [],
      ['', 'БРУТТО', '', '', '', r2(worker.gross.grossAmount)],
      ...worker.net.employeeTaxes.map(t => [
        '', `${t.name} (${(t.rate * 100).toFixed(1)}%)`, '', '', '', -r2(t.amount),
      ]),
      ['', 'Аванс', '', '', '', -r2(worker.net.advanceDeducted)],
      ['', 'НЕТТО', '', '', '', r2(worker.net.netAmount)],
    ]

    const ws = XLSX.utils.aoa_to_sheet(rows)
    ws['!cols'] = [{ wch: 12 }, { wch: 35 }, { wch: 8 }, { wch: 10 }, { wch: 6 }, { wch: 12 }]
    const sheetName = worker.workerName.slice(0, 31)
    XLSX.utils.book_append_sheet(wb, ws, sheetName)
  }

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
}

// ─── PDF export (text-based, no external dependency) ─────────────────────────
// For production: swap this with Puppeteer / PDFKit / WeasyPrint

export async function exportPayrollToPdfText(payrollId: string): Promise<string> {
  const report = await getPayrollReport(payrollId)
  const { gross, net, currency } = report

  const lines: string[] = [
    `РАСЧЁТНЫЙ ЛИСТ`,
    `Сотрудник: ${report.workerName}`,
    `Период:    ${report.periodLabel}`,
    `Валюта:    ${currency}`,
    '',
    '─────────────────────────────────────',
    'ОТРАБОТАННОЕ ВРЕМЯ',
    `  Регулярных часов:     ${r2(gross.regularHours)}`,
    `  Сверхурочных часов:   ${r2(gross.overtimeHours)}`,
    `  Ночных часов:         ${r2(gross.nightHours)}`,
    `  ИТОГО часов:          ${r2(gross.totalHours)}`,
    '',
    '─────────────────────────────────────',
    'НАЧИСЛЕНИЯ',
    ...gross.items.map(i =>
      `  ${formatDate(i.date)} ${i.description.padEnd(30)} ${r2(i.amount).toString().padStart(10)} ${currency}`,
    ),
    `${''.padEnd(48, '─')}`,
    `  БРУТТО:${''.padStart(40)}${r2(gross.grossAmount).toString().padStart(10)} ${currency}`,
    '',
    '─────────────────────────────────────',
    'УДЕРЖАНИЯ',
    ...net.employeeTaxes.map(t =>
      `  ${t.name} (${(t.rate * 100).toFixed(1)}%)${''.padStart(20)}-${r2(t.amount).toString().padStart(9)} ${currency}`,
    ),
    net.advanceDeducted > 0
      ? `  Погашение аванса${''.padStart(24)}-${r2(net.advanceDeducted).toString().padStart(9)} ${currency}`
      : '',
    '',
    `${''.padEnd(48, '═')}`,
    `  НЕТТО К ВЫПЛАТЕ:${''.padStart(22)}${r2(net.netAmount).toString().padStart(10)} ${currency}`,
    '─────────────────────────────────────',
    '',
    ...(net.employerTaxes.length > 0 ? [
      'НАЛОГИ РАБОТОДАТЕЛЯ (справочно)',
      ...net.employerTaxes.map(t =>
        `  ${t.name} (${(t.rate * 100).toFixed(1)}%)${''.padStart(20)}${r2(t.amount).toString().padStart(10)} ${currency}`,
      ),
    ] : []),
  ].filter(l => l !== undefined)

  return lines.join('\n')
}

function r2(n: number): number {
  return Math.round(n * 100) / 100
}

function formatDate(d: Date): string {
  return new Date(d).toLocaleDateString('ru', { day: '2-digit', month: '2-digit', year: '2-digit' })
}
