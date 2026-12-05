// POST /api/payroll  — calculate payroll for a user+period
// GET  /api/payroll  — list payrolls for the org
import { type NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/rbac'
import { computeAndSavePayroll, formatPeriod } from '@/lib/finance/payroll.service'
import { getMonthlyOrgReport, exportPayrollToExcel } from '@/lib/finance/report.service'
import { prisma } from '@/lib/prisma'

export async function POST(req: NextRequest) {
  const session = await requireRole(req, 'MANAGER')
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const body = await req.json()
  const { userId, year, month } = body

  if (!userId || !year || !month) {
    return NextResponse.json({ error: 'userId, year, month required' }, { status: 400 })
  }

  const periodStart = new Date(year, month - 1, 1)
  const periodEnd   = new Date(year, month, 0, 23, 59, 59)

  const user = await prisma.user.findUnique({ where: { id: userId } })
  if (!user || user.organizationId !== session.organizationId) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 })
  }

  const result = await computeAndSavePayroll({
    userId,
    organizationId: session.organizationId,
    periodStart,
    periodEnd,
    currency: session.currency ?? 'CZK',
  }, session.userId)

  return NextResponse.json(result)
}

export async function GET(req: NextRequest) {
  const session = await requireRole(req, 'MANAGER')
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { searchParams } = new URL(req.url)
  const year    = Number(searchParams.get('year')  ?? new Date().getFullYear())
  const month   = Number(searchParams.get('month') ?? new Date().getMonth() + 1)
  const format  = searchParams.get('format')       // 'xlsx' | null

  if (format === 'xlsx') {
    const buffer = await exportPayrollToExcel(session.organizationId, year, month)
    return new NextResponse(buffer, {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="payroll-${year}-${String(month).padStart(2,'0')}.xlsx"`,
      },
    })
  }

  const report = await getMonthlyOrgReport(session.organizationId, year, month)
  return NextResponse.json(report)
}
