import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { devLoginSchema } from "@/lib/validation";
import { signSession, setSessionCookie } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { clientIp, ok, fail, handleError } from "@/lib/http";

/** Password-less demo login. Disabled unless ALLOW_DEV_LOGIN=true. */
export async function POST(req: NextRequest) {
  try {
    if (!env.allowDevLogin()) return fail("Dev login disabled", 403);

    const { username } = devLoginSchema.parse(await req.json());
    const user = await prisma.user.findUnique({
      where: { telegramUsername: username },
    });
    if (!user) return fail("Account not found", 404);

    const token = await signSession({
      userId: user.id,
      role: user.role,
      name: user.fullName,
    });
    await setSessionCookie(token);
    await audit("auth.dev.login", { userId: user.id, ip: clientIp(req) });

    return ok({ role: user.role });
  } catch (err) {
    return handleError(err);
  }
}
