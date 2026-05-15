import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { createWorkerSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { ok, handleError } from "@/lib/http";

/** List workers with aggregate stats. Managers and admins only. */
export async function GET(req: NextRequest) {
  try {
    await requireRole("MANAGER");
    const q = req.nextUrl.searchParams.get("q")?.trim();

    const workers = await prisma.user.findMany({
      where: q
        ? {
            OR: [
              { fullName: { contains: q, mode: "insensitive" } },
              { telegramUsername: { contains: q, mode: "insensitive" } },
              { phone: { contains: q } },
            ],
          }
        : undefined,
      orderBy: { fullName: "asc" },
      include: {
        shifts: {
          where: { status: "OPEN" },
          select: { id: true, startAt: true },
        },
        _count: { select: { shifts: true } },
      },
    });

    return ok(
      workers.map((w) => ({
        id: w.id,
        fullName: w.fullName,
        telegramUsername: w.telegramUsername,
        phone: w.phone,
        position: w.position,
        role: w.role,
        status: w.status,
        hourlyRate: Number(w.hourlyRate),
        rating: w.rating,
        photoUrl: w.photoUrl,
        qrCode: w.qrCode,
        online: w.shifts.length > 0,
        activeShiftStart: w.shifts[0]?.startAt ?? null,
        totalShifts: w._count.shifts,
      })),
    );
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireRole("ADMIN");
    const body = createWorkerSchema.parse(await req.json());
    const worker = await prisma.user.create({
      data: {
        fullName: body.fullName,
        telegramUsername: body.telegramUsername,
        phone: body.phone,
        position: body.position,
        hourlyRate: body.hourlyRate,
        role: body.role,
      },
    });
    await audit("worker.create", {
      userId: session.userId,
      meta: { workerId: worker.id },
    });
    return ok({ id: worker.id }, 201);
  } catch (err) {
    return handleError(err);
  }
}
