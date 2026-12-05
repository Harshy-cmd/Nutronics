import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  X,
  Minus,
  Plus,
  Mic,
  MicOff,
  AlertTriangle,
  Check,
  Loader2,
  Droplets,
} from "lucide-react";
import { api } from "../../api";
import {
  SYMPTOM_CHIP_OPTIONS,
  evaluateConcerningCheckIn,
  formatWeightDisplay,
  kgToLb,
  lbToKg,
  mgdlToMmol,
  mmolToMgdl,
  type GlucoseUnit,
  type ProgressEntry,
  type WeightUnit,
} from "./types";

interface DraftState {
  weightKg: string;
  waterMl: string;
  calories: string;
  systolic: string;
  diastolic: string;
  glucoseMgdl: string;
  symptomChips: string[];
  notes: string;
}

const DRAFT_KEY_PREFIX = "nutronics_progress_draft_";

function parseOptNum(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : NaN;
}

export function GuidedCheckInModal({
  isOpen,
  initialStep,
  targetDate,
  existingEntry,
  lastEntry,
  weight14dDelta,
  weightUnit,
  glucoseUnit,
  onToggleWeightUnit,
  onToggleGlucoseUnit,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  initialStep: 1 | 2 | 3 | 4 | 5;
  targetDate: string;
  existingEntry: ProgressEntry | null;
  lastEntry: ProgressEntry | null;
  weight14dDelta: number | null;
  weightUnit: WeightUnit;
  glucoseUnit: GlucoseUnit;
  onToggleWeightUnit: () => void;
  onToggleGlucoseUnit: () => void;
  onClose: () => void;
  onSaved: (saved: ProgressEntry, previousSnapshot: ProgressEntry | null) => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(initialStep);
  const [date, setDate] = useState(targetDate);
  const [weightKg, setWeightKg] = useState("");
  const [waterMl, setWaterMl] = useState("");
  const [calories, setCalories] = useState("");
  const [systolic, setSystolic] = useState("");
  const [diastolic, setDiastolic] = useState("");
  const [glucoseMgdl, setGlucoseMgdl] = useState("");
  const [symptomChips, setSymptomChips] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  const [draftRestored, setDraftRestored] = useState(false);

  const [stepError, setStepError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Voice note state
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<any>(null);

  const speechSupported =
    typeof window !== "undefined" &&
    Boolean(
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    );

  // Initialize from draft or existingEntry or pre-fill weight from lastEntry
  useEffect(() => {
    if (!isOpen) return;
    setStep(initialStep);
    setDate(targetDate);
    setStepError(null);
    setSaveError(null);
    setVoiceError(null);

    const draftKey = `${DRAFT_KEY_PREFIX}${targetDate}`;
    let restored: DraftState | null = null;
    try {
      const raw = localStorage.getItem(draftKey);
      if (raw) restored = JSON.parse(raw) as DraftState;
    } catch {
      restored = null;
    }

    if (restored) {
      setWeightKg(restored.weightKg ?? "");
      setWaterMl(restored.waterMl ?? "");
      setCalories(restored.calories ?? "");
      setSystolic(restored.systolic ?? "");
      setDiastolic(restored.diastolic ?? "");
      setGlucoseMgdl(restored.glucoseMgdl ?? "");
      setSymptomChips(Array.isArray(restored.symptomChips) ? restored.symptomChips : []);
      setNotes(restored.notes ?? "");
      setDraftRestored(true);
    } else {
      const preWeight =
        existingEntry?.weight ?? lastEntry?.weight ?? null;
      setWeightKg(preWeight != null ? String(preWeight) : "");
      setWaterMl(existingEntry?.water != null ? String(existingEntry.water) : "");
      setCalories(existingEntry?.calories != null ? String(existingEntry.calories) : "");
      setSystolic(existingEntry?.systolic != null ? String(existingEntry.systolic) : "");
      setDiastolic(existingEntry?.diastolic != null ? String(existingEntry.diastolic) : "");
      setGlucoseMgdl(existingEntry?.glucose != null ? String(existingEntry.glucose) : "");
      setSymptomChips(existingEntry?.symptomChips || []);
      setNotes(existingEntry?.notes || "");
      setDraftRestored(false);
    }
  }, [isOpen, initialStep, targetDate, existingEntry, lastEntry]);

  // Auto-save draft whenever form fields change while modal is open
  useEffect(() => {
    if (!isOpen) return;
    const draftKey = `${DRAFT_KEY_PREFIX}${date}`;
    const draft: DraftState = {
      weightKg,
      waterMl,
      calories,
      systolic,
      diastolic,
      glucoseMgdl,
      symptomChips,
      notes,
    };
    try {
      localStorage.setItem(draftKey, JSON.stringify(draft));
    } catch {
      // Ignore storage quota errors
    }
  }, [isOpen, date, weightKg, waterMl, calories, systolic, diastolic, glucoseMgdl, symptomChips, notes]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop?.();
      } catch {}
    };
  }, []);

  const parsedValues = useMemo(() => {
    const w = parseOptNum(weightKg);
    const wa = parseOptNum(waterMl);
    const cal = parseOptNum(calories);
    const sys = parseOptNum(systolic);
    const dia = parseOptNum(diastolic);
    const glu = parseOptNum(glucoseMgdl);
    return { w, wa, cal, sys, dia, glu };
  }, [weightKg, waterMl, calories, systolic, diastolic, glucoseMgdl]);

  const safetyCheck = useMemo(
    () =>
      evaluateConcerningCheckIn({
        systolic: Number.isFinite(parsedValues.sys) ? parsedValues.sys : null,
        diastolic: Number.isFinite(parsedValues.dia) ? parsedValues.dia : null,
        glucose: Number.isFinite(parsedValues.glu) ? parsedValues.glu : null,
        symptomChips,
        notes,
      }),
    [parsedValues, symptomChips, notes]
  );

  if (!isOpen) return null;

  const displayedWeight = (() => {
    const n = parseOptNum(weightKg);
    if (n == null || Number.isNaN(n)) return "";
    return weightUnit === "lb" ? String(kgToLb(n)) : String(Number(n.toFixed(1)));
  })();

  const handleWeightInputChange = (val: string) => {
    if (!val.trim()) {
      setWeightKg("");
      return;
    }
    const n = Number(val);
    if (!Number.isFinite(n)) return;
    setWeightKg(weightUnit === "lb" ? String(lbToKg(n)) : val);
  };

  const stepWeightBy = (deltaDisplay: number) => {
    const baseDisplay =
      Number(displayedWeight) || (weightUnit === "lb" ? kgToLb(70) : 70);
    const nextDisplay = Number((baseDisplay + deltaDisplay).toFixed(1));
    const nextKg = weightUnit === "lb" ? lbToKg(nextDisplay) : nextDisplay;
    if (nextKg >= 20 && nextKg <= 350) {
      setWeightKg(String(nextKg));
    }
  };

  const displayedGlucose = (() => {
    const n = parseOptNum(glucoseMgdl);
    if (n == null || Number.isNaN(n)) return "";
    return glucoseUnit === "mmol/L" ? String(mgdlToMmol(n)) : String(Math.round(n));
  })();

  const handleGlucoseInputChange = (val: string) => {
    if (!val.trim()) {
      setGlucoseMgdl("");
      return;
    }
    const n = Number(val);
    if (!Number.isFinite(n)) return;
    setGlucoseMgdl(glucoseUnit === "mmol/L" ? String(mmolToMgdl(n)) : val);
  };

  const validateCurrentStep = (): string | null => {
    if (step === 1) {
      const w = parsedValues.w;
      if (w !== null && (Number.isNaN(w) || w < 20 || w > 350)) {
        return "Weight must be between 20 and 350 kg (44 to 770 lb).";
      }
    } else if (step === 2) {
      const { wa, cal } = parsedValues;
      if (wa !== null && (Number.isNaN(wa) || wa < 0 || wa > 10000)) {
        return "Water must be between 0 and 10,000 ml.";
      }
      if (cal !== null && (Number.isNaN(cal) || cal < 0 || cal > 10000)) {
        return "Calories must be between 0 and 10,000 kcal.";
      }
    } else if (step === 3) {
      const { sys, dia, glu } = parsedValues;
      if ((sys !== null && dia === null) || (sys === null && dia !== null)) {
        return "Enter both systolic (top) and diastolic (bottom) blood pressure numbers, or clear both.";
      }
      if (sys !== null && (Number.isNaN(sys) || sys < 50 || sys > 260)) {
        return "Systolic BP must be between 50 and 260 mmHg.";
      }
      if (dia !== null && (Number.isNaN(dia) || dia < 30 || dia > 160)) {
        return "Diastolic BP must be between 30 and 160 mmHg.";
      }
      if (sys !== null && dia !== null && dia >= sys) {
        return "Bottom number (diastolic) must be lower than top number (systolic).";
      }
      if (glu !== null && (Number.isNaN(glu) || glu < 20 || glu > 600)) {
        return "Fasting glucose must be between 20 and 600 mg/dL (1.1 to 33.3 mmol/L).";
      }
    }
    return null;
  };

  const handleNext = () => {
    const err = validateCurrentStep();
    if (err) {
      setStepError(err);
      return;
    }
    setStepError(null);
    setStep((s) => Math.min(5, s + 1) as 1 | 2 | 3 | 4 | 5);
  };

  const handleSkip = () => {
    setStepError(null);
    setStep((s) => Math.min(5, s + 1) as 1 | 2 | 3 | 4 | 5);
  };

  const toggleChip = (chip: string) => {
    setSymptomChips((prev) =>
      prev.includes(chip) ? prev.filter((c) => c !== chip) : [...prev, chip]
    );
  };

  const toggleVoiceNote = () => {
    if (!speechSupported) return;
    setVoiceError(null);
    if (listening) {
      try {
        recognitionRef.current?.stop?.();
      } catch {}
      setListening(false);
      return;
    }
    try {
      const Ctor =
        (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      const rec = new Ctor();
      rec.lang = "en-IN";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (evt: any) => {
        const transcript = evt?.results?.[0]?.[0]?.transcript || "";
        if (transcript) {
          setNotes((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setVoiceError("Could not capture voice note. Please type below.");
        setListening(false);
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setVoiceError("Voice input could not start. Please type below.");
      setListening(false);
    }
  };

  const handleSave = async () => {
    const err = validateCurrentStep();
    if (err) {
      setStepError(err);
      return;
    }
    setSaving(true);
    setSaveError(null);

    try {
      const payload = {
        weight: parsedValues.w,
        water: parsedValues.wa,
        calories: parsedValues.cal,
        systolic: parsedValues.sys,
        diastolic: parsedValues.dia,
        glucose: parsedValues.glu,
        symptomChips,
        notes: notes.trim(),
      };

      const res = await api<{ entry: ProgressEntry }>(
        `/patient/progress/entries/${date}`,
        {
          method: "PATCH",
          body: JSON.stringify(payload),
        }
      );

      try {
        localStorage.removeItem(`${DRAFT_KEY_PREFIX}${date}`);
        localStorage.removeItem(`${DRAFT_KEY_PREFIX}${targetDate}`);
      } catch {}

      onSaved(res.entry, existingEntry);
    } catch (e: any) {
      // Failed save NEVER discards the user's draft or closes the modal
      setSaveError(e?.message || "Could not save check-in. Your entries are safely preserved.");
    } finally {
      setSaving(false);
    }
  };

  const handleTriggerSos = () => {
    const sosBtn = document.querySelector(
      'button[aria-label="SOS Emergency"]'
    ) as HTMLButtonElement | null;
    if (sosBtn) {
      onClose();
      sosBtn.click();
    }
  };

  const deltaLabel = (() => {
    if (weight14dDelta == null) return null;
    const absVal = Math.abs(weight14dDelta);
    const formatted =
      weightUnit === "lb"
        ? `${kgToLb(absVal)} lb`
        : `${absVal.toFixed(1)} kg`;
    if (weight14dDelta < 0) return `Down ${formatted} from 14 days ago`;
    if (weight14dDelta > 0) return `Up ${formatted} from 14 days ago`;
    return "Steady vs 14 days ago";
  })();

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Guided daily check-in"
      data-testid="guided-checkin-modal"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl w-full max-w-lg overflow-hidden my-auto">
        {/* Top Stepper Header */}
        <div className="px-4 sm:px-6 pt-4 pb-3 border-b border-slate-100 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                step > 1
                  ? (setStepError(null), setStep((s) => (s - 1) as any))
                  : onClose()
              }
              className="min-h-[44px] px-2 -ml-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"
              data-testid="checkin-back-button"
            >
              <ChevronLeft size={16} aria-hidden="true" />
              {step > 1 ? "Back" : "Close"}
            </button>

            <span className="text-xs font-semibold text-slate-500">
              Step {step} of 5
            </span>

            <button
              type="button"
              aria-label="Close check-in"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] rounded-xl text-slate-500 hover:bg-slate-100 flex items-center justify-center"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>

          <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-1.5 bg-[var(--nx-accent)] transition-all"
              style={{ width: `${(step / 5) * 100}%` }}
            />
          </div>

          {draftRestored && (
            <div className="flex items-center justify-between text-[11px] bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] px-3 py-1.5 rounded-lg">
              <span>Unsaved draft restored</span>
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem(`${DRAFT_KEY_PREFIX}${date}`);
                  } catch {}
                  setDraftRestored(false);
                }}
                className="underline font-semibold"
              >
                Dismiss
              </button>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* STEP 1: WEIGHT */}
          {step === 1 && (
            <div className="space-y-4 text-center" data-testid="checkin-step-1">
              <div>
                <h3 className="text-lg font-bold text-[var(--nx-ink)] m-0">
                  What&apos;s your weight today?
                </h3>
                <p className="text-xs text-slate-500 mt-1 mb-0">
                  {lastEntry?.weight != null
                    ? `Last entry: ${formatWeightDisplay(lastEntry.weight, weightUnit)} (${lastEntry.date})`
                    : "Enter your weight or skip this step."}
                </p>
              </div>

              <div className="flex items-center justify-center gap-4 pt-2">
                <button
                  type="button"
                  aria-label="Decrease weight"
                  onClick={() => stepWeightBy(weightUnit === "lb" ? -0.2 : -0.1)}
                  className="w-12 h-12 rounded-full border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700"
                  data-testid="weight-minus-button"
                >
                  <Minus size={18} aria-hidden="true" />
                </button>

                <div className="w-36">
                  <input
                    type="number"
                    step="0.1"
                    inputMode="decimal"
                    aria-label={`Weight in ${weightUnit}`}
                    value={displayedWeight}
                    onChange={(e) => handleWeightInputChange(e.target.value)}
                    placeholder="—"
                    className="w-full text-center text-3xl font-bold text-[var(--nx-ink)] border-b-2 border-slate-200 focus:border-[var(--nx-accent)] focus:outline-none py-1 bg-transparent tabular-nums"
                    data-testid="weight-input"
                  />
                  <div className="mt-1 flex items-center justify-center gap-2">
                    <span className="text-xs text-slate-500 font-medium">{weightUnit}</span>
                    <button
                      type="button"
                      onClick={onToggleWeightUnit}
                      className="text-xs font-semibold text-[var(--nx-accent)] underline min-h-[28px]"
                      data-testid="modal-toggle-weight-unit"
                    >
                      Switch to {weightUnit === "kg" ? "lb" : "kg"}
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Increase weight"
                  onClick={() => stepWeightBy(weightUnit === "lb" ? 0.2 : 0.1)}
                  className="w-12 h-12 rounded-full border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700"
                  data-testid="weight-plus-button"
                >
                  <Plus size={18} aria-hidden="true" />
                </button>
              </div>

              {deltaLabel && (
                <div className="inline-block px-4 py-1.5 rounded-full bg-[var(--nx-accent-soft)] text-[var(--nx-accent)] text-xs font-semibold">
                  {deltaLabel}
                </div>
              )}
            </div>
          )}

          {/* STEP 2: WATER & CALORIES */}
          {step === 2 && (
            <div className="space-y-4" data-testid="checkin-step-2">
              <h3 className="text-lg font-bold text-[var(--nx-ink)] m-0">
                Water &amp; calories
              </h3>

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Water intake (ml)
                  <input
                    type="number"
                    inputMode="numeric"
                    value={waterMl}
                    onChange={(e) => setWaterMl(e.target.value)}
                    placeholder="e.g. 1800"
                    className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm text-slate-800"
                    data-testid="water-input"
                  />
                </label>
                <div className="flex items-center gap-2">
                  {[250, 500].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() =>
                        setWaterMl(String((Number(waterMl) || 0) + amt))
                      }
                      className="min-h-[40px] px-3.5 rounded-full border border-slate-200 bg-[var(--nx-surface-subtle)] hover:bg-[var(--nx-accent-soft)] text-xs font-semibold text-[var(--nx-accent)] inline-flex items-center gap-1"
                    >
                      <Droplets size={13} aria-hidden="true" />
                      +{amt} ml
                    </button>
                  ))}
                </div>
              </div>

              <label className="block text-xs font-semibold text-slate-700">
                Calories (kcal)
                <input
                  type="number"
                  inputMode="numeric"
                  value={calories}
                  onChange={(e) => setCalories(e.target.value)}
                  placeholder="e.g. 1750"
                  className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm text-slate-800"
                  data-testid="calories-input"
                />
              </label>
            </div>
          )}

          {/* STEP 3: BLOOD PRESSURE & GLUCOSE */}
          {step === 3 && (
            <div className="space-y-4" data-testid="checkin-step-3">
              <h3 className="text-lg font-bold text-[var(--nx-ink)] m-0">
                Blood pressure &amp; fasting glucose
              </h3>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-semibold text-slate-700">
                  Systolic BP (top)
                  <input
                    type="number"
                    inputMode="numeric"
                    value={systolic}
                    onChange={(e) => setSystolic(e.target.value)}
                    placeholder="e.g. 122"
                    className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm text-slate-800"
                    data-testid="systolic-input"
                  />
                </label>
                <label className="block text-xs font-semibold text-slate-700">
                  Diastolic BP (bottom)
                  <input
                    type="number"
                    inputMode="numeric"
                    value={diastolic}
                    onChange={(e) => setDiastolic(e.target.value)}
                    placeholder="e.g. 78"
                    className="mt-1 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm text-slate-800"
                    data-testid="diastolic-input"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="checkin-glucose-input" className="text-xs font-semibold text-slate-700">
                    Fasting glucose ({glucoseUnit})
                  </label>
                  <button
                    type="button"
                    onClick={onToggleGlucoseUnit}
                    className="text-xs font-semibold text-[var(--nx-accent)] underline min-h-[32px]"
                    data-testid="modal-toggle-glucose-unit"
                  >
                    Switch to {glucoseUnit === "mg/dL" ? "mmol/L" : "mg/dL"}
                  </button>
                </div>
                <input
                  id="checkin-glucose-input"
                  type="number"
                  step={glucoseUnit === "mmol/L" ? "0.1" : "1"}
                  inputMode="decimal"
                  value={displayedGlucose}
                  onChange={(e) => handleGlucoseInputChange(e.target.value)}
                  placeholder={glucoseUnit === "mmol/L" ? "e.g. 5.4" : "e.g. 98"}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 text-sm text-slate-800"
                  data-testid="glucose-input"
                />
              </div>
            </div>
          )}

          {/* STEP 4: SYMPTOMS & NOTE */}
          {step === 4 && (
            <div className="space-y-4" data-testid="checkin-step-4">
              <h3 className="text-lg font-bold text-[var(--nx-ink)] m-0">
                How are you feeling?
              </h3>

              <div className="flex flex-wrap gap-2" role="group" aria-label="Symptom chips">
                {SYMPTOM_CHIP_OPTIONS.map((chip) => {
                  const selected = symptomChips.includes(chip);
                  return (
                    <button
                      key={chip}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleChip(chip)}
                      className={`min-h-[44px] px-3.5 rounded-xl text-xs font-semibold border transition-colors ${
                        selected
                          ? "bg-[var(--nx-accent)] text-white border-[var(--nx-accent)]"
                          : "bg-white text-slate-700 border-slate-200 hover:border-[var(--nx-accent-border)]"
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="checkin-notes" className="text-xs font-semibold text-slate-700">
                    Note (optional)
                  </label>
                  {speechSupported ? (
                    <button
                      type="button"
                      onClick={toggleVoiceNote}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border ${
                        listening
                          ? "bg-red-50 border-red-200 text-red-700"
                          : "bg-[var(--nx-surface-subtle)] border-slate-200 text-[var(--nx-accent)]"
                      }`}
                    >
                      {listening ? <MicOff size={13} aria-hidden="true" /> : <Mic size={13} aria-hidden="true" />}
                      {listening ? "Stop voice" : "Voice note"}
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400">
                      Voice input unavailable in this browser
                    </span>
                  )}
                </div>
                {voiceError && (
                  <p className="text-xs text-amber-800 m-0">{voiceError}</p>
                )}
                <textarea
                  id="checkin-notes"
                  rows={3}
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add a note about energy, meals, sleep, or symptoms..."
                  className="w-full p-3 rounded-xl border border-slate-200 text-sm text-slate-800 resize-none"
                  data-testid="notes-textarea"
                />
              </div>
            </div>
          )}

          {/* STEP 5: REVIEW & SAVE */}
          {step === 5 && (
            <div className="space-y-4" data-testid="checkin-step-5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h3 className="text-lg font-bold text-[var(--nx-ink)] m-0">
                  Review check-in
                </h3>
                <label className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                  Date
                  <input
                    type="date"
                    value={date}
                    max={new Date().toISOString().slice(0, 10)}
                    onChange={(e) => setDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800"
                    data-testid="checkin-date-input"
                  />
                </label>
              </div>

              <div className="bg-[var(--nx-surface-subtle)] border border-slate-200 rounded-xl p-4 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Weight</span>
                  <strong className="text-slate-800">
                    {parsedValues.w != null && !Number.isNaN(parsedValues.w)
                      ? formatWeightDisplay(parsedValues.w, weightUnit)
                      : "Skipped"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Water</span>
                  <strong className="text-slate-800">
                    {parsedValues.wa != null && !Number.isNaN(parsedValues.wa)
                      ? `${parsedValues.wa} ml`
                      : "Skipped"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Calories</span>
                  <strong className="text-slate-800">
                    {parsedValues.cal != null && !Number.isNaN(parsedValues.cal)
                      ? `${parsedValues.cal} kcal`
                      : "Skipped"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Blood pressure</span>
                  <strong className="text-slate-800">
                    {parsedValues.sys != null && parsedValues.dia != null
                      ? `${parsedValues.sys}/${parsedValues.dia} mmHg`
                      : "Skipped"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Fasting glucose</span>
                  <strong className="text-slate-800">
                    {parsedValues.glu != null && !Number.isNaN(parsedValues.glu)
                      ? glucoseUnit === "mmol/L"
                        ? `${mgdlToMmol(parsedValues.glu)} mmol/L`
                        : `${parsedValues.glu} mg/dL`
                      : "Skipped"}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Symptoms</span>
                  <strong className="text-slate-800">
                    {symptomChips.length > 0 ? symptomChips.join(", ") : "None"}
                  </strong>
                </div>
                {notes.trim() && (
                  <div className="col-span-2">
                    <span className="text-slate-500 block">Notes</span>
                    <span className="text-slate-800">{notes.trim()}</span>
                  </div>
                )}
              </div>

              {/* Calm Concerning Reading / Red-Flag Safety Card */}
              {safetyCheck.concerning && (
                <div
                  className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-2.5"
                  role="alert"
                  data-testid="concerning-safety-card"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle
                      size={18}
                      className="text-amber-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="space-y-1 text-xs text-amber-950">
                      <strong className="block text-sm">
                        Please consider contacting your doctor
                      </strong>
                      <ul className="m-0 pl-4 space-y-0.5">
                        {safetyCheck.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                      <p className="m-0 text-amber-900">
                        You can save this entry for your records and reach out to your care team or use SOS Emergency if you need urgent help.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleTriggerSos}
                    className="min-h-[44px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                    data-testid="safety-sos-shortcut"
                  >
                    <AlertTriangle size={14} aria-hidden="true" />
                    Open SOS Emergency
                  </button>
                </div>
              )}
            </div>
          )}

          {stepError && (
            <p className="text-xs font-semibold text-red-700 m-0" role="alert">
              {stepError}
            </p>
          )}

          {saveError && (
            <p className="text-xs font-semibold text-red-700 m-0" role="alert">
              {saveError}
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 sm:px-6 pb-5 pt-2 flex flex-col gap-2">
          {step < 5 ? (
            <>
              <button
                type="button"
                onClick={handleNext}
                className="w-full min-h-[48px] rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-sm font-semibold transition-colors"
                data-testid="checkin-continue-button"
              >
                Continue
              </button>
              <button
                type="button"
                onClick={handleSkip}
                className="w-full min-h-[40px] rounded-xl text-xs font-semibold text-slate-500 hover:text-slate-800 bg-transparent border-0"
                data-testid="checkin-skip-button"
              >
                Skip this step
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="w-full min-h-[48px] rounded-xl bg-[var(--nx-accent)] hover:bg-[var(--nx-accent-hover)] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              data-testid="checkin-save-button"
            >
              {saving ? (
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
              ) : (
                <Check size={16} aria-hidden="true" />
              )}
              {saving ? "Saving…" : "Save check-in"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
