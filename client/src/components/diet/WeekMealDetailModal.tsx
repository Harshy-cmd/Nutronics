import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { MealCard } from "./MealCard";
import type { DietDishItem, DietMealSlot } from "./types";

export function WeekMealDetailModal({
  meal,
  dayLabel,
  busyItemId,
  togglingSlot,
  pausedForPicker,
  onAddDishes,
  onSwapDish,
  onRemoveDish,
  onToggleEaten,
  onClose,
}: {
  meal: DietMealSlot | null;
  dayLabel: string;
  busyItemId?: number | null;
  togglingSlot?: string | null;
  pausedForPicker?: boolean;
  onAddDishes: (meal: DietMealSlot) => void;
  onSwapDish: (meal: DietMealSlot, dish: DietDishItem) => void;
  onRemoveDish: (dish: DietDishItem) => void;
  onToggleEaten: (day: number, slot: string, eaten: boolean) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!meal || pausedForPicker) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const firstBtn = dialogRef.current?.querySelector<HTMLElement>("button:not([disabled])");
    firstBtn?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [meal, pausedForPicker, onClose]);

  if (!meal) return null;

  return (
    <div
      className="diet-week-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pausedForPicker) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="diet-week-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="week-meal-detail-title"
      >
        <div className="diet-week-modal-head">
          <div>
            <span className="eyebrow">{dayLabel}</span>
            <h2 id="week-meal-detail-title">
              {meal.slot} · {meal.timeLabel}
            </h2>
          </div>
          <button
            type="button"
            className="diet-sheet-close"
            onClick={onClose}
            aria-label="Close meal details"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <MealCard
          meal={meal}
          showTimeRail={false}
          defaultExpanded={true}
          busyItemId={busyItemId}
          togglingSlot={togglingSlot}
          onAddDishes={onAddDishes}
          onSwapDish={onSwapDish}
          onRemoveDish={onRemoveDish}
          onToggleEaten={onToggleEaten}
        />
      </div>
    </div>
  );
}
