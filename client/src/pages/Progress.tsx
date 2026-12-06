import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Check, WifiOff, X } from "lucide-react";
import { api } from "../api";
import { TodayHome } from "../components/progress/TodayHome";
import { GuidedCheckInModal } from "../components/progress/GuidedCheckInModal";
import {
  TrendsSection,
  type TrendRangeKey,
} from "../components/progress/TrendsSection";
import { HistorySection } from "../components/progress/HistorySection";
import { PhotosSection } from "../components/progress/PhotosSection";
import { ExportDoctorModal } from "../components/progress/ExportDoctorModal";
import type {
  GlucoseUnit,
  ProgressEntry,
  ProgressPhoto,
  ProgressSummary,
  WeightUnit,
} from "../components/progress/types";

function offsetDateIso(daysAgo: number): string {
  const d = new Date(Date.now() - daysAgo * 86400_000);
  return d.toISOString().slice(0, 10);
}

export function Progress({
  data,
  refresh,
  notify,
}: {
  data?: any;
  refresh?: () => void;
  notify: (s: string) => void;
}) {
  const [entries, setEntries] = useState<ProgressEntry[]>(
    Array.isArray(data?.logs) ? data.logs : []
  );
  const [summary, setSummary] = useState<ProgressSummary | null>(
    data?.summary ?? null
  );
  const [loading, setLoading] = useState(!data?.summary);
  const [error, setError] = useState<string | null>(null);

  // Range state for Trends & History
  const [range, setRange] = useState<TrendRangeKey>("14D");
  const [customFrom, setCustomFrom] = useState(() => offsetDateIso(29));
  const [customTo, setCustomTo] = useState(() => offsetDateIso(0));

  const { activeFrom, activeTo } = useMemo(() => {
    const today = offsetDateIso(0);
    if (range === "7D") return { activeFrom: offsetDateIso(6), activeTo: today };
    if (range === "14D") return { activeFrom: offsetDateIso(13), activeTo: today };
    if (range === "30D") return { activeFrom: offsetDateIso(29), activeTo: today };
    if (range === "90D") return { activeFrom: offsetDateIso(89), activeTo: today };
    return { activeFrom: customFrom, activeTo: customTo };
  }, [range, customFrom, customTo]);

  const [weightUnit, setWeightUnit] = useState<WeightUnit>(() => {
    try {
      return localStorage.getItem("nutronics_weight_unit") === "lb" ? "lb" : "kg";
    } catch {
      return "kg";
    }
  });
  const [glucoseUnit, setGlucoseUnit] = useState<GlucoseUnit>(() => {
    try {
      return localStorage.getItem("nutronics_glucose_unit") === "mmol/L"
        ? "mmol/L"
        : "mg/dL";
    } catch {
      return "mg/dL";
    }
  });

  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInInitialStep, setCheckInInitialStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [checkInDate, setCheckInDate] = useState(() => offsetDateIso(0));
  const [waterSaving, setWaterSaving] = useState(false);
  const [photos, setPhotos] = useState<ProgressPhoto[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine === false : false
  );

  // Undo toast after saving or deleting check-in
  const [undoInfo, setUndoInfo] = useState<{
    date: string;
    previous: ProgressEntry | null;
    label: string;
  } | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const photosAnchorRef = useRef<HTMLDivElement>(null);

  const loadProgress = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ from: activeFrom, to: activeTo });
      const res = await api<{
        logs: ProgressEntry[];
        summary: ProgressSummary;
      }>(`/patient/progress?${qs.toString()}`);
      setEntries(Array.isArray(res?.logs) ? res.logs : []);
      setSummary(res?.summary ?? null);
    } catch (err: any) {
      setError(err?.message || "Unable to load your progress right now.");
    } finally {
      setLoading(false);
    }
  }, [activeFrom, activeTo]);

  useEffect(() => {
    void loadProgress();
  }, [loadProgress]);

  useEffect(() => {
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const toggleWeightUnit = () => {
    setWeightUnit((prev) => {
      const next = prev === "kg" ? "lb" : "kg";
      try {
        localStorage.setItem("nutronics_weight_unit", next);
      } catch {}
      return next;
    });
  };

  const toggleGlucoseUnit = () => {
    setGlucoseUnit((prev) => {
      const next = prev === "mg/dL" ? "mmol/L" : "mg/dL";
      try {
        localStorage.setItem("nutronics_glucose_unit", next);
      } catch {}
      return next;
    });
  };

  const showUndoToast = (
    date: string,
    previous: ProgressEntry | null,
    label: string
  ) => {
    setUndoInfo({ date, previous, label });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setUndoInfo(null), 9000);
  };

  const handleQuickWater = async (deltaMl: number) => {
    const todayIso = summary?.todayDate || offsetDateIso(0);
    const previous = summary?.todayEntry ?? null;
    const currentWater = previous?.water ?? 0;
    const nextWater = Math.min(10000, currentWater + deltaMl);

    setWaterSaving(true);
    try {
      await api(`/patient/progress/entries/${todayIso}`, {
        method: "PATCH",
        body: JSON.stringify({ water: nextWater }),
      });
      await loadProgress();
      if (refresh) refresh();
      showUndoToast(todayIso, previous, `Added +${deltaMl} ml water for ${todayIso}.`);
    } catch (err: any) {
      notify(err?.message || "Could not update water intake");
    } finally {
      setWaterSaving(false);
    }
  };

  const handleDeleteEntry = async (date: string) => {
    const previous = entries.find((e) => e.date === date) ?? null;
    try {
      await api(`/patient/progress/entries/${date}`, { method: "DELETE" });
      await loadProgress();
      if (refresh) refresh();
      if (previous) {
        showUndoToast(date, previous, `Deleted check-in for ${date}.`);
      }
      notify("Entry deleted");
    } catch (err: any) {
      notify(err?.message || "Could not delete entry");
    }
  };

  const handleUndo = async () => {
    if (!undoInfo) return;
    try {
      if (undoInfo.previous) {
        const p = undoInfo.previous;
        await api(`/patient/progress/entries/${undoInfo.date}`, {
          method: "PUT",
          body: JSON.stringify({
            weight: p.weight,
            water: p.water,
            calories: p.calories,
            systolic: p.systolic,
            diastolic: p.diastolic,
            glucose: p.glucose,
            symptomChips: p.symptomChips,
            notes: p.notes,
          }),
        });
      } else {
        await api(`/patient/progress/entries/${undoInfo.date}`, {
          method: "DELETE",
        });
      }
      setUndoInfo(null);
      await loadProgress();
      if (refresh) refresh();
      notify("Change undone");
    } catch (err: any) {
      notify(err?.message || "Could not undo change");
    }
  };

  const openCheckInForDate = (date: string, step: 1 | 2 | 3 | 4 | 5 = 1) => {
    setCheckInDate(date);
    setCheckInInitialStep(step);
    setCheckInOpen(true);
  };

  const existingForCheckInDate =
    entries.find((e) => e.date === checkInDate) ??
    (checkInDate === summary?.todayDate ? summary?.todayEntry ?? null : null);

  return (
    <div className="space-y-5" data-testid="progress-page">
      {isOffline && (
        <div
          className="bg-[var(--nx-warning-soft)] border border-[var(--nx-warning-border)] rounded-2xl p-3.5 flex items-center gap-2.5 text-xs text-[var(--nx-warning)]"
          role="status"
          data-testid="progress-offline-banner"
        >
          <WifiOff size={16} className="text-[var(--nx-warning)] shrink-0" aria-hidden="true" />
          <span>
            You appear to be offline — any open check-in drafts are saved locally on this device until your connection returns.
          </span>
        </div>
      )}

      {successNotice && (
        <div
          className="nx-inline-feedback is-success"
          role="status"
          data-testid="progress-success-banner"
        >
          <span className="inline-flex items-center gap-2">
            <Check size={16} aria-hidden="true" />
            <span>{successNotice}</span>
          </span>
          <button
            type="button"
            className="button subtle small"
            onClick={() => setSuccessNotice(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div
          className="bg-[var(--nx-sos-soft)] border border-[var(--nx-sos-border)] rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-[var(--nx-sos)]"
          role="alert"
          data-testid="progress-error"
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={16} className="text-[var(--nx-sos)] shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadProgress()}
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--nx-surface)] border border-[var(--nx-sos-border)] font-semibold text-[var(--nx-sos)]"
          >
            Retry
          </button>
        </div>
      )}

      {/* Stage 2: Today Home */}
      <TodayHome
        summary={summary}
        loading={loading}
        weightUnit={weightUnit}
        glucoseUnit={glucoseUnit}
        onToggleWeightUnit={toggleWeightUnit}
        onToggleGlucoseUnit={toggleGlucoseUnit}
        onOpenCheckIn={(step) =>
          openCheckInForDate(summary?.todayDate || offsetDateIso(0), step)
        }
        onQuickWater={(amt) => void handleQuickWater(amt)}
        onOpenPhotos={() =>
          photosAnchorRef.current?.scrollIntoView?.({ behavior: "smooth" })
        }
        onOpenExport={() => setExportOpen(true)}
        waterSaving={waterSaving}
      />

      {/* Stage 3: Trends & Insights */}
      <TrendsSection
        entries={entries}
        summary={summary}
        range={range}
        customFrom={customFrom}
        customTo={customTo}
        onChangeRange={setRange}
        onChangeCustomDates={(f, t) => {
          setCustomFrom(f);
          setCustomTo(t);
        }}
        weightUnit={weightUnit}
        glucoseUnit={glucoseUnit}
        onSelectDate={(d) => openCheckInForDate(d, 1)}
        onGoalsSaved={() => void loadProgress()}
        notify={notify}
      />

      {/* Stage 3: Editable History List + Add Missed Day */}
      <HistorySection
        entries={entries}
        weightUnit={weightUnit}
        glucoseUnit={glucoseUnit}
        onEditDate={(d) => openCheckInForDate(d, 1)}
        onDeleteDate={(d) => void handleDeleteEntry(d)}
        onAddMissedDay={(d) => openCheckInForDate(d, 1)}
      />

      {/* Stage 4: Progress Photos */}
      <div ref={photosAnchorRef}>
        <PhotosSection
          onPhotosChanged={(photoList) => {
            if (Array.isArray(photoList)) {
              setPhotos(photoList);
              setSummary((prev) =>
                prev
                  ? {
                      ...prev,
                      photoLoggedToday: photoList.some(
                        (p) => p.photoDate === prev.todayDate
                      ),
                    }
                  : prev
              );
            }
          }}
          notify={notify}
        />
      </div>

      {/* Stage 5: Export for Doctor PDF Modal */}
      {summary?.goals && (
        <ExportDoctorModal
          isOpen={exportOpen}
          onClose={() => setExportOpen(false)}
          patientName={data?.user?.name}
          defaultFrom={activeFrom}
          defaultTo={activeTo}
          entries={entries}
          summary={summary}
          goals={summary.goals}
          photos={photos}
          weightUnit={weightUnit}
          glucoseUnit={glucoseUnit}
          notify={notify}
        />
      )}

      {/* Stage 2: 5-Step Guided Check-in Modal */}
      <GuidedCheckInModal
        isOpen={checkInOpen}
        initialStep={checkInInitialStep}
        targetDate={checkInDate}
        existingEntry={existingForCheckInDate}
        lastEntry={summary?.latestEntry ?? null}
        weight14dDelta={summary?.weight14dDelta ?? null}
        weightUnit={weightUnit}
        glucoseUnit={glucoseUnit}
        onToggleWeightUnit={toggleWeightUnit}
        onToggleGlucoseUnit={toggleGlucoseUnit}
        onClose={() => setCheckInOpen(false)}
        onSaved={(saved, prevSnapshot) => {
          setCheckInOpen(false);
          setSuccessNotice(`Check-in saved for ${saved.date}.`);
          void loadProgress();
          if (refresh) refresh();
          showUndoToast(saved.date, prevSnapshot, `Check-in saved for ${saved.date}.`);
        }}
      />

      {/* Confirmation Toast with Undo */}
      {undoInfo && (
        <div
          className="fixed bottom-5 right-5 z-50 bg-[var(--nx-anchor)] text-[var(--nx-anchor-ink)] border border-[var(--nx-border)] px-4 py-3 rounded-xl shadow-lg flex items-center gap-3 text-xs"
          role="status"
          data-testid="checkin-undo-toast"
        >
          <span>{undoInfo.label}</span>
          <button
            type="button"
            onClick={() => void handleUndo()}
            className="min-h-[40px] px-3 rounded-lg bg-[var(--nx-accent)] text-white font-bold hover:opacity-90 transition-opacity"
            data-testid="checkin-undo-button"
          >
            Undo
          </button>
          <button
            type="button"
            aria-label="Dismiss undo notice"
            onClick={() => setUndoInfo(null)}
            className="p-1.5 text-white/70 hover:text-white"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
