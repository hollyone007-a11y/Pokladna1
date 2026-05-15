import { createHash, createHmac, timingSafeEqual } from "crypto";
import { env } from "./env";

export interface TelegramAuthData {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

/**
 * Verifies a Telegram Login Widget payload.
 * See https://core.telegram.org/widgets/login#checking-authorization
 */
export function verifyTelegramLogin(data: TelegramAuthData): boolean {
  const token = env.telegramBotToken();
  if (!token) return false;

  const { hash, ...rest } = data;
  const checkString = Object.keys(rest)
    .sort()
    .map((k) => `${k}=${(rest as Record<string, unknown>)[k]}`)
    .join("\n");

  const secretKey = createHash("sha256").update(token).digest();
  const computed = createHmac("sha256", secretKey)
    .update(checkString)
    .digest("hex");

  if (computed.length !== hash.length) return false;
  const ok = timingSafeEqual(Buffer.from(computed), Buffer.from(hash));

  // Reject payloads older than 24h to mitigate replay attacks.
  const fresh = Date.now() / 1000 - data.auth_date < 86400;
  return ok && fresh;
}

/**
 * Verifies Telegram Mini App initData.
 * See https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyWebAppInitData(initData: string): URLSearchParams | null {
  const token = env.telegramBotToken();
  if (!token) return null;

  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");

  const checkString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData").update(token).digest();
  const computed = createHmac("sha256", secretKey)
    .update(checkString)
    .digest("hex");

  return computed === hash ? params : null;
}

/** Sends a Telegram message. Silently no-ops when no bot is configured. */
export async function sendTelegramMessage(
  chatId: string | number,
  text: string,
  opts?: { replyMarkup?: unknown },
): Promise<boolean> {
  const token = env.telegramBotToken();
  if (!token || !chatId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        reply_markup: opts?.replyMarkup,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
