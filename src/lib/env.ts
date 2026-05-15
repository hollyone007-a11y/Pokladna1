/** Centralised, validated access to environment variables. */

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export const env = {
  databaseUrl: () => required("DATABASE_URL"),
  authSecret: () =>
    process.env.AUTH_SECRET || "dev-secret-change-me-please-32chars-min",
  allowDevLogin: () => process.env.ALLOW_DEV_LOGIN === "true",
  telegramBotToken: () => process.env.TELEGRAM_BOT_TOKEN || "",
  telegramBotUsername: () => process.env.TELEGRAM_BOT_USERNAME || "",
  telegramAdminChatId: () => process.env.TELEGRAM_ADMIN_CHAT_ID || "",
  appUrl: () => process.env.APP_URL || "http://localhost:3000",
  googleMapsApiKey: () => process.env.GOOGLE_MAPS_API_KEY || "",
} as const;
