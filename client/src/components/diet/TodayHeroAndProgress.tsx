import { Check } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { DishPhotoTile } from "./DishPhotoTile";
import type { DietMealSlot, DietPlanResponse, NutritionTotals } from "./types";
import { ClickSpark, CountUp, MagicBento } from "@/components/motion";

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
  const prefersReduced = useReducedMotion();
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
    <section className="w-full" aria-label="Today meal summary">
      <MagicBento
        columns={2}
        rowHeight={220}
        gap={16}
        radius={18}
        enableBorderGlow
        enableSpotlight
        spotlightRadius={300}
        clickEffect
        textAutoHide={false}
        items={[
          {
            id: "diet-hero",
            title: heroMeal ? heroMeal.slot : "No meals scheduled today",
            content: (
              <div className="diet-hero-card !border-0 !bg-transparent !p-0 !shadow-none">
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
            ),
          },
          {
            id: "diet-progress",
            title: "Today so far",
            content: (
              <div className="diet-progress-card !border-0 !bg-transparent !p-0 !shadow-none">
                <div className="diet-progress-head">
                  <h2 className="nx-patient-serif">Today so far</h2>
                  <span className="diet-planned-note nx-patient-mono">
                    Planned <CountUp to={Math.round(plannedTotals.calories)} /> kcal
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
                          <b className="nx-patient-mono">{bar.display}</b>
                        </div>
                        <div
                          className="diet-progress-track"
                          role="progressbar"
                          aria-label={`${bar.label} progress`}
                          aria-valuenow={bar.value}
                          aria-valuemin={0}
                          aria-valuemax={bar.max}
                        >
                          <motion.div
                            className={`diet-progress-fill ${overLimit ? "warn" : ""}`}
                            initial={prefersReduced ? false : { scaleX: 0 }}
                            animate={{ scaleX: fillPct / 100 }}
                            transition={prefersReduced ? { duration: 0 } : { duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                            style={{ width: "100%", transformOrigin: "left center" }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ),
          },
        ]}
      />
    </section>
  );
}
