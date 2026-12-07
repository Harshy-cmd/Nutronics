// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import App from "../App";
import { AdminDashboard } from "../pages/AdminDashboard";
import { AdminUsers } from "../pages/AdminUsers";
import { AdminPanel } from "../pages/AdminPanel";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function mockJson(payload: any = {}, ok = true, status = 200) {
  return {
    ok,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  } as Response;
}

describe("Admin Portal Redesign", () => {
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

  it("renders AdminDashboard KPIs, range selector, patient filter, and AI guidance review donut", async () => {
    const onQueryChange = vi.fn();
    const sample = {
      activePatients: 4,
      totalPatients: 4,
      unassignedPatients: 1,
      activeDoctors: 3,
      totalDoctors: 4,
      doctorAvatars: [
        { id: "doc-1", name: "Dr. Priya Menon", initials: "PM" },
        { id: "doc-2", name: "Deepak", initials: "D" },
      ],
      sosThisWeek: 0,
      sosLastWeek: 1,
      sosWeeklySeries: [
        { weekStart: "10/25", count: 0 },
        { weekStart: "11/15", count: 1 },
      ],
      verificationRate: 85,
      reviewSummary: {
        verified: 11,
        pending: 0,
        rejected: 1,
        unreviewed: 1,
        total: 13,
        rate: 85,
      },
      careActivity: {
        days: 14,
        patientId: "ALL",
        patients: [{ id: "patient-1", name: "Aarav Sharma" }],
        periodAverage: 78.3,
        priorAverage: 80.9,
        deltaPts: -2.6,
        bestDay: { date: "2026-11-27", adherence: 87 },
        logsReceived: 52,
        expectedLogs: 56,
        dailySeries: [
          { date: "2026-11-26", adherence: 78, count: 4 },
          { date: "2026-11-27", adherence: 87, count: 4 },
        ],
        priorSeries: [
          { date: "2026-11-12", adherence: 82 },
          { date: "2026-11-13", adherence: 80 },
        ],
      },
      configFlags: { aiEngineEnabled: true, autoVerifyGuidelineMatches: true },
    };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AdminDashboard data={sample} adminName="Harsh Yadav" onQueryChange={onQueryChange} />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("Harsh");
    expect(container.textContent).toContain("Active patients");
    expect(container.textContent).toContain("1 unassigned");
    expect(container.textContent).toContain("active of 4 doctors");
    expect(container.textContent).toContain("Queue clear");
    expect(container.textContent).toContain("78.3%");
    expect(container.textContent).toContain("13");
    expect(container.textContent).toContain("AI engine on");
    expect(container.textContent).toContain("Auto-verify on");

    // Interactive AI guidance review donut: clicking Verified pins & updates center readout
    const verifiedBtn = Array.from(container.querySelectorAll(".adm-donut-btn")).find((b) =>
      b.textContent?.includes("Verified"),
    ) as HTMLButtonElement;
    expect(verifiedBtn).toBeTruthy();
    await act(async () => {
      verifiedBtn.click();
    });
    expect(container.querySelector(".adm-donut-center")?.textContent).toContain("11");
    expect(container.querySelector(".adm-donut-center")?.textContent).toContain("Verified · 85%");
    await act(async () => {
      verifiedBtn.click();
    });
    expect(container.querySelector(".adm-donut-center")?.textContent).toContain("13answers");

    const btn30 = container.querySelector('[data-testid="adm-range-30"]') as HTMLButtonElement;
    await act(async () => {
      btn30.click();
    });
    expect(onQueryChange).toHaveBeenCalledWith("days=30&patientId=ALL");

    const select = container.querySelector(
      'select[aria-label="Filter care activity by patient"]',
    ) as HTMLSelectElement;
    await act(async () => {
      select.value = "patient-1";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(onQueryChange).toHaveBeenCalledWith("days=30&patientId=patient-1");
  });

  it("renders AdminUsers table, care-team assignment popover, and Provision staff drawer", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(mockJson({ ok: true }));
    const refresh = vi.fn();
    const notify = vi.fn();
    localStorage.setItem("nutronics_token", "tok");

    const sample = {
      users: [
        {
          id: "admin-1",
          name: "Harsh Yadav",
          email: "harsh@nutronics.org",
          role: "ADMIN",
          active: 1,
          created_at: "2026-08-28 10:00:00",
        },
        {
          id: "doc-1",
          name: "Dr. Priya Menon",
          email: "priya@nutronics.org",
          role: "DOCTOR",
          active: 1,
          created_at: "2026-09-02 10:00:00",
        },
        {
          id: "patient-1",
          name: "Aarav Sharma",
          email: "aarav@nutronics.org",
          role: "PATIENT",
          active: 1,
          created_at: "2026-09-05 10:00:00",
        },
      ],
      doctors: [{ id: "doc-1", name: "Dr. Priya Menon", email: "priya@nutronics.org" }],
      assignments: [],
      summary: {
        total: 3,
        active: 3,
        patientsTotal: 1,
        patientsActive: 1,
        doctorsTotal: 1,
        doctorsActive: 1,
        adminsTotal: 1,
        adminsActive: 1,
        unassignedPatients: 1,
      },
    };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AdminUsers data={sample} currentUserId="admin-1" refresh={refresh} notify={notify} />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("User management");
    expect(container.textContent).toContain("Admins · 1 active");
    expect(container.textContent).toContain("YOU");
    expect(container.textContent).toContain("Full portal access");
    expect(container.textContent).toContain("Unassigned");
    expect(container.textContent).toContain("Showing 3 of 3 people");

    // Self row has no Deactivate button; other active rows do
    const deactivateButtons = Array.from(container.querySelectorAll("button")).filter(
      (b) => b.textContent?.trim() === "Deactivate",
    );
    expect(deactivateButtons).toHaveLength(2);

    // Open Assign doctors popover for Aarav Sharma
    const assignBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("+ Assign"),
    ) as HTMLButtonElement;
    await act(async () => {
      assignBtn.click();
    });
    const checkbox = container.querySelector('.adm-assign-popover input[type="checkbox"]') as HTMLInputElement;
    expect(checkbox).toBeTruthy();
    await act(async () => {
      checkbox.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/assignments/patient-1"),
      expect.objectContaining({ method: "PUT" }),
    );

    // Open Provision staff drawer & submit
    const openDrawerBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Provision staff"),
    ) as HTMLButtonElement;
    await act(async () => {
      openDrawerBtn.click();
    });
    expect(container.textContent).toContain("Provision staff account");

    const nameInput = container.querySelector('input[placeholder="Dr. Ananya Rao"]') as HTMLInputElement;
    const emailInput = container.querySelector('input[placeholder="name@nutronics.org"]') as HTMLInputElement;
    await act(async () => {
      setInputValue(nameInput, "Dr. Ananya Rao");
      setInputValue(emailInput, "ananya@nutronics.org");
    });

    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Provision doctor"),
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/users"),
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          name: "Dr. Ananya Rao",
          email: "ananya@nutronics.org",
          role: "DOCTOR",
        }),
      }),
    );
  });

  it("renders AdminPanel switches, stepper, migrations, activity filter, and reset demo modal", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(mockJson({ ok: true }));
    const refresh = vi.fn();
    const notify = vi.fn();
    localStorage.setItem("nutronics_token", "tok");

    const sample = {
      config: {
        aiEngineEnabled: "true",
        autoVerifyGuidelineMatches: "true",
        externalApisEnabled: "false",
        sosCountdownSeconds: "5",
        maintenanceBanner: "",
        migration_chat_verified_v3: "done",
        migration_multi_dish_meals_v1: "done",
      },
      verified: 18,
      pending: 0,
      rejected: 2,
      audit: [
        {
          id: 2,
          actor_name: "Dr. Priya Menon",
          action: "patient_dossier_read",
          entity_type: "patient",
          entity_id: "patient-1",
          created_at: "2026-12-05 04:37:00",
        },
        {
          id: 1,
          actor_name: "Harsh Yadav",
          action: "account_activation_changed",
          entity_type: "user",
          entity_id: "admin-1",
          created_at: "2026-12-04 08:01:00",
        },
      ],
      deletionRequests: [],
    };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AdminPanel data={sample} refresh={refresh} notify={notify} />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("System settings");
    expect(container.textContent).toContain("migration_chat_verified_v3");
    expect(container.textContent).toContain("No pending deletion requests.");
    expect(container.textContent).toContain("2 events · newest first");

    // Toggle AI guidance engine switch
    const aiSwitch = container.querySelector('button[aria-label="Toggle AI guidance engine"]') as HTMLButtonElement;
    await act(async () => {
      aiSwitch.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/config"),
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ aiEngineEnabled: "false" }),
      }),
    );

    // Increase SOS countdown
    const incSosBtn = container.querySelector('button[aria-label="Increase SOS countdown"]') as HTMLButtonElement;
    await act(async () => {
      incSosBtn.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/config"),
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ sosCountdownSeconds: "6" }),
      }),
    );

    // Filter activity by Accounts
    const accountsCatBtn = Array.from(container.querySelectorAll(".adm-cat-pill")).find(
      (b) => b.textContent?.trim() === "Accounts",
    ) as HTMLButtonElement;
    await act(async () => {
      accountsCatBtn.click();
    });
    expect(container.textContent).toContain("1 events · newest first");
    expect(container.textContent).toContain("Account Activation Changed");
    expect(container.textContent).not.toContain("Patient Dossier Read");

    // Reset demo data modal
    const resetBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Reset demo data"),
    ) as HTMLButtonElement;
    await act(async () => {
      resetBtn.click();
    });
    expect(container.textContent).toContain("Reset demo settings?");
    const confirmReset = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Restore defaults"),
    ) as HTMLButtonElement;
    await act(async () => {
      confirmReset.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/admin/reset-demo"),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("renders Admin shell in App with Live sync, segmented text controls, badges, and Notifications popover", async () => {
    localStorage.setItem("nutronics_token", "tok");
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({
        id: "admin-1",
        email: "harsh@nutronics.org",
        name: "Harsh Yadav",
        role: "ADMIN",
      }),
    );

    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
      const u = String(url);
      if (u.includes("/auth/refresh")) {
        return mockJson({
          token: "tok",
          user: { id: "admin-1", email: "harsh@nutronics.org", name: "Harsh Yadav", role: "ADMIN" },
        });
      }
      if (u.includes("/admin/notifications")) {
        return mockJson({
          notifications: [
            {
              id: 10,
              actor_name: "Dr. Priya Menon",
              action: "patient_dossier_read",
              entity_type: "patient",
              entity_id: "patient-1",
              created_at: new Date().toISOString(),
            },
          ],
          unassignedPatients: 1,
          pendingReviews: 2,
          pendingDeletionRequests: 0,
        });
      }
      if (u.includes("/maintenance-banner")) {
        return mockJson({ maintenanceBanner: "" });
      }
      if (u.includes("/admin/stats")) {
        return mockJson({
          activePatients: 4,
          totalPatients: 4,
          unassignedPatients: 1,
          activeDoctors: 3,
          totalDoctors: 4,
          doctorAvatars: [],
          sosThisWeek: 0,
          sosLastWeek: 1,
          sosWeeklySeries: [],
          verificationRate: 76,
          reviewSummary: { verified: 13, pending: 2, rejected: 1, unreviewed: 1, total: 17, rate: 76 },
          careActivity: {
            days: 14,
            patientId: "ALL",
            patients: [],
            periodAverage: 80,
            priorAverage: 0,
            deltaPts: 80,
            bestDay: null,
            logsReceived: 50,
            expectedLogs: 56,
            dailySeries: [],
            priorSeries: [],
          },
          configFlags: { aiEngineEnabled: true, autoVerifyGuidelineMatches: true },
          pendingDeletionRequests: 0,
        });
      }
      return mockJson({});
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/admin/dashboard"]}>
          <App />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector(".admin-shell")).toBeTruthy();
    expect(container.querySelector(".nx-fluid-nav")).toBeTruthy();
    expect(container.textContent).toContain("Live sync");
    expect(container.textContent).toContain("Nutronics Admin · v3");
    expect(container.querySelector('.adm-text-size-group button')).toBeTruthy();

    // Open CommandPalette via topbar Search trigger
    const searchTrigger = container.querySelector('button[aria-label="Open command palette"]') as HTMLButtonElement;
    expect(searchTrigger).toBeTruthy();
    await act(async () => {
      searchTrigger.click();
    });
    expect(container.querySelector('[role="dialog"][aria-label="Command palette"]')).toBeTruthy();
    expect(container.textContent).toContain("Overview — Platform Operations");
    expect(container.textContent).toContain("User Management — Staff & Patients");
    expect(container.textContent).toContain("System Settings — AI & Audit");
    const closePaletteBtn = container.querySelector('button[aria-label="Close command palette"]') as HTMLButtonElement;
    await act(async () => {
      closePaletteBtn.click();
    });

    // Badges in sidebar
    const badges = Array.from(container.querySelectorAll(".adm-nav-badge")).map((b) =>
      b.textContent?.trim(),
    );
    expect(badges).toEqual(["1", "2"]);

    // Open Notifications popover
    const bellBtn = container.querySelector('button[aria-label="Notifications"]') as HTMLButtonElement;
    await act(async () => {
      bellBtn.click();
    });
    expect(container.querySelector(".adm-notif-popover")).toBeTruthy();
    expect(container.textContent).toContain("1 new");
    expect(container.textContent).toContain("Dr. Priya Menon");
    expect(container.textContent).toContain("patient dossier read");
  });
});
