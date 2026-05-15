import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { createCommentSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { ok, handleError } from "@/lib/http";

/** Adds an administrator comment to a worker's card. */
export async function POST(req: NextRequest) {
  try {
    const session = await requireRole("MANAGER");
    const body = createCommentSchema.parse(await req.json());
    const comment = await prisma.adminComment.create({
      data: {
        userId: body.userId,
        authorId: session.userId,
        text: body.text,
      },
    });
    await audit("comment.create", {
      userId: session.userId,
      meta: { commentId: comment.id },
    });
    return ok({ id: comment.id }, 201);
  } catch (err) {
    return handleError(err);
  }
}
