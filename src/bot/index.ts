/**
 * Telegram bot — long-polling worker.
 * Handles /start, the "Open cabinet" Mini App button and inline callbacks.
 * Notifications themselves are pushed directly from API routes.
 */
import { env } from "../lib/env";
import { prisma } from "../lib/prisma";

const TOKEN = env.telegramBotToken();
const APP_URL = env.appUrl();
const API = `https://api.telegram.org/bot${TOKEN}`;

interface TgUpdate {
  update_id: number;
  message?: {
    chat: { id: number };
    from?: { id: number; username?: string; first_name?: string };
    text?: string;
  };
  callback_query?: {
    id: string;
    data?: string;
    from: { id: number };
    message?: { chat: { id: number } };
  };
}

async function call(method: string, body: unknown): Promise<void> {
  try {
    await fetch(`${API}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch (e) {
    console.error(`Telegram ${method} failed:`, e);
  }
}

const mainKeyboard = {
  inline_keyboard: [
    [{ text: "🟢 Открыть кабинет", web_app: { url: `${APP_URL}/dashboard` } }],
    [{ text: "📊 Моя статистика", callback_data: "stats" }],
  ],
};

async function handleStart(chatId: number, username?: string): Promise<void> {
  const user = username
    ? await prisma.user.findUnique({ where: { telegramUsername: username } })
    : null;

  const greeting = user
    ? `Здравствуйте, ${user.fullName}! Ваш аккаунт привязан.`
    : "Добро пожаловать в Workforce! Откройте кабинет и войдите через Telegram.";

  await call("sendMessage", {
    chat_id: chatId,
    text: `${greeting}\n\nЗдесь вы отмечаете начало и конец смены, видите часы и зарплату.`,
    reply_markup: mainKeyboard,
  });
}

async function handleStats(chatId: number, tgId: number): Promise<void> {
  const user = await prisma.user.findUnique({
    where: { telegramId: String(tgId) },
  });
  if (!user) {
    await call("sendMessage", {
      chat_id: chatId,
      text: "Аккаунт не привязан. Войдите через кабинет.",
    });
    return;
  }
  const since = new Date();
  since.setDate(since.getDate() - 7);
  const shifts = await prisma.shift.findMany({
    where: { userId: user.id, startAt: { gte: since } },
  });
  const minutes = shifts.reduce((s, x) => s + x.totalMinutes, 0);
  const earnings = shifts.reduce((s, x) => s + Number(x.earnings), 0);
  await call("sendMessage", {
    chat_id: chatId,
    text: `📊 За 7 дней:\nСмен: ${shifts.length}\nЧасов: ${(minutes / 60).toFixed(1)}\nНачислено: ${earnings.toFixed(2)}`,
    reply_markup: mainKeyboard,
  });
}

async function processUpdate(u: TgUpdate): Promise<void> {
  if (u.message?.text?.startsWith("/start")) {
    await handleStart(u.message.chat.id, u.message.from?.username);
  } else if (u.callback_query) {
    const cq = u.callback_query;
    await call("answerCallbackQuery", { callback_query_id: cq.id });
    if (cq.data === "stats" && cq.message) {
      await handleStats(cq.message.chat.id, cq.from.id);
    }
  }
}

async function poll(): Promise<void> {
  let offset = 0;
  console.log("Telegram bot started (long polling).");
  for (;;) {
    try {
      const res = await fetch(
        `${API}/getUpdates?timeout=30&offset=${offset}`,
      );
      const json = (await res.json()) as { ok: boolean; result?: TgUpdate[] };
      for (const update of json.result ?? []) {
        offset = update.update_id + 1;
        await processUpdate(update);
      }
    } catch (e) {
      console.error("Polling error, retrying in 5s:", e);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

if (!TOKEN) {
  console.warn("TELEGRAM_BOT_TOKEN not set — bot idle. Set it to enable.");
  // Keep the process alive so the container does not crash-loop.
  setInterval(() => {}, 1 << 30);
} else {
  void poll();
}
