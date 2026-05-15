import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { createPaymentSchema } from "@/lib/validation";
import { audit } from "@/lib/audit";
import { notifyUser } from "@/lib/notify";
import { ok, handleError } from "@/lib/http";

const LABEL: Record<string, string> = {
  SALARY: "Зарплата",
  ADVANCE: "Аванс",
  DEBT: "Удержание долга",
  BONUS: "Премия",
};

export async function POST(req: NextRequest) {
  try {
    const session = await requireRole("MANAGER");
    const body = createPaymentSchema.parse(await req.json());

    const payment = await prisma.payment.create({
      data: {
        userId: body.userId,
        createdById: session.userId,
        type: body.type,
        amount: body.amount,
        note: body.note,
      },
    });
    await audit("payment.create", {
      userId: session.userId,
      meta: { paymentId: payment.id, type: body.type },
    });
    await notifyUser(
      body.userId,
      `💰 Начисление: ${LABEL[body.type]} — ${body.amount}`,
    );
    return ok({ id: payment.id }, 201);
  } catch (err) {
    return handleError(err);
  }
}
