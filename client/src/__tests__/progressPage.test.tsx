// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, Root } from "react-dom/client";
import { Progress } from "../pages/Progress";
import {
  evaluateConcerningCheckIn,
  kgToLb,
  lbToKg,
  mgdlToMmol,
  mmolToMgdl,
} from "../components/progress/types";
import { validateProgressPhotoClient } from "../components/progress/photoUtils";
import { buildProgressDoctorPdf } from "../components/progress/doctorPdfExport";
import type { ProgressEntry, ProgressPhoto, ProgressSummary } from "../components/progress/types";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const TODAY = new Date().toISOString().slice(0, 10);

function makeEntry(overrides: Partial<ProgressEntry> = {}): ProgressEntry {
  return {
    id: 1,
    date: TODAY,
    adherence: 60,
    weight: 72.0,
    water: 1400,
    calories: 1500,
    systolic: null,
    diastolic: null,
    glucose: null,
    meals: 2,
    symptoms: "",
    symptomChips: [],
    notes: "",
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeSummary(entry: ProgressEntry | null): ProgressSummary {
  return {
    todayDate: TODAY,
    from: TODAY,
    to: TODAY,
    todayEntry: entry,
    latestEntry: entry,
    itemsDoneToday: entry ? 3 : 0,
    totalItemsPerDay: 5,
    photoLoggedToday: false,
    streakDays: entry ? 4 : 0,
    weight14dDelta: -0.8,
    averages: {
      weight: 72.0,
      water: 1400,
      calories: 1500,
      systolic: null,
      diastolic: null,
      glucose: null,
      adherence: 60,
    },
    deltas: {
      weight: -0.8,
      water: 200,
      calories: null,
      systolic: null,
      diastolic: null,
      glucose: null,
      adherence: 5,
    },
    entryCount: entry ? 1 : 0,
    goals: {
      weightTargetKg: 70,
      weightMinKg: 60,
      weightMaxKg: 80,
      waterTargetMl: 2000,
      caloriesTarget: 1800,
      caloriesMin: 1500,
      caloriesMax: 2100,
      systolicMax: 130,
      diastolicMax: 85,
      glucoseMin: 70,
      glucoseMax: 130,
      updatedAt: null,
    },
    insights: [],
  };
}

describe("My Progress – Today Home & Guided Check-In (Stage 2)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    localStorage.setItem("nutronics_token", "mock-token");
    (globalThis as any).URL.createObjectURL = vi.fn(() => "blob:mock-photo");
    (globalThis as any).URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  function setupMock(
    initialEntry: ProgressEntry | null = makeEntry(),
    initialPhotos: ProgressPhoto[] = []
  ) {
    let currentEntry = initialEntry ? { ...initialEntry } : null;
    let photosList = [...initialPhotos];
    const fn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = url.toString();
      if (
        (u.endsWith("/api/patient/progress") || u.includes("/api/patient/progress?")) &&
        (!init?.method || init.method === "GET")
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            logs: currentEntry ? [currentEntry] : [],
            summary: makeSummary(currentEntry),
            goals: makeSummary(currentEntry).goals,
          }),
        } as Response;
      }
      if (u.includes("/api/patient/progress/photos") && u.endsWith("/file")) {
        return {
          ok: true,
          status: 200,
          blob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: "image/jpeg" }),
        } as Response;
      }
      if (u.includes("/api/patient/progress/photos") && (!init?.method || init.method === "GET")) {
        return { ok: true, status: 200, json: async () => ({ photos: photosList }) } as Response;
      }
      if (u.includes("/api/patient/progress/photos") && init?.method === "DELETE") {
        photosList = [];
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
      }
      if (u.endsWith("/api/patient/progress/goals") && init?.method === "PUT") {
        const body = JSON.parse(String(init.body || "{}"));
        return {
          ok: true,
          status: 200,
          json: async () => ({ goals: { ...makeSummary(currentEntry).goals, ...body } }),
        } as Response;
      }
      if (u.includes("/api/patient/progress/entries/") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body || "{}"));
        currentEntry = makeEntry({ ...(currentEntry || {}), ...body });
        return {
          ok: true,
          status: 200,
          json: async () => ({ entry: currentEntry }),
        } as Response;
      }
      if (u.includes("/api/patient/progress/entries/") && init?.method === "PUT") {
        const body = JSON.parse(String(init.body || "{}"));
        currentEntry = makeEntry(body);
        return {
          ok: true,
          status: 200,
          json: async () => ({ entry: currentEntry }),
        } as Response;
      }
      if (u.includes("/api/patient/progress/entries/") && init?.method === "DELETE") {
        currentEntry = null;
        return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });
    vi.stubGlobal("fetch", fn);
    return fn;
  }

  it("converts kg<->lb and mg/dL<->mmol/L accurately and flags concerning values", () => {
    expect(kgToLb(72)).toBe(158.7);
    expect(lbToKg(158.7)).toBe(72);
    expect(mgdlToMmol(90)).toBe(5);
    expect(mmolToMgdl(5)).toBe(90);

    const ok = evaluateConcerningCheckIn({ systolic: 120, diastolic: 80, glucose: 95, notes: "Good" });
    expect(ok.concerning).toBe(false);

    const highBp = evaluateConcerningCheckIn({ systolic: 190, diastolic: 125, notes: "chest pain" });
    expect(highBp.concerning).toBe(true);
    expect(highBp.reasons.length).toBe(2);
  });

  it("renders Today home progress ring (3/5), quick-log tiles, and +250 ml water quick button", async () => {
    const fetchMock = setupMock(makeEntry());
    await act(async () => {
      root.render(<Progress notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(container.querySelector('[data-testid="today-ring-count"]')?.textContent).toBe("3/5");
    expect(container.querySelector('[data-testid="tile-weight"]')?.textContent).toContain("72.0 kg");
    expect(container.querySelector('[data-testid="tile-bp"]')?.textContent).toContain("Tap to log");

    // Toggle unit to lb
    const unitBtn = container.querySelector('[data-testid="toggle-weight-unit"]') as HTMLButtonElement;
    act(() => unitBtn.click());
    expect(container.querySelector('[data-testid="tile-weight"]')?.textContent).toContain("158.7 lb");

    // Quick +250 ml water
    const add250Btn = container.querySelector('[data-testid="quick-water-250"]') as HTMLButtonElement;
    await act(async () => {
      add250Btn.click();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(
      fetchMock.mock.calls.some(([u, init]) =>
        String(u).includes("/entries/") &&
        init?.method === "PATCH" &&
        String(init.body).includes('"water":1650')
      )
    ).toBe(true);
    expect(container.querySelector('[data-testid="checkin-undo-toast"]')).not.toBeNull();
  });

  it("walks through guided check-in, restores auto-saved draft, flags concerning BP, and saves", async () => {
    setupMock(null);
    await act(async () => {
      root.render(<Progress notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    expect(container.querySelector('[data-testid="history-empty-list"]')).not.toBeNull();

    // Open guided check-in on Step 1
    const addBtn = container.querySelector('[data-testid="add-checkin-button"]') as HTMLButtonElement;
    act(() => addBtn.click());
    expect(container.querySelector('[data-testid="checkin-step-1"]')).not.toBeNull();

    // Step 1 -> Step 2 -> Step 3
    act(() => {
      (container.querySelector('[data-testid="weight-plus-button"]') as HTMLButtonElement).click();
    });
    act(() => {
      (container.querySelector('[data-testid="checkin-continue-button"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="checkin-step-2"]')).not.toBeNull();
    act(() => {
      (container.querySelector('[data-testid="checkin-skip-button"]') as HTMLButtonElement).click();
    });

    // Step 3: Enter concerning BP 190/122
    expect(container.querySelector('[data-testid="checkin-step-3"]')).not.toBeNull();
    const sysInput = container.querySelector('[data-testid="systolic-input"]') as HTMLInputElement;
    const diaInput = container.querySelector('[data-testid="diastolic-input"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(sysInput, "190");
      sysInput.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(diaInput, "122");
      diaInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      (container.querySelector('[data-testid="checkin-continue-button"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="checkin-step-4"]')).not.toBeNull();
    act(() => {
      (container.querySelector('[data-testid="checkin-continue-button"]') as HTMLButtonElement).click();
    });

    // Step 5: Safety warning card with SOS shortcut must appear
    expect(container.querySelector('[data-testid="checkin-step-5"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="concerning-safety-card"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="safety-sos-shortcut"]')).not.toBeNull();

    // Verify auto-saved draft exists in localStorage
    expect(localStorage.getItem(`nutronics_progress_draft_${TODAY}`)).not.toBeNull();

    await act(async () => {
      (container.querySelector('[data-testid="checkin-save-button"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(container.querySelector('[data-testid="guided-checkin-modal"]')).toBeNull();
    expect(container.querySelector('[data-testid="checkin-undo-toast"]')).not.toBeNull();
  });

  it("switches trends ranges and metrics, updates goals, and edits/deletes/adds missed days in History", async () => {
    const fetchMock = setupMock(makeEntry());
    await act(async () => {
      root.render(<Progress notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    // Switch range to 30D
    await act(async () => {
      (container.querySelector('[data-testid="range-30D"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/patient/progress?from="))).toBe(true);

    // Switch metric chips
    act(() => {
      (container.querySelector('[data-testid="metric-chip-bp"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="trends-section"]')?.textContent).toContain("Target systolic");

    // Edit targets modal
    act(() => {
      (container.querySelector('[data-testid="edit-goals-button"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="goals-modal"]')).not.toBeNull();
    await act(async () => {
      (container.querySelector('[data-testid="save-goals-button"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(
      fetchMock.mock.calls.some(([u, init]) =>
        String(u).endsWith("/api/patient/progress/goals") && init?.method === "PUT"
      )
    ).toBe(true);

    // History edit & delete
    act(() => {
      (container.querySelector(`[data-testid="edit-entry-${TODAY}"]`) as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="guided-checkin-modal"]')).not.toBeNull();
    act(() => {
      (container.querySelector('[data-testid="checkin-back-button"]') as HTMLButtonElement).click();
    });

    act(() => {
      (container.querySelector(`[data-testid="delete-entry-${TODAY}"]`) as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector(`[data-testid="confirm-delete-entry-${TODAY}"]`) as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(
      fetchMock.mock.calls.some(([u, init]) =>
        String(u).endsWith(`/entries/${TODAY}`) && init?.method === "DELETE"
      )
    ).toBe(true);

    // Add missed day opens date picker and check-in modal
    act(() => {
      (container.querySelector('[data-testid="add-missed-day-button"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="missed-day-picker"]')).not.toBeNull();
    act(() => {
      (container.querySelector('[data-testid="missed-day-continue"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="guided-checkin-modal"]')).not.toBeNull();
  });

  it("validates HEIC/JPG/oversized photos, handles denied camera fallback, and renders viewer + compare slider + delete all", async () => {
    const okHeic = new File([new Uint8Array(64)], "pic.heic", { type: "image/heic" });
    expect(validateProgressPhotoClient(okHeic)).toBeNull();

    const badFile = new File(["pdf"], "doc.pdf", { type: "application/pdf" });
    expect(validateProgressPhotoClient(badFile)).toContain("Wrong file type");

    const huge = new File(["a"], "big.jpg", { type: "image/jpeg" });
    Object.defineProperty(huge, "size", { value: 16 * 1024 * 1024 });
    expect(validateProgressPhotoClient(huge)).toContain("too large");

    const samplePhotos: ProgressPhoto[] = [
      { id: 10, photoDate: TODAY, category: "front", note: "Today", mimeType: "image/jpeg", sizeBytes: 1024, createdAt: TODAY },
      { id: 9, photoDate: "2026-11-15", category: "front", note: "Before", mimeType: "image/jpeg", sizeBytes: 1024, createdAt: "2026-11-15" },
    ];
    const fetchMock = setupMock(makeEntry(), samplePhotos);

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          const err = new Error("Denied");
          err.name = "NotAllowedError";
          throw err;
        }),
      },
    });

    await act(async () => {
      root.render(<Progress notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    // Timeline grid renders 2 photos
    expect(container.querySelector('[data-testid="photos-timeline-grid"]')).not.toBeNull();

    // Open full-screen viewer
    act(() => {
      (container.querySelector('[data-testid="photo-card-10"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="photo-fullscreen-viewer"]')).not.toBeNull();
    act(() => {
      (container.querySelector('button[aria-label="Close photo viewer"]') as HTMLButtonElement).click();
    });

    // Open compare slider
    act(() => {
      (container.querySelector('[data-testid="open-compare-button"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="photo-compare-modal"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="compare-range-slider"]')).not.toBeNull();
    act(() => {
      (container.querySelector('button[aria-label="Close comparison"]') as HTMLButtonElement).click();
    });

    // Denied camera shows fallback notice + input
    await act(async () => {
      (container.querySelector('[data-testid="take-progress-photo-button"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(container.querySelector('[data-testid="progress-camera-fallback-notice"]')?.textContent).toContain("denied");
    expect(container.querySelector('[data-testid="progress-camera-fallback-input"]')).not.toBeNull();
    act(() => {
      (container.querySelector('button[aria-label="Close camera"]') as HTMLButtonElement).click();
    });

    // Delete all photos via menu
    act(() => {
      (container.querySelector('[data-testid="photos-menu-button"]') as HTMLButtonElement).click();
    });
    act(() => {
      (container.querySelector('[data-testid="delete-all-photos-button"]') as HTMLButtonElement).click();
    });
    await act(async () => {
      (container.querySelector('[data-testid="confirm-delete-all-photos"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(
      fetchMock.mock.calls.some(([u, init]) =>
        String(u).endsWith("/api/patient/progress/photos") && init?.method === "DELETE"
      )
    ).toBe(true);
  });

  it("builds valid doctor PDF with flagged readings and optional photo, and opens ExportDoctorModal", async () => {
    const flaggedEntry = makeEntry({
      systolic: 150,
      diastolic: 95,
      glucose: 165,
      symptomChips: ["Tired"],
      notes: "High reading after dinner",
    });
    const sum = makeSummary(flaggedEntry);
    const pdfBlob = buildProgressDoctorPdf({
      patientName: "Aarav Sharma",
      from: TODAY,
      to: TODAY,
      entries: [flaggedEntry],
      summary: sum,
      goals: sum.goals,
      weightUnit: "kg",
      glucoseUnit: "mg/dL",
      includeNotes: true,
      photos: [
        {
          photoDate: TODAY,
          category: "front",
          note: "Check",
          jpegBytes: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
          width: 400,
          height: 400,
        },
      ],
      disclaimer: "General guidance, not a substitute for professional medical advice.",
    });

    expect(pdfBlob.type).toBe("application/pdf");
    const pdfText = new TextDecoder("latin1").decode(await pdfBlob.arrayBuffer());
    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfText).toContain("/Count 2");
    expect(pdfText).toContain("NUTRONICS - PATIENT PROGRESS SUMMARY FOR CLINICIAN");
    expect(pdfText).toContain("FLAGGED READINGS");
    expect(pdfText).toContain("/DCTDecode");

    setupMock(flaggedEntry);
    await act(async () => {
      root.render(<Progress data={{ user: { name: "Aarav Sharma" } }} notify={() => {}} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    act(() => {
      (container.querySelector('[data-testid="export-doctor-button"]') as HTMLButtonElement).click();
    });
    expect(container.querySelector('[data-testid="export-doctor-modal"]')).not.toBeNull();
    await act(async () => {
      (container.querySelector('[data-testid="confirm-export-pdf-button"]') as HTMLButtonElement).click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(container.querySelector('[data-testid="export-doctor-modal"]')).toBeNull();
  });
});
