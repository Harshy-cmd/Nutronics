// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, Root } from "react-dom/client";
import { DoctorQueue, getFriendlyReason, translateError } from "../pages/DoctorQueue";
import type { DoctorReviewItem } from "../types";

// Configure React act environment for Happy DOM
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe("Doctor Review Queue Component (Step 7)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    localStorage.setItem("nutronics_token", "mock-doctor-token");
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "doctor-1", name: "Dr. Ananya Rao", role: "DOCTOR" })
    );
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  function setInputValue(element: HTMLTextAreaElement, value: string) {
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      "value"
    )?.set;
    if (nativeSetter) {
      nativeSetter.call(element, value);
    } else {
      element.value = value;
    }
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const samplePendingItem: DoctorReviewItem = {
    id: 101,
    messageId: 501,
    patientId: "patient-1",
    patientName: "Aarav Sharma",
    question: "Can I eat banana with my CKD stage 3?",
    answer: "Bananas are high in potassium (approx 358 mg per medium banana). For CKD stage 3, you should limit high-potassium foods.",
    primaryReason: "CKD_LIMIT_EXCEEDED",
    joinedReasons: "CKD_LIMIT_EXCEEDED, HIGH_POTASSIUM",
    status: "PENDING",
    createdAt: "2026-11-23T10:00:00Z",
    latestEvent: null,
  };

  const sampleApprovedItem: DoctorReviewItem = {
    id: 102,
    messageId: 502,
    patientId: "patient-2",
    patientName: "Meera Nair",
    question: "Is raw rice parboiled better for diabetes?",
    answer: "Parboiled rice has a lower glycemic response compared to raw milled white rice due to retrograded amylose.",
    primaryReason: "CLINICAL_REVIEW_REQUIRED",
    joinedReasons: "CLINICAL_REVIEW_REQUIRED",
    status: "APPROVED",
    createdAt: "2026-11-23T09:30:00Z",
    latestEvent: {
      id: 201,
      action: "APPROVE",
      note: "Accurate clinical glycemic index explanation.",
      createdAt: "2026-11-23T09:45:00Z",
    },
  };

  const sampleLegacyData = {
    items: [
      {
        id: "legacy-1",
        patient_name: "Kabir Verma",
        question: "How much salt per day?",
        answer: "Keep sodium under 2000mg per day.",
        created_at: "2026-11-20T08:00:00Z",
      },
    ],
  };

  it("1. renders review queue items with patient name, question, plain-text answer, and friendly reason badge", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = url.toString();
      if (urlStr.includes("/api/doctor/reviews")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [samplePendingItem] }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const refreshMock = vi.fn();
    const notifyMock = vi.fn();

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={refreshMock} notify={notifyMock} />);
    });

    // Verify patient name, question, and answer are in document
    expect(container.textContent).toContain("Aarav Sharma");
    expect(container.textContent).toContain("Can I eat banana with my CKD stage 3?");
    expect(container.textContent).toContain("Bananas are high in potassium");
    // Verify friendly reason label
    expect(container.textContent).toContain("CKD Nutrient Limit");
    // Verify status badge
    expect(container.textContent).toContain("Pending Review");
  });

  it("2. switches status tabs between Pending, Approved, Rejected, and Older items", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = url.toString();
      if (urlStr.includes("status=PENDING")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [samplePendingItem] }),
        } as Response;
      }
      if (urlStr.includes("status=APPROVED")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [sampleApprovedItem] }),
        } as Response;
      }
      if (urlStr.includes("status=REJECTED")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [] }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ items: [] }) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(
        <DoctorQueue
          data={sampleLegacyData}
          refresh={vi.fn()}
          notify={vi.fn()}
        />
      );
    });

    expect(container.textContent).toContain("Aarav Sharma");

    // Click Approved tab
    const approvedTab = container.querySelector("#tab-approved") as HTMLButtonElement;
    expect(approvedTab).toBeTruthy();
    await act(async () => {
      approvedTab.click();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/doctor/reviews?status=APPROVED"),
      expect.anything()
    );
    expect(container.textContent).toContain("Meera Nair");
    expect(container.textContent).toContain("Doctor Approved");
    expect(container.textContent).toContain("Accurate clinical glycemic index explanation.");

    // Click Rejected tab
    const rejectedTab = container.querySelector("#tab-rejected") as HTMLButtonElement;
    await act(async () => {
      rejectedTab.click();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("/api/doctor/reviews?status=REJECTED"),
      expect.anything()
    );
    expect(container.textContent).toContain("No rejected items");

    // Click Older items tab (Legacy)
    const legacyTab = container.querySelector("#tab-legacy") as HTMLButtonElement;
    await act(async () => {
      legacyTab.click();
    });
    expect(container.textContent).toContain("Kabir Verma");
    expect(container.textContent).toContain("Keep sodium under 2000mg per day.");
  });

  it("3. renders answers containing HTML strictly as plain text (no dangerouslySetInnerHTML, no script execution)", async () => {
    const htmlItem: DoctorReviewItem = {
      ...samplePendingItem,
      answer: "<script>alert('xss')</script><b>Eat lentils with spinach</b>",
    };

    const fetchMock = vi.fn(async () => {
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [htmlItem] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={vi.fn()} notify={vi.fn()} />);
    });

    const answerEl = container.querySelector(".review-answer");
    expect(answerEl).toBeTruthy();
    // Plain text content contains literal tag characters, but no HTML elements were created
    expect(answerEl?.textContent).toBe("<script>alert('xss')</script><b>Eat lentils with spinach</b>");
    expect(answerEl?.querySelector("script")).toBeNull();
    expect(answerEl?.querySelector("b")).toBeNull();
  });

  it("4. handles Approve flow with confirmation step and API call", async () => {
    let approveCalled = false;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.endsWith("/api/doctor/reviews/101/approve") && init?.method === "POST") {
        approveCalled = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, status: "APPROVED" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [samplePendingItem] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={vi.fn()} notify={vi.fn()} />);
    });

    // Initially, find the Approve button in the toolbar
    const approveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Approve"
    );
    expect(approveBtn).toBeTruthy();

    // Click Approve -> opens confirmation step
    await act(async () => {
      approveBtn?.click();
    });

    expect(approveCalled).toBe(false);
    expect(container.textContent).toContain("Are you sure you want to approve this advice for the patient?");

    // Confirm step buttons: Cancel vs Confirm Approve
    const cancelBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Cancel"
    );
    expect(cancelBtn).toBeTruthy();

    const confirmApproveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Confirm Approve"
    );
    expect(confirmApproveBtn).toBeTruthy();

    // Click Confirm Approve
    await act(async () => {
      confirmApproveBtn?.click();
    });

    expect(approveCalled).toBe(true);
    expect(container.textContent).toContain("Answer approved successfully.");
  });

  it("5. prevents double-clicks while submission is in flight", async () => {
    let resolveApprove: (res: any) => void;
    const approvePromise = new Promise((resolve) => {
      resolveApprove = resolve;
    });

    let calls = 0;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.endsWith("/api/doctor/reviews/101/approve") && init?.method === "POST") {
        calls++;
        await approvePromise;
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, status: "APPROVED" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [samplePendingItem] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={vi.fn()} notify={vi.fn()} />);
    });

    // Click initial Approve button
    const approveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Approve"
    );
    await act(async () => {
      approveBtn?.click();
    });

    const confirmApproveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Confirm Approve"
    );
    expect(confirmApproveBtn).toBeTruthy();

    // First click triggers submission
    act(() => {
      confirmApproveBtn?.click();
    });

    expect(calls).toBe(1);
    expect(confirmApproveBtn?.disabled).toBe(true);

    // Second click during flight must be ignored / disabled
    act(() => {
      confirmApproveBtn?.click();
    });
    expect(calls).toBe(1);

    // Resolve flight
    await act(async () => {
      resolveApprove!({});
    });
  });

  it("6. validates required clinical note, 1000 char counter, HTML notice, and executes Reject flow", async () => {
    let rejectBody: any = null;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.endsWith("/api/doctor/reviews/101/reject") && init?.method === "POST") {
        rejectBody = JSON.parse(init.body as string);
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, status: "REJECTED" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [samplePendingItem] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={vi.fn()} notify={vi.fn()} />);
    });

    // Click Reject in toolbar
    const rejectBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Reject"
    );
    await act(async () => {
      rejectBtn?.click();
    });

    // Verify rejection panel opens with character counter and HTML notice
    expect(container.textContent).toContain("Clinical rejection note (required):");
    expect(container.textContent).toContain("0 / 1000 characters");
    expect(container.textContent).toContain("Note: Any HTML tags will be automatically removed.");

    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();

    const confirmRejectBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Confirm Reject"
    );
    expect(confirmRejectBtn).toBeTruthy();

    // Submitting with empty note -> calm validation warning
    await act(async () => {
      confirmRejectBtn?.click();
    });
    expect(rejectBody).toBeNull();
    expect(container.textContent).toContain("A clinical note is required to reject an answer.");

    // Fill note and verify character counter
    await act(async () => {
      setInputValue(textarea, "Patient must consult nephrologist before adding potassium.");
    });
    expect(container.textContent).toContain("58 / 1000 characters");

    // Confirm Reject with note
    await act(async () => {
      confirmRejectBtn?.click();
    });

    expect(rejectBody).toEqual({
      note: "Patient must consult nephrologist before adding potassium.",
    });
    expect(container.textContent).toContain("Answer rejected and returned to needs review.");
  });

  it("7. handles Revoke flow on an approved item with confirmation step", async () => {
    let revokeCalled = false;
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.endsWith("/api/doctor/reviews/102/revoke") && init?.method === "POST") {
        revokeCalled = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, status: "PENDING" }),
        } as Response;
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [sampleApprovedItem] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={vi.fn()} notify={vi.fn()} />);
    });

    // In Approved tab
    const approvedTab = container.querySelector("#tab-approved") as HTMLButtonElement;
    await act(async () => {
      approvedTab.click();
    });

    const revokeBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Revoke"
    );
    expect(revokeBtn).toBeTruthy();

    // Click Revoke -> opens confirmation step
    await act(async () => {
      revokeBtn?.click();
    });

    expect(revokeCalled).toBe(false);
    expect(container.textContent).toContain(
      "Are you sure you want to revoke approval? This item will return to Pending review."
    );

    const confirmRevokeBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Confirm Revoke"
    );
    expect(confirmRevokeBtn).toBeTruthy();

    await act(async () => {
      confirmRevokeBtn?.click();
    });

    expect(revokeCalled).toBe(true);
    expect(container.textContent).toContain("Approval revoked; item returned to pending review.");
  });

  it("8. handles 403 Forbidden and 409 Conflict with calm messages", async () => {
    let return403 = false;
    let return409 = false;

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.endsWith("/api/doctor/reviews/101/approve") && init?.method === "POST") {
        if (return403) {
          return {
            ok: false,
            status: 403,
            json: async () => ({ error: "Doctor is not assigned to this patient" }),
          } as Response;
        }
        if (return409) {
          return {
            ok: false,
            status: 409,
            json: async () => ({ error: "Item is already pending review." }),
          } as Response;
        }
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ items: [samplePendingItem] }),
      } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={vi.fn()} notify={vi.fn()} />);
    });

    // Test 403 Forbidden
    return403 = true;
    const approveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Approve"
    );
    await act(async () => {
      approveBtn?.click();
    });
    const confirmApproveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Confirm Approve"
    );
    await act(async () => {
      confirmApproveBtn?.click();
    });

    expect(container.textContent).toContain(
      "You do not have permission to review this patient (not assigned)."
    );

    // Test 409 Conflict
    return403 = false;
    return409 = true;
    await act(async () => {
      approveBtn?.click();
    });
    const confirmApproveBtn2 = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Confirm Approve"
    );
    await act(async () => {
      confirmApproveBtn2?.click();
    });

    expect(container.textContent).toContain(
      "This review item has already been modified or conflicts with the requested action. The list has been refreshed."
    );
  });

  it("9. verifies getFriendlyReason and translateError helper behavior", () => {
    expect(getFriendlyReason("SAFETY_RISK")).toBe("Safety Guidance");
    expect(getFriendlyReason("CKD_LIMIT_EXCEEDED")).toBe("CKD Nutrient Limit");
    expect(getFriendlyReason("CUSTOM_RULE_NAME")).toBe("Custom Rule Name");
    expect(getFriendlyReason("")).toBe("Clinical Flag");

    expect(translateError({ status: 403 })).toBe(
      "You do not have permission to review this patient (not assigned)."
    );
    expect(translateError({ status: 409 })).toBe(
      "This review item has already been modified or conflicts with the requested action. The list has been refreshed."
    );
    expect(translateError({ status: 400, message: "Custom 400" })).toBe("Custom 400");
    expect(translateError({ status: 500 })).toBe(
      "Unable to complete this review action right now. Please try again."
    );
  });

  it("10. verifies Older items tab calls PATCH /api/doctor/verification-queue/:id for legacy approve and reject", async () => {
    let legacyCalls: { url: string; method: string; body: any }[] = [];
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.includes("/api/doctor/verification-queue/")) {
        legacyCalls.push({
          url: urlStr,
          method: init?.method || "GET",
          body: init?.body ? JSON.parse(init.body as string) : undefined,
        });
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, status: "VERIFIED" }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ items: [] }) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const refreshMock = vi.fn();
    const notifyMock = vi.fn();

    await act(async () => {
      root.render(
        <DoctorQueue
          data={sampleLegacyData}
          refresh={refreshMock}
          notify={notifyMock}
        />
      );
    });

    // Switch to Older items tab
    const legacyTab = container.querySelector("#tab-legacy") as HTMLButtonElement;
    await act(async () => {
      legacyTab.click();
    });

    expect(container.textContent).toContain("Kabir Verma");
    expect(container.textContent).toContain("Keep sodium under 2000mg per day.");

    // Find legacy Approve button
    const approveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Approve"
    );
    expect(approveBtn).toBeTruthy();

    await act(async () => {
      approveBtn?.click();
    });

    expect(legacyCalls).toHaveLength(1);
    expect(legacyCalls[0].url).toContain("/api/doctor/verification-queue/legacy-1");
    expect(legacyCalls[0].method).toBe("PATCH");
    expect(legacyCalls[0].body).toEqual({ status: "VERIFIED" });
    expect(notifyMock).toHaveBeenCalledWith("Saved successfully");
    expect(refreshMock).toHaveBeenCalled();

    // Find legacy Reject button
    const rejectBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Reject"
    );
    expect(rejectBtn).toBeTruthy();

    await act(async () => {
      rejectBtn?.click();
    });

    expect(legacyCalls).toHaveLength(2);
    expect(legacyCalls[1].url).toContain("/api/doctor/verification-queue/legacy-1");
    expect(legacyCalls[1].method).toBe("PATCH");
    expect(legacyCalls[1].body).toEqual({ status: "REJECTED" });
    expect(notifyMock).toHaveBeenCalledWith("Saved successfully");
  });

  it("11. displays offline follow-up notice and hides Approve button when item isOfflineGuidance is true", async () => {
    const offlineItem: DoctorReviewItem = {
      id: 103,
      messageId: 503,
      patientId: "patient-1",
      patientName: "Aarav Sharma",
      question: "Can I have curd at night?",
      answer: "Nutronics dietary guidance is currently operating offline. General guidance only.",
      primaryReason: "SPECIAL_POPULATION_FLAGGED",
      joinedReasons: "SPECIAL_POPULATION_FLAGGED",
      status: "PENDING",
      createdAt: "2026-11-26T07:00:00Z",
      latestEvent: null,
      isOfflineGuidance: true,
    };

    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const urlStr = url.toString();
      if (urlStr.includes("/api/doctor/reviews")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [offlineItem] }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ items: [] }) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={() => {}} notify={() => {}} />);
    });

    expect(container.textContent).toContain("Patient asked this while the assistant was offline. Please follow up.");
    const offlineNotice = container.querySelector('[data-testid="offline-guidance-notice"]');
    expect(offlineNotice).toBeTruthy();

    // Verify Approve button is NOT rendered for offline guidance item
    const approveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Approve"
    );
    expect(approveBtn).toBeUndefined();

    // Verify Reject button is NOT rendered for offline item; instead "Mark followed up" is rendered
    const rejectBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Reject"
    );
    expect(rejectBtn).toBeUndefined();

    const followUpBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Mark followed up"
    );
    expect(followUpBtn).toBeTruthy();
  });

  it("12. marks offline item as followed up via POST /api/doctor/reviews/:id/follow-up and renders Followed up tab", async () => {
    let followUpCalls: { url: string; method: string; body: any }[] = [];
    const offlineItem: DoctorReviewItem = {
      id: 104,
      messageId: 504,
      patientId: "patient-1",
      patientName: "Aarav Sharma",
      question: "Can I drink pomegranate juice with hypertension?",
      answer: "Nutronics dietary guidance is currently operating offline. General guidance only.",
      primaryReason: "SPECIAL_POPULATION_FLAGGED",
      joinedReasons: "SPECIAL_POPULATION_FLAGGED",
      status: "PENDING",
      createdAt: "2026-11-26T07:30:00Z",
      latestEvent: null,
      isOfflineGuidance: true,
    };

    const followedUpItem: DoctorReviewItem = {
      ...offlineItem,
      status: "FOLLOWED_UP",
      latestEvent: {
        id: 301,
        action: "FOLLOW_UP",
        note: "Consulted patient via phone. Pomegranate juice is safe in moderation with amlodipine.",
        createdAt: "2026-11-26T08:00:00Z",
      },
    };

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.includes("/api/doctor/reviews/104/follow-up")) {
        followUpCalls.push({
          url: urlStr,
          method: init?.method || "GET",
          body: init?.body ? JSON.parse(init.body as string) : undefined,
        });
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, status: "FOLLOWED_UP" }),
        } as Response;
      }
      if (urlStr.includes("/api/doctor/reviews?status=FOLLOWED_UP")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [followedUpItem] }),
        } as Response;
      }
      if (urlStr.includes("/api/doctor/reviews?status=PENDING")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ items: [offlineItem] }),
        } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ items: [] }) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    const refreshMock = vi.fn();
    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={refreshMock} notify={vi.fn()} />);
    });

    const markFollowUpBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Mark followed up"
    );
    expect(markFollowUpBtn).toBeTruthy();

    await act(async () => {
      markFollowUpBtn?.click();
    });

    // Verify textarea for optional clinical note is rendered
    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();

    await act(async () => {
      setInputValue(textarea, "Consulted patient via phone. Pomegranate juice is safe in moderation.");
    });

    const confirmFollowUpBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Confirm Follow-up"
    );
    expect(confirmFollowUpBtn).toBeTruthy();

    await act(async () => {
      confirmFollowUpBtn?.click();
    });

    expect(followUpCalls).toHaveLength(1);
    expect(followUpCalls[0].url).toContain("/api/doctor/reviews/104/follow-up");
    expect(followUpCalls[0].method).toBe("POST");
    expect(followUpCalls[0].body).toEqual({
      note: "Consulted patient via phone. Pomegranate juice is safe in moderation.",
    });
    expect(refreshMock).toHaveBeenCalled();

    // Switch to Followed up tab
    const followedUpTab = container.querySelector("#tab-followed_up") as HTMLButtonElement;
    expect(followedUpTab).toBeTruthy();

    await act(async () => {
      followedUpTab.click();
    });

    expect(container.textContent).toContain("Followed Up");
    expect(container.textContent).toContain("Consulted patient via phone. Pomegranate juice is safe in moderation with amlodipine.");
  });

  it("escapes HTML in clinical notes and renders as safe plain text", async () => {
    const itemWithHtmlNote: DoctorReviewItem = {
      id: 105,
      messageId: 505,
      patientId: "patient-1",
      patientName: "Aarav Sharma",
      question: "Can I drink pomegranate juice?",
      answer: "Operating offline.",
      primaryReason: "SPECIAL_POPULATION_FLAGGED",
      joinedReasons: "SPECIAL_POPULATION_FLAGGED",
      status: "FOLLOWED_UP",
      createdAt: "2026-11-23T10:00:00Z",
      latestEvent: {
        id: 99,
        action: "FOLLOW_UP",
        note: "<script>alert('xss')</script><b>Bold Note</b>",
        createdAt: "2026-11-23T10:15:00Z",
      },
      isOfflineGuidance: true,
    };

    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/api/doctor/reviews?status=FOLLOWED_UP")) {
        return { ok: true, status: 200, json: async () => ({ items: [itemWithHtmlNote] }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ items: [] }) } as Response;
    });
    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<DoctorQueue data={{ items: [] }} refresh={vi.fn()} notify={vi.fn()} />);
    });

    const followedUpTab = container.querySelector("#tab-followed_up") as HTMLButtonElement;
    await act(async () => {
      followedUpTab.click();
    });

    // Verify plain text contains the escaped script text
    expect(container.textContent).toContain("<script>alert('xss')</script><b>Bold Note</b>");
    // Verify no actual script or b elements were injected into the container
    expect(container.querySelectorAll("script")).toHaveLength(0);
    expect(container.querySelectorAll("b")).toHaveLength(0);
  });
});
