import React from "react";
import {
  Scale,
  Droplets,
  Flame,
  HeartPulse,
  Activity,
  Camera,
  Plus,
  FileDown,
} from "lucide-react";
import {
  formatGlucoseDisplay,
  formatTodayHeading,
  formatWeightDisplay,
  type GlucoseUnit,
  type ProgressEntry,
  type ProgressSummary,
  type WeightUnit,
} from "./types";

export function TodayHome({
  summary,
  loading,
  weightUnit,
  glucoseUnit,
  onToggleWeightUnit,
  onToggleGlucoseUnit,
  onOpenCheckIn,
  onQuickWater,
  onOpenPhotos,
  onOpenExport,
  waterSaving,
}: {
  summary: ProgressSummary | null;
  loading: boolean;
  weightUnit: WeightUnit;
  glucoseUnit: GlucoseUnit;
  onToggleWeightUnit: () => void;
  onToggleGlucoseUnit: () => void;
  onOpenCheckIn: (initialStep: 1 | 2 | 3 | 4 | 5) => void;
  onQuickWater: (deltaMl: number) => void;
  onOpenPhotos: () => void;
  onOpenExport: () => void;
  waterSaving?: boolean;
}) {
  if (loading && !summary) {
    return (
      <section
        className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-5 space-y-4 animate-pulse"
        aria-label="Loading today's progress"
        data-testid="today-skeleton"
      >
        <div className="h-6 w-48 bg-slate-200 rounded" />
        <div className="h-16 bg-slate-100 rounded-xl" />
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-28 bg-slate-100 rounded-2xl" />
          ))}
        </div>
      </section>
    );
  }

  const todayEntry: ProgressEntry | null = summary?.todayEntry ?? null;
  const doneCount = summary?.itemsDoneToday ?? 0;
  const totalItems = summary?.totalItemsPerDay ?? 5;
  const todayIso = summary?.todayDate || new Date().toISOString().slice(0, 10);

  const missingLabels: string[] = [];
  if (todayEntry?.weight == null) missingLabels.push("weight");
  if (!(todayEntry?.water != null && todayEntry.water > 0)) missingLabels.push("water");
  if (!(todayEntry?.calories != null && todayEntry.calories > 0)) missingLabels.push("calories");
  if (todayEntry?.systolic == null || todayEntry?.diastolic == null) missingLabels.push("BP");
  if (todayEntry?.glucose == null) missingLabels.push("glucose");

  const guidanceText =
    doneCount === 0
      ? "Ready when you are. Tap any tile below or start a quick guided check-in."
      : doneCount >= totalItems
        ? "All 5 check-in items logged today — great consistency!"
        : `Nice pace. Log your ${missingLabels.slice(0, 2).join(" and ")} to finish today's check-in.`;

  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.min(1, doneCount / totalItems));

  return (
    <section
      className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-4 sm:p-6 space-y-5 shadow-xs"
      data-testid="today-home"
    >
      {/* Top Header + Unit Switches */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold text-slate-500">
            {formatTodayHeading(todayIso)}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-[var(--nx-ink)] m-0 mt-0.5">
            Today&apos;s progress
          </h2>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onToggleWeightUnit}
            aria-label={`Switch weight unit, currently ${weightUnit}`}
            className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-[var(--nx-surface-subtle)] text-xs font-semibold text-slate-700 hover:border-[var(--nx-accent-border)]"
            data-testid="toggle-weight-unit"
          >
            {weightUnit.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={onToggleGlucoseUnit}
            aria-label={`Switch glucose unit, currently ${glucoseUnit}`}
            className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-[var(--nx-surface-subtle)] text-xs font-semibold text-slate-700 hover:border-[var(--nx-accent-border)]"
            data-testid="toggle-glucose-unit"
          >
            {glucoseUnit}
          </button>
          <button
            type="button"
            onClick={onOpenExport}
            className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-[var(--nx-accent-soft)] hover:border-[var(--nx-accent-border)] text-xs font-semibold text-[var(--nx-accent)] inline-flex items-center gap-1.5"
            data-testid="export-doctor-button"
          >
            <FileDown size={15} aria-hidden="true" />
            Export for doctor
          </button>
          <button
            type="button"
            onClick={() => onOpenCheckIn(1)}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 transition-colors"
            data-testid="add-checkin-button"
          >
            <Plus size={16} aria-hidden="true" />
            Add check-in
          </button>
        </div>
      </div>

      {/* Progress Ring & Guidance */}
      <div className="flex items-center gap-4 bg-[var(--nx-accent-soft)] border border-[var(--nx-accent-border)] rounded-2xl p-3.5 sm:p-4">
        <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
          <svg className="w-14 h-14 -rotate-90" viewBox="0 0 60 60" aria-hidden="true">
            <circle
              cx="30"
              cy="30"
              r={radius}
              fill="none"
              stroke="var(--nx-border)"
              strokeWidth="5"
            />
            <circle
              cx="30"
              cy="30"
              r={radius}
              fill="none"
              stroke="var(--nx-accent)"
              strokeWidth="5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <span
            className="absolute text-xs font-bold text-[var(--nx-accent)] tabular-nums"
            data-testid="today-ring-count"
          >
            {doneCount}/{totalItems}
          </span>
        </div>
        <p className="text-xs sm:text-sm text-[var(--nx-ink)] font-medium m-0 leading-relaxed">
          {guidanceText}
        </p>
      </div>

      {/* 6 Quick-Log Tiles (2 cols mobile, 3 cols desktop) */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {/* Weight Tile */}
        <button
          type="button"
          onClick={() => onOpenCheckIn(1)}
          className={`text-left rounded-2xl p-4 min-h-[112px] flex flex-col justify-between transition-all cursor-pointer ${
            todayEntry?.weight != null
              ? "bg-white border border-slate-200 hover:border-[var(--nx-accent)] shadow-xs"
              : "bg-[var(--nx-surface-subtle)] border-2 border-dashed border-slate-300 hover:border-[var(--nx-accent)]"
          }`}
          data-testid="tile-weight"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Scale size={15} className="text-[var(--nx-accent)]" aria-hidden="true" />
            Weight
          </div>
          <div className="text-base sm:text-lg font-bold text-[var(--nx-ink)] tabular-nums">
            {todayEntry?.weight != null
              ? formatWeightDisplay(todayEntry.weight, weightUnit)
              : "Tap to log"}
          </div>
        </button>

        {/* Water Tile (+250 / +500 quick buttons) */}
        <div
          className={`rounded-2xl p-4 min-h-[112px] flex flex-col justify-between gap-2 transition-all ${
            todayEntry?.water != null && todayEntry.water > 0
              ? "bg-white border border-slate-200 shadow-xs"
              : "bg-[var(--nx-surface-subtle)] border-2 border-dashed border-slate-300"
          }`}
          data-testid="tile-water"
        >
          <button
            type="button"
            onClick={() => onOpenCheckIn(2)}
            className="text-left bg-transparent border-0 p-0 cursor-pointer space-y-1 w-full"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
              <Droplets size={15} className="text-sky-600" aria-hidden="true" />
              Water
            </div>
            <div className="text-base sm:text-lg font-bold text-[var(--nx-ink)] tabular-nums">
              {todayEntry?.water != null && todayEntry.water > 0
                ? `${todayEntry.water} ml`
                : "Tap to log"}
            </div>
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={waterSaving}
              onClick={() => onQuickWater(250)}
              className="min-h-[36px] px-2.5 rounded-full border border-slate-200 bg-white hover:bg-[var(--nx-accent-soft)] text-[11px] font-semibold text-[var(--nx-accent)] disabled:opacity-50"
              data-testid="quick-water-250"
            >
              +250
            </button>
            <button
              type="button"
              disabled={waterSaving}
              onClick={() => onQuickWater(500)}
              className="min-h-[36px] px-2.5 rounded-full border border-slate-200 bg-white hover:bg-[var(--nx-accent-soft)] text-[11px] font-semibold text-[var(--nx-accent)] disabled:opacity-50"
              data-testid="quick-water-500"
            >
              +500
            </button>
          </div>
        </div>

        {/* Calories Tile */}
        <button
          type="button"
          onClick={() => onOpenCheckIn(2)}
          className={`text-left rounded-2xl p-4 min-h-[112px] flex flex-col justify-between transition-all cursor-pointer ${
            todayEntry?.calories != null && todayEntry.calories > 0
              ? "bg-white border border-slate-200 hover:border-[var(--nx-accent)] shadow-xs"
              : "bg-[var(--nx-surface-subtle)] border-2 border-dashed border-slate-300 hover:border-[var(--nx-accent)]"
          }`}
          data-testid="tile-calories"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Flame size={15} className="text-amber-600" aria-hidden="true" />
            Calories
          </div>
          <div className="text-base sm:text-lg font-bold text-[var(--nx-ink)] tabular-nums">
            {todayEntry?.calories != null && todayEntry.calories > 0
              ? `${todayEntry.calories} kcal`
              : "Tap to log"}
          </div>
        </button>

        {/* Blood Pressure Tile */}
        <button
          type="button"
          onClick={() => onOpenCheckIn(3)}
          className={`text-left rounded-2xl p-4 min-h-[112px] flex flex-col justify-between transition-all cursor-pointer ${
            todayEntry?.systolic != null && todayEntry?.diastolic != null
              ? "bg-white border border-slate-200 hover:border-[var(--nx-accent)] shadow-xs"
              : "bg-[var(--nx-surface-subtle)] border-2 border-dashed border-slate-300 hover:border-[var(--nx-accent)]"
          }`}
          data-testid="tile-bp"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <HeartPulse size={15} className="text-rose-600" aria-hidden="true" />
            Blood pressure
          </div>
          <div className="text-base sm:text-lg font-bold text-[var(--nx-ink)] tabular-nums">
            {todayEntry?.systolic != null && todayEntry?.diastolic != null
              ? `${todayEntry.systolic}/${todayEntry.diastolic}`
              : "Tap to log"}
          </div>
        </button>

        {/* Glucose Tile */}
        <button
          type="button"
          onClick={() => onOpenCheckIn(3)}
          className={`text-left rounded-2xl p-4 min-h-[112px] flex flex-col justify-between transition-all cursor-pointer ${
            todayEntry?.glucose != null
              ? "bg-white border border-slate-200 hover:border-[var(--nx-accent)] shadow-xs"
              : "bg-[var(--nx-surface-subtle)] border-2 border-dashed border-slate-300 hover:border-[var(--nx-accent)]"
          }`}
          data-testid="tile-glucose"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Activity size={15} className="text-teal-700" aria-hidden="true" />
            Glucose
          </div>
          <div className="text-base sm:text-lg font-bold text-[var(--nx-ink)] tabular-nums">
            {todayEntry?.glucose != null
              ? formatGlucoseDisplay(todayEntry.glucose, glucoseUnit)
              : "Tap to log"}
          </div>
        </button>

        {/* Photo Tile */}
        <button
          type="button"
          onClick={onOpenPhotos}
          className={`text-left rounded-2xl p-4 min-h-[112px] flex flex-col justify-between transition-all cursor-pointer ${
            summary?.photoLoggedToday
              ? "bg-white border border-slate-200 hover:border-[var(--nx-accent)] shadow-xs"
              : "bg-[var(--nx-surface-subtle)] border-2 border-dashed border-slate-300 hover:border-[var(--nx-accent)]"
          }`}
          data-testid="tile-photo"
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
            <Camera size={15} className="text-[var(--nx-accent)]" aria-hidden="true" />
            Photo
          </div>
          <div className="text-base sm:text-lg font-bold text-[var(--nx-ink)]">
            {summary?.photoLoggedToday ? "Added today" : "Add"}
          </div>
        </button>
      </div>
    </section>
  );
}
