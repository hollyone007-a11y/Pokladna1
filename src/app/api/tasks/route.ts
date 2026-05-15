import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireSession, requireRole, hasRole } from "@/lib/rbac";
import { createTaskSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { ok, handleError } from "@/lib/http";

/** Tasks: workers see assigned tasks, managers see all. */
export async function GET() {
  try {
    const session = await requireSession();
    const tasks = await prisma.task.findMany({
      where: hasRole(session.role, "MANAGER")
        ? undefined
        : { assigneeId: session.userId },
      orderBy: { createdAt: "desc" },
      include: {
        site: { select: { name: true } },
        assignee: { select: { fullName: true } },
        checklist: true,
      },
    });
    return ok(
      tasks.map((t) => ({
        id: t.id,
        title: t.title,
        description: t.description,
        status: t.status,
        site: t.site?.name ?? null,
        assignee: t.assignee?.fullName ?? null,
        checklist: t.checklist,
      })),
    );
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireRole("MANAGER");
    const body = createTaskSchema.parse(await req.json());
    const task = await prisma.task.create({
      data: {
        title: body.title,
        description: body.description,
        siteId: body.siteId,
        assigneeId: body.assigneeId,
        checklist: body.checklist
          ? { create: body.checklist.map((text) => ({ text })) }
          : undefined,
      },
    });
    await audit("task.create", { userId: session.userId, meta: { taskId: task.id } });
    if (body.assigneeId) {
      await notifyUser(body.assigneeId, `📋 Новая задача: ${body.title}`);
    }
    return ok({ id: task.id }, 201);
  } catch (err) {
    return handleError(err);
  }
}
