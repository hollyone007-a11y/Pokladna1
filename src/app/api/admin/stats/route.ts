import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { ok, handleError } from "@/lib/http";

/** Aggregated dashboard metrics for managers/admins. */
export async function GET() {
  try {
    await requireRole("MANAGER");

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [openShifts, todayShifts, workerCount, siteCount, suspiciousToday] =
      await Promise.all([
        prisma.shift.findMany({
          where: { status: "OPEN" },
          include: {
            user: { select: { fullName: true, photoUrl: true } },
            site: { select: { name: true } },
          },
        }),
        prisma.shift.findMany({
          where: { startAt: { gte: startOfDay } },
          select: { totalMinutes: true, overtimeMinutes: true, earnings: true },
        }),
        prisma.user.count({ where: { role: "WORKER" } }),
        prisma.site.count(),
        prisma.shift.count({
          where: { startAt: { gte: startOfDay }, suspicious: true },
        }),
      ]);

    const minutesToday = todayShifts.reduce(
      (s, x) => s + x.totalMinutes,
      0,
    );
    const overtimeToday = todayShifts.reduce(
      (s, x) => s + x.overtimeMinutes,
      0,
    );
    const payrollToday = todayShifts.reduce(
      (s, x) => s + Number(x.earnings),
      0,
    );

    return ok({
      online: openShifts.length,
      workerCount,
      siteCount,
      shiftsToday: todayShifts.length,
      hoursToday: Math.round((minutesToday / 60) * 10) / 10,
      overtimeHoursToday: Math.round((overtimeToday / 60) * 10) / 10,
      payrollToday: Math.round(payrollToday * 100) / 100,
      suspiciousToday,
      activeShifts: openShifts.map((s) => ({
        id: s.id,
        worker: s.user.fullName,
        photoUrl: s.user.photoUrl,
        site: s.site?.name ?? "—",
        startAt: s.startAt,
        lat: s.startLat,
        lng: s.startLng,
        suspicious: s.suspicious,
      })),
    });
  } catch (err) {
    return handleError(err);
  }
}
