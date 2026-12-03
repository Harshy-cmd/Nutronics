// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { createRoot, type Root } from "react-dom/client";
import { DietPlan } from "../pages/DietPlan";
import type { DietPlanResponse } from "../components/diet/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function makePlan(overrides: Partial<DietPlanResponse> = {}): DietPlanResponse {
  const breakfastTotals = {
    calories: 221,
    proteinG: 25,
    carbsG: 45,
    fatG: 11,
    fiberG: 3,
    sodiumMg: 259,
    sugarG: 9,
    sodiumExcludesSalt: false,
  };
  const lunchTotals = {
    calories: 295,
    proteinG: 11,
    carbsG: 48,
    fatG: 10,
    fiberG: 13,
    sodiumMg: 405,
    sugarG: 8,
    sodiumExcludesSalt: false,
  };
  return {
    plan: {
      id: "plan-patient-1",
      source: "STARTER",
      reviewStatus: "REVIEWED",
      clinicianName: "Dr. Priya Menon",
      reviewedAt: "2026-12-03T10:00:00Z",
    },
    onboardingComplete: true,
    missingProfileHint: null,
    profile: {
      conditions: ["DIABETES", "HYPERTENSION"],
      allergies: ["PEANUTS"],
      dietaryRestrictions: ["VEGETARIAN"],
      medications: ["Metformin 500mg"],
    },
    targets: {
      calories: 1200,
      caloriesMin: 1000,
      caloriesMax: 1400,
      proteinG: 60,
      sodiumMg: 1500,
      sugarG: 30,
    },
    todayDayIndex: 0,
    days: [],
    today: {
      day: 0,
      upNextSlot: "Lunch",
      totals: {
        calories: 516,
        proteinG: 36,
        carbsG: 93,
        fatG: 21,
        fiberG: 16,
        sodiumMg: 664,
        sugarG: 17,
        sodiumExcludesSalt: false,
      },
      consumedTotals: breakfastTotals,
      meals: [
        {
          day: 0,
          slot: "Breakfast",
          timeLabel: "8:00 am",
          eatenAt: "2026-12-03T08:15:00Z",
          eaten: true,
          dishSummary: "Ragi Dosa + Moong Dal Tadka",
          totals: breakfastTotals,
          status: "VERIFIED",
          dishes: [
            {
              itemId: 101,
              foodId: "food-004",
              name: "Ragi Dosa",
              category: "Cereals",
              servingSize: "1 cup",
              quantity: 1,
              calories: 166,
              proteinG: 23,
              carbsG: 39,
              fatG: 10,
              fiberG: 2,
              sodiumMg: 239,
              sugarG: 9,
              sodiumExcludesSalt: false,
              isEstimated: false,
              isUnverified: false,
              status: "VERIFIED",
              doctor: "Dr. Priya Menon",
              imageUrl: null,
              imageAlt: "Ragi Dosa (1 cup)",
              tags: [{ key: "high_protein", label: "High protein" }],
              warnings: [],
            },
            {
              itemId: 102,
              foodId: "food-001",
              name: "Moong Dal Tadka",
              category: "Pulses",
              servingSize: "1 cup",
              quantity: 1,
              calories: 55,
              proteinG: 2,
              carbsG: 6,
              fatG: 1,
              fiberG: 1,
              sodiumMg: 20,
              sugarG: 0,
              sodiumExcludesSalt: false,
              isEstimated: false,
              isUnverified: false,
              status: "VERIFIED",
              doctor: "Dr. Priya Menon",
              imageUrl: null,
              imageAlt: "Moong Dal Tadka (1 cup)",
              tags: [{ key: "lower_calorie", label: "Lower calorie" }],
              warnings: [],
            },
          ],
        },
        {
          day: 0,
          slot: "Lunch",
          timeLabel: "1:00 pm",
          eatenAt: null,
          eaten: false,
          dishSummary: "Whole Wheat Roti + Vegetable Sambar",
          totals: lunchTotals,
          status: "VERIFIED",
          dishes: [
            {
              itemId: 201,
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
              isEstimated: false,
              isUnverified: false,
              status: "VERIFIED",
              doctor: "Dr. Priya Menon",
              imageUrl: null,
              imageAlt: "Whole Wheat Roti",
              tags: [],
              warnings: [],
            },
            {
              itemId: 202,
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
              isEstimated: false,
              isUnverified: false,
              status: "VERIFIED",
              doctor: "Dr. Priya Menon",
              imageUrl: null,
              imageAlt: "Vegetable Sambar",
              tags: [],
              warnings: [{ code: "BP_HIGH_SODIUM", severity: "warning", label: "Watch sodium", reason: "Watch sodium" }],
            },
          ],
        },
      ],
    },
    ...overrides,
  };
}

