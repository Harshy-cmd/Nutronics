import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, RefreshCw, ShieldCheck, Sparkles, Utensils } from "lucide-react";
import { api } from "../api";
import { DishPickerSheet, type DishPickerTarget } from "../components/diet/DishPickerSheet";
import { MealCard } from "../components/diet/MealCard";
import { RegeneratePlanModal } from "../components/diet/RegeneratePlanModal";
import { TodayHeroAndProgress } from "../components/diet/TodayHeroAndProgress";
import type { DietDishItem, DietMealSlot, DietPlanResponse } from "../components/diet/types";
import { DISCLAIMER } from "../constants";

export function DietPlan({
  data,
  refresh,
  notify,
}: {
  data: any;
  refresh: () => void;
  notify: (s: string) => void;
}) {
  const [tab, setTab] = useState<"today" | "week">("today");
  const [plan, setPlan] = useState<DietPlanResponse | null>(
    data?.today ? (data as DietPlanResponse) : null
  );
  const [loading, setLoading] = useState(!data?.today);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<number | null>(null);
  const [togglingSlot, setTogglingSlot] = useState<string | null>(null);
  const [regenOpen, setRegenOpen] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);
  const [pickerTarget, setPickerTarget] = useState<DishPickerTarget | null>(null);
  const [pickerBusy, setPickerBusy] = useState(false);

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
      notify(eaten ? `${slot} marked as eaten` : `${slot} marked as upcoming`);
      refresh();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setTogglingSlot(null);
    }
  };

  const handleRemoveDish = async (dish: DietDishItem) => {
    setBusyItemId(dish.itemId);
    try {
      const res = await api(`/patient/diet/items/${dish.itemId}`, { method: "DELETE" });
      if (res?.diet) setPlan(res.diet);
      notify(`Removed ${dish.name}`);
      refresh();
    } catch (e) {
      notify((e as Error).message);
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
      notify(`Added ${foodIds.length} ${foodIds.length === 1 ? "dish" : "dishes"} to ${slot}`);
      refresh();
    } catch (e) {
      notify((e as Error).message);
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
      notify("Dish swapped");
      refresh();
    } catch (e) {
      notify((e as Error).message);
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
        <div className="diet-loading-card" role="status" aria-live="polite">
          Loading your personalized diet plan…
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
          <h1 className="diet-page-title">{tab === "today" ? "Today's plan" : "This week"}</h1>
        </div>
        <div className="diet-header-controls">
          <div className="diet-tab-pills" role="tablist" aria-label="Diet plan view">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "today"}
              className={`diet-tab-pill ${tab === "today" ? "active" : ""}`}
              onClick={() => setTab("today")}
            >
              Today
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "week"}
              className={`diet-tab-pill ${tab === "week" ? "active" : ""}`}
              onClick={() => setTab("week")}
            >
              This week
            </button>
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

      {plan && !plan.onboardingComplete ? (
        <section className="diet-empty-onboarding" aria-label="Health profile required">
          <div className="diet-empty-icon" aria-hidden="true">
            <Utensils size={26} />
          </div>
          <h2>Complete your health profile first</h2>
          <p>
            {plan.missingProfileHint ||
              "Add your health conditions, allergies, or medications in Profile & settings so Nutronics can build a tailored meal plan."}
          </p>
          <Link to="/patient/profile" className="button primary">
            Complete health profile
          </Link>
        </section>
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
          ) : (
            <section className="diet-state-panel empty-state-card" aria-label="This week view">
              <Utensils size={26} aria-hidden="true" />
              <b>This week grid is coming in Stage 5</b>
              <p>Today's plan is ready; Stage 5 will add the full 7-day calendar grid and meal editor.</p>
            </section>
          )}
        </>
      )}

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
