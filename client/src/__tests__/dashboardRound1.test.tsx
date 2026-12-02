import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";

import { Breadcrumbs, buildBreadcrumbs, ROUTE_LABELS } from "../components/Breadcrumbs";
import { AdherenceOverview } from "../components/AdherenceOverview";
import { useAdherenceData } from "../hooks/useAdherenceData";

function HookHarness({ dashboardData }: { dashboardData: any }) {
  const res = useAdherenceData(dashboardData);
  return <pre data-result={JSON.stringify(res)} />;
}

function evalHook(dashboardData: any) {
  const html = renderToStaticMarkup(<HookHarness dashboardData={dashboardData} />);
  const match = html.match(/data-result="([^"]*)"/);
  if (!match) throw new Error("Failed to extract hook result");
  const decoded = match[1]
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
  return JSON.parse(decoded);
}

describe("Breadcrumbs component & route mapping", () => {
  it("maps all patient sidebar routes to exact labels", () => {
    expect(ROUTE_LABELS["/patient/home"]).toBe("Overview");
    expect(ROUTE_LABELS["/patient/diet"]).toBe("My diet plan");
    expect(ROUTE_LABELS["/patient/reminders"]).toBe("Reminders");
    expect(ROUTE_LABELS["/patient/progress"]).toBe("My progress");
    expect(ROUTE_LABELS["/patient/assistant"]).toBe("Nutrition assistant");
    expect(ROUTE_LABELS["/patient/records"]).toBe("Health records");
    expect(ROUTE_LABELS["/patient/devices"]).toBe("Connected devices");
    expect(ROUTE_LABELS["/patient/profile"]).toBe("Profile & settings");
  });

  it("renders 'Nutronics' as a link to '/' by default and last segment as non-clickable aria-current='page'", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/patient/diet"]}>
        <Breadcrumbs />
      </MemoryRouter>,
    );
    expect(html).toContain('aria-label="Breadcrumb"');
    expect(html).toContain('<a class="crumb-link" href="/">Nutronics</a>');
    expect(html).toContain('<span class="crumb-current" aria-current="page">My diet plan</span>');
    expect(html).not.toContain('<a class="crumb-link" href="/patient/diet">My diet plan</a>');
  });

  it("supports custom homeTo for signed-in users so 'Nutronics' links to their dashboard", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={["/patient/reminders"]}>
        <Breadcrumbs homeTo="/patient/home" />
      </MemoryRouter>,
    );
    expect(html).toContain('<a class="crumb-link" href="/patient/home">Nutronics</a>');
    expect(html).toContain('aria-current="page">Reminders</span>');
  });

  it("builds intermediate clickable segments for nested routes", () => {
    const trail = buildBreadcrumbs("/patient/diet/meal-1");
    expect(trail).toEqual([
      { label: "Nutronics", to: "/" },
      { label: "My diet plan", to: "/patient/diet" },
      { label: "Meal details" },
    ]);

    const doctorTrail = buildBreadcrumbs("/doctor/patients/p-42");
    expect(doctorTrail).toEqual([
      { label: "Nutronics", to: "/" },
      { label: "Overview", to: "/doctor/dashboard" },
      { label: "Patient clinical detail" },
    ]);
  });

  it("falls back to a readable label for unknown routes without crashing", () => {
    const trail = buildBreadcrumbs("/patient/sleep-quality-log");
    expect(trail).toEqual([
      { label: "Nutronics", to: "/" },
      { label: "Sleep Quality Log" },
    ]);
  });
});

