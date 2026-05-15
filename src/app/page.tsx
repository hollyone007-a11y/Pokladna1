import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { env } from "@/lib/env";
import { LoginForm } from "./LoginForm";

export default async function HomePage() {
  const session = await getSession();
  if (session) {
    redirect(session.role === "WORKER" ? "/dashboard" : "/admin");
  }

  return (
    <main className="flex min-h-screen flex-col justify-center gap-6 p-6">
      <div className="text-center">
        <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-brand text-2xl font-bold text-white">
          W
        </div>
        <h1 className="text-2xl font-bold">Workforce</h1>
        <p className="mt-1 text-sm text-slate-500">
          Кабинет работника · учёт времени и зарплаты
        </p>
      </div>

      <LoginForm
        botUsername={env.telegramBotUsername()}
        allowDevLogin={env.allowDevLogin()}
      />

      <p className="text-center text-xs text-slate-400">
        Авторизация через Telegram. Данные защищены.
      </p>
    </main>
  );
}
