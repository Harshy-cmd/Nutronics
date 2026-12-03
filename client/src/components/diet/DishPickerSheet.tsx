import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Search, X } from "lucide-react";
import { api } from "../../api";
import { DishPhotoTile } from "./DishPhotoTile";
import type { DietDishItem, DietFoodOption, DietMealSlot, DishTagKey } from "./types";

type FilterOption = "all" | DishTagKey;

const FILTERS: Array<{ key: FilterOption; label: string }> = [
  { key: "all", label: "All" },
  { key: "lower_calorie", label: "Lower calorie" },
  { key: "high_protein", label: "High protein" },
  { key: "low_sodium", label: "Low sodium" },
];

export interface DishPickerTarget {
  mode: "add" | "swap";
  meal: DietMealSlot;
  swapDish?: DietDishItem;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function DishPickerSheet({
  target,
  busy,
  onConfirmAdd,
  onConfirmSwap,
  onClose,
}: {
  target: DishPickerTarget | null;
  busy: boolean;
  onConfirmAdd: (day: number, slot: string, foodIds: string[]) => Promise<void>;
  onConfirmSwap: (itemId: number, foodId: string) => Promise<void>;
  onClose: () => void;
}) {
  const [foods, setFoods] = useState<DietFoodOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterOption>("all");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const dialogRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!target) return;
    setSearch("");
    setFilter("all");
    setSelectedIds([]);
    setError(null);

