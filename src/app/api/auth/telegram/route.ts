import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyTelegramLogin } from "@/lib/telegram";
import { telegramLoginSchema } from "@/lib/validation";
import { signSession, setSessionCookie } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { rateLimit } from "@/lib/ratelimit";
import { clientIp, ok, fail, handleError } from "@/lib/http";

export async function POST(req: NextRequest) {
  try {
    const ip = clientIp(req);
    if (!rateLimit(`tg-login:${ip}`, 10).ok) return fail("Too many requests", 429);

    const data = telegramLoginSchema.parse(await req.json());
    if (!verifyTelegramLogin(data)) {
      await audit("auth.telegram.failed", { ip, meta: { id: data.id } });
      return fail("Invalid Telegram signature", 401);
    }

    const telegramId = String(data.id);
    const fullName = [data.first_name, data.last_name].filter(Boolean).join(" ");

    // Bind Telegram ID to an existing pre-provisioned worker (matched by
    // username) or create a fresh WORKER account on first login.
    let user = await prisma.user.findUnique({ where: { telegramId } });
    if (!user && data.username) {
      user = await prisma.user.findUnique({
        where: { telegramUsername: data.username },
      });
    }
    if (user) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: {
          telegramId,
          telegramUsername: data.username ?? user.telegramUsername,
          photoUrl: data.photo_url ?? user.photoUrl,
        },
      });
    } else {
      user = await prisma.user.create({
        data: {
          telegramId,
          telegramUsername: data.username,
          fullName: fullName || `User ${telegramId}`,
          photoUrl: data.photo_url,
          role: "WORKER",
        },
      });
    }

    const token = await signSession({
      userId: user.id,
      role: user.role,
      name: user.fullName,
    });
    await setSessionCookie(token);
    await audit("auth.telegram.success", { userId: user.id, ip });

    return ok({ role: user.role });
  } catch (err) {
    return handleError(err);
  }
}
