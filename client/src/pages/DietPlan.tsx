import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertCircle, Check, RefreshCw, RotateCcw, ShieldCheck, Sparkles, Utensils } from "lucide-react";
import { api } from "../api";
import { DishPickerSheet, type DishPickerTarget } from "../components/diet/DishPickerSheet";
import { MealCard } from "../components/diet/MealCard";
import { RegeneratePlanModal } from "../components/diet/RegeneratePlanModal";
import { TodayHeroAndProgress } from "../components/diet/TodayHeroAndProgress";
import { WeekGridView, getWeekDayDates } from "../components/diet/WeekGridView";
import { WeekMealDetailModal } from "../components/diet/WeekMealDetailModal";
import type { DietDishItem, DietMealSlot, DietPlanResponse } from "../components/diet/types";
import { DISCLAIMER } from "../constants";
import { AnimatedContent, BlurText, ClickSpark } from "@/components/motion";

export function DietPlan({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const prefersReduced = useReducedMotion();
  const [tab, setTab] = useState<"today" | "week">("today");
  const [plan, setPlan] = useState<DietPlanResponse | null>(
    data?.today ? (data as DietPlanResponse) : null
  );
  const [loading, setLoading] = useState(!data?.today);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    kind: "success" | "error";
    text: string;
    undoLabel?: string;
    onUndo?: () => void;
  } | null>(null);
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [togglingSlot, setTogglingSlot] = useState<string | null>(null);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<DishPickerTarget | null>(null);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [selectedWeekCell, setSelectedWeekCell] = useState<{ day: number; slot: string } | null>(null);

  const selectedWeekMeal = useMemo(() => {
    if (!plan || !selectedWeekCell) return null;
    const foundDay = plan.days?.find((d) => d.day === selectedWeekCell.day);
    return foundDay?.meals.find((m) => m.slot === selectedWeekCell.slot) || null;
  }, [plan, selectedWeekCell]);

  const selectedWeekDayLabel = useMemo(() => {
    if (!plan || !selectedWeekCell) return "";
    const dates = getWeekDayDates(plan.todayDayIndex);
    const info = dates[selectedWeekCell.day];
    return info ? `${info.dayName} · ${info.dateLabel}` : `Day ${selectedWeekCell.day + 1}`;
  }, [plan, selectedWeekCell]);

  useEffect(() => {
    if (data?.today) {
      setPlan(data as DietPlanResponse);
      setLoading(false);
      setLoadError(null);
    }
  }, [data]);

  const reloadPlan = async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const fresh = (await api("/patient/diet")) as DietPlanResponse;
      setPlan(fresh);
      refresh();
    } catch (e) {
      setLoadError((e as Error).message || "Unable to load your diet plan.");
    } finally {
      setLoading(false);
    }
  };

  const handleToggleEaten = async (day: number, slot: string, eaten: boolean) => {
    const key = `${day}:${slot}`;
    setTogglingSlot(key);
    try {
      const res = await api(`/patient/diet/slots/${day}/${encodeURIComponent(slot)}/eaten`, {
        method: "PATCH",
        body: JSON.stringify({ eaten }),
      });
      if (res?.diet) setPlan(res.diet);
      const msg = eaten ? `${slot} marked as eaten` : `${slot} marked as upcoming`;
      setActionFeedback({
        kind: "success",
        text: msg,
        undoLabel: "Undo",
        onUndo: () => {
          void handleToggleEaten(day, slot, !eaten);
        },
      });
      notify(msg);
      refresh();
    } catch (e) {
      const msg = (e as Error).message;
      setActionFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setTogglingSlot(null);
    }
  };

  const handleRemoveDish = async (dish: DietDishItem) => {
    setBusyItemId(dish.itemId);
    try {
      const res = await api(`/patient/diet/items/${dish.itemId}`, { method: "DELETE" });
      if (res?.diet) setPlan(res.diet);
      const msg = `Removed ${dish.name}`;
      setActionFeedback({ kind: "success", text: msg });
      notify(msg);
      refresh();
    } catch (e) {
      const msg = (e as Error).message;
      setActionFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setBusyItemId(null);
    }
  };

  const handleAddDishes = (meal: DietMealSlot) => {
    setPickerTarget({ mode: "add", meal });
  };

  const handleSwapDish = (meal: DietMealSlot, dish: DietDishItem) => {
    setPickerTarget({ mode: "swap", meal, swapDish: dish });
  };

  const handleConfirmAdd = async (day: number, slot: string, foodIds: string[]) => {
    setPickerBusy(true);
    try {
      const res = await api("/patient/diet/items", {
        method: "POST",
        body: JSON.stringify({
          day,
          slot,
          items: foodIds.map((foodId) => ({ foodId, quantity: 1 })),
        }),
      });
      if (res?.diet) setPlan(res.diet);
      setPickerTarget(null);
      const msg = `Added ${foodIds.length} ${foodIds.length === 1 ? "dish" : "dishes"} to ${slot}`;
      setActionFeedback({ kind: "success", text: msg });
      notify(msg);
      refresh();
    } catch (e) {
      const msg = (e as Error).message;
      setActionFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setPickerBusy(false);
    }
  };

  const handleConfirmSwap = async (itemId: number, foodId: string) => {
    setPickerBusy(true);
    try {
      const res = await api("/patient/diet/swap", {
        method: "POST",
        body: JSON.stringify({ itemId, foodId }),
      });
      if (res?.diet) setPlan(res.diet);
      setPickerTarget(null);
      setActionFeedback({ kind: "success", text: "Dish swapped" });
      notify("Dish swapped");
      refresh();
    } catch (e) {
      const msg = (e as Error).message;
      setActionFeedback({ kind: "error", text: msg });
      notify(msg);
    } finally {
      setPickerBusy(false);
    }
  };

  const handleRegenerateConfirm = async () => {
    setRegenError(null);
    setRegenBusy(true);
    try {
      const res = await api("/patient/diet/generate", { method: "POST" });
      if (res?.diet) setPlan(res.diet);
      setRegenOpen(false);
      setActionFeedback({ kind: "success", text: "Generated new 7-day draft plan" });
      notify("Generated new 7-day draft plan");
      refresh();
    } catch (e) {
      setRegenError((e as Error).message || "Could not generate a plan right now.");
    } finally {
      setRegenBusy(false);
    }
  };

  if (loading && !plan) {
    return (
      <div className="diet-page">
        <div
          className="space-y-4"
          role="status"
          aria-live="polite"
          data-testid="diet-skeleton"
        >
          <span className="sr-only">Loading your personalized diet plan…</span>
          <div className="nx-skeleton-panel">
            <div className="nx-skeleton-block h-8 w-44" />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="nx-skeleton-block h-36 w-full" />
              <div className="nx-skeleton-block h-36 w-full" />
            </div>
          </div>
          {[0, 1, 2].map((i) => (
            <div className="nx-skeleton-panel" key={i}>
              <div className="nx-skeleton-block h-5 w-40" />
              <div className="nx-skeleton-block h-12 w-full" />
            </div>
          ))}
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  if (loadError && !plan) {
    return (
      <div className="diet-page">
        <div className="empty-state-card diet-state-panel" role="alert">
          <AlertCircle size={28} aria-hidden="true" />
          <b>Could not load your diet plan</b>
          <p>{loadError}</p>
          <button type="button" className="button primary" onClick={reloadPlan}>
            <RefreshCw size={15} aria-hidden="true" /> Retry
          </button>
        </div>
        <p className="disclaimer">{DISCLAIMER}</p>
      </div>
    );
  }

  const todayMeals = plan?.today?.meals || [];
  const review = plan?.plan;
  const isReviewed = review?.reviewStatus === "REVIEWED" && Boolean(review.clinicianName);

  return (
    <div className="diet-page">
      <header className="diet-header">
        <div>
          <div className="nx-patient-eyebrow mb-1">02 · CLINICIAN-REVIEWED MEALS</div>
          <BlurText
            as="h1"
            key={tab}
            text={tab === "today" ? "Today's plan" : "This week"}
            className="diet-page-title nx-patient-serif"
          />
        </div>
        <div className="diet-header-controls">
          <div className="diet-tab-pills" role="tablist" aria-label="Diet plan view">
            {(["today", "week"] as const).map((t) => {
              const active = tab === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`diet-tab-pill relative ${active ? "active" : ""}`}
                  onClick={() => setTab(t)}
                >
                  {active && (
                    <motion.span
                      layoutId="diet-tab-pill"
                      className="absolute inset-0 rounded-full"
                      style={{ backgroundColor: "var(--nx-wine-bright)", zIndex: -1 }}
                      transition={
                        prefersReduced ? { duration: 0 } : { type: "spring", stiffness: 360, damping: 30 }
                      }
                    />
                  )}
                  <span>{t === "today" ? "Today" : "This week"}</span>
                </button>
              );
            })}
          </div>
          {plan?.onboardingComplete && (
            <button
              type="button"
              className="button outline diet-regen-btn"
              onClick={() => {
                setRegenError(null);
                setRegenOpen(true);
              }}
            >
              <Sparkles size={15} aria-hidden="true" /> Regenerate plan
            </button>
          )}
        </div>
      </header>

      <AnimatePresence>
        {actionFeedback && (
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
            className={`nx-inline-feedback ${actionFeedback.kind === "error" ? "is-error" : "is-success"}`}
            role={actionFeedback.kind === "error" ? "alert" : "status"}
            data-testid="diet-feedback"
          >
            <span className="inline-flex items-center gap-2">
              {actionFeedback.kind === "error" ? (
                <AlertCircle size={16} aria-hidden="true" />
              ) : (
                <Check size={16} aria-hidden="true" />
              )}
              <span>{actionFeedback.text}</span>
            </span>
            <div className="flex items-center gap-2">
              {actionFeedback.onUndo && (
                <button
                  type="button"
                  className="button outline small inline-flex items-center gap-1"
                  onClick={actionFeedback.onUndo}
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  {actionFeedback.undoLabel ?? "Undo"}
                </button>
              )}
              <button
                type="button"
                className="button subtle small"
                onClick={() => setActionFeedback(null)}
              >
                Dismiss
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {plan && !plan.onboardingComplete ? (
        <AnimatedContent direction="vertical" distance={12} duration={0.25}>
          <section className="diet-empty-onboarding" aria-label="Health profile required">
            <div className="diet-empty-icon" aria-hidden="true">
              <Utensils size={26} />
            </div>
            <h2>Complete your health profile first</h2>
            <p>
              {plan.missingProfileHint ||
                "Add your health conditions, allergies, or medications in Profile & settings so Nutronics can build a tailored meal plan."}
            </p>
            <ClickSpark>
              <Link to="/patient/profile" className="button primary">
                Complete health profile
              </Link>
            </ClickSpark>
          </section>
        </AnimatedContent>
      ) : (
        <>
          <div
            className={`diet-review-banner ${isReviewed ? "is-reviewed" : "is-awaiting"}`}
            role="status"
          >
            <ShieldCheck size={16} aria-hidden="true" />
            {isReviewed ? (
              <span>
                <strong>Clinician reviewed</strong> Built for your condition and medication · 7-day plan reviewed by{" "}
                {review?.clinicianName}
              </span>
            ) : (
              <span>
                <strong>Awaiting clinician review</strong> Built for your health profile · 7-day draft pending
                clinician review
              </span>
            )}
          </div>

          {tab === "today" && plan ? (
            <>
              <TodayHeroAndProgress
                meals={todayMeals}
                upNextSlot={plan.today.upNextSlot}
                consumedTotals={plan.today.consumedTotals}
                plannedTotals={plan.today.totals}
                targets={plan.targets}
                togglingSlot={togglingSlot}
                onToggleEaten={handleToggleEaten}
              />

              <section className="diet-timeline" aria-label="Today's meals timeline">
                {todayMeals.length > 0 ? (
                  todayMeals.map((meal) => (
                    <MealCard
                      key={`${meal.day}-${meal.slot}`}
                      meal={meal}
                      defaultExpanded={meal.slot === "Breakfast"}
                      busyItemId={busyItemId}
                      togglingSlot={togglingSlot}
                      onAddDishes={handleAddDishes}
                      onSwapDish={handleSwapDish}
                      onRemoveDish={handleRemoveDish}
                      onToggleEaten={handleToggleEaten}
                    />
                  ))
                ) : (
                  <div className="empty-state-card diet-state-panel">
                    <Utensils size={28} aria-hidden="true" />
                    <b>No meals scheduled for today yet.</b>
                    <p>Use Regenerate plan to build a 7-day plan from verified IFCT dishes.</p>
                  </div>
                )}
              </section>
            </>
          ) : plan ? (
            <WeekGridView
              days={plan.days || []}
              todayDayIndex={plan.todayDayIndex ?? 0}
              selectedCell={selectedWeekCell}
              onSelectMeal={(meal) => setSelectedWeekCell({ day: meal.day, slot: meal.slot })}
            />
          ) : null}
        </>
      )}

      <WeekMealDetailModal
        meal={selectedWeekMeal}
        dayLabel={selectedWeekDayLabel}
        busyItemId={busyItemId}
        togglingSlot={togglingSlot}
        pausedForPicker={Boolean(pickerTarget)}
        onAddDishes={handleAddDishes}
        onSwapDish={handleSwapDish}
        onRemoveDish={handleRemoveDish}
        onToggleEaten={handleToggleEaten}
        onClose={() => setSelectedWeekCell(null)}
      />

      <RegeneratePlanModal
        open={regenOpen}
        busy={regenBusy}
        error={regenError}
        onConfirm={handleRegenerateConfirm}
        onClose={() => setRegenOpen(false)}
      />

      <DishPickerSheet
        target={pickerTarget}
        busy={pickerBusy}
        onConfirmAdd={handleConfirmAdd}
        onConfirmSwap={handleConfirmSwap}
        onClose={() => setPickerTarget(null)}
      />

      <p className="disclaimer">{DISCLAIMER}</p>
    </div>
  );
}
