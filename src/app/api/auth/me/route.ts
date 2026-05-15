import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/rbac";
import { ok, handleError } from "@/lib/http";

export async function GET() {
  try {
    const session = await requireSession();
    const user = await prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        fullName: true,
        role: true,
        status: true,
        position: true,
        photoUrl: true,
        hourlyRate: true,
        rating: true,
        qrCode: true,
      },
    });
    return ok(user);
  } catch (err) {
    return handleError(err);
  }
}
