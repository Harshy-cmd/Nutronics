import { DishPhotoTile } from "./DishPhotoTile";
import type { DietDayPlan, DietMealSlot } from "./types";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

export function getWeekDayDates(todayDayIndex: number, baseDate = new Date()): Array<{ dayName: string; dateLabel: string }> {
  return DAY_NAMES.map((dayName, idx) => {
    const dt = new Date(baseDate);
    dt.setDate(baseDate.getDate() + (idx - todayDayIndex));
    return {
      dayName,
      dateLabel: `${dt.getDate()} ${MONTHS[dt.getMonth()]}`,
    };
  });
}

export function WeekGridView({
  days,
  todayDayIndex,
  selectedCell,
  onSelectMeal,
}: {
  days: DietDayPlan[];
  todayDayIndex: number;
  selectedCell: { day: number; slot: string } | null;
  onSelectMeal: (meal: DietMealSlot) => void;
}) {
  const dayDates = getWeekDayDates(todayDayIndex);
  const slotNames = days[0]?.meals.map((m) => m.slot) || ["Breakfast", "Lunch", "Dinner"];

  return (
    <section className="diet-week-section" aria-label="7-day meal plan grid">
      <div className="diet-week-scroll">
        <div className="diet-week-grid" role="grid" aria-label="Weekly diet plan">
          {/* Header Row */}
          <div className="diet-week-corner" role="columnheader" aria-label="Meal slot" />
          {days.map((dayPlan, idx) => {
            const isToday = dayPlan.day === todayDayIndex;
            const info = dayDates[idx] || { dayName: DAY_NAMES[idx] || `Day ${idx + 1}`, dateLabel: "" };
            return (
              <div
                key={dayPlan.day}
                role="columnheader"
                className={`diet-week-day-head ${isToday ? "is-today" : ""}`}
                aria-current={isToday ? "date" : undefined}
              >
                <b>{info.dayName}</b>
                <small>{info.dateLabel}</small>
              </div>
            );
          })}

          {/* Meal Rows */}
          {slotNames.map((slotName) => (
            <div className="diet-week-row-contents" role="row" key={slotName}>
              <div className="diet-week-slot-label" role="rowheader">
                {slotName}
              </div>
              {days.map((dayPlan) => {
                const meal = dayPlan.meals.find((m) => m.slot === slotName);
                const isToday = dayPlan.day === todayDayIndex;
                const isSelected =
                  selectedCell?.day === dayPlan.day && selectedCell?.slot === slotName;
                const firstDish = meal?.dishes[0] || null;
                const info = dayDates[dayPlan.day] || { dayName: `Day ${dayPlan.day + 1}`, dateLabel: "" };

                if (!meal) {
                  return <div key={`${dayPlan.day}-${slotName}`} className="diet-week-cell-empty" />;
                }

                return (
                  <button
                    key={`${dayPlan.day}-${slotName}`}
                    type="button"
                    className={`diet-week-cell ${isToday ? "is-today" : ""} ${isSelected ? "is-selected" : ""}`}
                    onClick={() => onSelectMeal(meal)}
                    aria-label={`${info.dayName} ${info.dateLabel} ${slotName}: ${meal.dishSummary}, ${Math.round(meal.totals.calories)} kcal`}
                  >
                    <DishPhotoTile
                      imageUrl={firstDish?.imageUrl}
                      alt={firstDish?.imageAlt || `${slotName} meal`}
                      seed={firstDish?.foodId || `${dayPlan.day}-${slotName}`}
                      size="grid"
                    />
                    <span className="diet-week-cell-summary">{meal.dishSummary}</span>
                    <small className="diet-week-cell-kcal">
                      {Math.round(meal.totals.calories).toLocaleString()} kcal
                    </small>
                  </button>
                );
              })}
            </div>
          ))}

          {/* Day Total Row */}
          <div className="diet-week-total-label" role="rowheader">
            Day total
          </div>
          {days.map((dayPlan) => (
            <div key={`total-${dayPlan.day}`} className="diet-week-total-cell">
              <span className="diet-pill-mint diet-week-total-pill">
                {Math.round(dayPlan.totals.calories).toLocaleString()} kcal
              </span>
            </div>
          ))}
        </div>
      </div>

      <p className="diet-week-hint">
        Select any meal to open its dishes, combined totals and per-dish breakdown.
      </p>
    </section>
  );
}
