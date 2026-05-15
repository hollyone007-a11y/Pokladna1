"use client";

import { useEffect, useState } from "react";
import { formatDuration } from "@/lib/payroll";

interface WorkerDetail {
  profile: {
    id: string;
    fullName: string;
    telegramUsername: string | null;
    phone: string | null;
    position: string | null;
    role: string;
    status: string;
    hourlyRate: number;
    rating: number;
    photoUrl: string | null;
    qrCode: string;
  };
  insight: { summary: string; productivity: number; flags: string[] };
  balance: number;
  sites: string[];
  shifts: {
    id: string;
    startAt: string;
    site: string | null;
    totalMinutes: number;
    overtimeMinutes: number;
    earnings: number;
    suspicious: boolean;
  }[];
  payments: {
    id: string;
    type: string;
    amount: number;
    note: string | null;
    createdAt: string;
  }[];
  comments: {
    id: string;
    text: string;
    author: string;
    createdAt: string;
  }[];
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

const PAY_LABEL: Record<string, string> = {
  SALARY: "Зарплата",
  ADVANCE: "Аванс",
  DEBT: "Долг",
  BONUS: "Премия",
};

export function WorkerCard({
  workerId,
  onClose,
}: {
  workerId: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<WorkerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [payType, setPayType] = useState("SALARY");
  const [payAmount, setPayAmount] = useState("");

  async function load() {
    try {
      setData(await api<WorkerDetail>(`/api/workers/${workerId}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerId]);

  async function addComment() {
    if (!comment.trim()) return;
    await api("/api/comments", {
      method: "POST",
      body: JSON.stringify({ userId: workerId, text: comment }),
    });
    setComment("");
    await load();
  }

  async function addPayment() {
    const amount = Number(payAmount);
    if (!amount) return;
    await api("/api/payments", {
      method: "POST",
      body: JSON.stringify({ userId: workerId, type: payType, amount }),
    });
    setPayAmount("");
    await load();
  }

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-100">
      <div className="mx-auto flex max-w-md flex-col gap-3 p-4 pb-10">
        <button onClick={onClose} className="btn-ghost self-start text-xs">
          ← Назад
        </button>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {!data && !error && <p className="text-slate-400">Загрузка…</p>}

        {data && (
          <>
            <div className="card flex items-center gap-3">
              <div className="flex h-14 w-14 items-center justify-center overflow-hidden rounded-full bg-brand text-xl font-bold text-white">
                {data.profile.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={data.profile.photoUrl}
                    alt=""
                    className="h-full w-full object-cover"
                  />
                ) : (
                  data.profile.fullName.charAt(0)
                )}
              </div>
              <div className="flex-1">
                <p className="font-semibold">{data.profile.fullName}</p>
                <p className="text-xs text-slate-500">
                  {data.profile.position ?? data.profile.role} · ⭐{" "}
                  {data.profile.rating.toFixed(1)}
                </p>
                {data.profile.telegramUsername && (
                  <p className="text-xs text-slate-400">
                    @{data.profile.telegramUsername}
                  </p>
                )}
                {data.profile.phone && (
                  <p className="text-xs text-slate-400">{data.profile.phone}</p>
                )}
              </div>
            </div>

            <div className="card">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">AI-анализ</p>
                <span className="text-xs text-slate-400">
                  продуктивность {data.insight.productivity}%
                </span>
              </div>
              <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full bg-brand"
                  style={{ width: `${data.insight.productivity}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-slate-600">
                {data.insight.summary}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="card">
                <p className="text-xs text-slate-500">Ставка</p>
                <p className="text-lg font-bold">{data.profile.hourlyRate}/ч</p>
              </div>
              <div className="card">
                <p className="text-xs text-slate-500">Баланс</p>
                <p
                  className={`text-lg font-bold ${
                    data.balance < 0 ? "text-red-600" : ""
                  }`}
                >
                  {data.balance}
                </p>
              </div>
            </div>

            <div className="card">
              <p className="mb-2 text-sm font-semibold">QR идентификатор</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                alt="QR"
                className="mx-auto h-40 w-40"
                src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
                  data.profile.qrCode,
                )}`}
              />
            </div>

            <div className="card">
              <p className="mb-2 text-sm font-semibold">Начислить выплату</p>
              <div className="flex gap-2">
                <select
                  className="input flex-1"
                  value={payType}
                  onChange={(e) => setPayType(e.target.value)}
                >
                  {Object.entries(PAY_LABEL).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
                <input
                  className="input flex-1"
                  type="number"
                  placeholder="Сумма"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                />
              </div>
              <button onClick={addPayment} className="btn-primary mt-2 w-full">
                Начислить
              </button>
            </div>

            <Section title={`История часов (${data.shifts.length})`}>
              {data.shifts.slice(0, 15).map((s) => (
                <div
                  key={s.id}
                  className="flex justify-between border-b border-slate-100 py-1 text-xs last:border-0"
                >
                  <span>
                    {new Date(s.startAt).toLocaleDateString("ru-RU")} ·{" "}
                    {s.site ?? "—"}
                    {s.suspicious && <span className="text-amber-500"> ⚠️</span>}
                  </span>
                  <span>
                    {formatDuration(s.totalMinutes)} · {s.earnings.toFixed(2)}
                  </span>
                </div>
              ))}
              {data.shifts.length === 0 && (
                <p className="text-xs text-slate-400">Нет данных</p>
              )}
            </Section>

            <Section title={`Выплаты (${data.payments.length})`}>
              {data.payments.map((p) => (
                <div
                  key={p.id}
                  className="flex justify-between border-b border-slate-100 py-1 text-xs last:border-0"
                >
                  <span>
                    {new Date(p.createdAt).toLocaleDateString("ru-RU")} ·{" "}
                    {PAY_LABEL[p.type]}
                  </span>
                  <span>{p.amount}</span>
                </div>
              ))}
              {data.payments.length === 0 && (
                <p className="text-xs text-slate-400">Нет выплат</p>
              )}
            </Section>

            <Section title={`Комментарии (${data.comments.length})`}>
              {data.comments.map((c) => (
                <div key={c.id} className="border-b border-slate-100 py-1 last:border-0">
                  <p className="text-xs">{c.text}</p>
                  <p className="text-[10px] text-slate-400">
                    {c.author} ·{" "}
                    {new Date(c.createdAt).toLocaleDateString("ru-RU")}
                  </p>
                </div>
              ))}
              <div className="mt-2 flex gap-2">
                <input
                  className="input flex-1"
                  placeholder="Новый комментарий"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                />
                <button onClick={addComment} className="btn-primary px-3">
                  +
                </button>
              </div>
            </Section>
          </>
        )}
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="card">
      <p className="mb-2 text-sm font-semibold">{title}</p>
      {children}
    </div>
  );
}
