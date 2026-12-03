export type WeightUnit = "kg" | "lb";
export type GlucoseUnit = "mg/dL" | "mmol/L";

export interface ProgressEntry {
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

export interface ProgressGoals {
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

export interface ProgressSummary {
  todayDate: string;
  from: string;
  to: string;
  todayEntry: ProgressEntry | null;
  latestEntry: ProgressEntry | null;
  itemsDoneToday: number;
  totalItemsPerDay: number;
  photoLoggedToday: boolean;
  streakDays: number;
  weight14dDelta: number | null;
  averages: {
    weight: number | null;
    water: number | null;
    calories: number | null;
    systolic: number | null;
    diastolic: number | null;
    glucose: number | null;
    adherence: number | null;
  };
  deltas: {
    weight: number | null;
    water: number | null;
    calories: number | null;
    systolic: number | null;
    diastolic: number | null;
    glucose: number | null;
    adherence: number | null;
  };
  entryCount: number;
  goals: ProgressGoals;
  insights: string[];
}

export type ProgressPhotoCategory = "front" | "side" | "back" | "meal" | "report";

export interface ProgressPhoto {
  id: number;
  photoDate: string;
  category: ProgressPhotoCategory;
  note: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export function kgToLb(kg: number): number {
  return Number((kg * 2.20462).toFixed(1));
}

export function lbToKg(lb: number): number {
  return Number((lb / 2.20462).toFixed(1));
}

export function mgdlToMmol(mgdl: number): number {
  return Number((mgdl / 18.0182).toFixed(1));
}

export function mmolToMgdl(mmol: number): number {
  return Math.round(mmol * 18.0182);
}

export function formatWeightDisplay(kg: number | null, unit: WeightUnit): string {
  if (kg == null) return "—";
  return unit === "lb" ? `${kgToLb(kg)} lb` : `${kg.toFixed(1)} kg`;
}

export function formatGlucoseDisplay(mgdl: number | null, unit: GlucoseUnit): string {
  if (mgdl == null) return "—";
  return unit === "mmol/L" ? `${mgdlToMmol(mgdl)} mmol/L` : `${Math.round(mgdl)} mg/dL`;
}

export const SYMPTOM_CHIP_OPTIONS: readonly string[] = [
  "Good",
  "Energetic",
  "Tired",
  "Dizzy",
  "Headache",
  "Bloated",
  "Nauseous",
  "Chest discomfort",
  "Short of breath",
];

const RED_FLAG_REGEX =
  /\b(chest\s*pain|chest\s*discomfort|faint|fainted|fainting|passed\s*out|severe\s*breathlessness|short\s*of\s*breath|shortness\s*of\s*breath|trouble\s*breathing|can'?t\s*breathe|slurred\s*speech|unconscious)\b/i;

export function evaluateConcerningCheckIn(params: {
  systolic?: number | null;
  diastolic?: number | null;
  glucose?: number | null;
  symptomChips?: string[];
  notes?: string;
}): { concerning: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (typeof params.systolic === "number" && typeof params.diastolic === "number") {
    if (params.systolic >= 180 || params.diastolic >= 120) {
      reasons.push("Blood pressure reading is markedly elevated.");
    } else if (params.systolic < 85 || params.diastolic < 55) {
      reasons.push("Blood pressure reading is unusually low.");
    }
  }

  if (typeof params.glucose === "number") {
    if (params.glucose < 55) {
      reasons.push("Fasting glucose reading is very low.");
    } else if (params.glucose >= 300) {
      reasons.push("Fasting glucose reading is very high.");
    }
  }

  const combinedText = `${(params.symptomChips || []).join(" ")} ${params.notes || ""}`;
  if (RED_FLAG_REGEX.test(combinedText)) {
    reasons.push("You noted symptoms that should be checked promptly by a doctor.");
  }

  return {
    concerning: reasons.length > 0,
    reasons,
  };
}

export function formatTodayHeading(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "short",
  });
}