describe("DietPlan Stage 3 — Today Tab", () => {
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

  it("renders Today hero, progress bars, multi-dish cards, breakdown table, and reviewed banner", async () => {
    const plan = makePlan();
    await act(async () => {
      root.render(
        <MemoryRouter>
          <DietPlan data={plan} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>
      );
    });

    expect(container.textContent).toContain("Today's plan");
    expect(container.textContent).toContain("Clinician reviewed");
    expect(container.textContent).toContain("Dr. Priya Menon");
    expect(container.textContent).toContain("Up next · 1:00 pm");
    expect(container.textContent).toContain("Mark lunch as eaten");
    expect(container.textContent).toContain("Today so far");
    expect(container.textContent).toContain("221 / 1,200");
    expect(container.textContent).toContain("Watch sodium");

    // Breakfast breakdown starts expanded; Lunch starts collapsed
    expect(container.textContent).toContain("Ragi Dosa · 1 cup");
    const toggles = Array.from(container.querySelectorAll(".diet-breakdown-toggle")) as HTMLButtonElement[];
    expect(toggles[1].getAttribute("aria-expanded")).toBe("false");

    await act(async () => {
      toggles[1].click();
    });
    expect(toggles[1].getAttribute("aria-expanded")).toBe("true");
    expect(container.textContent).toContain("Whole Wheat Roti · 1 medium roti (35g)");
  });

  it("never shows reviewed by doctor when plan is awaiting clinician review", async () => {
    const draftPlan = makePlan({
      plan: {
        id: "plan-1",
        source: "AI_GENERATED",
        reviewStatus: "AWAITING_REVIEW",
        clinicianName: null,
        reviewedAt: null,
      },
    });
    await act(async () => {
      root.render(
        <MemoryRouter>
          <DietPlan data={draftPlan} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>
      );
    });

    expect(container.textContent).toContain("Awaiting clinician review");
    expect(container.textContent).not.toContain("reviewed by Dr.");
  });

  it("renders onboarding missing prompt when onboardingComplete is false", async () => {
    const emptyPlan = makePlan({ onboardingComplete: false });
    await act(async () => {
      root.render(
        <MemoryRouter>
          <DietPlan data={emptyPlan} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>
      );
    });

    expect(container.textContent).toContain("Complete your health profile first");
    expect(container.querySelector('a[href="/patient/profile"]')).not.toBeNull();
  });

  it("supports marking a meal eaten, removing a dish, and Esc-closing regenerate modal", async () => {
    const plan = makePlan();
    const updatedPlan = makePlan();
    updatedPlan.today.meals[1].eaten = true;

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ ok: true, diet: updatedPlan }),
      text: async () => JSON.stringify({ ok: true, diet: updatedPlan }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DietPlan data={plan} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>
      );
    });

    const heroBtn = container.querySelector(".diet-hero-cta") as HTMLButtonElement;
    await act(async () => {
      heroBtn.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/patient/diet/slots/0/Lunch/eaten"),
      expect.objectContaining({ method: "PATCH" })
    );

    const removeBtn = container.querySelector('button[aria-label="Remove Ragi Dosa"]') as HTMLButtonElement;
    await act(async () => {
      removeBtn.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/patient/diet/items/101"),
      expect.objectContaining({ method: "DELETE" })
    );

    const regenBtn = container.querySelector(".diet-regen-btn") as HTMLButtonElement;
    await act(async () => {
      regenBtn.click();
    });
    expect(container.querySelector('[role="dialog"]')).not.toBeNull();

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });
});
