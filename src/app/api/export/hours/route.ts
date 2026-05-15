import type { NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/rbac";
import { handleError } from "@/lib/http";

/** Exports closed shifts to an .xlsx workbook. Managers/admins only. */
export async function GET(req: NextRequest) {
  try {
    await requireRole("MANAGER");

    const from = req.nextUrl.searchParams.get("from");
    const shifts = await prisma.shift.findMany({
      where: {
        status: { in: ["CLOSED", "AUTO_CLOSED"] },
        ...(from ? { startAt: { gte: new Date(from) } } : {}),
      },
      orderBy: { startAt: "desc" },
      include: {
        user: { select: { fullName: true } },
        site: { select: { name: true } },
      },
    });

    const rows = shifts.map((s) => ({
      Работник: s.user.fullName,
      Объект: s.site?.name ?? "—",
      Начало: s.startAt.toISOString(),
      Окончание: s.endAt?.toISOString() ?? "—",
      "Часы": Math.round((s.totalMinutes / 60) * 100) / 100,
      "Переработка, ч": Math.round((s.overtimeMinutes / 60) * 100) / 100,
      "Перерыв, мин": s.breakMinutes,
      "Начислено": Number(s.earnings),
      Подозрительно: s.suspicious ? "ДА" : "",
    }));

    const sheet = XLSX.utils.json_to_sheet(rows);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, "Часы");
    const buffer: Buffer = XLSX.write(book, { type: "buffer", bookType: "xlsx" });

    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="hours-${Date.now()}.xlsx"`,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
