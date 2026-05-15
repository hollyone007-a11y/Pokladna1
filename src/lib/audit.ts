import { prisma } from "./prisma";

/** Records an immutable audit trail entry. Never throws. */
export async function audit(
  action: string,
  opts: { userId?: string; ip?: string; meta?: Record<string, unknown> } = {},
): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        userId: opts.userId ?? null,
        ip: opts.ip ?? null,
        meta: opts.meta ? JSON.parse(JSON.stringify(opts.meta)) : undefined,
      },
    });
  } catch {
    // Audit logging must never break the request path.
  }
}
