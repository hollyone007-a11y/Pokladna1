import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession, requireRole } from "@/lib/rbac";
import { createSiteSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { ok, handleError } from "@/lib/http";

export async function GET() {
  try {
    await requireSession();
    const sites = await prisma.site.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        manager: { select: { fullName: true } },
        _count: { select: { assignments: true } },
      },
    });
    return ok(
      sites.map((s) => ({
        id: s.id,
        name: s.name,
        address: s.address,
        lat: s.lat,
        lng: s.lng,
        radiusM: s.radiusM,
        status: s.status,
        deadline: s.deadline,
        manager: s.manager?.fullName ?? null,
        workers: s._count.assignments,
      })),
    );
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireRole("MANAGER");
    const body = createSiteSchema.parse(await req.json());
    const site = await prisma.site.create({
      data: {
        name: body.name,
        address: body.address,
        lat: body.lat,
        lng: body.lng,
        radiusM: body.radiusM,
        managerId: body.managerId,
        deadline: body.deadline ? new Date(body.deadline) : undefined,
      },
    });
    await audit("site.create", { userId: session.userId, meta: { siteId: site.id } });
    return ok(site, 201);
  } catch (err) {
    return handleError(err);
  }
}
