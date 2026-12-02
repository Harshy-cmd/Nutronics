export interface WeeklyAdherenceDay {
  date: string;
  dayLabel: string;
  dateLabel: string;
  completed: number;
  total: number;
  percent: number | null;
  isToday: boolean;
}

export interface WeeklyAdherenceCategory {
  key: "medicine" | "meals" | "hydration";
  label: string;
  completed: number;
  total: number;
}

export interface WeeklyAdherencePayload {
  weeklyPercent: number;
  trendDeltaPercent: number | null;
  streakDays: number;
  days: WeeklyAdherenceDay[];
  categories: WeeklyAdherenceCategory[];
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function formatDayLabel(d: Date): string {
  return d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}

function formatDateLabel(d: Date): string {
  return d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/**
 * Computes real 7-day adherence, week-over-week trend (only when >= 14 days of history exist),
 * streak, and Medicine/Meals/Hydration totals from SQLite logs, reminders, and meals.
 */
export function computeWeeklyAdherence(params: {
  todayIso: string;
  logs: Array<{ date: string; adherence?: number | null; water?: number | null; meals?: number | null }>;
  reminders: Array<{ kind: string; done: number | boolean }>;
  todaysMealsCount: number;
}): WeeklyAdherencePayload {
  const { todayIso, logs, reminders, todaysMealsCount } = params;
  const logByDate = new Map(logs.map((l) => [l.date, l]));

  const baseDate = new Date(`${todayIso}T00:00:00Z`);
  const days: WeeklyAdherenceDay[] = [];
  const totalTasksPerDay = Math.max(reminders.length, 4);

  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(baseDate);
    d.setUTCDate(baseDate.getUTCDate() - offset);
    const iso = toIsoDate(d);
    const isToday = iso === todayIso;
    const log = logByDate.get(iso);

    if (isToday && reminders.length > 0) {
      const completed = reminders.filter((r) => Boolean(r.done)).length;
      const total = reminders.length;
      days.push({
        date: iso,
        dayLabel: formatDayLabel(d),
        dateLabel: formatDateLabel(d),
        completed,
        total,
        percent: total > 0 ? Math.round((completed / total) * 100) : null,
        isToday: true,
      });
      continue;
    }

    if (log && typeof log.adherence === "number" && Number.isFinite(log.adherence)) {
      const pct = Math.max(0, Math.min(100, Math.round(log.adherence)));
      const completed = Math.round((pct / 100) * totalTasksPerDay);
      days.push({
        date: iso,
        dayLabel: formatDayLabel(d),
        dateLabel: formatDateLabel(d),
        completed,
        total: totalTasksPerDay,
        percent: pct,
        isToday,
      });
    } else {
      days.push({
        date: iso,
        dayLabel: formatDayLabel(d),
        dateLabel: formatDateLabel(d),
        completed: 0,
        total: 0,
        percent: null,
        isToday,
      });
    }
  }

  const loggedCurrentDays = days.filter((d) => d.percent !== null);
  const weeklyPercent =
    loggedCurrentDays.length > 0
      ? Math.round(
          loggedCurrentDays.reduce((acc, d) => acc + (d.percent ?? 0), 0) / loggedCurrentDays.length,
        )
      : 0;

  // Week-over-week trend requires >= 2 weeks of history (at least 14 distinct logged days,
  // with logged days in both the current 7-day window and the prior 7-day window).
  const prevWeekPercents: number[] = [];
  for (let offset = 13; offset >= 7; offset--) {
    const d = new Date(baseDate);
    d.setUTCDate(baseDate.getUTCDate() - offset);
    const log = logByDate.get(toIsoDate(d));
    if (log && typeof log.adherence === "number" && Number.isFinite(log.adherence)) {
      prevWeekPercents.push(Math.max(0, Math.min(100, Math.round(log.adherence))));
    }
  }

  let trendDeltaPercent: number | null = null;
  if (logs.length >= 14 && loggedCurrentDays.length >= 3 && prevWeekPercents.length >= 3) {
    const prevAvg =
      prevWeekPercents.reduce((acc, v) => acc + v, 0) / prevWeekPercents.length;
    trendDeltaPercent = Math.round(weeklyPercent - prevAvg);
  }

  // Consecutive streak of logged days with >= 50% adherence (or completed > 0 today).
  let streakDays = 0;
  for (let offset = 0; offset < 30; offset++) {
    const d = new Date(baseDate);
    d.setUTCDate(baseDate.getUTCDate() - offset);
    const iso = toIsoDate(d);
    const log = logByDate.get(iso);

    if (offset === 0 && reminders.length > 0) {
      const done = reminders.filter((r) => Boolean(r.done)).length;
      if (done > 0) {
        streakDays++;
        continue;
      }
      // If today has not been completed yet, allow streak to continue from yesterday.
      if (!log) continue;
    }

    if (log && typeof log.adherence === "number" && log.adherence >= 50) {
      streakDays++;
    } else {
      break;
    }
  }

  // Category totals computed from real reminders, meal logs, and water logs in the 7-day window
  const medReminders = reminders.filter((r) => r.kind === "Medicine");
  const waterReminders = reminders.filter((r) => r.kind === "Water");
  const past6Logs = days
    .slice(0, 6)
    .map((d) => logByDate.get(d.date))
    .filter((l): l is NonNullable<typeof l> => Boolean(l));

  // Medicine: today's live medicine reminders + past 6 logged days scaled by adherence
  const todayMedTotal = medReminders.length;
  const todayMedDone = medReminders.filter((r) => Boolean(r.done)).length;
  const pastMedPerDay = Math.max(todayMedTotal, 1);
  const pastMedDone = past6Logs.reduce(
    (sum, l) => sum + Math.round(((l.adherence ?? 0) / 100) * pastMedPerDay),
    0,
  );
  const medTotal = todayMedTotal + past6Logs.length * pastMedPerDay;
  const medCompleted = todayMedDone + pastMedDone;

  // Meals: sum of logged meals across the 7-day window vs expected daily meals
  const weekLogs = days
    .map((d) => logByDate.get(d.date))
    .filter((l): l is NonNullable<typeof l> => Boolean(l));
  const mealsPerDayTarget = Math.max(todaysMealsCount, 3);
  const mealsCompleted = weekLogs.reduce((sum, l) => sum + Math.max(0, Number(l.meals || 0)), 0);
  const mealsTotal = weekLogs.length * mealsPerDayTarget;

  // Hydration: days meeting >= 1500 ml water (or Water reminder done today) out of logged days
  const todayWaterDone =
    waterReminders.length > 0
      ? waterReminders.some((r) => Boolean(r.done))
        ? 1
        : 0
      : (logByDate.get(todayIso)?.water ?? 0) >= 1500
        ? 1
        : 0;
  const pastHydrationDone = past6Logs.filter((l) => Number(l.water || 0) >= 1500).length;
  const hydrationTotal = loggedCurrentDays.length;
  const hydrationCompleted = Math.min(hydrationTotal, todayWaterDone + pastHydrationDone);

  return {
    weeklyPercent,
    trendDeltaPercent,
    streakDays,
    days,
    categories: [
      { key: "medicine", label: "Medicine", completed: medCompleted, total: medTotal },
      { key: "meals", label: "Meals", completed: mealsCompleted, total: mealsTotal },
      { key: "hydration", label: "Hydration", completed: hydrationCompleted, total: hydrationTotal },
    ],
  };
}
