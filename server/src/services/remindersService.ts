import { db } from "../db/schema.js";
import { ensurePatientStarterData } from "./starterDataService.js";

export interface WeeklyReminderDay {
  date: string;
  dayInitial: string;
  isToday: boolean;
  isFuture: boolean;
  status: "all_done" | "partial" | "none" | "future";
  completed: number;
  total: number;
}

const DAY_INITIALS = ["M", "T", "W", "T", "F", "S", "S"] as const;

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function syncTodayReminderDailyStatus(userId: string, now = new Date()): void {
  const todayIso = toLocalIsoDate(now);
  const rows = db
    .prepare("SELECT done FROM reminders WHERE user_id = ?")
    .all(userId) as Array<{ done: number }>;
  const total = rows.length;
  const completed = rows.filter((r) => Boolean(r.done)).length;

  db.prepare(
    `INSERT INTO reminder_daily_status(user_id, date, completed_count, total_count, updated_at)
     VALUES(?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(user_id, date) DO UPDATE SET
       completed_count = excluded.completed_count,
       total_count = excluded.total_count,
       updated_at = CURRENT_TIMESTAMP`
  ).run(userId, todayIso, completed, total);
}

export function getWeeklyReminderCompletion(userId: string, now = new Date()): WeeklyReminderDay[] {
  const todayIso = toLocalIsoDate(now);
  const todayMonIndex = (now.getDay() + 6) % 7;

  const reminders = db
    .prepare("SELECT done FROM reminders WHERE user_id = ?")
    .all(userId) as Array<{ done: number }>;
  const todayTotal = reminders.length;
  const todayCompleted = reminders.filter((r) => Boolean(r.done)).length;

  const dailyRows = db
    .prepare("SELECT date, completed_count, total_count FROM reminder_daily_status WHERE user_id = ?")
    .all(userId) as Array<{ date: string; completed_count: number; total_count: number }>;
  const dailyMap = new Map(dailyRows.map((r) => [r.date, r]));

  const logRows = db
    .prepare("SELECT date, adherence FROM logs WHERE user_id = ? ORDER BY date DESC LIMIT 14")
    .all(userId) as Array<{ date: string; adherence: number | null }>;
  const logMap = new Map(logRows.map((l) => [l.date, l]));

  return DAY_INITIALS.map((dayInitial, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() + (idx - todayMonIndex));
    const dateIso = toLocalIsoDate(d);
    const isToday = dateIso === todayIso;
    const isFuture = idx > todayMonIndex;

    if (isFuture) {
      return {
        date: dateIso,
        dayInitial,
        isToday: false,
        isFuture: true,
        status: "future",
        completed: 0,
        total: 0,
      };
    }

    if (isToday) {
      const status: WeeklyReminderDay["status"] =
        todayTotal > 0 && todayCompleted >= todayTotal
          ? "all_done"
          : todayCompleted > 0
            ? "partial"
            : "none";
      return {
        date: dateIso,
        dayInitial,
        isToday: true,
        isFuture: false,
        status,
        completed: todayCompleted,
        total: todayTotal,
      };
    }

    const daily = dailyMap.get(dateIso);
    if (daily && daily.total_count > 0) {
      const status: WeeklyReminderDay["status"] =
        daily.completed_count >= daily.total_count
          ? "all_done"
          : daily.completed_count > 0
            ? "partial"
            : "none";
      return {
        date: dateIso,
        dayInitial,
        isToday: false,
        isFuture: false,
        status,
        completed: daily.completed_count,
        total: daily.total_count,
      };
    }

    const log = logMap.get(dateIso);
    if (log && typeof log.adherence === "number" && Number.isFinite(log.adherence)) {
      const status: WeeklyReminderDay["status"] =
        log.adherence >= 95 ? "all_done" : log.adherence > 0 ? "partial" : "none";
      return {
        date: dateIso,
        dayInitial,
        isToday: false,
        isFuture: false,
        status,
        completed: status === "all_done" ? todayTotal : status === "partial" ? Math.max(1, Math.floor(todayTotal / 2)) : 0,
        total: todayTotal,
      };
    }

    return {
      date: dateIso,
      dayInitial,
      isToday: false,
      isFuture: false,
      status: "none",
      completed: 0,
      total: 0,
    };
  });
}

export function getPatientRemindersPayload(userId: string, now = new Date()) {
  ensurePatientStarterData(userId);
  const reminders = db
    .prepare("SELECT * FROM reminders WHERE user_id = ? ORDER BY time ASC, id ASC")
    .all(userId);
  const weeklyCompletion = getWeeklyReminderCompletion(userId, now);
  return { reminders, weeklyCompletion };
}
