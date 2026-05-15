"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDuration } from "@/lib/payroll";

interface Me {
  id: string;
  fullName: string;
  role: string;
  status: string;
  position: string | null;
  photoUrl: string | null;
  hourlyRate: number;
  rating: number;
  qrCode: string;
}
interface ActiveShift {
  id: string;
  startAt: string;
  site: { id: string; name: string } | null;
  address: string | null;
  suspicious: boolean;
  suspicionReason: string | null;
}
interface ShiftRow {
  id: string;
  status: string;
  startAt: string;
  endAt: string | null;
  site: string | null;
  totalMinutes: number;
  overtimeMinutes: number;
  earnings: number;
  suspicious: boolean;
}
interface TaskRow {
  id: string;
  title: string;
  description: string | null;
  status: string;
  site: string | null;
  checklist: { id: string; text: string; done: boolean }[];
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

function getGeolocation(): Promise<{
  lat: number;
  lng: number;
  accuracy: number;
}> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error("Геолокация не поддерживается устройством"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) =>
        resolve({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: p.coords.accuracy,
        }),
      () => reject(new Error("Не удалось получить геолокацию. Разрешите доступ.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  });
}

export function DashboardClient() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [active, setActive] = useState<ActiveShift | null>(null);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [tab, setTab] = useState<"shift" | "history" | "tasks">("shift");
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [m, a, s, t] = await Promise.all([
        api<Me>("/api/auth/me"),
        api<ActiveShift | null>("/api/shifts/active"),
        api<ShiftRow[]>("/api/shifts"),
        api<TaskRow[]>("/api/tasks"),
      ]);
      setMe(m);
      setActive(a);
      setShifts(s);
      setTasks(t);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Live timer tick.
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);

  async function startShift() {
    setBusy(true);
    setError(null);
    try {
      const geo = await getGeolocation();
      await api("/api/shifts/start", {
        method: "POST",
        body: JSON.stringify({ geo }),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function stopShift() {
    setBusy(true);
    setError(null);
    try {
      let geo: { lat: number; lng: number; accuracy: number } | undefined;
      try {
        geo = await getGeolocation();
      } catch {
        geo = undefined;
      }
      await api("/api/shifts/stop", {
        method: "POST",
        body: JSON.stringify({ breakMinutes: 0, geo }),
      });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/");
  }

  async function toggleChecklist(taskId: string, itemId: string, done: boolean) {
    await api(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ checklistItemId: itemId, done }),
    });
    await refresh();
  }

  async function setTaskStatus(taskId: string, status: string) {
    await api(`/api/tasks/${taskId}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
    await refresh();
  }

  if (!me) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        {error ?? "Загрузка…"}
      </div>
    );
  }

  const elapsedMin = active
    ? Math.floor((now - new Date(active.startAt).getTime()) / 60000)
    : 0;
  const elapsedSec = active
    ? Math.floor((now - new Date(active.startAt).getTime()) / 1000) % 60
    : 0;
  const liveEarnings = ((elapsedMin / 60) * me.hourlyRate).toFixed(2);

  return (
    <div className="flex min-h-screen flex-col gap-3 p-4 pb-24">
      <header className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-brand text-lg font-bold text-white">
          {me.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={me.photoUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            me.fullName.charAt(0)
          )}
        </div>
        <div className="flex-1">
          <p className="font-semibold">{me.fullName}</p>
          <p className="text-xs text-slate-500">
            {me.position ?? "Работник"} · ⭐ {me.rating.toFixed(1)}
          </p>
        </div>
        {me.role !== "WORKER" && (
          <button onClick={() => router.push("/admin")} className="btn-ghost px-3 py-2 text-xs">
            Админка
          </button>
        )}
        <button onClick={logout} className="btn-ghost px-3 py-2 text-xs">
          Выйти
        </button>
      </header>

      {error && (
        <div className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {tab === "shift" && (
        <section className="card flex flex-col items-center gap-4 py-8">
          {active ? (
            <>
              <p className="text-sm text-slate-500">Смена идёт</p>
              <p className="font-mono text-5xl font-bold tabular-nums">
                {formatDuration(elapsedMin)}
                <span className="text-2xl text-slate-400">
                  :{elapsedSec.toString().padStart(2, "0")}
                </span>
              </p>
              <div className="text-center text-sm text-slate-500">
                {active.site && <p>Объект: {active.site.name}</p>}
                {active.address && <p className="text-xs">{active.address}</p>}
                <p className="mt-1 font-medium text-slate-700">
                  Начислено ≈ {liveEarnings}
                </p>
              </div>
              {active.suspicious && (
                <p className="rounded-xl bg-amber-50 px-3 py-2 text-center text-xs text-amber-700">
                  ⚠️ {active.suspicionReason}
                </p>
              )}
              <button
                onClick={stopShift}
                disabled={busy}
                className="btn-danger w-full py-4 text-base"
              >
                {busy ? "…" : "Закончить работу"}
              </button>
            </>
          ) : (
            <>
              <p className="text-sm text-slate-500">Смена не открыта</p>
              <div className="flex h-32 w-32 items-center justify-center rounded-full bg-slate-100 text-5xl">
                🕒
              </div>
              <p className="text-center text-xs text-slate-400">
                При старте фиксируются время, GPS и адрес.
              </p>
              <button
                onClick={startShift}
                disabled={busy}
                className="btn-primary w-full py-4 text-base"
              >
                {busy ? "Определяем геолокацию…" : "Начать работу"}
              </button>
            </>
          )}
        </section>
      )}

      {tab === "history" && (
        <section className="flex flex-col gap-2">
          {shifts.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-400">Смен пока нет</p>
          )}
          {shifts.map((s) => (
            <div key={s.id} className="card flex items-center justify-between">
              <div>
                <p className="text-sm font-medium">
                  {new Date(s.startAt).toLocaleDateString("ru-RU")}
                  {s.suspicious && <span className="ml-1 text-amber-500">⚠️</span>}
                </p>
                <p className="text-xs text-slate-500">{s.site ?? "Без объекта"}</p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold">
                  {s.status === "OPEN" ? "идёт" : formatDuration(s.totalMinutes)}
                </p>
                <p className="text-xs text-slate-500">{s.earnings.toFixed(2)}</p>
              </div>
            </div>
          ))}
        </section>
      )}

      {tab === "tasks" && (
        <section className="flex flex-col gap-2">
          {tasks.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-400">Задач нет</p>
          )}
          {tasks.map((t) => (
            <div key={t.id} className="card flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium">{t.title}</p>
                <select
                  value={t.status}
                  onChange={(e) => setTaskStatus(t.id, e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
                >
                  <option value="TODO">К выполнению</option>
                  <option value="IN_PROGRESS">В работе</option>
                  <option value="DONE">Готово</option>
                  <option value="BLOCKED">Заблокировано</option>
                </select>
              </div>
              {t.description && (
                <p className="text-xs text-slate-500">{t.description}</p>
              )}
              {t.checklist.map((c) => (
                <label key={c.id} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={c.done}
                    onChange={(e) => toggleChecklist(t.id, c.id, e.target.checked)}
                  />
                  <span className={c.done ? "text-slate-400 line-through" : ""}>
                    {c.text}
                  </span>
                </label>
              ))}
            </div>
          ))}
        </section>
      )}

      <nav className="fixed inset-x-0 bottom-0 mx-auto flex max-w-md border-t border-slate-200 bg-white">
        {(
          [
            ["shift", "Смена", "🕒"],
            ["history", "История", "📅"],
            ["tasks", "Задачи", "📋"],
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
