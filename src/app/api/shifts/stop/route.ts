import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/rbac";
import { stopShiftSchema } from "@/lib/validation";
import { computePayroll, formatDuration } from "@/lib/payroll";
import { audit } from "@/lib/audit";
import { notifyAdmins } from "@/lib/notify";
import { clientIp, ok, fail, handleError } from "@/lib/http";

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession();
    const body = stopShiftSchema.parse(await req.json());

    const shift = await prisma.shift.findFirst({
      where: { userId: session.userId, status: "OPEN" },
    });
    if (!shift) return fail("Открытая смена не найдена", 404);

    const user = await prisma.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: { hourlyRate: true },
    });

    const endAt = new Date();
    const pay = computePayroll(
      shift.startAt,
      endAt,
      body.breakMinutes,
      Number(user.hourlyRate),
    );

    const updated = await prisma.shift.update({
      where: { id: shift.id },
      data: {
        status: "CLOSED",
        endAt,
        breakMinutes: body.breakMinutes,
        totalMinutes: pay.totalMinutes,
        overtimeMinutes: pay.overtimeMinutes,
        earnings: pay.earnings,
        endLat: body.geo?.lat,
        endLng: body.geo?.lng,
        pings: body.geo
          ? { create: { lat: body.geo.lat, lng: body.geo.lng, accuracy: body.geo.accuracy } }
          : undefined,
      },
    });

    await prisma.user.update({
      where: { id: session.userId },
      data: { status: "DAY_OFF" },
    });

    await audit("shift.stop", {
      userId: session.userId,
      ip: clientIp(req),
      meta: { shiftId: shift.id, ...pay },
    });

    let msg = `${session.name} завершил смену: ${formatDuration(pay.totalMinutes)}`;
    if (pay.overtimeMinutes > 0) {
      msg += `, переработка ${formatDuration(pay.overtimeMinutes)}`;
    }
    await notifyAdmins(msg + ".");

    return ok({
      id: updated.id,
      totalMinutes: pay.totalMinutes,
      overtimeMinutes: pay.overtimeMinutes,
      earnings: pay.earnings,
    });
  } catch (err) {
    return handleError(err);
  }
}
