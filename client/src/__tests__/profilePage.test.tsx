// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import App from "../App";
import { Profile } from "../pages/Profile";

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
  };
}

describe("Profile & settings redesigned page and sidebar navigation", () => {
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

  it("shows a loading state when user data has not arrived yet", async () => {
    await act(async () => {
      root.render(<Profile data={null} refresh={vi.fn()} notify={vi.fn()} />);
    });
    expect(container.querySelector('[data-testid="profile-loading"]')).not.toBeNull();
  });

  it("renders hero summary, completeness ring, controlled profile fields, quick-add conditions, and saves profile", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockOkJson({ user: { id: "u1", name: "HARSH YADAV" } }));
    vi.stubGlobal("fetch", fetchMock);
    const refresh = vi.fn();
    const notify = vi.fn();

    const sample = {
      user: {
        id: "u1",
        email: "harsh@example.com",
        name: "HARSH YADAV",
        role: "PATIENT",
        age: 34,
        conditions: ["DIABETES"],
        auth_provider: "local",
        settings: { weightUnit: "kg", glucoseUnit: "mg/dL" },
      },
      contacts: [
        { id: 10, name: "Family Caregiver", phone: "+91 98765 43210", relationship: "Family" },
      ],
      activity: [
        { action: "profile_updated", actor_name: "HARSH YADAV", created_at: "2026-12-03T10:00:00Z" },
      ],
    };

    await act(async () => {
      root.render(<Profile data={sample} refresh={refresh} notify={notify} />);
    });

    expect(container.textContent).toContain("Profile & settings");
    expect(container.textContent).toContain("HARSH YADAV");
    expect(container.textContent).toContain("34 yrs · 1 condition · 1 emergency contact");
    expect(container.textContent).toContain("4/4");
    expect(container.textContent).toContain("Profile updated");

    // Toggle quick-add condition "HYPERTENSION"
    const hyperBtn = Array.from(container.querySelectorAll(".prof-suggest-pill")).find((b) =>
      b.textContent?.includes("HYPERTENSION")
    ) as HTMLButtonElement;
    await act(async () => {
      hyperBtn.click();
    });

    // Type another condition without pressing Enter, then save
    const condInput = container.querySelector("#prof-conditions-input") as HTMLInputElement;
    await act(async () => {
      setInputValue(condInput, "pcos");
    });

    expect(container.textContent).toContain("Unsaved profile changes");

    const form = container.querySelector(".prof-form") as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/patient/profile"),
      expect.objectContaining({ method: "PATCH" })
    );
    const patchCall = fetchMock.mock.calls.find((c) => c[1]?.method === "PATCH");
    const sentBody = JSON.parse(patchCall?.[1]?.body);
    expect(sentBody.name).toBe("HARSH YADAV");
    expect(sentBody.age).toBe(34);
    expect(sentBody.conditions).toEqual(["DIABETES", "HYPERTENSION", "PCOS"]);
    expect(refresh).toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("Profile updated");
  });

  it("supports emergency contact modal add/Esc close, contact delete, unit switches, and deletion confirmation modal", async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockOkJson({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const refresh = vi.fn();
    const notify = vi.fn();

    const sample = {
      user: {
        id: "u1",
        email: "harsh@example.com",
        name: "HARSH YADAV",
        role: "PATIENT",
        age: null,
        conditions: [],
        settings: {},
      },
      contacts: [
        { id: 11, name: "Priya Sharma", phone: "+91 98765 43210", relationship: "Family" },
      ],
      activity: [],
    };

    await act(async () => {
      root.render(<Profile data={sample} refresh={refresh} notify={notify} />);
    });

    // 2/4 complete (name + contact, missing age + conditions)
    expect(container.textContent).toContain("2/4");
    expect(container.textContent).toContain("No account activity recorded yet.");

    // Delete existing contact
    const delBtn = container.querySelector('button[aria-label="Delete Priya Sharma"]') as HTMLButtonElement;
    await act(async () => {
      delBtn.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/patient/contacts/11"),
      expect.objectContaining({ method: "DELETE" })
    );

    // Switch weight unit to LB
    const lbBtn = Array.from(container.querySelectorAll(".prof-seg-btn")).find(
      (b) => b.textContent?.trim() === "LB"
    ) as HTMLButtonElement;
    await act(async () => {
      lbBtn.click();
    });
    expect(localStorage.getItem("nutronics_weight_unit")).toBe("lb");

    // Open Add contact modal and close via Escape
    const addContactBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Add contact")
    ) as HTMLButtonElement;
    await act(async () => {
      addContactBtn.click();
    });
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Add emergency contact");

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(container.querySelector('[role="dialog"]')).toBeNull();

    // Open Account Deletion confirmation modal and confirm
    const reqDelBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Request account deletion")
    ) as HTMLButtonElement;
    await act(async () => {
      reqDelBtn.click();
    });
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain("Request account deletion?");

    const submitDelBtn = Array.from(container.querySelectorAll('[role="dialog"] button')).find((b) =>
      b.textContent?.includes("Submit deletion request")
    ) as HTMLButtonElement;
    await act(async () => {
      submitDelBtn.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/patient/deletion-request"),
      expect.objectContaining({ method: "POST" })
    );
  });

  it("removes Connected devices from the patient left sidebar while keeping Profile & settings", async () => {
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "u1", email: "harsh@example.com", name: "HARSH YADAV", role: "PATIENT" })
    );
    localStorage.setItem("nutronics_token", "test-token");

    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (url.includes("/api/auth/refresh")) {
        return { ok: false, status: 401, json: async () => ({}) };
      }
      return mockOkJson({
        user: {
          id: "u1",
          email: "harsh@example.com",
          name: "HARSH YADAV",
          role: "PATIENT",
          age: 34,
          conditions: [],
          settings: {},
        },
        contacts: [],
        activity: [],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/patient/profile"]}>
          <App />
        </MemoryRouter>
      );
    });

    const sidebar = container.querySelector("aside.sidebar");
    expect(sidebar).not.toBeNull();
    const navText = sidebar?.querySelector("nav")?.textContent || "";
    expect(navText).toContain("Overview");
    expect(navText).toContain("Health records");
    expect(navText).toContain("Profile & settings");
    expect(navText).not.toContain("Connected devices");
  });
});
