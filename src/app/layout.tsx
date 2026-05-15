import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Workforce — учёт рабочего времени",
  description: "Telegram-кабинет работников строительной/сервисной компании",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Workforce", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#2563eb",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ru">
      <body>
        <div className="mx-auto min-h-screen max-w-md">{children}</div>
      </body>
    </html>
  );
}
