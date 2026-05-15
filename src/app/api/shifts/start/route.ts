import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession } from "@/lib/rbac";
import { startShiftSchema } from "@/lib/validation";
import { distanceMeters, detectSpoofing, reverseGeocode } from "@/lib/geo";
import { audit } from "@/lib/audit";
import { notifyAdmins } from "@/lib/notify";
import { rateLimit } from "@/lib/ratelimit";
import { clientIp, ok, fail, handleError } from "@/lib/http";

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession();
    const ip = clientIp(req);
    if (!rateLimit(`shift-start:${session.userId}`, 5).ok) {
      return fail("Too many requests", 429);
    }

    const body = startShiftSchema.parse(await req.json());

    const open = await prisma.shift.findFirst({
      where: { userId: session.userId, status: "OPEN" },
    });
    if (open) return fail("Смена уже открыта", 409);

    const { lat, lng, accuracy, mocked } = body.geo;

    // Resolve the site: explicit choice, otherwise the nearest active site.
    let site = body.siteId
      ? await prisma.site.findUnique({ where: { id: body.siteId } })
      : null;
    if (!site) {
      const sites = await prisma.site.findMany({ where: { status: "ACTIVE" } });
      let best: { site: (typeof sites)[number]; dist: number } | null = null;
      for (const s of sites) {
        const d = distanceMeters(lat, lng, s.lat, s.lng);
        if (!best || d < best.dist) best = { site: s, dist: d };
      }
      site = best?.site ?? null;
    }

    // Anti-spoofing + geofence checks.
    const spoof = detectSpoofing(accuracy, mocked);
    let suspicious = spoof.suspicious;
    let suspicionReason = spoof.reason;

    if (site) {
      const dist = distanceMeters(lat, lng, site.lat, site.lng);
      if (dist > site.radiusM) {
        suspicious = true;
        suspicionReason =
          suspicionReason ?? `Вне геозоны объекта (${dist} м от «${site.name}»)`;
      }
    }

    const address = await reverseGeocode(lat, lng);

    const shift = await prisma.shift.create({
      data: {
        userId: session.userId,
        siteId: site?.id,
        startLat: lat,
        startLng: lng,
        startAccuracy: accuracy,
        startAddress: address,
        device: req.headers.get("user-agent")?.slice(0, 200),
        ip,
        selfieUrl: body.selfieUrl,
        suspicious,
        suspicionReason,
        pings: { create: { lat, lng, accuracy } },
      },
      include: { site: true },
    });

    await prisma.user.update({
      where: { id: session.userId },
      data: { status: "WORKING" },
    });

    await audit("shift.start", {
      userId: session.userId,
      ip,
      meta: { shiftId: shift.id, suspicious },
    });

    const where = site ? ` на объекте «${site.name}»` : "";
    if (suspicious) {
      await notifyAdmins(
        `${session.name} начал смену${where}, но обнаружена подозрительная геолокация: ${suspicionReason}`,
      );
    } else {
      await notifyAdmins(`${session.name} начал смену${where}.`);
    }

    return ok({
      id: shift.id,
      startAt: shift.startAt,
      site: shift.site ? { id: shift.site.id, name: shift.site.name } : null,
      address: shift.startAddress,
      suspicious,
      suspicionReason,
    });
  } catch (err) {
    return handleError(err);
  }
}
