import React, { useMemo, useState } from "react";
import { useReducedMotion } from "motion/react";
import {
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceArea,
} from "recharts";
import {
  TrendingUp,
  Flame,
  Target,
  SlidersHorizontal,
  Sparkles,
  Check,
  X,
} from "lucide-react";
import { api } from "../../api";
import {
  formatGlucoseDisplay,
  formatWeightDisplay,
  kgToLb,
  mgdlToMmol,
  type GlucoseUnit,
  type ProgressEntry,
  type ProgressGoals,
  type ProgressSummary,
  type WeightUnit,
} from "./types";

export type TrendRangeKey = "7D" | "14D" | "30D" | "90D" | "custom";
export type TrendMetricKey = "weight" | "bp" | "glucose" | "water" | "calories";

const METRIC_CHIPS: Array<{ key: TrendMetricKey; label: string }> = [
  { key: "weight", label: "Weight" },
  { key: "bp", label: "Blood pressure" },
  { key: "glucose", label: "Glucose" },
  { key: "water", label: "Water" },
  { key: "calories", label: "Calories" },
];

export function TrendsSection({
  entries,
  summary,
  range,
  customFrom,
  customTo,
  onChangeRange,
  onChangeCustomDates,
  weightUnit,
  glucoseUnit,
  onSelectDate,
  onGoalsSaved,
  notify,
}: {
  entries: ProgressEntry[];
  summary: ProgressSummary | null;
  range: TrendRangeKey;
  customFrom: string;
  customTo: string;
  onChangeRange: (r: TrendRangeKey) => void;
  onChangeCustomDates: (from: string, to: string) => void;
  weightUnit: WeightUnit;
  glucoseUnit: GlucoseUnit;
  onSelectDate: (date: string) => void;
  onGoalsSaved: (goals: ProgressGoals) => void;
  notify: (msg: string) => void;
}) {
  const prefersReduced = useReducedMotion();
  const [metric, setMetric] = useState<TrendMetricKey>("weight");
  const [editingGoals, setEditingGoals] = useState(false);
  const goals = summary?.goals;

  const [goalForm, setGoalForm] = useState<Partial<ProgressGoals>>({});
  const [savingGoals, setSavingGoals] = useState(false);

  const openGoalEditor = () => {
    if (goals) setGoalForm({ ...goals });
    setEditingGoals(true);
  };

  const handleSaveGoals = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGoals(true);
    try {
      const res = await api<{ goals: ProgressGoals }>("/patient/progress/goals", {
        method: "PUT",
        body: JSON.stringify({
          weightTargetKg: Number(goalForm.weightTargetKg),
          weightMinKg: Number(goalForm.weightMinKg),
          weightMaxKg: Number(goalForm.weightMaxKg),
          waterTargetMl: Number(goalForm.waterTargetMl),
          caloriesTarget: Number(goalForm.caloriesTarget),
          caloriesMin: Number(goalForm.caloriesMin),
          caloriesMax: Number(goalForm.caloriesMax),
          systolicMax: Number(goalForm.systolicMax),
          diastolicMax: Number(goalForm.diastolicMax),
          glucoseMin: Number(goalForm.glucoseMin),
          glucoseMax: Number(goalForm.glucoseMax),
        }),
      });
      onGoalsSaved(res.goals);
      setEditingGoals(false);
      notify("Targets updated");
    } catch (err: any) {
      notify(err?.message || "Could not save targets");
    } finally {
      setSavingGoals(false);
    }
  };

  const chartData = useMemo(() => {
    return entries.map((e) => ({
      date: e.date,
      shortDate: e.date.slice(5),
      weight:
        e.weight != null
          ? weightUnit === "lb"
            ? kgToLb(e.weight)
            : Number(e.weight.toFixed(1))
          : null,
      systolic: e.systolic,
      diastolic: e.diastolic,
      glucose:
        e.glucose != null
          ? glucoseUnit === "mmol/L"
            ? mgdlToMmol(e.glucose)
            : Math.round(e.glucose)
          : null,
      water: e.water,
      calories: e.calories,
    }));
  }, [entries, weightUnit, glucoseUnit]);

  const hasPointsForMetric = useMemo(() => {
    return chartData.some((d) =>
      metric === "bp"
        ? d.systolic != null || d.diastolic != null
        : d[metric] != null
    );
  }, [chartData, metric]);

  const targetBand = useMemo(() => {
    if (!goals) return null;
    if (metric === "weight") {
      return {
        y1: weightUnit === "lb" ? kgToLb(goals.weightMinKg) : goals.weightMinKg,
        y2: weightUnit === "lb" ? kgToLb(goals.weightMaxKg) : goals.weightMaxKg,
        label: `Target band: ${formatWeightDisplay(goals.weightMinKg, weightUnit)} – ${formatWeightDisplay(goals.weightMaxKg, weightUnit)}`,
      };
    }
    if (metric === "bp") {
      return {
        y1: 60,
        y2: goals.systolicMax,
        label: `Target systolic ≤ ${goals.systolicMax} mmHg`,
      };
    }
    if (metric === "glucose") {
      return {
        y1: glucoseUnit === "mmol/L" ? mgdlToMmol(goals.glucoseMin) : goals.glucoseMin,
        y2: glucoseUnit === "mmol/L" ? mgdlToMmol(goals.glucoseMax) : goals.glucoseMax,
        label: `Target band: ${formatGlucoseDisplay(goals.glucoseMin, glucoseUnit)} – ${formatGlucoseDisplay(goals.glucoseMax, glucoseUnit)}`,
      };
    }
    if (metric === "water") {
      return {
        y1: Math.round(goals.waterTargetMl * 0.85),
        y2: goals.waterTargetMl,
        label: `Daily goal: ${goals.waterTargetMl} ml`,
      };
    }
    return {
      y1: goals.caloriesMin,
      y2: goals.caloriesMax,
      label: `Target band: ${goals.caloriesMin}–${goals.caloriesMax} kcal`,
    };
  }, [goals, metric, weightUnit, glucoseUnit]);

  const unitLabel =
    metric === "weight"
      ? weightUnit
      : metric === "bp"
        ? "mmHg"
        : metric === "glucose"
          ? glucoseUnit
          : metric === "water"
            ? "ml"
            : "kcal";

  const avgs = summary?.averages;
  const deltas = summary?.deltas;

  const formatDelta = (val: number | null | undefined, suffix: string) => {
    if (val == null) return "No prior period comparison";
    const sign = val > 0 ? "+" : "";
    return `${sign}${val}${suffix} vs prior period`;
  };

  const waterPct =
    avgs?.water != null && goals?.waterTargetMl
      ? Math.min(100, Math.round((avgs.water / goals.waterTargetMl) * 100))
      : 0;
  const calPct =
    avgs?.calories != null && goals?.caloriesTarget
      ? Math.min(100, Math.round((avgs.calories / goals.caloriesTarget) * 100))
      : 0;

  return (
    <section
      className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-4 sm:p-6 space-y-5 shadow-xs"
      data-testid="trends-section"
    >
      {/* Header + Range Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--nx-ink)] m-0 flex items-center gap-2">
            <TrendingUp size={18} className="text-[var(--nx-accent)]" aria-hidden="true" />
            Trends &amp; insights
          </h2>
          <p className="text-xs text-slate-500 m-0 mt-0.5">
            Tap any point on the chart to inspect or edit that day&apos;s entry.
          </p>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap" role="group" aria-label="Date range">
          {(["7D", "14D", "30D", "90D", "custom"] as TrendRangeKey[]).map((key) => (
            <button
              key={key}
              type="button"
              aria-pressed={range === key}
              onClick={() => onChangeRange(key)}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border transition-colors ${
                range === key
                  ? "bg-[var(--nx-accent)] text-white border-[var(--nx-accent)]"
                  : "bg-white text-slate-700 border-slate-200 hover:border-[var(--nx-accent-border)]"
              }`}
              data-testid={`range-${key}`}
            >
              {key === "custom" ? "Custom" : key}
            </button>
          ))}
        </div>
      </div>

      {/* Custom Date Range Pickers */}
      {range === "custom" && (
        <div className="grid grid-cols-2 gap-3 bg-[var(--nx-surface-subtle)] border border-slate-200 rounded-xl p-3">
          <label className="block text-xs font-semibold text-slate-700">
            From
            <input
              type="date"
              value={customFrom}
              max={customTo}
              onChange={(e) => onChangeCustomDates(e.target.value, customTo)}
              className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 text-xs"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-700">
            To
            <input
              type="date"
              value={customTo}
              min={customFrom}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => onChangeCustomDates(customFrom, e.target.value)}
              className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200 text-xs"
            />
          </label>
        </div>
      )}

      {/* Metric Chips */}
      <div className="flex items-center gap-2 flex-wrap" role="group" aria-label="Select metric">
        {METRIC_CHIPS.map((c) => (
          <button
            key={c.key}
            type="button"
            aria-pressed={metric === c.key}
            onClick={() => setMetric(c.key)}
            className={`min-h-[40px] px-3.5 rounded-full text-xs font-semibold border transition-colors ${
              metric === c.key
                ? "bg-[var(--nx-accent-soft)] border-[var(--nx-accent)] text-[var(--nx-accent)]"
                : "bg-[var(--nx-surface-low)] border-[var(--nx-border)] text-[var(--nx-ink-muted)] hover:bg-[var(--nx-surface-mid)]"
            }`}
            data-testid={`metric-chip-${c.key}`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Single Y-Axis Chart with Target Band */}
      <div className="border border-[var(--nx-border)] rounded-2xl p-3 sm:p-4 bg-[var(--nx-surface-low)]">
        {targetBand && (
          <div className="text-[11px] font-medium text-[var(--nx-accent)] mb-2">
            {targetBand.label}
          </div>
        )}

        {hasPointsForMetric ? (
          <div className="w-full h-60" data-testid="trends-chart-container">
            <ResponsiveContainer width="100%" height="100%" minWidth={240} minHeight={200}>
              <ComposedChart
                data={chartData}
                onClick={(state: any) => {
                  const clickedDate = state?.activePayload?.[0]?.payload?.date;
                  if (clickedDate) onSelectDate(clickedDate);
                }}
              >
                <defs>
                  <linearGradient id="nxTrendAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#D75D68" stopOpacity={0.34} />
                    <stop offset="95%" stopColor="#8F1A33" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--nx-border)" />
                <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: "var(--nx-ink-muted)" }} />
                <YAxis
                  tick={{ fontSize: 11, fill: "var(--nx-ink-muted)" }}
                  width={60}
                  unit={` ${unitLabel}`}
                  domain={["auto", "auto"]}
                />
                <Tooltip
                  formatter={(value: any, name: any) => [`${value} ${unitLabel}`, String(name)]}
                  labelFormatter={(label) => `Date: ${label}`}
                />
                {targetBand && (
                  <ReferenceArea
                    y1={targetBand.y1}
                    y2={targetBand.y2}
                    fill="var(--nx-accent-soft)"
                    fillOpacity={0.7}
                  />
                )}

                {metric === "water" || metric === "calories" ? (
                  <Bar
                    dataKey={metric}
                    name={metric === "water" ? "Water" : "Calories"}
                    fill="var(--nx-accent)"
                    radius={[6, 6, 0, 0]}
                    cursor="pointer"
                  />
                ) : metric === "bp" ? (
                  <>
                    <Line
                      type="monotone"
                      dataKey="systolic"
                      name="Systolic"
                      stroke="var(--nx-accent)"
                      strokeWidth={2.5}
                      dot={{ r: 4, cursor: "pointer" }}
                      connectNulls
                    />
                    <Line
                      type="monotone"
                      dataKey="diastolic"
                      name="Diastolic"
                      stroke="var(--nx-info)"
                      strokeWidth={2}
                      dot={{ r: 3.5, cursor: "pointer" }}
                      connectNulls
                    />
                  </>
                ) : (
                  <Area
                    type="monotone"
                    dataKey={metric}
                    name={metric === "weight" ? "Weight" : "Glucose"}
                    stroke="var(--nx-accent)"
                    strokeWidth={2.5}
                    fill="url(#nxTrendAreaGrad)"
                    dot={{ r: 4, cursor: "pointer" }}
                    activeDot={{ r: 6 }}
                    isAnimationActive={!prefersReduced}
                    connectNulls
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-44 flex items-center justify-center text-xs text-slate-500 text-center px-4">
            No {METRIC_CHIPS.find((m) => m.key === metric)?.label.toLowerCase()} entries recorded in this date range yet.
          </div>
        )}

        {/* Screen-reader accessible summary of visible chart */}
        <p className="sr-only">
          {METRIC_CHIPS.find((m) => m.key === metric)?.label} chart in {unitLabel} across {entries.length} days.
        </p>
      </div>

      {/* Summary Figures + Streak + Goal Meters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[var(--nx-surface-low)] border border-[var(--nx-border)] rounded-xl p-3.5 space-y-1">
          <span className="text-[11px] font-semibold text-[var(--nx-ink-muted)] uppercase tracking-wider">
            Streak
          </span>
          <div className="text-lg font-bold text-[var(--nx-ink)] flex items-center gap-1.5">
            <Flame size={16} className="text-amber-500" aria-hidden="true" />
            <span data-testid="summary-streak">
              {summary?.streakDays ?? 0} {(summary?.streakDays ?? 0) === 1 ? "day" : "days"}
            </span>
          </div>
          <span className="text-[11px] text-[var(--nx-ink-muted)] block">Consecutive logged days</span>
        </div>

        <div className="bg-[var(--nx-surface-low)] border border-[var(--nx-border)] rounded-xl p-3.5 space-y-1">
          <span className="text-[11px] font-semibold text-[var(--nx-ink-muted)] uppercase tracking-wider">
            Avg weight
          </span>
          <div className="text-lg font-bold text-[var(--nx-ink)]">
            {formatWeightDisplay(avgs?.weight ?? null, weightUnit)}
          </div>
          <span className="text-[11px] text-[var(--nx-ink-muted)] block">
            {formatDelta(
              deltas?.weight != null && weightUnit === "lb"
                ? Number((deltas.weight * 2.20462).toFixed(1))
                : deltas?.weight,
              ` ${weightUnit}`
            )}
          </span>
        </div>

        <div className="bg-[var(--nx-surface-low)] border border-[var(--nx-border)] rounded-xl p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--nx-ink-muted)] uppercase tracking-wider">
            <span>Water goal</span>
            <span>{waterPct}%</span>
          </div>
          <div className="text-base font-bold text-[var(--nx-ink)]">
            {avgs?.water != null ? `${Math.round(avgs.water)} ml` : "—"}
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--nx-surface-high)] overflow-hidden">
            <div className="h-1.5 bg-[var(--nx-accent)]" style={{ width: `${waterPct}%` }} />
          </div>
        </div>

        <div className="bg-[var(--nx-surface-low)] border border-[var(--nx-border)] rounded-xl p-3.5 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--nx-ink-muted)] uppercase tracking-wider">
            <span>Calorie goal</span>
            <span>{calPct}%</span>
          </div>
          <div className="text-base font-bold text-[var(--nx-ink)]">
            {avgs?.calories != null ? `${Math.round(avgs.calories)} kcal` : "—"}
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--nx-surface-high)] overflow-hidden">
            <div className="h-1.5 bg-[var(--nx-accent)]" style={{ width: `${calPct}%` }} />
          </div>
        </div>
      </div>

      {/* Plain-Language Insights + Edit Targets */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 bg-[var(--nx-accent-soft)] border border-[var(--nx-accent-border)] rounded-xl p-4">
        <div className="space-y-1.5">
          <div className="text-xs font-bold text-[var(--nx-accent)] flex items-center gap-1.5">
            <Sparkles size={14} aria-hidden="true" />
            Patterns noticed
          </div>
          {summary?.insights && summary.insights.length > 0 ? (
            <ul className="m-0 pl-4 space-y-1 text-xs text-slate-700" data-testid="trends-insights-list">
              {summary.insights.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-600 m-0">
              Log a few more days to unlock plain-language pattern summaries.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={openGoalEditor}
          className="min-h-[40px] px-3.5 rounded-xl bg-white border border-slate-200 hover:border-[var(--nx-accent)] text-xs font-semibold text-[var(--nx-accent)] inline-flex items-center gap-1.5 shrink-0"
          data-testid="edit-goals-button"
        >
          <SlidersHorizontal size={13} aria-hidden="true" />
          Edit targets
        </button>
      </div>

      {/* Editable Goals Modal */}
      {editingGoals && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Edit personal targets"
          data-testid="goals-modal"
        >
          <form
            onSubmit={handleSaveGoals}
            className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--nx-ink)] m-0 flex items-center gap-1.5">
                <Target size={16} className="text-[var(--nx-accent)]" aria-hidden="true" />
                Target ranges &amp; goals
              </h3>
              <button
                type="button"
                aria-label="Close targets dialog"
                onClick={() => setEditingGoals(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="font-semibold text-slate-700">
                Weight target (kg)
                <input
                  type="number"
                  step="0.5"
                  value={goalForm.weightTargetKg ?? 70}
                  onChange={(e) => setGoalForm({ ...goalForm, weightTargetKg: Number(e.target.value) })}
                  className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Water target (ml)
                <input
                  type="number"
                  step="100"
                  value={goalForm.waterTargetMl ?? 2000}
                  onChange={(e) => setGoalForm({ ...goalForm, waterTargetMl: Number(e.target.value) })}
                  className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Calories target (kcal)
                <input
                  type="number"
                  step="50"
                  value={goalForm.caloriesTarget ?? 1800}
                  onChange={(e) => setGoalForm({ ...goalForm, caloriesTarget: Number(e.target.value) })}
                  className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Systolic BP max
                <input
                  type="number"
                  value={goalForm.systolicMax ?? 130}
                  onChange={(e) => setGoalForm({ ...goalForm, systolicMax: Number(e.target.value) })}
                  className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Glucose min (mg/dL)
                <input
                  type="number"
                  value={goalForm.glucoseMin ?? 70}
                  onChange={(e) => setGoalForm({ ...goalForm, glucoseMin: Number(e.target.value) })}
                  className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200"
                />
              </label>
              <label className="font-semibold text-slate-700">
                Glucose max (mg/dL)
                <input
                  type="number"
                  value={goalForm.glucoseMax ?? 130}
                  onChange={(e) => setGoalForm({ ...goalForm, glucoseMax: Number(e.target.value) })}
                  className="mt-1 w-full min-h-[40px] px-2.5 rounded-lg border border-slate-200"
                />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingGoals(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingGoals}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--nx-accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                data-testid="save-goals-button"
              >
                <Check size={14} aria-hidden="true" />
                {savingGoals ? "Saving…" : "Save targets"}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
