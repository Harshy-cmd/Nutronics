// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import App from "../App";
import { DoctorDashboard } from "../pages/DoctorDashboard";
import { DoctorPatientDetail } from "../pages/DoctorPatientDetail";
import { DoctorGuidelines } from "../pages/DoctorGuidelines";
import { DoctorQueue } from "../pages/DoctorQueue";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function mockOkJson(payload: any = {}) {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as Response;
}

describe("Doctor Portal Redesigned Pages", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders DoctorDashboard hero summary, SOS alert badge, search, adherence trend, and empty state", async () => {
    const sample = {
      queue: 2,
      sosCount: 1,
      patients: [
        {
          id: "patient-1",
          name: "Aarav Sharma",
          age: 68,
          conditions: ["DIABETES", "HYPERTENSION"],
          adherence: 96,
          adherenceTrend: 4,
          lastActive: "2026-12-03",
          sos: false,
        },
        {
          id: "patient-2",
          name: "Meera Nair",
          age: 72,
          conditions: ["CKD", "HYPERTENSION"],
          adherence: 74,
          adherenceTrend: 4,
          lastActive: "2026-12-03",
          sos: true,
        },
      ],
    };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorDashboard data={sample} doctorName="Dr. Priya Menon" />
        </MemoryRouter>
      );
    });

    expect(container.textContent).toContain("Dr. Menon");
    expect(container.textContent).toContain("Awaiting review");
    expect(container.textContent).toContain("Active SOS alerts");
    expect(container.textContent).toContain("+4% adherence this week");
    expect(container.textContent).toContain("Meera Nair · needs triage");
    expect(container.textContent).toContain("SOS · 7d");
    expect(container.textContent).toContain("Stable");
    expect(container.textContent).toContain("Review");
    expect(container.textContent).toContain("Open chart");
    expect(container.querySelectorAll(".doc-table-row")).toHaveLength(2);
    expect(container.querySelectorAll(".doc-seg-target")).toHaveLength(2);

    // Filter by SOS -> shows only Meera Nair
    const sosBtn = Array.from(container.querySelectorAll(".doc-filter-pill")).find(
      (b) => b.textContent?.includes("SOS")
    ) as HTMLButtonElement;
    await act(async () => {
      sosBtn.click();
    });
    expect(container.querySelectorAll(".doc-table-row")).toHaveLength(1);
    expect(container.textContent).toContain("Meera Nair");

    // Filter by Below target (<85%) -> shows only Meera Nair
    const belowBtn = Array.from(container.querySelectorAll(".doc-filter-pill")).find(
      (b) => b.textContent?.includes("Below target")
    ) as HTMLButtonElement;
    await act(async () => {
      belowBtn.click();
    });
    expect(container.querySelectorAll(".doc-table-row")).toHaveLength(1);
    expect(container.textContent).toContain("Meera Nair");

    // Switch back to All and search Aarav
    const allBtn = Array.from(container.querySelectorAll(".doc-filter-pill")).find(
      (b) => b.textContent?.includes("All")
    ) as HTMLButtonElement;
    await act(async () => {
      allBtn.click();
    });
    const searchInput = container.querySelector('input[aria-label="Search patients"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(searchInput, "Aarav");
    });
    expect(container.querySelectorAll(".doc-table-row")).toHaveLength(1);
    expect(container.textContent).toContain("Aarav Sharma");

    // Zero assigned patients -> hides trend & shows EmptyState
    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorDashboard data={{ queue: 0, patients: [] }} doctorName="Dr. Priya Menon" />
        </MemoryRouter>
      );
    });
    expect(container.textContent).toContain("No patients assigned yet");
    expect(container.textContent).not.toContain("adherence this week");
  });

  it("renders DoctorPatientDetail area charts, weekly nutrition toggle + limit line, SOS timeline, records, empty states, and CSV export", async () => {
    const createObjectUrlMock = vi.fn(() => "blob:mock-csv");
    const revokeObjectUrlMock = vi.fn();
    vi.stubGlobal("URL", {
      ...URL,
      createObjectURL: createObjectUrlMock,
      revokeObjectURL: revokeObjectUrlMock,
    });

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/api/doctor/guidelines")) {
        return mockOkJson({
          guidelines: [
            { condition: "DIABETES", maxCaloriesPerDay: 2000, maxSodiumMgPerDay: 2000 },
            { condition: "HYPERTENSION", maxCaloriesPerDay: 2000, maxSodiumMgPerDay: 1500 },
          ],
        });
      }
      return {
        ok: true,
        status: 200,
        blob: async () => new Blob(["section,record_json\n"], { type: "text/csv" }),
      } as unknown as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const notify = vi.fn();
    const sample = {
      patient: {
        id: "patient-1",
        name: "Aarav Sharma",
        age: 68,
        conditions: ["DIABETES", "HYPERTENSION"],
        allergies: ["PEANUTS"],
      },
      logs: [
        { date: "2026-12-01", adherence: 85, systolic: 126, diastolic: 80, glucose: 118 },
        { date: "2026-12-02", adherence: 92, systolic: 128, diastolic: 82, glucose: 112 },
      ],
      weeklyNutrition: [
        { day: 0, calories: 1650, sugarG: 22, sodiumMg: 1400, mealCount: 3 },
        { day: 1, calories: 1720, sugarG: 24, sodiumMg: 1450, mealCount: 3 },
        { day: 2, calories: 1580, sugarG: 20, sodiumMg: 1320, mealCount: 3 },
        { day: 3, calories: 1800, sugarG: 26, sodiumMg: 1510, mealCount: 3 },
        { day: 4, calories: 1690, sugarG: 21, sodiumMg: 1390, mealCount: 3 },
        { day: 5, calories: 1750, sugarG: 25, sodiumMg: 1440, mealCount: 3 },
        { day: 6, calories: 1620, sugarG: 19, sodiumMg: 1350, mealCount: 3 },
      ],
      records: [
        { id: 1, name: "Lipid panel.pdf", category: "Lab report", created_at: "2026-12-01T10:00:00Z" },
      ],
      sos: [],
    };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorPatientDetail data={sample} notify={notify} />
        </MemoryRouter>
      );
    });

    expect(container.textContent).toContain("Back to patients");
    expect(container.textContent).toContain("Aarav Sharma");
    expect(container.textContent).toContain("68 yrs");
    expect(container.textContent).toContain("Allergy: Peanuts");
    expect(container.textContent).toContain("92%");
    expect(container.textContent).toContain("128/82 mmHg");
    expect(container.textContent).toContain("112 mg/dL");
    expect(container.textContent).toContain("Sodium this week");
    expect(container.textContent).toContain("Limit 1,500 mg/day");
    expect(container.textContent).toContain("1 day over limit");
    expect(container.textContent).toContain("Check-in streak");
    expect(container.textContent).toContain("Lipid panel.pdf");
    expect(container.querySelectorAll(".doc-area-svg")).toHaveLength(3);

    // Toggle weekly nutrition chart to Calories
    const calBtn = Array.from(container.querySelectorAll(".doc-bar-toggle-btn")).find((b) =>
      b.textContent?.trim() === "Calories"
    ) as HTMLButtonElement;
    await act(async () => calBtn.click());
    expect(container.textContent).toContain("Calories this week");
    expect(container.textContent).toContain("Limit 2,000 kcal/day");

    // Download single record
    const dlRecordBtn = container.querySelector('button[aria-label="Download Lipid panel.pdf"]') as HTMLButtonElement;
    await act(async () => dlRecordBtn.click());
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/doctor/patients/patient-1/records/1/download"),
      expect.anything()
    );
    expect(notify).toHaveBeenCalledWith("Record download started");

    // Export CSV
    const exportBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Export CSV")
    ) as HTMLButtonElement;
    await act(async () => {
      exportBtn.click();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/doctor/patients/patient-1/export.csv"),
      expect.anything()
    );
    expect(notify).toHaveBeenCalledWith("Patient CSV exported");

    // Empty patient state (no age, no logs, no meals, no records, no sos)
    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorPatientDetail
            data={{
              patient: { id: "p-empty", name: "New Patient", conditions: [], allergies: [] },
              logs: [],
              weeklyNutrition: [],
              records: [],
              sos: [],
            }}
            notify={notify}
          />
        </MemoryRouter>
      );
    });
    expect(container.textContent).not.toContain("yrs");
    expect(container.textContent).toContain("No SOS events in the last 7 days");
    expect(container.textContent).toContain("No uploaded health records yet");
    expect(container.textContent).toContain("No weekly nutrition entries");
  });

  it("renders DoctorGuidelines protocol selector, RangeSliders, ChipEditors, FloatingSaveBar, and persists merged PUT", async () => {
    let putBody: any = null;
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "PUT" && url.includes("/api/doctor/guidelines/DIABETES")) {
        putBody = JSON.parse(init.body as string);
        return mockOkJson({ ok: true });
      }
      if (url.includes("/api/doctor/dashboard")) {
        return mockOkJson({
          patients: [{ id: "patient-1", conditions: ["DIABETES"] }],
          queue: 0,
        });
      }
      return mockOkJson({});
    });
    vi.stubGlobal("fetch", fetchMock);

    const refresh = vi.fn();
    const notify = vi.fn();
    const sample = {
      guidelines: [
        {
          condition: "DIABETES",
          maxSugarGPerMeal: 10,
          maxSodiumMgPerDay: 2000,
          maxCaloriesPerDay: 2000,
          minFiberGPerDay: 25,
          allowedFoodsNote: "Prefer whole grains",
          avoidFoodsNote: "Avoid sugary drinks",
          rulesList: ["Pair carbs with protein", "Monitor fiber"],
        },
        {
          condition: "HYPERTENSION",
          maxSugarGPerMeal: 10,
          maxSodiumMgPerDay: 1500,
          maxCaloriesPerDay: 2000,
          minFiberGPerDay: 25,
          allowedFoodsNote: "Choose fresh foods",
          avoidFoodsNote: "Limit salty foods",
          rulesList: ["Read sodium labels"],
        },
      ],
    };

    await act(async () => {
      root.render(<DoctorGuidelines data={sample} refresh={refresh} notify={notify} />);
    });

    expect(container.textContent).toContain("Care guidelines");
    expect(container.textContent).toContain("Diabetes protocol");
    expect(container.textContent).toContain("Applies to 1 assigned patient");
    expect(container.textContent).toContain("Saved");
    expect(container.textContent).toContain("Pair carbs with protein");
    expect(container.textContent).toContain("Avoid sugary drinks");
    expect(container.querySelector(".doc-save-bar")).toBeNull();

    // Adjust first RangeSlider (Max sugar per meal)
    const firstSlider = container.querySelector('.doc-slider-input') as HTMLInputElement;
    await act(async () => {
      setInputValue(firstSlider, "12");
    });

    expect(container.textContent).toContain("Edited");
    expect(container.textContent).toContain("Unsaved changes");
    expect(container.textContent).toContain("was 10 · edited");
    expect(container.querySelector(".doc-save-bar")?.textContent).toContain("1 unsaved change in Diabetes");

    // Discard restores Saved state
    const discardBtn = container.querySelector(".doc-save-bar-discard") as HTMLButtonElement;
    await act(async () => discardBtn.click());
    expect(container.querySelector(".doc-save-bar")).toBeNull();
    expect(container.textContent).not.toContain("Unsaved changes");

    // Edit slider and remove a rule chip, then save via FloatingSaveBar
    await act(async () => {
      setInputValue(container.querySelector('.doc-slider-input') as HTMLInputElement, "14");
    });
    const removeRuleBtn = container.querySelector('button[aria-label="Remove Monitor fiber"]') as HTMLButtonElement;
    await act(async () => removeRuleBtn.click());

    const saveBtn = container.querySelector(".doc-save-bar-submit") as HTMLButtonElement;
    await act(async () => saveBtn.click());

    expect(putBody.maxSugarGPerMeal).toBe(14);
    expect(putBody.avoidFoodsNote).toBe("Avoid sugary drinks");
    expect(putBody.rulesList).toEqual(["Pair carbs with protein"]);
    expect(notify).toHaveBeenCalledWith("Guideline saved");
    expect(refresh).toHaveBeenCalled();

    // Switch to Hypertension condition
    const htnBtn = Array.from(container.querySelectorAll(".doc-condition-btn")).find((b) =>
      b.textContent?.includes("Hypertension")
    ) as HTMLButtonElement;
    await act(async () => htnBtn.click());
    expect(container.textContent).toContain("Hypertension protocol");
  });

  it("renders DoctorQueue split view, Why flagged callout, collapsible patient snapshot, tab counts, and View patient link", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/api/doctor/reviews?status=PENDING")) {
        return mockOkJson({
          items: [
            {
              id: 201,
              messageId: 701,
              patientId: "patient-2",
              patientName: "Meera Nair",
              patientConditions: ["CKD"],
              question: "Can I add pickles?",
              answer: "High sodium foods like pickles should be avoided for CKD.",
              primaryReason: "HIGH_SODIUM",
              joinedReasons: "HIGH_SODIUM",
              status: "PENDING",
              createdAt: "2026-12-03T09:00:00Z",
              latestEvent: null,
            },
          ],
          counts: { PENDING: 1, APPROVED: 4, REJECTED: 1, FOLLOWED_UP: 2 },
        });
      }
      if (url.includes("/api/doctor/patients/patient-2")) {
        return mockOkJson({
          patient: { id: "patient-2", name: "Meera Nair", conditions: ["CKD"] },
          logs: [{ date: "2026-12-03", adherence: 76, systolic: 142, diastolic: 88, glucose: 98 }],
        });
      }
      if (url.includes("/api/doctor/guidelines")) {
        return mockOkJson({
          guidelines: [{ condition: "CKD", maxSodiumMgPerDay: 2000 }],
        });
      }
      return mockOkJson({ items: [] });
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorQueue data={{ items: [] }} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>
      );
    });

    expect(container.textContent).toContain("Meera Nair");
    expect(container.textContent).toContain("CKD");
    expect(container.textContent).toContain("Flag: High Sodium Alert");
    expect(container.textContent).toContain("Why flagged");
    expect(container.textContent).toContain("Patient snapshot");
    expect(container.textContent).toContain("142/88 mmHg");
    expect(container.textContent).toContain("76%");
    expect(container.textContent).toContain("2,000 mg/day");
    expect(container.querySelector('a[href="/doctor/patients/patient-2"]')?.textContent).toContain("View patient");
    expect(container.querySelector("#tab-approved")?.textContent).toContain("4");

    // Collapse patient snapshot rail
    const collapseBtn = Array.from(container.querySelectorAll(".doc-snapshot-toggle"))[0] as HTMLButtonElement;
    await act(async () => collapseBtn.click());
    expect(container.querySelector(".doc-snapshot-rows")).toBeNull();
  });

  it("displays pending Review queue count badge in Doctor sidebar via App", async () => {
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "doctor-1", email: "priya.doctor@nutronics.org", name: "Dr. Priya Menon", role: "DOCTOR" })
    );
    localStorage.setItem("nutronics_token", "doc-token");

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/api/auth/refresh")) {
        return { ok: false, status: 401, json: async () => ({}) } as Response;
      }
      if (url.includes("/api/doctor/dashboard")) {
        return mockOkJson({ queue: 3, patients: [] });
      }
      return mockOkJson({});
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/doctor/dashboard"]}>
          <App />
        </MemoryRouter>
      );
    });

    const badge = container.querySelector(".doc-nav-badge");
    expect(badge?.textContent).toBe("3");
  });
});
