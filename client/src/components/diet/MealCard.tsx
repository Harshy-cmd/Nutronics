import { useId, useState } from "react";
import { AlertTriangle, Check, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { DishPhotoTile } from "./DishPhotoTile";
import type { DietDishItem, DietMealSlot } from "./types";

function formatMetric(value: number, unit: string): string {
  return `${Math.round(value * 10) / 10}${unit}`;
}

export function MealCard({
  meal,
  showTimeRail = true,
  defaultExpanded = false,
  busyItemId,
  togglingSlot,
  onAddDishes,
  onSwapDish,
  onRemoveDish,
  onToggleEaten,
}: {
  meal: DietMealSlot;
  showTimeRail?: boolean;
  defaultExpanded?: boolean;
  busyItemId?: number | null;
  togglingSlot?: string | null;
  onAddDishes: (meal: DietMealSlot) => void;
  onSwapDish: (meal: DietMealSlot, dish: DietDishItem) => void;
  onRemoveDish: (dish: DietDishItem) => void;
  onToggleEaten?: (day: number, slot: string, eaten: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const breakdownId = useId();
  const dishCountLabel = `${meal.dishes.length} ${meal.dishes.length === 1 ? "dish" : "dishes"} · ${Math.round(meal.totals.calories)} kcal`;

  return (
    <div className={showTimeRail ? "diet-timeline-row" : "diet-single-meal-wrap"}>
      {showTimeRail && (
        <div className="diet-time-rail">
          <span>{meal.timeLabel}</span>
        </div>
      )}

      <article className="diet-meal-card" aria-label={`${meal.slot} meal`}>
        <div className="diet-meal-head">
          <div className="diet-meal-title-group">
            <h3>{meal.slot}</h3>
            {meal.eaten && (
              <span className="diet-eaten-badge">
                <Check size={13} aria-hidden="true" /> Eaten
              </span>
            )}
          </div>
          <div className="diet-meal-head-actions">
            {onToggleEaten && meal.dishes.length > 0 && (
              <button
                type="button"
                className={`diet-eaten-toggle ${meal.eaten ? "is-eaten" : ""}`}
                disabled={togglingSlot === `${meal.day}:${meal.slot}`}
                onClick={() => onToggleEaten(meal.day, meal.slot, !meal.eaten)}
              >
                {meal.eaten ? "Marked eaten" : "Mark eaten"}
              </button>
            )}
            <span className="diet-pill-mint">{dishCountLabel}</span>
          </div>
        </div>

        <div className="diet-dish-chips">
          {meal.dishes.map((dish) => {
            const topWarning = dish.warnings[0] || null;
            return (
              <div className="diet-dish-chip" key={dish.itemId}>
                <DishPhotoTile
                  imageUrl={dish.imageUrl}
                  alt={dish.imageAlt}
                  seed={dish.foodId}
                  size="sm"
                />
                <div className="diet-dish-chip-meta">
                  <div className="diet-dish-chip-title-row">
                    <b>
                      {dish.name}
                      {dish.quantity !== 1 ? ` ×${dish.quantity}` : ""}
                    </b>
                    {dish.status === "VERIFIED" && (
                      <span className="diet-chip-reviewed" title={dish.doctor ? `Reviewed by ${dish.doctor}` : "Clinician reviewed"}>
                        <ShieldCheck size={12} aria-hidden="true" /> Reviewed
                      </span>
                    )}
                    {topWarning && (
                      <span
                        className={`diet-chip-warning ${topWarning.severity}`}
                        title={dish.warnings.map((w) => w.reason).join(" · ")}
                      >
                        <AlertTriangle size={12} aria-hidden="true" /> {topWarning.label}
                      </span>
                    )}
                  </div>
                  <small>{Math.round(dish.calories)} kcal</small>
                </div>
                <div className="diet-dish-chip-actions">
                  <button
                    type="button"
                    className="diet-icon-btn"
                    onClick={() => onSwapDish(meal, dish)}
                    aria-label={`Swap ${dish.name}`}
                    title={`Swap ${dish.name}`}
                    disabled={busyItemId === dish.itemId}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="diet-icon-btn danger"
                    onClick={() => onRemoveDish(dish)}
                    aria-label={`Remove ${dish.name}`}
                    title={`Remove ${dish.name}`}
                    disabled={busyItemId === dish.itemId}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            className="diet-add-dish-btn"
            onClick={() => onAddDishes(meal)}
          >
            <Plus size={15} aria-hidden="true" /> Add dish
          </button>
        </div>

        <div className="diet-totals-strip" aria-label={`${meal.slot} combined totals`}>
          <div className="diet-total-cell">
            <b>{formatMetric(meal.totals.proteinG, "g")}</b>
            <small>Protein</small>
          </div>
          <div className="diet-total-cell">
            <b>{formatMetric(meal.totals.carbsG, "g")}</b>
            <small>Carbs</small>
          </div>
          <div className="diet-total-cell">
            <b>{formatMetric(meal.totals.fatG, "g")}</b>
            <small>Fat</small>
          </div>
          <div className="diet-total-cell">
            <b>
              {meal.totals.sodiumMg !== null
                ? formatMetric(meal.totals.sodiumMg, "mg")
                : meal.totals.sodiumExcludesSalt
                  ? "—"
                  : "0mg"}
            </b>
            <small>Sodium{meal.totals.sodiumExcludesSalt ? " (excl. salt)" : ""}</small>
          </div>
          <div className="diet-total-cell">
            <b>{formatMetric(meal.totals.sugarG, "g")}</b>
            <small>Sugar</small>
          </div>
        </div>

        <div className="diet-breakdown-controls">
          <button
            type="button"
            className="diet-breakdown-toggle"
            aria-expanded={expanded}
            aria-controls={breakdownId}
            onClick={() => setExpanded((prev) => !prev)}
            disabled={meal.dishes.length === 0}
          >
            {expanded ? "Hide item breakdown" : "View item breakdown"}
          </button>
        </div>

        {expanded && meal.dishes.length > 0 && (
          <div className="diet-breakdown-wrap" id={breakdownId}>
            <div className="diet-breakdown-caption">Item breakdown</div>
            <div className="diet-breakdown-scroll">
              <table className="diet-breakdown-table">
                <thead>
                  <tr>
                    <th scope="col">Dish</th>
                    <th scope="col">Kcal</th>
                    <th scope="col">Protein</th>
                    <th scope="col">Carbs</th>
                    <th scope="col">Fat</th>
                    <th scope="col">Sodium</th>
                    <th scope="col">Sugar</th>
                  </tr>
                </thead>
                <tbody>
                  {meal.dishes.map((dish) => (
                    <tr key={dish.itemId}>
                      <td>
                        <span className="diet-table-dish-name">
                          {dish.name} · {dish.servingSize}
                          {dish.quantity !== 1 ? ` (×${dish.quantity})` : ""}
                        </span>
                      </td>
                      <td>{Math.round(dish.calories)}</td>
                      <td>{formatMetric(dish.proteinG, "g")}</td>
                      <td>{formatMetric(dish.carbsG, "g")}</td>
                      <td>{formatMetric(dish.fatG, "g")}</td>
                      <td>{dish.sodiumMg !== null ? formatMetric(dish.sodiumMg, "mg") : "—"}</td>
                      <td>{formatMetric(dish.sugarG, "g")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </article>
    </div>
  );
}
