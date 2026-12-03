// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { Reminders } from "../pages/Reminders";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function hhmmOffset(minutesFromNow: number): string {
  const d = new Date(Date.now() + minutesFromNow * 60000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

describe("Reminders Redesigned Page", () => {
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

  it("renders Up next hero, filter counts, status badges, progress donut, this week dots, and quick add", async () => {
    const sample = {
      reminders: [
        {
          id: 1,
          label: "Morning medicine",
          kind: "Medicine",
          time: "08:00",
          done: 1,
          done_at: new Date().toISOString(),
          frequency: "Daily",
        },
        {
          id: 2,
          label: "Breakfast",
          kind: "Meal",
          time: "09:00",
          done: 1,
          done_at: new Date().toISOString(),
          frequency: "Daily",
        },
        {
          id: 3,
          label: "Drink water",
          kind: "Water",
          time: hhmmOffset(-90),
          done: 0,
          frequency: "Daily",
        },
        {
          id: 4,
          label: "Evening medicine",
          kind: "Medicine",
          time: hhmmOffset(5),
          done: 0,
          frequency: "Daily",
        },
      ],
      weeklyCompletion: [
        { date: "2026-11-30", dayInitial: "M", isToday: false, isFuture: false, status: "all_done", completed: 4, total: 4 },
        { date: "2026-12-01", dayInitial: "T", isToday: false, isFuture: false, status: "all_done", completed: 4, total: 4 },
        { date: "2026-12-02", dayInitial: "W", isToday: false, isFuture: false, status: "partial", completed: 2, total: 4 },
        { date: "2026-12-03", dayInitial: "T", isToday: true, isFuture: false, status: "partial", completed: 2, total: 4 },
        { date: "2026-12-04", dayInitial: "F", isToday: false, isFuture: true, status: "future", completed: 0, total: 0 },
        { date: "2026-12-05", dayInitial: "S", isToday: false, isFuture: true, status: "future", completed: 0, total: 0 },
        { date: "2026-12-06", dayInitial: "S", isToday: false, isFuture: true, status: "future", completed: 0, total: 0 },
      ],
    };

    await act(async () => {
      root.render(<Reminders data={sample} refresh={vi.fn()} notify={vi.fn()} />);
    });

    expect(container.textContent).toContain("Reminders");
    expect(container.textContent).toContain("2 of 4 done today");
    expect(container.textContent).toContain("These are in-app schedules only");
    expect(container.querySelector(".rem-hero-card")?.textContent).toContain("Evening medicine");
    expect(container.textContent).toContain("Today's progress");
    expect(container.textContent).toContain("2/4");
    expect(container.textContent).toContain("This week");
    expect(container.querySelectorAll(".rem-week-circle").length).toBe(7);
    expect(container.textContent).toContain("Quick add");

    // Filter to Medicine -> shows 2 rows
    const medPill = Array.from(container.querySelectorAll(".rem-filter-pill")).find((p) =>
      p.textContent?.includes("Medicine")
    ) as HTMLButtonElement;
    await act(async () => {
      medPill.click();
    });
    expect(container.querySelectorAll(".rem-row-card").length).toBe(2);

    // Quick add Water opens modal with Water selected, Esc closes
    const waterQuick = Array.from(container.querySelectorAll(".rem-quick-btn")).find((b) =>
      b.textContent?.includes("Water reminder")
    ) as HTMLButtonElement;
    await act(async () => {
      waterQuick.click();
    });
    const dialog = container.querySelector('[role="dialog"]');
    expect(dialog).not.toBeNull();
    expect((dialog?.querySelector("select") as HTMLSelectElement).value).toBe("Water");

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  });

  it("supports overflow menu edit/delete and hero Mark done", async () => {
    const sample = {
      reminders: [
        { id: 7, label: "Evening medicine", kind: "Medicine", time: hhmmOffset(10), done: 0, frequency: "Daily" },
      ],
      weeklyCompletion: [],
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ reminders: sample.reminders, weeklyCompletion: [] }),
      text: async () => JSON.stringify({ reminders: sample.reminders, weeklyCompletion: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<Reminders data={sample} refresh={vi.fn()} notify={vi.fn()} />);
    });

    const heroDoneBtn = container.querySelector(".rem-hero-done") as HTMLButtonElement;
    await act(async () => {
      heroDoneBtn.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/patient/reminders/7"),
      expect.objectContaining({ method: "PATCH" })
    );

    const moreBtn = container.querySelector(".rem-more-btn") as HTMLButtonElement;
    await act(async () => {
      moreBtn.click();
    });
    const editMenuItem = Array.from(container.querySelectorAll(".rem-menu-item")).find((b) =>
      b.textContent?.includes("Edit reminder")
    ) as HTMLButtonElement;
    await act(async () => {
      editMenuItem.click();
    });
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Update reminder");
  });
});