describe("useAdherenceData & AdherenceOverview", () => {
  it("returns loading state when dashboardData is null", () => {
    const res = evalHook(null);
    expect(res.loading).toBe(true);
    expect(res.data).toBeNull();
  });

  it("returns empty state when no days have logged data (empty week)", () => {
    const res = evalHook({
      weeklyAdherence: {
        weeklyPercent: 0,
        trendDeltaPercent: null,
        streakDays: 0,
        days: [
          { dayLabel: "Mon", dateLabel: "Mon, 26 Nov", completed: 0, total: 0, percent: null, isToday: false },
          { dayLabel: "Tue", dateLabel: "Tue, 27 Nov", completed: 0, total: 0, percent: null, isToday: true },
        ],
        categories: [
          { key: "medicine", label: "Medicine", completed: 0, total: 0 },
          { key: "meals", label: "Meals", completed: 0, total: 0 },
          { key: "hydration", label: "Hydration", completed: 0, total: 0 },
        ],
      },
    });
    expect(res.loading).toBe(false);
    expect(res.isEmpty).toBe(true);

    const html = renderToStaticMarkup(<AdherenceOverview data={{ weeklyAdherence: res.data }} />);
    expect(html).toContain("No adherence logs recorded yet this week");
  });

  it("hides trend pill and streak badge when trendDeltaPercent is null and streakDays is 0 (partial week)", () => {
    const payload = {
      weeklyAdherence: {
        weeklyPercent: 75,
        trendDeltaPercent: null,
        streakDays: 0,
        days: [
          { dayLabel: "Mon", dateLabel: "Mon, 26 Nov", completed: 0, total: 0, percent: null, isToday: false },
          { dayLabel: "Tue", dateLabel: "Tue, 27 Nov", completed: 3, total: 4, percent: 75, isToday: true },
        ],
        categories: [
          { key: "medicine", label: "Medicine", completed: 2, total: 2 },
          { key: "meals", label: "Meals", completed: 3, total: 3 },
          { key: "hydration", label: "Hydration", completed: 1, total: 1 },
        ],
      },
    };
    const res = evalHook(payload);
    expect(res.isEmpty).toBe(false);
    expect(res.data.trendDeltaPercent).toBeNull();
    expect(res.data.streakDays).toBe(0);

    const html = renderToStaticMarkup(<AdherenceOverview data={payload} />);
    expect(html).toContain("75%");
    expect(html).not.toContain("vs last week");
    expect(html).not.toContain("-day streak");
  });

  it("renders trend pill and streak badge when full week + >=2 weeks history exist", () => {
    const payload = {
      weeklyAdherence: {
        weeklyPercent: 82,
        trendDeltaPercent: 6,
        streakDays: 5,
        days: [
          { dayLabel: "Thu", dateLabel: "Thu, 26 Nov", completed: 4, total: 5, percent: 80, isToday: false },
          { dayLabel: "Fri", dateLabel: "Fri, 27 Nov", completed: 4, total: 5, percent: 80, isToday: false },
          { dayLabel: "Sat", dateLabel: "Sat, 28 Nov", completed: 5, total: 5, percent: 100, isToday: false },
          { dayLabel: "Sun", dateLabel: "Sun, 29 Nov", completed: 4, total: 5, percent: 80, isToday: false },
          { dayLabel: "Mon", dateLabel: "Mon, 30 Nov", completed: 4, total: 5, percent: 80, isToday: false },
          { dayLabel: "Tue", dateLabel: "Tue, 1 Dec", completed: 4, total: 5, percent: 80, isToday: false },
          { dayLabel: "Wed", dateLabel: "Wed, 2 Dec", completed: 3, total: 4, percent: 75, isToday: true },
        ],
        categories: [
          { key: "medicine", label: "Medicine", completed: 8, total: 10 },
          { key: "meals", label: "Meals", completed: 18, total: 21 },
          { key: "hydration", label: "Hydration", completed: 6, total: 7 },
        ],
      },
    };
    const html = renderToStaticMarkup(<AdherenceOverview data={payload} />);
    expect(html).toContain("82%");
    expect(html).toContain("↑ 6% vs last week");
    expect(html).toContain("5-day streak");
    expect(html).toContain("8/10");
    expect(html).toContain("18/21");
    expect(html).toContain("6/7");
  });
});
