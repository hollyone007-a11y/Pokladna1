import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/rbac";
import { hasRole } from "@/lib/rbac";
import { ok, handleError } from "@/lib/http";

/** Shift history. Workers see their own; managers/admins can pass ?userId=. */
export async function GET(req: NextRequest) {
  try {
    const session = await requireSession();
    const requested = req.nextUrl.searchParams.get("userId");
    const userId =
      requested && hasRole(session.role, "MANAGER")
        ? requested
        : session.userId;

    const shifts = await prisma.shift.findMany({
      where: { userId },
      orderBy: { startAt: "desc" },
      take: 50,
      include: { site: { select: { name: true } } },
    });

    return ok(
      shifts.map((s) => ({
        id: s.id,
        status: s.status,
        startAt: s.startAt,
        endAt: s.endAt,
        site: s.site?.name ?? null,
        address: s.startAddress,
        totalMinutes: s.totalMinutes,
        overtimeMinutes: s.overtimeMinutes,
        earnings: Number(s.earnings),
        suspicious: s.suspicious,
      })),
    );
  } catch (err) {
    return handleError(err);
  }
}
