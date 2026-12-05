// GET  /api/payroll/:id         — single payroll detail
// POST /api/payroll/:id/approve — approve payroll
// POST /api/payroll/:id/pay     — mark as paid
import { type NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/rbac'
import { getPayrollReport, exportPayrollToPdfText } from '@/lib/finance/report.service'
import { prisma } from '@/lib/prisma'

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await requireRole(req, 'MANAGER')
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { searchParams } = new URL(req.url)
  const format = searchParams.get('format')

  const payroll = await prisma.payroll.findUnique({ where: { id: params.id } })
  if (!payroll || payroll.organizationId !== session.organizationId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  if (format === 'text') {
    const text = await exportPayrollToPdfText(params.id)
    return new NextResponse(text, {
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  const report = await getPayrollReport(params.id)
  return NextResponse.json(report)
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const session = await requireRole(req, 'MANAGER')
  if (!session) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const { action, paymentMethod, paymentRef } = await req.json()

  const payroll = await prisma.payroll.findUnique({ where: { id: params.id } })
  if (!payroll || payroll.organizationId !== session.organizationId) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  if (action === 'approve') {
    if (payroll.status !== 'CALCULATED') {
      return NextResponse.json({ error: 'Only CALCULATED payrolls can be approved' }, { status: 422 })
    }
    const updated = await prisma.payroll.update({
      where: { id: params.id },
      data:  { status: 'APPROVED', approvedById: session.userId, approvedAt: new Date() },
    })
    return NextResponse.json(updated)
  }

  if (action === 'pay') {
    if (payroll.status !== 'APPROVED') {
      return NextResponse.json({ error: 'Only APPROVED payrolls can be paid' }, { status: 422 })
    }
    const updated = await prisma.payroll.update({
      where: { id: params.id },
      data:  {
        status:        'PAID',
        paidAt:        new Date(),
        paymentMethod: paymentMethod ?? undefined,
        paymentRef:    paymentRef    ?? undefined,
      },
    })

    // Notify worker via Telegram
    const user = await prisma.user.findUnique({ where: { id: payroll.userId } })
    if (user?.telegramId) {
      await prisma.notification.create({
        data: {
          organizationId: session.organizationId,
          userId:         payroll.userId,
          type:           'PAYROLL_PAID',
          channel:        'TELEGRAM',
          status:         'QUEUED',
          title:          'Зарплата выплачена',
          body:           `✅ Зарплата за ${payroll.periodStart.toLocaleDateString('ru', { month: 'long', year: 'numeric' })} выплачена: ${Number(payroll.netAmount).toFixed(2)} ${payroll.currency}`,
          payload:        { payrollId: params.id },
        },
      })
    }

    return NextResponse.json(updated)
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}
