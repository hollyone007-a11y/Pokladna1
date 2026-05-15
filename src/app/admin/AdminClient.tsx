"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDuration } from "@/lib/payroll";
import { WorkerCard } from "./WorkerCard";

interface Stats {
  online: number;
  workerCount: number;
  siteCount: number;
  shiftsToday: number;
  hoursToday: number;
  overtimeHoursToday: number;
  payrollToday: number;
  suspiciousToday: number;
  activeShifts: {
    id: string;
    worker: string;
    site: string;
    startAt: string;
    lat: number | null;
    lng: number | null;
    suspicious: boolean;
  }[];
}
interface Worker {
  id: string;
  fullName: string;
  telegramUsername: string | null;
  position: string | null;
  role: string;
  status: string;
  hourlyRate: number;
  rating: number;
  online: boolean;
  totalShifts: number;
}
interface Site {
  id: string;
  name: string;
  address: string;
  status: string;
  workers: number;
  manager: string | null;
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const json = await res.json();
  if (!res.ok || !json.ok) throw new Error(json.error || "Ошибка запроса");
  return json.data as T;
}

const STATUS_LABEL: Record<string, string> = {
  WORKING: "работает",
  DAY_OFF: "выходной",
  VACATION: "отпуск",
  SICK_LEAVE: "больничный",
};

export function AdminClient() {
  const router = useRouter();
  const [tab, setTab] = useState<"dash" | "workers" | "sites">("dash");
  const [stats, setStats] = useState<Stats | null>(null);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      setStats(await api<Stats>("/api/admin/stats"));
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  const loadWorkers = useCallback(async (q: string) => {
    setWorkers(await api<Worker[]>(`/api/workers?q=${encodeURIComponent(q)}`));
  }, []);

  useEffect(() => {
    loadStats();
    loadWorkers("");
    api<Site[]>("/api/sites").then(setSites).catch(() => {});
  }, [loadStats, loadWorkers]);

  // Realtime-ish: poll dashboard metrics every 12s.
  useEffect(() => {
    if (tab !== "dash") return;
    const id = setInterval(loadStats, 12000);
    return () => clearInterval(id);
  }, [tab, loadStats]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
  }

  return (
    <div className="flex min-h-screen flex-col gap-3 p-4 pb-24">
      <header className="flex items-center justify-between">
        <h1 className="text-lg font-bold">Админ-панель</h1>
        <div className="flex gap-2">
          <button
            onClick={() => router.push("/dashboard")}
            className="btn-ghost px-3 py-2 text-xs"
          >
            Кабинет
          </button>
          <button onClick={logout} className="btn-ghost px-3 py-2 text-xs">
            Выйти
          </button>
        </div>
      </header>

      {error && (
        <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {tab === "dash" && stats && (
        <section className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <Metric label="Сейчас работают" value={stats.online} accent />
            <Metric label="Смен сегодня" value={stats.shiftsToday} />
            <Metric label="Часов сегодня" value={stats.hoursToday} />
            <Metric label="Переработка, ч" value={stats.overtimeHoursToday} />
            <Metric label="ФОТ сегодня" value={stats.payrollToday} />
            <Metric
              label="Подозрительных"
              value={stats.suspiciousToday}
              warn={stats.suspiciousToday > 0}
            />
          </div>

          <a
            href="/api/export/hours"
            className="btn-ghost text-sm"
            download
          >
            ⬇️ Экспорт часов в Excel
          </a>

          <h2 className="mt-2 text-sm font-semibold text-slate-500">
            Кто сейчас на смене
          </h2>
          {stats.activeShifts.length === 0 && (
            <p className="text-sm text-slate-400">Никто не работает</p>
          )}
          {stats.activeShifts.map((s) => {
            const mins = Math.floor(
              (Date.now() - new Date(s.startAt).getTime()) / 60000,
            );
            return (
              <div key={s.id} className="card flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">
                    {s.worker}
                    {s.suspicious && <span className="ml-1 text-amber-500">⚠️</span>}
                  </p>
                  <p className="text-xs text-slate-500">{s.site}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold">{formatDuration(mins)}</p>
                  {s.lat != null && s.lng != null && (
                    <a
                      className="text-xs text-brand"
                      target="_blank"
                      rel="noreferrer"
                      href={`https://www.openstreetmap.org/?mlat=${s.lat}&mlon=${s.lng}#map=17/${s.lat}/${s.lng}`}
                    >
                      на карте
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {tab === "workers" && (
        <section className="flex flex-col gap-2">
          <input
            className="input"
            placeholder="Поиск по имени, @username, телефону"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              loadWorkers(e.target.value);
            }}
          />
          {workers.map((w) => (
            <button
              key={w.id}
              onClick={() => setSelected(w.id)}
              className="card flex items-center justify-between text-left"
            >
              <div>
                <p className="text-sm font-medium">
                  {w.fullName}
                  {w.online && (
                    <span className="ml-2 inline-block h-2 w-2 rounded-full bg-green-500" />
                  )}
                </p>
                <p className="text-xs text-slate-500">
                  {w.position ?? w.role} · {STATUS_LABEL[w.status] ?? w.status}
                </p>
              </div>
              <div className="text-right text-xs text-slate-500">
                <p>⭐ {w.rating.toFixed(1)}</p>
                <p>{w.hourlyRate}/ч</p>
              </div>
            </button>
          ))}
        </section>
      )}

      {tab === "sites" && (
        <section className="flex flex-col gap-2">
          {sites.map((s) => (
            <div key={s.id} className="card">
              <p className="text-sm font-medium">{s.name}</p>
              <p className="text-xs text-slate-500">{s.address}</p>
              <p className="mt-1 text-xs text-slate-400">
                {s.workers} работник(ов) · {s.status}
                {s.manager && ` · менеджер: ${s.manager}`}
              </p>
            </div>
          ))}
          {sites.length === 0 && (
            <p className="text-sm text-slate-400">Объектов нет</p>
          )}
        </section>
      )}

      {selected && (
        <WorkerCard
          workerId={selected}
          onClose={() => {
            setSelected(null);
            loadWorkers(query);
          }}
        />
      )}

      <nav className="fixed inset-x-0 bottom-0 mx-auto flex max-w-md border-t border-slate-200 bg-white">
        {(
          [
            ["dash", "Дашборд", "📊"],
            ["workers", "Работники", "👷"],
            ["sites", "Объекты", "🏗️"],
          ] as const
        ).map(([key, label, icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex flex-1 flex-col items-center gap-0.5 py-3 text-xs ${
              tab === key ? "text-brand" : "text-slate-400"
            }`}
          >
            <span className="text-lg">{icon}</span>
            {label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Metric({
  label,
  value,
  accent,
  warn,
}: {
  label: string;
  value: number;
  accent?: boolean;
  warn?: boolean;
}) {
  return (
    <div
      className={`card ${accent ? "bg-brand text-white ring-brand" : ""} ${
        warn ? "bg-amber-50 ring-amber-200" : ""
      }`}
    >
      <p
        className={`text-2xl font-bold ${
          warn ? "text-amber-700" : ""
        }`}
      >
        {value}
      </p>
      <p
        className={`text-xs ${
          accent ? "text-white/80" : "text-slate-500"
        }`}
      >
        {label}
      </p>
    </div>
  );
}
