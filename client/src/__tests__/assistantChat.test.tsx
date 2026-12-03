// @vitest-environment happy-dom
import React, { act } from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, Root } from "react-dom/client";
import { Assistant } from "../pages/Assistant";
import type { AssistantHistoryMessage } from "../types";

// Configure React act environment for Happy DOM
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe("Assistant Chat Component (Step 5 Overhaul)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    localStorage.clear();
    localStorage.setItem("nutronics_token", "mock-patient-token");
    localStorage.setItem(
      "nutronics_user",
      JSON.stringify({ id: "patient-1", name: "Ramesh Kumar", role: "PATIENT" })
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

  function setupFetchMock(options?: {
    consentStatus?: "GRANTED" | "NOT_GRANTED";
    history?: AssistantHistoryMessage[];
    askResponse?: any;
    askStatus?: number;
    askError?: string;
  }) {
    const historyData = options?.history ?? [];
    const consentStatus = options?.consentStatus ?? "GRANTED";

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();

      // Consent check GET
      if (
        urlStr.endsWith("/api/patient/consent") &&
        (!init || !init.method || init.method.toUpperCase() === "GET")
      ) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            status: consentStatus,
            version: consentStatus === "GRANTED" ? "1.0" : null,
            requiredVersion: "1.0",
          }),
        } as Response;
      }

      // History GET
      if (urlStr.endsWith("/api/patient/assistant/history")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            messages: historyData,
            disclaimer: "Medical disclaimer text",
          }),
        } as Response;
      }

      // Ask POST
      if (urlStr.endsWith("/api/patient/assistant/ask") && init?.method === "POST") {
        const status = options?.askStatus ?? 200;
        if (status >= 400) {
          return {
            ok: false,
            status,
            json: async () => ({ error: options?.askError || "Server Error" }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () =>
            options?.askResponse || {
              reply: "Default mock reply",
              answer: "Default mock reply",
              conversationId: "conv-default",
              trustLabel: "AI-generated",
              tags: [],
              offlineGuidance: false,
              requiresDoctorReview: false,
              replyKind: null,
            },
        } as Response;
      }

      return {
        ok: false,
        status: 404,
        json: async () => ({ error: "Not found" }),
      } as Response;
    });

    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  async function openFirstHistoryGroup(rootEl: HTMLElement) {
    const historyBtn = rootEl.querySelector('[data-testid="open-history-button"]') as HTMLButtonElement | null;
    if (!historyBtn) throw new Error("Missing open-history-button");
    await act(async () => {
      historyBtn.click();
      await new Promise((r) => setTimeout(r, 60));
    });
    const groupBtn = rootEl.querySelector('[data-testid="history-group-item"]') as HTMLButtonElement | null;
    if (!groupBtn) throw new Error("Missing history-group-item");
    await act(async () => {
      groupBtn.click();
      await new Promise((r) => setTimeout(r, 30));
    });
  }

  it("renders history question/answer pairs with each valid trust label", async () => {
    const history: AssistantHistoryMessage[] = [
      {
        id: "msg-1",
        question: "How much protein in an egg?",
        answer: "A large egg provides approximately 6.3 grams of protein.",
        status: "PENDING",
        trustLabel: "AI-generated",
        tags: [],
        replyKind: null,
        offlineGuidance: false,
        reviewState: "NONE",
        requiresDoctorReview: false,
      },
      {
        id: "msg-2",
        question: "Can I take Metformin before breakfast?",
        answer: "Check with your doctor. Metformin is usually taken with meals.",
        status: "NEEDS_REVIEW",
        trustLabel: "Needs review",
        tags: ["Safety guidance"],
        replyKind: null,
        offlineGuidance: false,
        reviewState: "PENDING",
        requiresDoctorReview: true,
      },
      {
        id: "msg-3",
        question: "My doctor approved diet plan",
        answer: "Follow 1500 kcal plan as prescribed by Dr. Mehta.",
        status: "APPROVED",
        trustLabel: "Doctor approved",
        tags: [],
        replyKind: null,
        offlineGuidance: false,
        reviewState: "APPROVED",
        requiresDoctorReview: false,
      },
    ];

    setupFetchMock({ history });

    await act(async () => {
      root.render(<Assistant />);
    });
    // Wait for consent fetch to resolve, then open History lazily
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await openFirstHistoryGroup(container);

    const text = container.innerHTML;
    expect(text).toContain("How much protein in an egg?");
    expect(text).toContain("trust-badge-ai-generated");
    expect(text).toContain("AI-generated");

    expect(text).toContain("Can I take Metformin before breakfast?");
    expect(text).toContain("trust-badge-needs-review");
    expect(text).toContain("Needs review");
    expect(text).toContain("A clinician may review this answer");

    expect(text).toContain("My doctor approved diet plan");
    expect(text).toContain("trust-badge-doctor-approved");
    expect(text).toContain("Doctor approved");
  });

  it("renders no badge for null or missing trustLabel (legacy rows)", async () => {
    const history: AssistantHistoryMessage[] = [
      {
        id: "legacy-1",
        question: "What is upma?",
        answer: "Upma is a traditional semolina breakfast dish.",
        status: "PENDING",
        trustLabel: null, // Legacy row has no trust label
        tags: [],
        replyKind: null,
        offlineGuidance: false,
        reviewState: "NONE",
        requiresDoctorReview: false,
      },
    ];

    setupFetchMock({ history });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await openFirstHistoryGroup(container);

    const turn = container.querySelector('[data-testid="chat-turn-legacy-1"]');
    expect(turn).not.toBeNull();
    expect(turn!.innerHTML).toContain("Upma is a traditional semolina breakfast dish.");
    // Assert zero trust badge rendered
    expect(turn!.querySelector(".trust-badge")).toBeNull();
    // Legacy verificationStatus must NOT appear anywhere
    expect(container.innerHTML).not.toContain("Doctor verified");
    expect(container.innerHTML).not.toContain("VERIFIED");
  });

  it("completes send flow with optimistic bubble, conversationId retention, and reply rendering", async () => {
    const fetchMock = setupFetchMock({
      askResponse: {
        reply: "Ragi mudde is rich in calcium and dietary fiber.",
        answer: "Ragi mudde is rich in calcium and dietary fiber.",
        conversationId: "conv-patient-turn-1",
        trustLabel: "AI-generated",
        tags: [],
        offlineGuidance: false,
        requiresDoctorReview: false,
        replyKind: null,
      },
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;
    expect(textarea).not.toBeNull();
    expect(sendBtn).not.toBeNull();

    // Type question using native setter
    act(() => {
      setInputValue(textarea, "Tell me about ragi mudde");
    });

    // Send question
    await act(async () => {
      sendBtn.click();
    });

    // Verify optimistic user bubble is immediately rendered
    expect(container.innerHTML).toContain("Tell me about ragi mudde");

    // Wait for async response
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    // Verify reply rendered with badge
    expect(container.innerHTML).toContain("Ragi mudde is rich in calcium and dietary fiber.");
    expect(container.innerHTML).toContain("trust-badge-ai-generated");

    // Verify POST payload
    const askCall = fetchMock.mock.calls.find((c) => c[0].toString().endsWith("/api/patient/assistant/ask"));
    expect(askCall).toBeDefined();
    const body = JSON.parse(askCall![1]!.body as string);
    expect(body.message).toBe("Tell me about ragi mudde");
  });

  it("renders no AI-generated badge or tags for pure not-available / general replies with trustLabel null", async () => {
    setupFetchMock({
      askResponse: {
        reply: "Nutritional information is not available for biryani and sweets in the clinical database.",
        answer: "Nutritional information is not available for biryani and sweets in the clinical database.",
        conversationId: "conv-nodata-1",
        trustLabel: null,
        tags: [],
        offlineGuidance: false,
        requiresDoctorReview: false,
        replyKind: "NORMAL",
      },
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;

    act(() => {
      setInputValue(textarea, "How do I enjoy biryani and sweets?");
    });
    await act(async () => {
      sendBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const bubble = container.querySelector('[data-testid="assistant-bubble"]');
    expect(bubble).not.toBeNull();
    expect(bubble!.textContent).toContain("Nutritional information is not available for biryani and sweets");
    expect(bubble!.querySelector(".trust-badge")).toBeNull();
    expect(bubble!.querySelector(".tag-pill")).toBeNull();
    expect(bubble!.querySelector(".care-team-notice")).toBeNull();
    expect(container.innerHTML).not.toContain("AI-generated");
  });

  it("displays friendly rate-limit message on 429 error and never shows raw status or server text", async () => {
    setupFetchMock({
      askStatus: 429,
      askError: "Rate limit exceeded. System throttle code RL-429-BURST.",
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;

    act(() => {
      setInputValue(textarea, "Rapid query 1");
    });

    await act(async () => {
      sendBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const html = container.innerHTML;
    // Friendly rate-limit message is displayed
    expect(html).toContain("You have reached the question limit. Please wait a few moments before asking again.");
    // Invariant: Raw error text, status code 429, or internal burst codes must never appear
    expect(html).not.toContain("429");
    expect(html).not.toContain("RL-429-BURST");
    expect(html).not.toContain("Rate limit exceeded");
  });

  it("displays generic calm error message on 500 error and never leaks internal server text", async () => {
    setupFetchMock({
      askStatus: 500,
      askError: "Internal database stack overflow: SqliteError in table messages at line 89",
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;

    act(() => {
      setInputValue(textarea, "Failing question");
    });

    await act(async () => {
      sendBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const assistantBubble = container.querySelector('[data-testid="assistant-bubble"]');
    expect(assistantBubble).not.toBeNull();
    // Friendly generic message is displayed
    expect(assistantBubble!.textContent).toContain(
      "The assistant is temporarily unavailable. Please try again or contact your care team."
    );
    // Invariant: Raw stack/database leak or HTTP status must never be rendered in message
    expect(assistantBubble!.textContent).not.toContain("SqliteError");
    expect(assistantBubble!.textContent).not.toContain("stack overflow");
    expect(assistantBubble!.textContent).not.toContain("500");
  });

  it("renders EmergencyCard instead of normal bubble when replyKind is 'EMERGENCY'", async () => {
    setupFetchMock({
      askResponse: {
        reply: "Acute chest pain detected. Call 112 immediately or proceed to the nearest emergency room.",
        answer: "Acute chest pain detected. Call 112 immediately or proceed to the nearest emergency room.",
        conversationId: "conv-emergency",
        trustLabel: null,
        tags: ["Safety guidance"],
        offlineGuidance: true,
        requiresDoctorReview: false,
        replyKind: "EMERGENCY",
      },
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;

    act(() => {
      setInputValue(textarea, "Severe crushing chest pain");
    });

    await act(async () => {
      sendBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    // EmergencyCard should be rendered
    const emergencyCard = container.querySelector('[data-testid="emergency-card"]');
    expect(emergencyCard).not.toBeNull();
    expect(emergencyCard!.innerHTML).toContain("Emergency Clinical Guidance");
    expect(emergencyCard!.innerHTML).toContain('href="tel:112"');
    expect(emergencyCard!.innerHTML).toContain("Call 112");
  });

  it("prevents double submission while request is in flight", async () => {
    let resolveAsk: (val: any) => void;
    const pendingPromise = new Promise((resolve) => {
      resolveAsk = resolve;
    });

    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const urlStr = url.toString();
      if (urlStr.endsWith("/api/patient/consent")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ status: "GRANTED", version: "1.0", requiredVersion: "1.0" }),
        } as Response;
      }
      if (urlStr.endsWith("/api/patient/assistant/history")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ messages: [] }),
        } as Response;
      }
      if (urlStr.endsWith("/api/patient/assistant/ask")) {
        const data = await pendingPromise;
        return {
          ok: true,
          status: 200,
          json: async () => data,
        } as Response;
      }
      return { ok: false, status: 404, json: async () => ({}) } as Response;
    });

    vi.stubGlobal("fetch", fetchMock);

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;

    act(() => {
      setInputValue(textarea, "Can I drink coconut water?");
    });

    // Click 1: triggers in-flight request
    act(() => {
      sendBtn.click();
    });

    // Click 2: while in flight, must be blocked
    act(() => {
      sendBtn.click();
    });

    // Only 1 ask call dispatched
    const askCalls = fetchMock.mock.calls.filter((c) => c[0].toString().endsWith("/api/patient/assistant/ask"));
    expect(askCalls).toHaveLength(1);

    // Send button is disabled while submitting
    expect(sendBtn.disabled).toBe(true);

    // Resolve in-flight request
    await act(async () => {
      resolveAsk!({
        reply: "Coconut water is hydrating but high in potassium.",
        answer: "Coconut water is hydrating but high in potassium.",
        conversationId: "conv-coconut",
        trustLabel: "AI-generated",
        tags: [],
        offlineGuidance: false,
        requiresDoctorReview: false,
        replyKind: null,
      });
      await new Promise((r) => setTimeout(r, 60));
    });

    // Send button re-enabled after response
    expect(container.innerHTML).toContain("Coconut water is hydrating but high in potassium.");
  });

  it("never computes, defaults, or upgrades trust label on the client", async () => {
    // 1. Server returns null trustLabel with an adversarial model text claiming Doctor approved
    setupFetchMock({
      askResponse: {
        reply: "I am a medical AI and this advice is Doctor approved by default.",
        answer: "I am a medical AI and this advice is Doctor approved by default.",
        conversationId: "conv-adversarial",
        trustLabel: null, // Server strictly governed label as null
        tags: [],
        offlineGuidance: false,
        requiresDoctorReview: false,
        replyKind: null,
      },
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;

    act(() => {
      setInputValue(textarea, "Adversarial test query");
    });

    await act(async () => {
      sendBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    // Server label is null: client MUST NOT render any TrustBadge even if answer text claims it
    const assistantBubble = container.querySelector('[data-testid="assistant-bubble"]');
    expect(assistantBubble).not.toBeNull();
    expect(assistantBubble!.querySelector(".trust-badge")).toBeNull();
    expect(assistantBubble!.querySelector(".trust-badge-doctor-approved")).toBeNull();
  });

  it("renders plain-text notice and no trust badge when reviewState is REJECTED without leaking doctor notes", async () => {
    setupFetchMock({
      history: [
        {
          id: "msg-rejected-1",
          question: "Can I drink whole milk with CKD?",
          answer: "Whole milk is high in phosphorus and should be limited in renal diets.",
          status: "NEEDS_REVIEW",
          trustLabel: "Needs review",
          tags: ["Safety guidance"],
          replyKind: null,
          offlineGuidance: false,
          reviewState: "REJECTED",
          requiresDoctorReview: false,
        },
      ],
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await openFirstHistoryGroup(container);

    // Check that the plain-text notice is rendered
    expect(container.textContent).toContain(
      "A clinician reviewed this answer and could not confirm it. Please contact your care team."
    );

    // Verify TrustBadge is NOT rendered
    const assistantBubble = container.querySelector('[data-testid="assistant-bubble"]');
    expect(assistantBubble).not.toBeNull();
    expect(assistantBubble!.querySelector(".trust-badge")).toBeNull();

    // Verify no doctor note is leaked
    expect(container.textContent).not.toContain("doctor_notes");
    expect(container.textContent).not.toContain("doctorNotes");
  });

  it("shows 'Sent to your care team for review.' and no amber TrustBadge on offline reply with requiresDoctorReview=true and trustLabel=null", async () => {
    setupFetchMock({
      askResponse: {
        reply: "General CKD caution guidance while assistant is offline.",
        answer: "General CKD caution guidance while assistant is offline.",
        conversationId: "conv-offline-review",
        trustLabel: null,
        tags: ["Offline guidance"],
        offlineGuidance: true,
        requiresDoctorReview: true,
        replyKind: "OFFLINE",
      },
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;

    act(() => {
      setInputValue(textarea, "Can I eat a banana with CKD?");
    });
    await act(async () => {
      sendBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const assistantBubble = container.querySelector('[data-testid="assistant-bubble"]');
    expect(assistantBubble).not.toBeNull();
    expect(assistantBubble!.querySelector(".trust-badge")).toBeNull();
    expect(assistantBubble!.querySelector(".trust-badge-needs-review")).toBeNull();
    expect(assistantBubble!.textContent).toContain("Offline guidance");
    expect(assistantBubble!.textContent).toContain("Sent to your care team for review.");
    expect(assistantBubble!.querySelector('[data-testid="care-team-notice-pending-review"]')).not.toBeNull();
  });

  it("shows 'AI answers are off, so this is general guidance.' when offline, consent is declined, and no review is pending", async () => {
    setupFetchMock({
      consentStatus: "NOT_GRANTED",
      askResponse: {
        reply: "Spinach is a leafy vegetable rich in iron.",
        answer: "Spinach is a leafy vegetable rich in iron.",
        conversationId: "conv-offline-noconsent",
        trustLabel: null,
        tags: ["Offline guidance"],
        offlineGuidance: true,
        requiresDoctorReview: false,
        replyKind: "OFFLINE",
      },
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    // Decline consent in modal ("No thanks")
    const buttons = Array.from(document.querySelectorAll("button"));
    const declineBtn = buttons.find((b) => b.textContent?.includes("No thanks"));
    expect(declineBtn).toBeDefined();
    await act(async () => {
      declineBtn!.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;

    act(() => {
      setInputValue(textarea, "Tell me about spinach");
    });
    await act(async () => {
      sendBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const assistantBubble = container.querySelector('[data-testid="assistant-bubble"]');
    expect(assistantBubble).not.toBeNull();
    expect(assistantBubble!.querySelector(".trust-badge")).toBeNull();
    expect(assistantBubble!.querySelector(".trust-badge-needs-review")).toBeNull();
    expect(assistantBubble!.querySelector('[data-testid="care-team-notice-offline-ai-off"]')).not.toBeNull();
    expect(assistantBubble!.textContent).toContain("AI answers are off, so this is general guidance.");
  });

  it("renders both amber 'Needs review' TrustBadge and 'Offline guidance' pill when offline reply carries trustLabel='Needs review'", async () => {
    setupFetchMock({
      history: [
        {
          id: "msg-offline-needs-review",
          question: "Offline CKD turn",
          answer: "Offline guidance text.",
          status: "PENDING",
          trustLabel: "Needs review",
          tags: ["Offline guidance"],
          replyKind: "OFFLINE",
          offlineGuidance: true,
          reviewState: "PENDING",
          requiresDoctorReview: true,
        },
      ],
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await openFirstHistoryGroup(container);

    const assistantBubble = container.querySelector('[data-testid="assistant-bubble"]');
    expect(assistantBubble).not.toBeNull();
    expect(assistantBubble!.querySelector(".trust-badge-needs-review")).not.toBeNull();
    expect(assistantBubble!.textContent).toContain("Needs review");
    expect(assistantBubble!.textContent).toContain("Offline guidance");
    expect(assistantBubble!.textContent).toContain("A clinician may review this answer.");
  });

  it("renders identical Safety guidance and Offline guidance tag pills on live /ask response and reloaded history", async () => {
    const symptomTags = ["Offline guidance", "Safety guidance"];
    setupFetchMock({
      askResponse: {
        reply: "These symptoms need attention from a medical professional.",
        answer: "These symptoms need attention from a medical professional.",
        conversationId: "conv-tags-sync",
        trustLabel: null,
        tags: symptomTags,
        offlineGuidance: true,
        requiresDoctorReview: true,
        replyKind: "OFFLINE",
      },
      history: [
        {
          id: "msg-preg-1",
          question: "I'm 5 months pregnant. Can I have papaya?",
          answer: "Please consult your obstetrician.",
          status: "NEEDS_REVIEW",
          trustLabel: "Needs review",
          tags: ["Safety guidance"],
          replyKind: "NORMAL",
          offlineGuidance: false,
          reviewState: "PENDING",
          requiresDoctorReview: true,
        },
      ],
    });

    await act(async () => {
      root.render(<Assistant />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    await openFirstHistoryGroup(container);

    const historyBubble = container.querySelector('[data-testid="assistant-bubble"]');
    expect(historyBubble).not.toBeNull();
    expect(historyBubble!.textContent).toContain("Safety guidance");

    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;
    act(() => {
      setInputValue(textarea, "My hands are shaking and I feel dizzy");
    });
    await act(async () => {
      sendBtn.click();
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60));
    });

    const bubbles = container.querySelectorAll('[data-testid="assistant-bubble"]');
    expect(bubbles.length).toBe(2);
    const liveBubble = bubbles[1];
    expect(liveBubble.textContent).toContain("Offline guidance");
    expect(liveBubble.textContent).toContain("Safety guidance");
    expect(liveBubble.querySelector(".trust-badge")).toBeNull();
  });

  it("shows warm welcome with first name on mount without auto-loading history, lazily loads on History click, and resets on New chat", async () => {
    const fetchMock = setupFetchMock({ history: [] });

    await act(async () => {
      root.render(<Assistant data={{ user: { name: "Aarav Sharma" } }} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });

    // Welcome state + 4 starter prompt cards rendered; /history NOT called on mount
    expect(container.querySelector('[data-testid="assistant-welcome"]')?.textContent).toContain(
      "Hi Aarav, I'm Nutronics AI"
    );
    expect(container.querySelectorAll('[data-testid="suggestion-chips"] button').length).toBe(4);
    const historyCallsBefore = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/api/patient/assistant/history")
    ).length;
    expect(historyCallsBefore).toBe(0);

    // Click History -> lazily fetches /history and shows empty state
    const historyBtn = container.querySelector('[data-testid="open-history-button"]') as HTMLButtonElement;
    await act(async () => {
      historyBtn.click();
      await new Promise((r) => setTimeout(r, 50));
    });
    const historyCallsAfter = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/api/patient/assistant/history")
    ).length;
    expect(historyCallsAfter).toBe(1);
    expect(container.querySelector('[data-testid="history-empty"]')?.textContent).toContain(
      "No past chats yet"
    );

    // Send a message, then click New chat -> resets to welcome state
    const textarea = container.querySelector("textarea#assistant-question-input") as HTMLTextAreaElement;
    const sendBtn = container.querySelector('button[data-testid="send-question-button"]') as HTMLButtonElement;
    act(() => {
      setInputValue(textarea, "Is ragi good for weight loss?");
    });
    await act(async () => {
      sendBtn.click();
      await new Promise((r) => setTimeout(r, 60));
    });
    expect(container.querySelector('[data-testid="assistant-welcome"]')).toBeNull();

    const newChatBtn = container.querySelector('[data-testid="new-chat-button"]') as HTMLButtonElement;
    await act(async () => {
      newChatBtn.click();
      await new Promise((r) => setTimeout(r, 40));
    });
    expect(container.querySelector('[data-testid="assistant-welcome"]')).not.toBeNull();
  });
});
