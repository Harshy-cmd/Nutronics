// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import App from "../App";
import { Landing } from "../pages/Landing";
import { AuthPage } from "../components/AuthPage";
import { ForgotPasswordPage } from "../components/ForgotPasswordPage";
import { ResetPasswordPage } from "../components/ResetPasswordPage";
import { AdminDashboard } from "../pages/AdminDashboard";
import { AdminPanel } from "../pages/AdminPanel";
import { AdminUsers } from "../pages/AdminUsers";
import { DoctorDashboard } from "../pages/DoctorDashboard";
import { DoctorGuidelines } from "../pages/DoctorGuidelines";
import { DoctorPatientDetail } from "../pages/DoctorPatientDetail";
import { Assistant } from "../pages/Assistant";
import { DietPlan } from "../pages/DietPlan";
import { HealthRecords } from "../pages/HealthRecords";
import { PatientDashboard } from "../pages/PatientDashboard";
import { Profile } from "../pages/Profile";
import { Reminders } from "../pages/Reminders";
import {
  AnimatedContent,
  AuroraBackground,
  BlurText,
  CountUp,
  DotGridBackground,
  SpotlightCard,
  Step,
  Stepper,
} from "@/components/motion";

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

describe("Atelier Clinical Redesign", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    document.documentElement.setAttribute("data-theme", "light");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders Landing editorial sections, interactive preview controls, FAQ accordion, and switches Light/Dark theme", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <Landing login={vi.fn()} user={null} />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("Nutrition guidance your doctor stands behind.");
    expect(container.textContent).toContain("Breakfast · Chole & moong dal");
    expect(container.textContent).toContain("1,240 kcal");

    const markBtn = container.querySelector(".nx-l-eaten-btn") as HTMLButtonElement;
    expect(markBtn).toBeTruthy();
    await act(async () => {
      markBtn.click();
    });
    expect(container.textContent).toContain("1,650 kcal");
    expect(markBtn.textContent).toBe("Eaten");

    const remindersTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes("Reminders"),
    ) as HTMLButtonElement;
    expect(remindersTab).toBeTruthy();

    await act(async () => {
      remindersTab.click();
    });
    expect(container.textContent).toContain("Morning medicines");
    expect(container.textContent).toContain("5 / 8");

    const aiTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes("AI + Doctor"),
    ) as HTMLButtonElement;
    await act(async () => {
      aiTab.click();
    });
    expect(container.textContent).toContain("Trusted · reviewed by Dr. Priya Menon");
    expect(container.textContent).toContain("Pending review");

    const qrTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes("Emergency QR"),
    ) as HTMLButtonElement;
    expect(qrTab).toBeTruthy();
    await act(async () => {
      qrTab.click();
    });
    expect(container.textContent).toContain("Emergency QR summary");
    expect(container.textContent).toContain("Allergies: Peanuts · Shellfish");

    const doctorsTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent === "Doctors",
    ) as HTMLButtonElement;
    expect(doctorsTab).toBeTruthy();
    await act(async () => {
      doctorsTab.click();
    });
    expect(container.textContent).toContain("Clinical precision & rapid triage");

    const themeBtn = container.querySelector('button[aria-label="Switch to dark mode"]') as HTMLButtonElement;
    expect(themeBtn).toBeTruthy();
    await act(async () => {
      themeBtn.click();
    });
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("nutronics_theme")).toBe("dark");
  });

  it("renders split-screen AuthPage with distinct role briefings for doctor", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <AuthPage
            login={vi.fn()}
            register={vi.fn()}
            loginWithGoogle={vi.fn()}
            requestOtp={vi.fn()}
            loginWithOtp={vi.fn()}
            portalRole="DOCTOR"
            disclaimer="General guidance"
          />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector(".nx-auth-aside.is-doctor")).toBeTruthy();
    expect(container.textContent).toContain("CLINICAL WORKSPACE");
    expect(container.textContent).toContain("Doctor sign in");
  });

  it("renders interactive live charts on DoctorPatientDetail with time window, scale toggle, and bar readout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        mockOkJson({
          guidelines: [{ condition: "HYPERTENSION", maxCaloriesPerDay: 2000, maxSodiumMgPerDay: 1500 }],
        }),
      ),
    );

    const sample = {
      patient: { id: "patient-1", name: "Aarav Sharma", age: 68, conditions: ["HYPERTENSION"], allergies: [] },
      logs: Array.from({ length: 10 }, (_, i) => ({
        date: `2026-11-${String(20 + i).padStart(2, "0")}`,
        adherence: 80 + i,
        systolic: 122 + (i % 4),
        diastolic: 78,
        glucose: 95 + i,
      })),
      weeklyNutrition: [
        { day: 0, calories: 0, sugarG: 0, sodiumMg: 0, mealCount: 0 },
        { day: 1, calories: 0, sugarG: 0, sodiumMg: 0, mealCount: 0 },
        { day: 2, calories: 0, sugarG: 0, sodiumMg: 0, mealCount: 0 },
        { day: 3, calories: 0, sugarG: 0, sodiumMg: 0, mealCount: 0 },
        { day: 4, calories: 0, sugarG: 0, sodiumMg: 0, mealCount: 0 },
        { day: 5, calories: 120, sugarG: 2, sodiumMg: 3, mealCount: 1 },
        { day: 6, calories: 220, sugarG: 4, sodiumMg: 14, mealCount: 1 },
      ],
      records: [],
      sos: [],
    };

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorPatientDetail data={sample} notify={vi.fn()} />
        </MemoryRouter>,
      );
    });

    expect(container.textContent).toContain("Live patient vitals · 10 logs");
    expect(container.textContent).toContain("Zoomed view");
    expect(container.querySelector(".doc-area-line")).toBeTruthy();

    const win7 = Array.from(container.querySelectorAll(".doc-bio-toolbar button")).find((b) =>
      b.textContent?.trim() === "7D",
    ) as HTMLButtonElement;
    await act(async () => {
      win7.click();
    });
    expect(container.textContent).toContain("Live patient vitals · 7 logs");

    const sunBar = container.querySelector('button[aria-label="Sun: 14 mg"]') as HTMLButtonElement;
    await act(async () => {
      sunBar.click();
    });
    expect(container.textContent).toContain("14 mg · 1% of 1,500 mg limit");
  });

  it("renders Patient portal mobile dock, 1-click message notifications, and hides care-card in Admin", async () => {
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "patient-1", email: "aarav@nutronics.org", name: "Aarav Sharma", role: "PATIENT" }),
    );
    localStorage.setItem("nutronics_token", "patient-token");

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/auth/refresh")) {
          return { ok: false, status: 401, json: async () => ({}) } as Response;
        }
        if (url.includes("/api/patient/assistant/history")) {
          return mockOkJson({
            messages: [{ id: "m1", question: "Can I eat mango?", trustLabel: "Doctor approved" }],
          });
        }
        if (url.includes("/api/patient/dashboard")) {
          return mockOkJson({
            log: { water: 250 },
            reminders: [{ id: 1, label: "Morning medicine", kind: "Medicine", time: "08:00", done: false }],
            meals: [],
          });
        }
        return mockOkJson({});
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/patient/home"]}>
          <App />
        </MemoryRouter>,
      );
    });

    expect(container.querySelector(".nx-mobile-dock")).toBeTruthy();
    expect(container.querySelector(".nx-dock-sos")?.textContent).toContain("SOS");
    expect(container.querySelector(".care-card")).toBeTruthy();

    const bellBtn = container.querySelector('button[aria-label="Notifications"]') as HTMLButtonElement;
    await act(async () => {
      bellBtn.click();
    });
    expect(container.textContent).toContain("Doctor approved: Can I eat mango?");
    expect(container.textContent).toContain("Open messages");

    // Admin portal should NOT show patient care-card
    act(() => root.unmount());
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "admin-1", email: "vikram.admin@nutronics.org", name: "Vikram Desai", role: "ADMIN" }),
    );
    await act(async () => {
      root = createRoot(container);
      root.render(
        <MemoryRouter initialEntries={["/admin/users"]}>
          <App />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector(".admin-shell")).toBeTruthy();
    expect(container.querySelector(".care-card")).toBeNull();
  });

  it("defaults to dark mode when no preference is saved, respects prefers-color-scheme: light, and persists Light/Dark toggles across mounts", async () => {
    document.documentElement.removeAttribute("data-theme");
    localStorage.clear();
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Landing login={vi.fn()} user={null} />
        </MemoryRouter>,
      );
    });

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
    expect(localStorage.getItem("nutronics_theme")).toBe("dark");
    expect(container.querySelector(".nx-brand-lockup.is-on-dark")).toBeTruthy();

    // Toggle to Light Mode on Landing
    const toLightBtn = container.querySelector('button[aria-label="Switch to light mode"]') as HTMLButtonElement;
    expect(toLightBtn).toBeTruthy();
    await act(async () => {
      toLightBtn.click();
    });

    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(localStorage.getItem("nutronics_theme")).toBe("light");
    expect(container.querySelector(".nx-brand-lockup.is-on-dark")).toBeNull();

    // Unmount and remount fresh: persisted light preference must stick
    act(() => root.unmount());
    document.documentElement.removeAttribute("data-theme");
    await act(async () => {
      root = createRoot(container);
      root.render(
        <MemoryRouter>
          <Landing login={vi.fn()} user={null} />
        </MemoryRouter>,
      );
    });
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
    expect(container.querySelector('button[aria-label="Switch to dark mode"]')).toBeTruthy();

    // Respects prefers-color-scheme: light when no preference is stored
    act(() => root.unmount());
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(prefers-color-scheme: light)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    await act(async () => {
      root = createRoot(container);
      root.render(
        <MemoryRouter>
          <Landing login={vi.fn()} user={null} />
        </MemoryRouter>,
      );
    });
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");
  });

  it("renders Assistant with semantic header surfaces, VoicePill, and LatticeLoader while thinking", async () => {
    document.documentElement.setAttribute("data-theme", "dark");
    let resolveAsk: ((value: Response) => void) | null = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/patient/consent")) {
          return mockOkJson({ status: "GRANTED", granted: true });
        }
        if (url.includes("/api/patient/assistant/ask")) {
          return new Promise<Response>((res) => {
            resolveAsk = res;
          });
        }
        return mockOkJson({});
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter>
          <Assistant
            data={{ user: { name: "Aarav Sharma", conditions: ["DIABETES"], settings: { language: "en" } } }}
          />
        </MemoryRouter>,
      );
    });

    const workspace = container.querySelector('[data-testid="assistant-workspace"]') as HTMLElement;
    expect(workspace).toBeTruthy();
    expect(workspace.innerHTML).not.toContain("bg-white/80");
    const topBar = container.querySelector('[data-testid="assistant-top-bar"]') as HTMLElement;
    expect(topBar.style.backgroundColor).toBe("var(--nx-surface)");

    const voicePill = container.querySelector('[data-testid="voice-pill-button"]') as HTMLButtonElement;
    expect(voicePill).toBeTruthy();
    expect(voicePill.getAttribute("data-state")).toBe("idle");
    expect(voicePill.getAttribute("aria-pressed")).toBe("false");
    expect(voicePill.querySelector(".voice-pill__wave")).toBeTruthy();
    expect(voicePill.querySelector(".voice-pill__time")).toBeTruthy();

    await act(async () => {
      voicePill.click();
    });
    expect(voicePill.getAttribute("data-state")).toBe("listening");
    expect(voicePill.getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("Listening");

    await act(async () => {
      voicePill.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(voicePill.getAttribute("data-state")).toBe("idle");
    expect(voicePill.getAttribute("aria-pressed")).toBe("false");

    const textarea = container.querySelector("#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('[data-testid="send-question-button"]') as HTMLButtonElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
      setter?.call(textarea, "Can I eat mango?");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      sendBtn.click();
    });

    const pendingIndicator = container.querySelector('[data-testid="assistant-loading-indicator"]') as HTMLElement;
    expect(pendingIndicator).toBeTruthy();
    const lattice = pendingIndicator.querySelector('[data-testid="lattice-loader"]') as HTMLElement;
    expect(lattice).toBeTruthy();
    expect(lattice.getAttribute("data-status")).toBe("working");
    expect(lattice.querySelector(".lattice-loader__grid")).toBeTruthy();
    expect(lattice.querySelector(".lattice-loader__timer")).toBeTruthy();

    await act(async () => {
      resolveAsk?.(mockOkJson({ answer: "Enjoy a small portion with a meal.", trustLabel: "AI-generated", tags: [] }));
    });
  });

  it("renders simplified HealthRecords header with JellyRadio filters and view switcher", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/api/patient/records/insights")) {
          return mockOkJson({ trends: [], attention: [], doctors: [] });
        }
        return mockOkJson({
          records: [],
          total: 0,
          page: 1,
          limit: 20,
          counts: { all: 1, lab_report: 1, prescription: 0, imaging: 0, vaccine: 0, insurance: 0, other: 0, starred: 0, deleted: 0 },
        });
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter>
          <HealthRecords notify={vi.fn()} />
        </MemoryRouter>,
      );
    });

    const groups = container.querySelectorAll('.jelly-radio[role="radiogroup"]');
    expect(groups.length).toBe(2);

    const labChip = container.querySelector('[data-testid="category-chip-lab_report"]') as HTMLButtonElement;
    expect(labChip.getAttribute("role")).toBe("radio");
    expect(labChip.getAttribute("data-on")).toBe("false");
    await act(async () => {
      labChip.click();
    });
    expect(labChip.getAttribute("data-on")).toBe("true");
    expect(labChip.getAttribute("aria-checked")).toBe("true");

    const scanBtn = container.querySelector('[data-testid="scan-camera-button"]') as HTMLButtonElement;
    const uploadBtn = container.querySelector('[data-testid="upload-record-button"]') as HTMLButtonElement;
    expect(scanBtn.className).toContain("jelly-btn");
    expect(uploadBtn.className).toContain("jelly-btn--primary");
  });

  it("resolves shared motion wrappers via @/components/motion with reduced-motion and non-WebGL fallbacks", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );

    await act(async () => {
      root.render(
        <div>
          <AuroraBackground />
          <DotGridBackground />
          <AnimatedContent>
            <BlurText text="Clinical Overview" />
          </AnimatedContent>
          <SpotlightCard>
            <CountUp to={1850} suffix=" kcal" />
          </SpotlightCard>
          <Stepper>
            <Step>Step one</Step>
            <Step>Step two</Step>
          </Stepper>
        </div>,
      );
    });

    expect(container.textContent).toContain("Clinical Overview");
    expect(container.textContent).toContain("1,850 kcal");
    expect(container.textContent).toContain("Step one");
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("renders ForgotPasswordPage and ResetPasswordPage states with accessible alerts and opaque surfaces", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/auth/forgot-password"]}>
          <ForgotPasswordPage disclaimer="General guidance" />
        </MemoryRouter>,
      );
    });
    expect(container.textContent).toContain("Reset your password");
    expect(container.querySelector(".nx-auth-shell")).toBeTruthy();

    act(() => root.unmount());
    await act(async () => {
      root = createRoot(container);
      root.render(
        <MemoryRouter initialEntries={["/auth/reset-password"]}>
          <ResetPasswordPage disclaimer="General guidance" />
        </MemoryRouter>,
      );
    });
    expect(container.textContent).toContain("Create a new password");
    expect(container.textContent).toContain("missing a valid token");
  });

  it("renders Patient portal skeletons and error/empty recovery states across screens", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network offline")),
    );

    await act(async () => {
      root.render(
        <MemoryRouter>
          <PatientDashboard data={null} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="patient-home-skeleton"]')).toBeTruthy();

    act(() => root.unmount());
    await act(async () => {
      root = createRoot(container);
      root.render(
        <MemoryRouter>
          <DietPlan data={null} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="diet-skeleton"]')).toBeTruthy();

    act(() => root.unmount());
    await act(async () => {
      root = createRoot(container);
      root.render(
        <MemoryRouter>
          <Reminders data={null} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>,
      );
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(container.querySelector('[data-testid="reminders-error"]')).toBeTruthy();
    expect(container.textContent).toContain("Could not load your reminders");

    act(() => root.unmount());
    await act(async () => {
      root = createRoot(container);
      root.render(
        <MemoryRouter>
          <Profile data={null} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="profile-loading"]')).toBeTruthy();
  });

  it("renders Doctor portal skeletons, error recovery states, and JellyRadio window toggle", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorDashboard data={null} doctorName="Dr. Priya Menon" />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="doctor-dashboard-skeleton"]')).toBeTruthy();

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorDashboard data={{ error: "Roster unavailable" }} doctorName="Dr. Priya Menon" />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="doctor-dashboard-error"]')).toBeTruthy();
    expect(container.textContent).toContain("Roster unavailable");

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorGuidelines data={null} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="doctor-guidelines-skeleton"]')).toBeTruthy();

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorGuidelines data={{ error: "Guidelines offline" }} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="doctor-guidelines-error"]')).toBeTruthy();
    expect(container.textContent).toContain("Guidelines offline");

    await act(async () => {
      root.render(
        <MemoryRouter>
          <DoctorPatientDetail
            data={{
              patient: { id: "p1", name: "Aarav Sharma", age: 68, conditions: ["DIABETES"] },
              logs: [],
              records: [],
              sos: [],
              meals: [],
            }}
            notify={vi.fn()}
          />
        </MemoryRouter>,
      );
    });
    const win7 = container.querySelector('[data-testid="doc-window-7"]') as HTMLButtonElement;
    expect(win7).toBeTruthy();
    expect(win7.getAttribute("role")).toBe("radio");
    expect(win7.getAttribute("data-on")).toBe("false");
    await act(async () => {
      win7.click();
    });
    expect(win7.getAttribute("data-on")).toBe("true");
  });

  it("renders Admin portal skeletons, error states, and JellyRadio role filter", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <AdminDashboard data={null} adminName="Harsh" />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="admin-dashboard-skeleton"]')).toBeTruthy();

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AdminDashboard data={{ error: "Analytics offline" }} adminName="Harsh" />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="admin-dashboard-error"]')).toBeTruthy();

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AdminUsers data={null} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="admin-users-skeleton"]')).toBeTruthy();

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AdminUsers
            data={{
              users: [
                { id: "u1", name: "Meera Nair", email: "m@example.com", role: "PATIENT", active: 1 },
                { id: "u2", name: "Dr. Menon", email: "d@example.com", role: "DOCTOR", active: 1 },
              ],
              doctors: [],
              assignments: [],
            }}
            refresh={vi.fn()}
            notify={vi.fn()}
          />
        </MemoryRouter>,
      );
    });
    const docRoleBtn = container.querySelector('[data-testid="adm-role-doctor"]') as HTMLButtonElement;
    expect(docRoleBtn).toBeTruthy();
    expect(docRoleBtn.getAttribute("role")).toBe("radio");
    await act(async () => {
      docRoleBtn.click();
    });
    expect(container.textContent).toContain("Showing 1 of 2 people");

    await act(async () => {
      root.render(
        <MemoryRouter>
          <AdminPanel data={null} refresh={vi.fn()} notify={vi.fn()} />
        </MemoryRouter>,
      );
    });
    expect(container.querySelector('[data-testid="admin-config-skeleton"]')).toBeTruthy();
  });
});
