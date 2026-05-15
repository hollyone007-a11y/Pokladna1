import { formatDuration } from "./payroll";

interface ShiftLike {
  startAt: Date;
  totalMinutes: number;
  overtimeMinutes: number;
  suspicious: boolean;
}

export interface WorkerInsight {
  summary: string;
  productivity: number; // 0..100
  flags: string[];
}

/**
 * Rule-based productivity analysis. This is a deterministic heuristic, not an
 * LLM call — it can be swapped for a model later without changing callers.
 */
export function analyzeWorker(
  name: string,
  rating: number,
  shifts: ShiftLike[],
): WorkerInsight {
  if (shifts.length === 0) {
    return {
      summary: `${name}: недостаточно данных для анализа.`,
      productivity: 50,
      flags: [],
    };
  }

  const recent = shifts.slice(0, 20);
  const totalMin = recent.reduce((s, x) => s + x.totalMinutes, 0);
  const otMin = recent.reduce((s, x) => s + x.overtimeMinutes, 0);
  const suspicious = recent.filter((x) => x.suspicious).length;
  const avgMin = Math.round(totalMin / recent.length);

  const flags: string[] = [];
  if (suspicious > 0) {
    flags.push(`${suspicious} смен(ы) с подозрительной геолокацией`);
  }
  if (otMin / Math.max(totalMin, 1) > 0.25) {
    flags.push("Высокая доля переработок — риск выгорания");
  }
  if (avgMin < 240) flags.push("Короткие смены в среднем");

  // Productivity blends rating, shift length consistency and clean GPS.
  let productivity = rating * 12; // rating 0..5 -> 0..60
  productivity += Math.min(30, (avgMin / 480) * 30);
  productivity -= suspicious * 8;
  productivity = Math.max(0, Math.min(100, Math.round(productivity)));

  const summary =
    `${name}: ${recent.length} смен, средняя длительность ${formatDuration(avgMin)}, ` +
    `переработки ${formatDuration(otMin)}. Рейтинг ${rating.toFixed(1)}/5. ` +
    (flags.length ? `Внимание: ${flags.join("; ")}.` : "Нарушений не выявлено.");

  return { summary, productivity, flags };
}
