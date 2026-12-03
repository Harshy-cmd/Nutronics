// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { createRoot, type Root } from "react-dom/client";
import { DietPlan } from "../pages/DietPlan";
import type { DietDayPlan, DietPlanResponse } from "../components/diet/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function make7DayPlan(): DietPlanResponse {
  const days: DietDayPlan[] = Array.from({ length: 7 }, (_, day) => {
    const breakfast = {
      day,
      slot: "Breakfast",
      timeLabel: "8:00 am",
      eatenAt: null,
      eaten: false,
      dishSummary: day === 0 ? "Ragi Dosa + 1" : "Upma",
      status: "VERIFIED" as const,
      totals: {
        calories: day === 0 ? 221 : 206,
        proteinG: 12,
        carbsG: 35,
        fatG: 5,
        fiberG: 3,
        sodiumMg: 120,
        sugarG: 3,
        sodiumExcludesSalt: false,
      },
      dishes: [
        {
          itemId: day * 10 + 1,
          foodId: "food-004",
          name: day === 0 ? "Ragi Dosa" : "Upma",
          category: "Cereals",
          servingSize: "1 cup",
          quantity: 1,
          calories: day === 0 ? 221 : 206,
          proteinG: 12,
          carbsG: 35,
          fatG: 5,
          fiberG: 3,
          sodiumMg: 120,
          sugarG: 3,
          sodiumExcludesSalt: false,
          isEstimated: true,
          isUnverified: false,
          status: "VERIFIED" as const,
          doctor: "Dr. Priya Menon",
          imageUrl: null,
          imageAlt: "Dish photo",
          tags: [],
          warnings: [],
        },
      ],
    };
    const lunch = {
      day,
      slot: "Lunch",
      timeLabel: "1:00 pm",
      eatenAt: null,
      eaten: false,
      dishSummary: "Whole Wheat Roti + Vegetable Sambar",
      status: "VERIFIED" as const,
      totals: {
        calories: 295,
        proteinG: 11,
        carbsG: 48,
        fatG: 10,
        fiberG: 13,
        sodiumMg: 405,
        sugarG: 8,
        sodiumExcludesSalt: false,
      },
      dishes: [
        {
          itemId: day * 10 + 2,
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
          status: "VERIFIED" as const,
          doctor: "Dr. Priya Menon",
          imageUrl: null,
          imageAlt: "Whole Wheat Roti",
          tags: [],
          warnings: [],
        },
        {
          itemId: day * 10 + 3,
          foodId: "food-005",
          name: "Vegetable Sambar",
          category: "Pulses",
          servingSize: "1 cup (200g)",
          quantity: 1,
          calories: 203,
          proteinG: 2,
          carbsG: 31,
          fatG: 6,
          fiberG: 7,
          sodiumMg: 312,
          sugarG: 5,
          sodiumExcludesSalt: false,
          isEstimated: true,
          isUnverified: false,
          status: "VERIFIED" as const,
          doctor: "Dr. Priya Menon",
          imageUrl: null,
          imageAlt: "Vegetable Sambar",
          tags: [],
          warnings: [],
        },
      ],
    };
    const dinner = {
      day,
      slot: "Dinner",
      timeLabel: "8:00 pm",
      eatenAt: null,
      eaten: false,
      dishSummary: "Steamed Idli",
      status: "VERIFIED" as const,
      totals: {
        calories: 129,
        proteinG: 16,
        carbsG: 28,
        fatG: 7,
        fiberG: 11,
        sodiumMg: 166,
        sugarG: 6,
        sodiumExcludesSalt: false,
      },
      dishes: [
        {
          itemId: day * 10 + 4,
          foodId: "food-003",
          name: "Steamed Idli",
          category: "Cereals",
          servingSize: "100 g",
          quantity: 1,
          calories: 129,
          proteinG: 16,
          carbsG: 28,
          fatG: 7,
          fiberG: 11,
          sodiumMg: 166,
          sugarG: 6,
          sodiumExcludesSalt: false,
          isEstimated: true,
          isUnverified: false,
          status: "VERIFIED" as const,
          doctor: "Dr. Priya Menon",
          imageUrl: null,
          imageAlt: "Steamed Idli",
          tags: [],
          warnings: [],
        },
      ],
    };
    const totalCal = breakfast.totals.calories + lunch.totals.calories + dinner.totals.calories;
    return {
      day,
      meals: [breakfast, lunch, dinner],
      totals: {
        calories: totalCal,
        proteinG: 39,
        carbsG: 111,
        fatG: 22,
        fiberG: 27,
        sodiumMg: 691,
        sugarG: 17,
        sodiumExcludesSalt: false,
      },
      consumedTotals: {
        calories: 0,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
        fiberG: 0,
        sodiumMg: null,
        sugarG: 0,
        sodiumExcludesSalt: false,
      },
    };
  });

  return {
    plan: {
      id: "plan-1",
      source: "STARTER",
      reviewStatus: "REVIEWED",
      clinicianName: "Dr. Priya Menon",
      reviewedAt: "2026-12-03T09:00:00Z",
    },
    onboardingComplete: true,
    missingProfileHint: null,
    profile: {
      conditions: ["DIABETES"],
      allergies: [],
      dietaryRestrictions: [],
      medications: [],
    },
    targets: {
      calories: 1800,
      caloriesMin: 1500,
      caloriesMax: 2100,
      proteinG: 68,
      sodiumMg: 2000,
      sugarG: 30,
    },
    todayDayIndex: 2,
    days,
    today: {
      day: 2,
      meals: days[2].meals,
      totals: days[2].totals,
      consumedTotals: days[2].consumedTotals,
      upNextSlot: "Breakfast",
    },
  };
}

describe("Stage 5 — This Week Grid & Meal Detail Editing", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders 7-day grid with highlighted today, day totals, and meal detail editing via sheet", async () => {
    const plan = make7DayPlan();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ foods: [] }),
        text: async () => JSON.stringify({ foods: [] }),
      })
    );

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DietPlan data={plan} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>
      );
    });

    const weekTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes("This week")
    ) as HTMLButtonElement;
    await act(async () => {
      weekTab.click();
    });

    expect(container.querySelector(".diet-page-title")?.textContent).toBe("This week");
    expect(container.querySelectorAll(".diet-week-day-head").length).toBe(7);
    expect(container.querySelectorAll(".diet-week-day-head.is-today").length).toBe(1);
    expect(container.querySelectorAll(".diet-week-cell").length).toBe(21);
    expect(container.textContent).toContain("645 kcal");
    expect(container.textContent).toContain("Select any meal to open its dishes");

    // Select Day 0 Lunch cell -> opens detail modal with breakdown & + Add dish
    const firstLunchCell = container.querySelectorAll(".diet-week-cell")[7] as HTMLButtonElement;
    await act(async () => {
      firstLunchCell.click();
    });

    const detailModal = container.querySelector(".diet-week-modal");
    expect(detailModal).not.toBeNull();
    expect(detailModal?.textContent).toContain("Whole Wheat Roti · 1 medium roti (35g)");

    // Clicking + Add dish inside modal opens DishPickerSheet above it
    const addDishBtn = detailModal?.querySelector(".diet-add-dish-btn") as HTMLButtonElement;
    await act(async () => {
      addDishBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector(".diet-sheet")).not.toBeNull();

    // Esc closes sheet first, then Esc closes detail modal
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector(".diet-sheet")).toBeNull();
    expect(container.querySelector(".diet-week-modal")).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector(".diet-week-modal")).toBeNull();
  });
});
