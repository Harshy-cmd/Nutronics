import React, { useState } from "react";
import { CalendarDays, Pencil, Trash2, Plus } from "lucide-react";
import {
  formatGlucoseDisplay,
  formatWeightDisplay,
  type GlucoseUnit,
  type ProgressEntry,
  type WeightUnit,
} from "./types";

function formatDisplayDate(isoDate: string): string {
  const dt = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function HistorySection({
  entries,
  weightUnit,
  glucoseUnit,
  onEditDate,
  onDeleteDate,
  onAddMissedDay,
}: {
  entries: ProgressEntry[];
  weightUnit: WeightUnit;
  glucoseUnit: GlucoseUnit;
  onEditDate: (date: string) => void;
  onDeleteDate: (date: string) => void;
  onAddMissedDay: (date: string) => void;
}) {
  const [confirmDeleteDate, setConfirmDeleteDate] = useState<string | null>(null);
  const [missedDatePickerOpen, setMissedDatePickerOpen] = useState(false);
  const [missedDate, setMissedDate] = useState(() => {
    const d = new Date(Date.now() - 86400_000);
    return d.toISOString().slice(0, 10);
  });

  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <section
      className="bg-[var(--nx-surface)] border border-[var(--nx-border)] rounded-2xl p-4 sm:p-6 space-y-4 shadow-xs"
      data-testid="history-section"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[var(--nx-ink)] m-0 flex items-center gap-2">
            <CalendarDays size={18} className="text-[var(--nx-accent)]" aria-hidden="true" />
            Check-in history
          </h2>
          <p className="text-xs text-slate-500 m-0 mt-0.5">
            Edit any past entry, remove an entry, or backfill a missed day.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setMissedDatePickerOpen((v) => !v)}
          className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-[var(--nx-accent-soft)] hover:border-[var(--nx-accent-border)] text-xs font-semibold text-[var(--nx-accent)] inline-flex items-center gap-1.5 shrink-0"
          data-testid="add-missed-day-button"
        >
          <Plus size={15} aria-hidden="true" />
          Add missed day
        </button>
      </div>

      {missedDatePickerOpen && (
        <div
          className="bg-[var(--nx-surface-subtle)] border border-slate-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-end gap-3"
          data-testid="missed-day-picker"
        >
          <label className="block text-xs font-semibold text-slate-700 flex-1">
            Select past date to log
            <input
              type="date"
              value={missedDate}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setMissedDate(e.target.value)}
              className="mt-1 w-full min-h-[42px] px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-800"
            />
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMissedDatePickerOpen(false);
                onAddMissedDay(missedDate);
              }}
              className="min-h-[42px] px-4 rounded-xl bg-[var(--nx-accent)] text-white text-xs font-semibold"
              data-testid="missed-day-continue"
            >
              Open check-in
            </button>
            <button
              type="button"
              onClick={() => setMissedDatePickerOpen(false)}
              className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-600 font-semibold"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {sorted.length === 0 ? (
        <p className="text-xs text-slate-500 m-0 py-4 text-center" data-testid="history-empty-list">
          No entries in this range yet.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 m-0 p-0 list-none" data-testid="history-entry-list">
          {sorted.map((entry) => (
            <li
              key={entry.date}
              className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              data-testid={`history-entry-${entry.date}`}
            >
              <div className="space-y-1 min-w-0">
                <div className="text-sm font-bold text-[var(--nx-ink)]">
                  {formatDisplayDate(entry.date)}
                </div>
                <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-1">
                  {entry.weight != null && (
                    <span>Weight: {formatWeightDisplay(entry.weight, weightUnit)}</span>
                  )}
                  {entry.water != null && <span>Water: {entry.water} ml</span>}
                  {entry.calories != null && <span>Calories: {entry.calories} kcal</span>}
                  {entry.systolic != null && entry.diastolic != null && (
                    <span>
                      BP: {entry.systolic}/{entry.diastolic} mmHg
                    </span>
                  )}
                  {entry.glucose != null && (
                    <span>Glucose: {formatGlucoseDisplay(entry.glucose, glucoseUnit)}</span>
                  )}
                </div>
                {(entry.symptomChips.length > 0 || entry.notes || entry.symptoms) && (
                  <div className="text-xs text-slate-500 truncate">
                    {entry.symptomChips.length > 0 && `${entry.symptomChips.join(", ")}`}
                    {entry.symptomChips.length > 0 && entry.notes ? " — " : ""}
                    {entry.notes || (entry.symptomChips.length === 0 ? entry.symptoms : "")}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {confirmDeleteDate === entry.date ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteDate(null);
                        onDeleteDate(entry.date);
                      }}
                      className="min-h-[40px] px-3 rounded-lg bg-red-600 text-white text-xs font-bold"
                      data-testid={`confirm-delete-entry-${entry.date}`}
                    >
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteDate(null)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => onEditDate(entry.date)}
                      aria-label={`Edit entry for ${entry.date}`}
                      className="min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-[var(--nx-accent-soft)] text-xs font-semibold text-[var(--nx-accent)] inline-flex items-center gap-1.5"
                      data-testid={`edit-entry-${entry.date}`}
                    >
                      <Pencil size={13} aria-hidden="true" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteDate(entry.date)}
                      aria-label={`Delete entry for ${entry.date}`}
                      className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-red-50 text-slate-500 hover:text-red-600 flex items-center justify-center"
                      data-testid={`delete-entry-${entry.date}`}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
