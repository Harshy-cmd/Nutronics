import { Check } from "lucide-react";
import { DishPhotoTile } from "./DishPhotoTile";
import type { DietMealSlot, DietPlanResponse, NutritionTotals } from "./types";
import { ClickSpark } from "@/components/motion";

function pct(value: number, max: number): number {
  if (!Number.isFinite(max) || max <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((value / max) * 100)));
}

export function TodayHeroAndProgress({
  meals,
  upNextSlot,
  consumedTotals,
  plannedTotals,
  targets,
  togglingSlot,
  onToggleEaten,
}: {
  meals: DietMealSlot[];
  upNextSlot: string | null;
  consumedTotals: NutritionTotals;
  plannedTotals: NutritionTotals;
  targets: DietPlanResponse["targets"];
  togglingSlot: string | null;
  onToggleEaten: (day: number, slot: string, eaten: boolean) => void;
}) {
  const heroMeal =
    meals.find((m) => m.slot === upNextSlot) ||
    meals.find((m) => !m.eaten && m.dishes.length > 0) ||
    meals[0] ||
    null;

  const firstDish = heroMeal?.dishes[0] || null;
  const allEaten = meals.length > 0 && meals.every((m) => m.eaten || m.dishes.length === 0);
  const sodiumConsumed = consumedTotals.sodiumMg ?? 0;

  const bars = [
    {
      key: "calories",
      label: "Calories",
      value: Math.round(consumedTotals.calories),
      max: targets.calories,
      display: `${Math.round(consumedTotals.calories).toLocaleString()} / ${targets.calories.toLocaleString()}`,
    },
    {
      key: "protein",
      label: "Protein",
      value: Math.round(consumedTotals.proteinG),
      max: targets.proteinG,
      display: `${Math.round(consumedTotals.proteinG)} g`,
    },
    {
      key: "sodium",
      label: "Sodium",
      value: Math.round(sodiumConsumed),
      max: targets.sodiumMg,
      display:
        consumedTotals.sodiumMg === null && consumedTotals.sodiumExcludesSalt
          ? "Salt excluded"
          : `${Math.round(sodiumConsumed)} mg`,
    },
    {
      key: "sugar",
      label: "Sugar",
      value: Math.round(consumedTotals.sugarG),
      max: targets.sugarG,
      display: `${Math.round(consumedTotals.sugarG)} g`,
    },
  ];

  return (
    <section className="diet-top-grid" aria-label="Today meal summary">
      <div className="diet-hero-card">
        {heroMeal ? (
          <>
            <DishPhotoTile
              imageUrl={firstDish?.imageUrl}
              alt={firstDish?.imageAlt || `${heroMeal.slot} meal`}
              seed={firstDish?.foodId || heroMeal.slot}
              size="lg"
            />
            <div className="diet-hero-body">
              <span className="diet-pill-mint">
                {allEaten
                  ? `Completed · ${heroMeal.timeLabel}`
                  : `Up next · ${heroMeal.timeLabel}`}
              </span>
              <h2>{heroMeal.slot}</h2>
              <p className="diet-hero-summary">{heroMeal.dishSummary}</p>
              <p className="diet-hero-meta">
                {Math.round(heroMeal.totals.calories)} kcal · {Math.round(heroMeal.totals.proteinG)}g protein
              </p>
              <ClickSpark>
                <button
                  type="button"
                  className={`button ${heroMeal.eaten ? "outline" : "primary"} diet-hero-cta`}
                  disabled={togglingSlot === `${heroMeal.day}:${heroMeal.slot}` || heroMeal.dishes.length === 0}
                  onClick={() => onToggleEaten(heroMeal.day, heroMeal.slot, !heroMeal.eaten)}
                >
                  {heroMeal.eaten ? (
                    <>
                      <Check size={16} aria-hidden="true" />
                      {heroMeal.slot} eaten (undo)
                    </>
                  ) : (
                    `Mark ${heroMeal.slot.toLowerCase()} as eaten`
                  )}
                </button>
              </ClickSpark>
            </div>
          </>
        ) : (
          <div className="diet-hero-body">
            <h2>No meals scheduled today</h2>
            <p className="diet-hero-meta">Add dishes or generate a personalized 7-day plan below.</p>
          </div>
        )}
      </div>

      <div className="diet-progress-card">
        <div className="diet-progress-head">
          <h2>Today so far</h2>
          <span className="diet-planned-note">
            Planned {Math.round(plannedTotals.calories).toLocaleString()} kcal
          </span>
        </div>
        <div className="diet-progress-list">
          {bars.map((bar) => {
            const fillPct = pct(bar.value, bar.max);
            const overLimit = bar.key === "sodium" || bar.key === "sugar" ? bar.value > bar.max : false;
            return (
              <div className="diet-progress-item" key={bar.key}>
                <div className="diet-progress-label-row">
                  <span>{bar.label}</span>
                  <b>{bar.display}</b>
                </div>
                <div
                  className="diet-progress-track"
                  role="progressbar"
                  aria-label={`${bar.label} progress`}
                  aria-valuenow={bar.value}
                  aria-valuemin={0}
                  aria-valuemax={bar.max}
                >
                  <div
                    className={`diet-progress-fill ${overLimit ? "warn" : ""}`}
                    style={{ width: `${fillPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
