import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/rbac";
import { ok, handleError } from "@/lib/http";

/** Returns the caller's currently open shift, or null. */
export async function GET() {
  try {
    const session = await requireSession();
    const shift = await prisma.shift.findFirst({
      where: { userId: session.userId, status: "OPEN" },
      include: { site: { select: { id: true, name: true } } },
    });
    if (!shift) return ok(null);
    return ok({
      id: shift.id,
      startAt: shift.startAt,
      site: shift.site,
      address: shift.startAddress,
      suspicious: shift.suspicious,
      suspicionReason: shift.suspicionReason,
    });
  } catch (err) {
    return handleError(err);
  }
}
