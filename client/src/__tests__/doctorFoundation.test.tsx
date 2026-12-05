// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import App from "../App";
import {
  ActivityIcon,
  AdherenceRing,
  AreaChart,
  ChipEditor,
  ConditionIcon,
  DocumentRow,
  EmptyState,
  EventRail,
  FloatingSaveBar,
  KpiCard,
  Pill,
  RangeSlider,
  SegmentedBar,
  StackedBarChart,
} from "../components/doctor";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function mockOkJson(payload: any = {}) {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as Response;
}

describe("Doctor Portal Phase 1 – Foundation", () => {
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

  it("renders doctor shell with Care team label, topbar search, breadcrumbs, and omits patient care-card", async () => {
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "doctor-1", email: "priya.doctor@nutronics.org", name: "Dr. Priya Menon", role: "DOCTOR" }),
    );
    localStorage.setItem("nutronics_token", "doc-token");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/auth/refresh")) {
          return { ok: false, status: 401, json: async () => ({}) } as Response;
        }
        if (url.includes("/api/doctor/dashboard")) {
          return mockOkJson({ queue: 2, patients: [] });
        }
        return mockOkJson({});
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/doctor/dashboard"]}>
          <App />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector(".app-shell.doc-shell")).toBeTruthy();
    expect(container.querySelector(".care-card")).toBeNull();
    expect(container.querySelector(".user-mini")?.textContent).toContain("Dr. Priya Menon");
    expect(container.querySelector(".user-mini")?.textContent).toContain("Care team");
    expect(container.querySelector('input[aria-label="Search patients or records"]')).toBeTruthy();
    expect(container.querySelector('nav[aria-label="Breadcrumb"]')).toBeTruthy();
    expect(container.querySelector('select[aria-label="Text size"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Toggle high contrast"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Notifications"]')).toBeTruthy();
    expect(container.querySelector(".doc-nav-badge")?.textContent).toBe("2");
  });

  it("does not fall back to legacy chat count for Review queue sidebar badge when pendingReviewCount is 0", async () => {
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "doctor-1", email: "priya.doctor@nutronics.org", name: "Dr. Priya Menon", role: "DOCTOR" }),
    );
    localStorage.setItem("nutronics_token", "doc-token");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/auth/refresh")) {
          return { ok: false, status: 401, json: async () => ({}) } as Response;
        }
        if (url.includes("/api/doctor/verification-queue")) {
          return mockOkJson({
            pendingReviewCount: 0,
            items: [{ id: 99, patient_name: "Legacy", question: "Q", answer: "A" }],
          });
        }
        if (url.includes("/api/doctor/reviews")) {
          return mockOkJson({
            items: [],
            counts: { PENDING: 0, APPROVED: 1, REJECTED: 0, FOLLOWED_UP: 0 },
          });
        }
        return mockOkJson({});
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/doctor/verification"]}>
          <App />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector(".doc-nav-badge")).toBeNull();
  });

  it("syncs Review queue badge from /doctor/dashboard when landing directly on /doctor/guidelines", async () => {
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "doctor-1", email: "priya.doctor@nutronics.org", name: "Dr. Priya Menon", role: "DOCTOR" }),
    );
    localStorage.setItem("nutronics_token", "doc-token");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/auth/refresh")) {
          return { ok: false, status: 401, json: async () => ({}) } as Response;
        }
        if (url.includes("/api/doctor/guidelines")) {
          return mockOkJson({ guidelines: [] });
        }
        if (url.includes("/api/doctor/dashboard")) {
          return mockOkJson({ queue: 4, patients: [] });
        }
        return mockOkJson({});
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/doctor/guidelines"]}>
          <App />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector(".doc-nav-badge")?.textContent).toBe("4");
  });

  it("renders shared doctor components with expected accessibility and interactions", async () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    const onChipsChange = vi.fn();
    const onMetricChange = vi.fn();
    const onDownload = vi.fn();

    await act(async () => {
      root.render(
        <MemoryRouter>
          <div className="doc-page">
            <Pill tone="sos" dot>SOS · 2 days ago</Pill>
            <KpiCard label="Active SOS alerts" value={1} meta="Needs triage" tone="sos" dot />
            <AdherenceRing name="Meera Nair" percent={76} size="lg" />
            <SegmentedBar value={76} target={85} />
            <AreaChart
              points={[
                { label: "20 Nov", value: 136, displayValue: "136/84 mmHg" },
                { label: "3 Dec", value: 142, displayValue: "142/88 mmHg" },
              ]}
              normalRange={[100, 130]}
            />
            <StackedBarChart
              title="Sodium this week"
              days={[
                { label: "Mon", total: 1650 },
                { label: "Fri", total: 2210 },
              ]}
              limit={2000}
              limitLabel="Limit 2,000 mg/day"
              metrics={[
                { key: "calories", label: "Calories" },
                { key: "sodium", label: "Sodium" },
              ]}
              activeMetric="sodium"
              onMetricChange={onMetricChange}
            />
            <EventRail
              items={[
                { id: 1, title: "SOS raised", timestamp: "2 Dec · 21:14", tone: "sos" },
              ]}
            />
            <ul>
              <DocumentRow
                name="Renal panel.pdf"
                meta="Lab report · 2026-11-28"
                onDownload={onDownload}
              />
            </ul>
            <ChipEditor
              label="Rules"
              items={["Pair carbs with protein"]}
              onChange={onChipsChange}
              addLabel="Add rule"
            />
            <RangeSlider
              label="Max sodium per day"
              value={1800}
              min={500}
              max={3500}
              step={50}
              unit="mg"
              safeMax={2000}
              cautionMax={2400}
              baselineValue={2000}
              onChange={() => {}}
            />
            <FloatingSaveBar
              visible
              message="1 unsaved change in Diabetes"
              onDiscard={onDiscard}
              onSave={onSave}
            />
            <EmptyState
              icon={<ActivityIcon size={20} />}
              title="No data yet"
              description="Waiting for logs."
            />
            <ConditionIcon condition="CKD" />
          </div>
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("SOS · 2 days ago");
    expect(container.textContent).toContain("76%");
    expect(container.textContent).toContain("1 day over limit");
    expect(container.textContent).toContain("was 2,000 · edited");
    expect(container.textContent).toContain("1 unsaved change in Diabetes");

    const removeBtn = container.querySelector('button[aria-label="Remove Pair carbs with protein"]') as HTMLButtonElement;
    await act(async () => removeBtn.click());
    expect(onChipsChange).toHaveBeenCalledWith([]);

    const dlBtn = container.querySelector('button[aria-label="Download Renal panel.pdf"]') as HTMLButtonElement;
    await act(async () => dlBtn.click());
    expect(onDownload).toHaveBeenCalled();

    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Save changes"),
    ) as HTMLButtonElement;
    await act(async () => saveBtn.click());
    expect(onSave).toHaveBeenCalled();
  });
});
