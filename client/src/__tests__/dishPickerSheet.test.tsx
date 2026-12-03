// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { DishPickerSheet } from "../components/diet/DishPickerSheet";
import type { DietFoodOption, DietMealSlot } from "../components/diet/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const SAMPLE_FOODS: DietFoodOption[] = [
  {
    id: "food-002",
    name: "Whole Wheat Roti",
    category: "Cereals",
    servingSize: "1 medium roti (35g)",
    calories: 92,
    proteinG: 9,
    carbsG: 17,
    fatG: 4,
    fiberG: 6,
    sodiumMg: 93,
    sugarG: 3,
    sodiumExcludesSalt: false,
    isEstimated: true,
    imageUrl: null,
    imageAlt: "Whole Wheat Roti",
    tags: [
      { key: "lower_calorie", label: "Lower calorie" },
      { key: "high_protein", label: "High protein" },
      { key: "low_sodium", label: "Low sodium" },
    ],
    warnings: [],
  },
  {
    id: "food-014",
    name: "Palak Paneer",
    category: "Vegetables & Dairy",
    servingSize: "1 cup (180g)",
    calories: 116,
    proteinG: 9,
    carbsG: 7,
    fatG: 8,
    fiberG: 3,
    sodiumMg: null,
    sugarG: 2,
    sodiumExcludesSalt: true,
    isEstimated: true,
    imageUrl: null,
    imageAlt: "Palak Paneer",
    tags: [
      { key: "lower_calorie", label: "Lower calorie" },
      { key: "high_protein", label: "High protein" },
    ],
    warnings: [],
  },
  {
    id: "food-010",
    name: "Poha",
    category: "Cereals",
    servingSize: "1 cup (150g)",
    calories: 244,
    proteinG: 5,
    carbsG: 37,
    fatG: 8,
    fiberG: 3,
    sodiumMg: 210,
    sugarG: 1,
    sodiumExcludesSalt: false,
    isEstimated: true,
    imageUrl: null,
    imageAlt: "Poha",
    tags: [],
    warnings: [
      {
        code: "ALLERGY_PEANUTS",
        severity: "danger",
        label: "Allergy: peanuts",
        reason: "Contains ground nut / peanuts",
      },
    ],
  },
];

const SAMPLE_LUNCH: DietMealSlot = {
  day: 0,
  slot: "Lunch",
  timeLabel: "1:00 pm",
  eatenAt: null,
  eaten: false,
  dishSummary: "Whole Wheat Roti",
  status: "PENDING",
  totals: {
    calories: 92,
    proteinG: 9,
    carbsG: 17,
    fatG: 4,
    fiberG: 6,
    sodiumMg: 93,
    sugarG: 3,
    sodiumExcludesSalt: false,
  },
  dishes: [
    {
      itemId: 11,
      foodId: "food-002",
      name: "Whole Wheat Roti",
      category: "Cereals",
      servingSize: "1 medium roti (35g)",
      quantity: 1,
      calories: 92,
      proteinG: 9,
      carbsG: 17,
      fatG: 4,
      fiberG: 6,
      sodiumMg: 93,
      sugarG: 3,
      sodiumExcludesSalt: false,
      isEstimated: true,
      isUnverified: false,
      status: "PENDING",
      doctor: null,
      imageUrl: null,
      imageAlt: "Whole Wheat Roti",
      tags: [{ key: "low_sodium", label: "Low sodium" }],
      warnings: [],
    },
  ],
};

describe("Stage 4 — DishPickerSheet", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ foods: SAMPLE_FOODS }),
        text: async () => JSON.stringify({ foods: SAMPLE_FOODS }),
      })
    );
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("supports search, threshold filter chips, warning badges, multi-select running totals, and confirm", async () => {
    const onConfirmAdd = vi.fn().mockResolvedValue(undefined);
    await act(async () => {
      root.render(
        <DishPickerSheet
          target={{ mode: "add", meal: SAMPLE_LUNCH }}
          busy={false}
          onConfirmAdd={onConfirmAdd}
          onConfirmSwap={vi.fn()}
          onClose={vi.fn()}
        />
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Add dishes to lunch");
    expect(container.textContent).toContain("Added");
    expect(container.textContent).toContain("Allergy: peanuts");

    // Filter by Low sodium -> Poha & Palak Paneer hidden, Whole Wheat Roti visible
    const lowSodiumBtn = Array.from(container.querySelectorAll(".diet-filter-chip")).find((b) =>
      b.textContent?.includes("Low sodium")
    ) as HTMLButtonElement;
    await act(async () => {
      lowSodiumBtn.click();
    });
    expect(container.querySelectorAll(".diet-picker-card").length).toBe(1);

    // Back to All and select Palak Paneer -> running totals = Whole Wheat Roti (9g protein) + Palak Paneer (9g protein) = 18g protein, 2 dishes
    const allBtn = Array.from(container.querySelectorAll(".diet-filter-chip")).find((b) =>
      b.textContent?.includes("All")
    ) as HTMLButtonElement;
    await act(async () => {
      allBtn.click();
    });

    const palakCard = Array.from(container.querySelectorAll(".diet-picker-card")).find((c) =>
      c.textContent?.includes("Palak Paneer")
    ) as HTMLButtonElement;
    await act(async () => {
      palakCard.click();
    });

    expect(container.textContent).toContain("Your lunch · 2 dishes");
    expect(container.textContent).toContain("18gProtein");
    expect(container.textContent).toContain("Add 1 dish · 116 kcal");

    const confirmBtn = container.querySelector(".diet-sheet-confirm") as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });
    expect(onConfirmAdd).toHaveBeenCalledWith(0, "Lunch", ["food-014"]);
  });

  it("supports swap mode and Esc to close", async () => {
    const onConfirmSwap = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <DishPickerSheet
          target={{ mode: "swap", meal: SAMPLE_LUNCH, swapDish: SAMPLE_LUNCH.dishes[0] }}
          busy={false}
          onConfirmAdd={vi.fn()}
          onConfirmSwap={onConfirmSwap}
          onClose={onClose}
        />
      );
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Swap Whole Wheat Roti");

    const palakCard = Array.from(container.querySelectorAll(".diet-picker-card")).find((c) =>
      c.textContent?.includes("Palak Paneer")
    ) as HTMLButtonElement;
    await act(async () => {
      palakCard.click();
    });

    expect(container.textContent).toContain("Swap to Palak Paneer · 116 kcal");
    const confirmBtn = container.querySelector(".diet-sheet-confirm") as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });
    expect(onConfirmSwap).toHaveBeenCalledWith(11, "food-014");

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
