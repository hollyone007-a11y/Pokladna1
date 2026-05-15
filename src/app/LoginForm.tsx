"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const DEMO_ACCOUNTS = [
  { username: "demo_admin", label: "Администратор", hint: "полный доступ" },
  { username: "demo_manager", label: "Менеджер", hint: "объекты и отчёты" },
  { username: "demo_worker", label: "Работник", hint: "учёт смен" },
];

export function LoginForm({
  botUsername,
  allowDevLogin,
}: {
  botUsername: string;
  allowDevLogin: boolean;
}) {
  const router = useRouter();
  const widgetRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Mount the official Telegram Login Widget when a bot is configured.
  useEffect(() => {
    if (!botUsername || !widgetRef.current) return;
    (window as unknown as { onTelegramAuth?: (u: unknown) => void }).onTelegramAuth =
      async (user) => {
        setLoading(true);
        const res = await fetch("/api/auth/telegram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(user),
        });
        if (res.ok) router.push("/dashboard");
        else setError("Не удалось войти через Telegram");
        setLoading(false);
      };
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.setAttribute("data-telegram-login", botUsername);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-radius", "12");
    script.setAttribute("data-onauth", "onTelegramAuth(user)");
    script.setAttribute("data-request-access", "write");
    widgetRef.current.appendChild(script);
  }, [botUsername, router]);

  async function devLogin(username: string) {
    setLoading(true);
    setError(null);
    const res = await fetch("/api/auth/dev-login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
    });
    if (res.ok) {
      const { data } = await res.json();
      router.push(data.role === "WORKER" ? "/dashboard" : "/admin");
    } else {
      setError("Аккаунт не найден");
    }
    setLoading(false);
  }

  return (
    <div className="card flex flex-col gap-4">
      {botUsername ? (
        <div ref={widgetRef} className="flex justify-center" />
      ) : (
        <p className="text-center text-xs text-amber-600">
          Telegram-бот не настроен — используйте демо-вход ниже.
        </p>
      )}

      {allowDevLogin && (
        <div className="flex flex-col gap-2">
          <p className="text-center text-xs font-medium text-slate-400">
            ДЕМО-АККАУНТЫ
          </p>
          {DEMO_ACCOUNTS.map((a) => (
            <button
              key={a.username}
              disabled={loading}
              onClick={() => devLogin(a.username)}
              className="btn-ghost justify-between"
            >
              <span>{a.label}</span>
              <span className="text-xs text-slate-400">{a.hint}</span>
            </button>
          ))}
        </div>
      )}

      {error && <p className="text-center text-sm text-red-600">{error}</p>}
    </div>
  );
}
