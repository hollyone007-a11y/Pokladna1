import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { analyzeWorker } from "@/lib/insights";
import { ok, fail, handleError } from "@/lib/http";

/** Full worker card: profile, shift/payment/comment history + AI summary. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    await requireRole("MANAGER");
    const { id } = await params;

    const worker = await prisma.user.findUnique({
      where: { id },
      include: {
        shifts: {
          orderBy: { startAt: "desc" },
          take: 50,
          include: { site: { select: { name: true } } },
        },
        payments: { orderBy: { createdAt: "desc" }, take: 50 },
        commentsAbout: {
          orderBy: { createdAt: "desc" },
          include: { author: { select: { fullName: true } } },
        },
        documents: { orderBy: { createdAt: "desc" } },
        assignments: { include: { site: { select: { name: true } } } },
      },
    });
    if (!worker) return fail("Worker not found", 404);

    const insight = analyzeWorker(worker.fullName, worker.rating, worker.shifts);

    const balance = worker.payments.reduce((acc, p) => {
      const amt = Number(p.amount);
      // ADVANCE/DEBT reduce the balance owed; SALARY/BONUS increase it.
      return p.type === "ADVANCE" || p.type === "DEBT" ? acc - amt : acc + amt;
    }, 0);

    return ok({
      profile: {
        id: worker.id,
        fullName: worker.fullName,
        telegramUsername: worker.telegramUsername,
        phone: worker.phone,
        position: worker.position,
        role: worker.role,
        status: worker.status,
        hourlyRate: Number(worker.hourlyRate),
        rating: worker.rating,
        photoUrl: worker.photoUrl,
        qrCode: worker.qrCode,
      },
      insight,
      balance: Math.round(balance * 100) / 100,
      sites: worker.assignments.map((a) => a.site.name),
      shifts: worker.shifts.map((s) => ({
        id: s.id,
        startAt: s.startAt,
        endAt: s.endAt,
        site: s.site?.name ?? null,
        totalMinutes: s.totalMinutes,
        overtimeMinutes: s.overtimeMinutes,
        earnings: Number(s.earnings),
        suspicious: s.suspicious,
      })),
      payments: worker.payments.map((p) => ({
        id: p.id,
        type: p.type,
        amount: Number(p.amount),
        note: p.note,
        createdAt: p.createdAt,
      })),
      comments: worker.commentsAbout.map((c) => ({
        id: c.id,
        text: c.text,
        author: c.author?.fullName ?? "—",
        createdAt: c.createdAt,
      })),
      documents: worker.documents,
    });
  } catch (err) {
    return handleError(err);
  }
}
