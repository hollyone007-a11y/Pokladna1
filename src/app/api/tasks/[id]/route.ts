import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireSession, hasRole } from "@/lib/rbac";
import { audit } from "@/lib/audit";
import { ok, fail, handleError } from "@/lib/http";

const patchSchema = z.object({
  status: z.enum(["TODO", "IN_PROGRESS", "DONE", "BLOCKED"]).optional(),
  checklistItemId: z.string().optional(),
  done: z.boolean().optional(),
});

/** Update task status or toggle a checklist item. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await params;
    const body = patchSchema.parse(await req.json());

    const task = await prisma.task.findUnique({ where: { id } });
    if (!task) return fail("Task not found", 404);
    if (task.assigneeId !== session.userId && !hasRole(session.role, "MANAGER")) {
      return fail("Insufficient permissions", 403);
    }

    if (body.status) {
      await prisma.task.update({ where: { id }, data: { status: body.status } });
    }
    if (body.checklistItemId && body.done !== undefined) {
      await prisma.taskChecklistItem.update({
        where: { id: body.checklistItemId },
        data: { done: body.done },
      });
    }
    await audit("task.update", { userId: session.userId, meta: { taskId: id } });
    return ok({ updated: true });
  } catch (err) {
    return handleError(err);
  }
}