    let active = true;
    setLoading(true);
    api("/patient/diet/foods?limit=300")
      .then((res) => {
        if (!active) return;
        setFoods(Array.isArray(res?.foods) ? res.foods : []);
      })
      .catch((err) => {
        if (!active) return;
        setError((err as Error).message || "Unable to load verified dishes.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [target]);

  // Focus management, focus trap, and Esc handler
  useEffect(() => {
    if (!target) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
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
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
      prevFocus?.focus?.();
    };
  }, [target, busy, onClose]);

  const existingFoodIds = useMemo(() => {
    if (!target) return new Set<string>();
    return new Set(target.meal.dishes.map((d) => d.foodId));
  }, [target]);

  const filteredFoods = useMemo(() => {
    const q = search.trim().toLowerCase();
    return foods.filter((food) => {
      if (q && !food.name.toLowerCase().includes(q) && !food.category.toLowerCase().includes(q)) {
        return false;
      }
      if (filter !== "all" && !food.tags.some((t) => t.key === filter)) {
        return false;
      }
      return true;
    });
  }, [foods, search, filter]);

  const selectedFoods = useMemo(() => {
    const byId = new Map(foods.map((f) => [f.id, f]));
    return selectedIds.map((id) => byId.get(id)).filter((f): f is DietFoodOption => Boolean(f));
  }, [foods, selectedIds]);

  const runningSummary = useMemo(() => {
    if (!target) {
      return {
        dishCount: 0,
        selectedKcal: 0,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
        sodiumMg: 0 as number | null,
        sugarG: 0,
      };
    }

    const baseDishes =
      target.mode === "swap" && target.swapDish
        ? target.meal.dishes.filter((d) => d.itemId !== target.swapDish!.itemId)
        : target.meal.dishes;

    let proteinG = baseDishes.reduce((s, d) => s + d.proteinG, 0);
    let carbsG = baseDishes.reduce((s, d) => s + d.carbsG, 0);
    let fatG = baseDishes.reduce((s, d) => s + d.fatG, 0);
    let sugarG = baseDishes.reduce((s, d) => s + d.sugarG, 0);
    let sodiumSum = baseDishes.reduce((s, d) => s + (d.sodiumMg ?? 0), 0);
    let hasKnownSodium = baseDishes.some((d) => d.sodiumMg !== null);
    let selectedKcal = 0;

    for (const f of selectedFoods) {
      selectedKcal += f.calories ?? 0;
      proteinG += f.proteinG ?? 0;
      carbsG += f.carbsG ?? 0;
      fatG += f.fatG ?? 0;
      sugarG += f.sugarG ?? 0;
      if (f.sodiumMg !== null && f.sodiumMg !== undefined) {
        sodiumSum += f.sodiumMg;
        hasKnownSodium = true;
      }
    }

    return {
      dishCount: baseDishes.length + selectedFoods.length,
      selectedKcal: round1(selectedKcal),
      proteinG: round1(proteinG),
      carbsG: round1(carbsG),
      fatG: round1(fatG),
      sodiumMg: hasKnownSodium ? round1(sodiumSum) : null,
      sugarG: round1(sugarG),
    };
  }, [target, selectedFoods]);

  if (!target) return null;

  const isSwap = target.mode === "swap" && Boolean(target.swapDish);

  const toggleDish = (foodId: string) => {
    if (isSwap) {
      setSelectedIds((prev) => (prev[0] === foodId ? [] : [foodId]));
    } else {
      setSelectedIds((prev) =>
        prev.includes(foodId) ? prev.filter((id) => id !== foodId) : [...prev, foodId]
      );
    }
  };

  const handleConfirm = async () => {
    if (selectedIds.length === 0 || busy) return;
    if (isSwap && target.swapDish) {
      await onConfirmSwap(target.swapDish.itemId, selectedIds[0]);
    } else {
      await onConfirmAdd(target.meal.day, target.meal.slot, selectedIds);
    }
  };

  const confirmText = (() => {
    if (busy) return isSwap ? "Swapping…" : "Adding…";
    if (isSwap) {
      const picked = selectedFoods[0];
      return picked
        ? `Swap to ${picked.name} · ${Math.round(picked.calories ?? 0)} kcal`
        : "Select a replacement dish";
    }
    const count = selectedIds.length;
    if (count === 0) return "Select dishes to add";
    return `Add ${count} ${count === 1 ? "dish" : "dishes"} · ${Math.round(runningSummary.selectedKcal)} kcal`;
  })();

  return (
    <div
      className="diet-sheet-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="diet-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="diet-sheet-title"
        aria-describedby="diet-sheet-subtitle"
      >
        <div className="diet-sheet-handle" aria-hidden="true" />
        <header className="diet-sheet-head">
          <div>
            <h2 id="diet-sheet-title">
              {isSwap
                ? `Swap ${target.swapDish?.name}`
                : `Add dishes to ${target.meal.slot.toLowerCase()}`}
            </h2>
            <p id="diet-sheet-subtitle">
              {isSwap
                ? `Choose a verified replacement for ${target.meal.slot.toLowerCase()}. Totals update live.`
                : "Pick as many as you like. Totals update as you choose."}
            </p>
          </div>
          <button
            type="button"
            className="diet-sheet-close"
            onClick={onClose}
            aria-label="Close dish picker"
            disabled={busy}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="diet-sheet-controls">
          <div className="diet-sheet-search-wrap">
            <Search size={16} className="diet-sheet-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              className="diet-sheet-search"
              placeholder="Search dishes"
              aria-label="Search dishes"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="diet-sheet-filters" role="group" aria-label="Filter dishes">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                className={`diet-filter-chip ${filter === f.key ? "active" : ""}`}
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="diet-sheet-body">
          {loading ? (
            <div className="diet-sheet-empty" role="status">
              Loading verified IFCT dishes…
            </div>
          ) : error ? (
            <div className="diet-sheet-empty" role="alert">
              <p>{error}</p>
            </div>
          ) : filteredFoods.length === 0 ? (
            <div className="diet-sheet-empty">
              <p>No dishes match your search or filter.</p>
            </div>
          ) : (
            <div className="diet-picker-grid">
              {filteredFoods.map((food) => {
                const isSelected = selectedIds.includes(food.id);
                const alreadyAdded = existingFoodIds.has(food.id);
                const primaryWarning = food.warnings[0] || null;
                const primaryTag = food.tags[0] || null;

                return (
                  <button
                    key={food.id}
                    type="button"
                    className={`diet-picker-card ${isSelected ? "selected" : ""}`}
                    aria-pressed={isSelected}
                    onClick={() => toggleDish(food.id)}
                  >
                    <div className="diet-picker-card-media">
                      <DishPhotoTile
                        imageUrl={food.imageUrl}
                        alt={food.imageAlt}
                        seed={food.id}
                        size="grid"
                      />
                      {isSelected && (
                        <span className="diet-picker-check" aria-hidden="true">
                          <Check size={14} />
                        </span>
                      )}
                    </div>
                    <div className="diet-picker-card-content">
                      <b>{food.name}</b>
                      <small className="diet-picker-portion">{food.servingSize}</small>
                      <small className="diet-picker-kcal">
                        {Math.round(food.calories ?? 0)} kcal · {round1(food.proteinG ?? 0)}g protein
                      </small>
                      <div className="diet-picker-badges">
                        {alreadyAdded && <span className="diet-picker-badge added">Added</span>}
                        {primaryTag && (
                          <span className="diet-picker-badge tag">{primaryTag.label}</span>
                        )}
                        {primaryWarning && (
                          <span
                            className={`diet-picker-badge warning ${primaryWarning.severity}`}
                            title={food.warnings.map((w) => w.reason).join(" · ")}
                          >
                            <AlertTriangle size={11} aria-hidden="true" /> {primaryWarning.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <footer className="diet-sheet-footer">
          <div className="diet-sheet-footer-title">
            Your {target.meal.slot.toLowerCase()} · {runningSummary.dishCount}{" "}
            {runningSummary.dishCount === 1 ? "dish" : "dishes"}
          </div>
          <div className="diet-sheet-footer-row">
            <div className="diet-sheet-summary-cells" aria-label="Running meal nutrition totals">
              <div className="diet-sheet-stat">
                <b>{runningSummary.proteinG}g</b>
                <small>Protein</small>
              </div>
              <div className="diet-sheet-stat">
                <b>{runningSummary.carbsG}g</b>
                <small>Carbs</small>
              </div>
              <div className="diet-sheet-stat">
                <b>{runningSummary.fatG}g</b>
                <small>Fat</small>
              </div>
              <div className="diet-sheet-stat">
                <b>{runningSummary.sodiumMg !== null ? `${runningSummary.sodiumMg}mg` : "—"}</b>
                <small>Sodium</small>
              </div>
              <div className="diet-sheet-stat">
                <b>{runningSummary.sugarG}g</b>
                <small>Sugar</small>
              </div>
            </div>
            <button
              type="button"
              className="button primary diet-sheet-confirm"
              disabled={selectedIds.length === 0 || busy}
              onClick={handleConfirm}
            >
              {confirmText}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
