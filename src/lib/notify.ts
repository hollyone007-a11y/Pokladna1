import { prisma } from "./prisma";
import { sendTelegramMessage } from "./telegram";
import { env } from "./env";

/** Persists an in-app notification and mirrors it to Telegram. */
export async function notifyUser(userId: string, text: string): Promise<void> {
  await prisma.notification.create({ data: { userId, text } });
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { telegramId: true },
  });
  if (user?.telegramId) await sendTelegramMessage(user.telegramId, text);
}

/** Sends an alert to the configured admin chat (e.g. suspicious activity). */
export async function notifyAdmins(text: string): Promise<void> {
  const chatId = env.telegramAdminChatId();
  if (chatId) await sendTelegramMessage(chatId, `⚠️ ${text}`);

  const admins = await prisma.user.findMany({
    where: { role: { in: ["ADMIN", "MANAGER"] } },
    select: { id: true },
  });
  await prisma.notification.createMany({
    data: admins.map((a) => ({ userId: a.id, text })),
  });
}
