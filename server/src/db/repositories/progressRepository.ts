import { db } from "../schema.js";
import { ensurePatientStarterData } from "../../services/starterDataService.js";
import { deleteProgressPhotoFile } from "../../services/progress/photoProcessor.js";

export const PROGRESS_PHOTO_CATEGORIES = [
  "front",
  "side",
  "back",
  "meal",
  "report",
] as const;

export type ProgressPhotoCategory = (typeof PROGRESS_PHOTO_CATEGORIES)[number];

export interface ProgressEntryDTO {
  id: number;
  date: string;
  adherence: number | null;
  weight: number | null;
  water: number | null;
  calories: number | null;
  systolic: number | null;
  diastolic: number | null;
  glucose: number | null;
  meals: number;
  symptoms: string;
  symptomChips: string[];
  notes: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface ProgressGoalsDTO {
  weightTargetKg: number;
  weightMinKg: number;
  weightMaxKg: number;
  waterTargetMl: number;
  caloriesTarget: number;
  caloriesMin: number;
  caloriesMax: number;
  systolicMax: number;
  diastolicMax: number;
  glucoseMin: number;
  glucoseMax: number;
  updatedAt: string | null;
}

export interface ProgressPhotoDTO {
  id: number;
  photoDate: string;
  category: ProgressPhotoCategory;
  note: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export const DEFAULT_PROGRESS_GOALS: ProgressGoalsDTO = {
  weightTargetKg: 70,
  weightMinKg: 60,
  weightMaxKg: 80,
  waterTargetMl: 2000,
  caloriesTarget: 1800,
  caloriesMin: 1500,
  caloriesMax: 2100,
  systolicMax: 130,
  diastolicMax: 85,
  glucoseMin: 70,
  glucoseMax: 130,
  updatedAt: null,
};

function parseChips(raw: unknown): string[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function mapLogRow(row: any): ProgressEntryDTO {
  const chips = parseChips(row.symptom_chips);
  const notes = typeof row.notes === "string" ? row.notes : "";
  const legacySymptoms = typeof row.symptoms === "string" ? row.symptoms : "";

  return {
    id: Number(row.id),
    date: String(row.date),
    adherence: row.adherence != null ? Number(row.adherence) : null,
    weight: row.weight != null ? Number(row.weight) : null,
    water: row.water != null ? Number(row.water) : null,
    calories: row.calories != null ? Number(row.calories) : null,
    systolic: row.systolic != null ? Number(row.systolic) : null,
    diastolic: row.diastolic != null ? Number(row.diastolic) : null,
    glucose: row.glucose != null ? Number(row.glucose) : null,
    meals: Number(row.meals || 0),
    symptoms: legacySymptoms,
    symptomChips: chips,
    notes: notes || (chips.length === 0 ? legacySymptoms : ""),
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
  };
}

export function countLoggedItems(entry: ProgressEntryDTO | null): number {
  if (!entry) return 0;
  let count = 0;
  if (entry.weight != null) count++;
  if (entry.water != null && entry.water > 0) count++;
  if (entry.calories != null && entry.calories > 0) count++;
  if (entry.systolic != null && entry.diastolic != null) count++;
  if (entry.glucose != null) count++;
  return count;
}

function avgOf(nums: Array<number | null | undefined>): number | null {
  const valid = nums.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  if (valid.length === 0) return null;
  const sum = valid.reduce((a, b) => a + b, 0);
  return Number((sum / valid.length).toFixed(1));
}

function addDaysIso(baseIso: string, deltaDays: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export const progressRepository = {
  listEntries(
    userId: string,
    opts: { from?: string; to?: string; limit?: number; ensureStarter?: boolean } = {}
  ): ProgressEntryDTO[] {
    if (opts.ensureStarter !== false) {
      ensurePatientStarterData(userId);
    }

    const where: string[] = ["user_id = ?"];
    const params: any[] = [userId];

    if (opts.from) {
      where.push("date >= ?");
      params.push(opts.from);
    }
    if (opts.to) {
      where.push("date <= ?");
      params.push(opts.to);
    }

    const limitSql = opts.limit ? "LIMIT ?" : "";
    if (opts.limit) params.push(opts.limit);

    const rows = db
      .prepare(
        `SELECT * FROM logs
         WHERE ${where.join(" AND ")}
         ORDER BY date ASC, id ASC ${limitSql}`
      )
      .all(...params) as any[];

    return rows.map(mapLogRow);
  },

  getEntry(userId: string, date: string): ProgressEntryDTO | null {
    const row = db
      .prepare("SELECT * FROM logs WHERE user_id = ? AND date = ? ORDER BY id DESC LIMIT 1")
      .get(userId, date) as any;
    return row ? mapLogRow(row) : null;
  },

  upsertEntry(
    userId: string,
    date: string,
    input: {
      weight?: number | null;
      water?: number | null;
      calories?: number | null;
      systolic?: number | null;
      diastolic?: number | null;
      glucose?: number | null;
      meals?: number | null;
      adherence?: number | null;
      symptomChips?: string[];
      notes?: string;
      symptoms?: string;
    },
    opts: { partial?: boolean } = {}
  ): ProgressEntryDTO {
    const partial = opts.partial !== false;
    const existingRow = db
      .prepare("SELECT * FROM logs WHERE user_id = ? AND date = ? ORDER BY id DESC LIMIT 1")
      .get(userId, date) as any;
    const existing = existingRow ? mapLogRow(existingRow) : null;

    const pickNum = (val: number | null | undefined, prev: number | null): number | null => {
      if (val === undefined) return partial ? prev : null;
      return val;
    };

    const weight = pickNum(input.weight, existing?.weight ?? null);
    const water = pickNum(input.water, existing?.water ?? null);
    const calories = pickNum(input.calories, existing?.calories ?? null);
    const systolic = pickNum(input.systolic, existing?.systolic ?? null);
    const diastolic = pickNum(input.diastolic, existing?.diastolic ?? null);
    const glucose = pickNum(input.glucose, existing?.glucose ?? null);
    const meals =
      input.meals !== undefined
        ? Number(input.meals ?? 0)
        : partial
          ? existing?.meals ?? 0
          : 0;

    const symptomChips =
      input.symptomChips !== undefined
        ? input.symptomChips
        : partial
          ? existing?.symptomChips ?? []
          : [];

    const notes =
      input.notes !== undefined
        ? input.notes.trim()
        : input.symptoms !== undefined && input.symptomChips === undefined
          ? input.symptoms.trim()
          : partial
            ? existing?.notes ?? ""
            : "";

    const combinedSymptoms =
      input.symptoms !== undefined && input.notes === undefined && input.symptomChips === undefined
        ? input.symptoms.trim()
        : [symptomChips.join(", "), notes].filter(Boolean).join(" — ");

    // Compute realistic adherence based on logged items & meals when not explicitly provided
    let adherence: number;
    if (input.adherence !== undefined && input.adherence !== null) {
      adherence = Math.max(0, Math.min(100, Math.round(input.adherence)));
    } else {
      let doneItems = 0;
      if (weight != null) doneItems++;
      if (water != null && water > 0) doneItems++;
      if (calories != null && calories > 0) doneItems++;
      if (systolic != null && diastolic != null) doneItems++;
      if (glucose != null) doneItems++;
      const derived = Math.min(100, Math.max(20, doneItems * 20));
      adherence = existing?.adherence != null && doneItems === 0 ? existing.adherence : derived;
    }

    const nowIso = new Date().toISOString();

    if (existingRow) {
      db.prepare(
        `UPDATE logs
         SET adherence = ?, weight = ?, water = ?, calories = ?, systolic = ?, diastolic = ?, glucose = ?, meals = ?, symptoms = ?, symptom_chips = ?, notes = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`
      ).run(
        adherence,
        weight,
        water,
        calories,
        systolic,
        diastolic,
        glucose,
        meals,
        combinedSymptoms,
        JSON.stringify(symptomChips),
        notes,
        nowIso,
        existingRow.id,
        userId
      );
    } else {
      db.prepare(
        `INSERT INTO logs
         (user_id, date, adherence, weight, water, calories, systolic, diastolic, glucose, meals, symptoms, symptom_chips, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        userId,
        date,
        adherence,
        weight,
        water,
        calories,
        systolic,
        diastolic,
        glucose,
        meals,
        combinedSymptoms,
        JSON.stringify(symptomChips),
        notes,
        nowIso,
        nowIso
      );
    }

    return this.getEntry(userId, date)!;
  },

  deleteEntry(userId: string, date: string): boolean {
    const res = db
      .prepare("DELETE FROM logs WHERE user_id = ? AND date = ?")
      .run(userId, date);
    return res.changes > 0;
  },

  getGoals(userId: string): ProgressGoalsDTO {
    const row = db
      .prepare("SELECT * FROM progress_goals WHERE user_id = ?")
      .get(userId) as any;
    if (!row) return { ...DEFAULT_PROGRESS_GOALS };
    return {
      weightTargetKg: Number(row.weight_target_kg ?? DEFAULT_PROGRESS_GOALS.weightTargetKg),
      weightMinKg: Number(row.weight_min_kg ?? DEFAULT_PROGRESS_GOALS.weightMinKg),
      weightMaxKg: Number(row.weight_max_kg ?? DEFAULT_PROGRESS_GOALS.weightMaxKg),
      waterTargetMl: Number(row.water_target_ml ?? DEFAULT_PROGRESS_GOALS.waterTargetMl),
      caloriesTarget: Number(row.calories_target ?? DEFAULT_PROGRESS_GOALS.caloriesTarget),
      caloriesMin: Number(row.calories_min ?? DEFAULT_PROGRESS_GOALS.caloriesMin),
      caloriesMax: Number(row.calories_max ?? DEFAULT_PROGRESS_GOALS.caloriesMax),
      systolicMax: Number(row.systolic_max ?? DEFAULT_PROGRESS_GOALS.systolicMax),
      diastolicMax: Number(row.diastolic_max ?? DEFAULT_PROGRESS_GOALS.diastolicMax),
      glucoseMin: Number(row.glucose_min ?? DEFAULT_PROGRESS_GOALS.glucoseMin),
      glucoseMax: Number(row.glucose_max ?? DEFAULT_PROGRESS_GOALS.glucoseMax),
      updatedAt: row.updated_at ?? null,
    };
  },

  upsertGoals(userId: string, patch: Partial<ProgressGoalsDTO>): ProgressGoalsDTO {
    const current = this.getGoals(userId);
    const next = {
      weightTargetKg: patch.weightTargetKg ?? current.weightTargetKg,
      weightMinKg: patch.weightMinKg ?? current.weightMinKg,
      weightMaxKg: patch.weightMaxKg ?? current.weightMaxKg,
      waterTargetMl: patch.waterTargetMl ?? current.waterTargetMl,
      caloriesTarget: patch.caloriesTarget ?? current.caloriesTarget,
      caloriesMin: patch.caloriesMin ?? current.caloriesMin,
      caloriesMax: patch.caloriesMax ?? current.caloriesMax,
      systolicMax: patch.systolicMax ?? current.systolicMax,
      diastolicMax: patch.diastolicMax ?? current.diastolicMax,
      glucoseMin: patch.glucoseMin ?? current.glucoseMin,
      glucoseMax: patch.glucoseMax ?? current.glucoseMax,
    };
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO progress_goals
       (user_id, weight_target_kg, weight_min_kg, weight_max_kg, water_target_ml, calories_target, calories_min, calories_max, systolic_max, diastolic_max, glucose_min, glucose_max, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         weight_target_kg = excluded.weight_target_kg,
         weight_min_kg = excluded.weight_min_kg,
         weight_max_kg = excluded.weight_max_kg,
         water_target_ml = excluded.water_target_ml,
         calories_target = excluded.calories_target,
         calories_min = excluded.calories_min,
         calories_max = excluded.calories_max,
         systolic_max = excluded.systolic_max,
         diastolic_max = excluded.diastolic_max,
         glucose_min = excluded.glucose_min,
         glucose_max = excluded.glucose_max,
         updated_at = excluded.updated_at`
    ).run(
      userId,
      next.weightTargetKg,
      next.weightMinKg,
      next.weightMaxKg,
      next.waterTargetMl,
      next.caloriesTarget,
      next.caloriesMin,
      next.caloriesMax,
      next.systolicMax,
      next.diastolicMax,
      next.glucoseMin,
      next.glucoseMax,
      nowIso
    );

    return this.getGoals(userId);
  },

  getSummary(
    userId: string,
    opts: { from?: string; to?: string; todayIso?: string } = {}
  ) {
    ensurePatientStarterData(userId);
    const todayDate = opts.todayIso || new Date().toISOString().slice(0, 10);
    const to = opts.to || todayDate;
    const from = opts.from || addDaysIso(to, -13);

    const spanDays = Math.max(
      1,
      Math.round(
        (new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) /
          86400_000
      ) + 1
    );
    const prevTo = addDaysIso(from, -1);
    const prevFrom = addDaysIso(prevTo, -(spanDays - 1));

    const allEntries = this.listEntries(userId, { ensureStarter: false });
    const currentEntries = allEntries.filter((e) => e.date >= from && e.date <= to);
    const prevEntries = allEntries.filter((e) => e.date >= prevFrom && e.date <= prevTo);

    const todayEntry = allEntries.find((e) => e.date === todayDate) || null;
    const latestEntry = allEntries.length > 0 ? allEntries[allEntries.length - 1] : null;
    const itemsDoneToday = countLoggedItems(todayEntry);

    const photoTodayRow = db
      .prepare(
        "SELECT COUNT(*) AS cnt FROM progress_photos WHERE user_id = ? AND photo_date = ?"
      )
      .get(userId, todayDate) as { cnt: number };
    const photoLoggedToday = Number(photoTodayRow?.cnt || 0) > 0;

    // 14-day weight delta from ~14 days ago
    const target14dIso = addDaysIso(todayDate, -14);
    const weightEntries = allEntries.filter((e) => e.weight != null);
    let weight14dDelta: number | null = null;
    if (weightEntries.length >= 2) {
      const latestWeight = weightEntries[weightEntries.length - 1];
      const older =
        [...weightEntries]
          .reverse()
          .find((e) => e.date <= target14dIso) ||
        (weightEntries[0].date < latestWeight.date ? weightEntries[0] : null);
      if (older && older.weight != null && latestWeight.weight != null) {
        weight14dDelta = Number((latestWeight.weight - older.weight).toFixed(1));
      }
    }

    // Streak: consecutive logged days ending at todayDate (or yesterday if today not logged yet)
    const loggedDates = new Set(allEntries.map((e) => e.date));
    let streakDays = 0;
    const startOffset = loggedDates.has(todayDate) ? 0 : -1;
    for (let i = startOffset; i > -365; i--) {
      const d = addDaysIso(todayDate, i);
      if (loggedDates.has(d)) streakDays++;
      else break;
    }

    const computeMetrics = (list: ProgressEntryDTO[]) => ({
      weight: avgOf(list.map((e) => e.weight)),
      water: avgOf(list.map((e) => e.water)),
      calories: avgOf(list.map((e) => e.calories)),
      systolic: avgOf(list.map((e) => e.systolic)),
      diastolic: avgOf(list.map((e) => e.diastolic)),
      glucose: avgOf(list.map((e) => e.glucose)),
      adherence: avgOf(list.map((e) => e.adherence)),
    });

    const averages = computeMetrics(currentEntries);
    const prevAverages = computeMetrics(prevEntries);

    const delta = (cur: number | null, prev: number | null): number | null =>
      cur != null && prev != null ? Number((cur - prev).toFixed(1)) : null;

    const deltas = {
      weight: delta(averages.weight, prevAverages.weight),
      water: delta(averages.water, prevAverages.water),
      calories: delta(averages.calories, prevAverages.calories),
      systolic: delta(averages.systolic, prevAverages.systolic),
      diastolic: delta(averages.diastolic, prevAverages.diastolic),
      glucose: delta(averages.glucose, prevAverages.glucose),
      adherence: delta(averages.adherence, prevAverages.adherence),
    };

    const goals = this.getGoals(userId);
    const insights: string[] = [];

    const glucoseReadings = currentEntries.filter((e) => e.glucose != null);
    if (glucoseReadings.length >= 3) {
      const inRange = glucoseReadings.filter(
        (e) => e.glucose! >= goals.glucoseMin && e.glucose! <= goals.glucoseMax
      ).length;
      if (inRange === glucoseReadings.length) {
        insights.push(
          `Fasting glucose stayed within your target range (${goals.glucoseMin}–${goals.glucoseMax} mg/dL) across ${glucoseReadings.length} logged days.`
        );
      } else {
        insights.push(
          `Fasting glucose was within your target range on ${inRange} of ${glucoseReadings.length} logged days.`
        );
      }
    }

    if (averages.water != null) {
      insights.push(
        averages.water >= goals.waterTargetMl
          ? `Water intake averaged ${Math.round(averages.water)} ml/day — meeting your ${goals.waterTargetMl} ml goal.`
          : `Water intake averaged ${Math.round(averages.water)} ml/day toward your ${goals.waterTargetMl} ml target.`
      );
    }

    if (streakDays >= 2) {
      insights.push(`You have logged check-ins ${streakDays} days in a row.`);
    }

    return {
      todayDate,
      from,
      to,
      todayEntry,
      latestEntry,
      itemsDoneToday,
      totalItemsPerDay: 5,
      photoLoggedToday,
      streakDays,
      weight14dDelta,
      averages,
      deltas,
      entryCount: currentEntries.length,
      goals,
      insights,
    };
  },

  listPhotos(userId: string, category?: string): ProgressPhotoDTO[] {
    const validCat =
      category && PROGRESS_PHOTO_CATEGORIES.includes(category as ProgressPhotoCategory)
        ? category
        : null;

    const rows = validCat
      ? (db
          .prepare(
            `SELECT id, photo_date, category, note, mime_type, size_bytes, created_at
             FROM progress_photos
             WHERE user_id = ? AND category = ?
             ORDER BY photo_date DESC, id DESC`
          )
          .all(userId, validCat) as any[])
      : (db
          .prepare(
            `SELECT id, photo_date, category, note, mime_type, size_bytes, created_at
             FROM progress_photos
             WHERE user_id = ?
             ORDER BY photo_date DESC, id DESC`
          )
          .all(userId) as any[]);

    return rows.map((r) => ({
      id: Number(r.id),
      photoDate: String(r.photo_date),
      category: r.category as ProgressPhotoCategory,
      note: String(r.note || ""),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes || 0),
      createdAt: String(r.created_at),
    }));
  },

  getPhotoRow(userId: string, photoId: number): any | null {
    return (
      (db
        .prepare("SELECT * FROM progress_photos WHERE id = ? AND user_id = ?")
        .get(photoId, userId) as any) || null
    );
  },

  createPhoto(params: {
    userId: string;
    photoDate: string;
    category: ProgressPhotoCategory;
    note?: string;
    filePath: string;
    mimeType: string;
    sizeBytes: number;
  }): ProgressPhotoDTO {
    const res = db
      .prepare(
        `INSERT INTO progress_photos (user_id, photo_date, category, note, file_path, mime_type, size_bytes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        params.userId,
        params.photoDate,
        params.category,
        (params.note || "").trim().slice(0, 500),
        params.filePath,
        params.mimeType,
        params.sizeBytes
      );

    const row = this.getPhotoRow(params.userId, Number(res.lastInsertRowid))!;
    return {
      id: Number(row.id),
      photoDate: String(row.photo_date),
      category: row.category as ProgressPhotoCategory,
      note: String(row.note || ""),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes || 0),
      createdAt: String(row.created_at),
    };
  },

  deletePhoto(userId: string, photoId: number): boolean {
    const row = this.getPhotoRow(userId, photoId);
    if (!row) return false;
    deleteProgressPhotoFile(row.file_path);
    const res = db
      .prepare("DELETE FROM progress_photos WHERE id = ? AND user_id = ?")
      .run(photoId, userId);
    return res.changes > 0;
  },

  deleteAllPhotos(userId: string): number {
    const rows = db
      .prepare("SELECT id, file_path FROM progress_photos WHERE user_id = ?")
      .all(userId) as Array<{ id: number; file_path: string }>;
    for (const r of rows) {
      deleteProgressPhotoFile(r.file_path);
    }
    const res = db
      .prepare("DELETE FROM progress_photos WHERE user_id = ?")
      .run(userId);
    return Number(res.changes || 0);
  },
};
