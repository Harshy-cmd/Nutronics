import { describe, it, expect } from "vitest";
import { parseTrustLabel } from "../types";
import { computeConsentState } from "../hooks/useConsent";
import { resolveLanguage, getAssistantStrings } from "../i18n/assistantStrings";
import type { ConsentResponse } from "../types";

describe("TrustLabel Parser (Fail-Closed Invariant)", () => {
  it("accepts valid TrustLabel values exactly", () => {
    expect(parseTrustLabel("AI-generated")).toBe("AI-generated");
    expect(parseTrustLabel("Needs review")).toBe("Needs review");
    expect(parseTrustLabel("Doctor approved")).toBe("Doctor approved");
  });

  it("returns null fail-closed for forbidden or legacy labels", () => {
    expect(parseTrustLabel("Verified")).toBeNull();
    expect(parseTrustLabel("Estimated")).toBeNull();
    expect(parseTrustLabel("UNVERIFIED")).toBeNull();
    expect(parseTrustLabel("APPROVED")).toBeNull();
  });

  it("returns null fail-closed for arbitrary non-string or malformed inputs", () => {
    expect(parseTrustLabel(null)).toBeNull();
    expect(parseTrustLabel(undefined)).toBeNull();
    expect(parseTrustLabel("")).toBeNull();
    expect(parseTrustLabel("ai-generated")).toBeNull();
    expect(parseTrustLabel(123)).toBeNull();
    expect(parseTrustLabel({})).toBeNull();
    expect(parseTrustLabel([])).toBeNull();
  });
});

describe("Consent State Logic (computeConsentState)", () => {
  it("evaluates valid consent with current required version as granted", () => {
    const validData: ConsentResponse = {
      status: "GRANTED",
      version: "1.0",
      requiredVersion: "1.0",
    };
    const state = computeConsentState(validData, false, false, false);
    expect(state.isGranted).toBe(true);
    expect(state.isBlocked).toBe(false);
    expect(state.showAiOffBanner).toBe(false);
  });

  it("blocks chat input when consent is not granted and modal is open", () => {
    const ungrantedData: ConsentResponse = {
      status: "NOT_GRANTED",
      version: null,
      requiredVersion: "1.0",
    };
    const state = computeConsentState(ungrantedData, true, false, false);
    expect(state.isGranted).toBe(false);
    expect(state.isBlocked).toBe(true);
    expect(state.showAiOffBanner).toBe(false);
  });

  it("unblocks chat input and shows persistent banner when modal is dismissed (No thanks)", () => {
    const ungrantedData: ConsentResponse = {
      status: "NOT_GRANTED",
      version: null,
      requiredVersion: "1.0",
    };
    // Modal closed after clicking "No thanks"
    const state = computeConsentState(ungrantedData, false, true, false);
    expect(state.isGranted).toBe(false);
    expect(state.isBlocked).toBe(false);
    expect(state.showAiOffBanner).toBe(true);
  });

  it("rejects outdated consent version even if status is GRANTED", () => {
    const outdatedData: ConsentResponse = {
      status: "GRANTED",
      version: "0.9",
      requiredVersion: "1.0",
    };
    const stateOpen = computeConsentState(outdatedData, true, false, false);
    expect(stateOpen.isGranted).toBe(false);
    expect(stateOpen.isBlocked).toBe(true);

    const stateDismissed = computeConsentState(outdatedData, false, true, false);
    expect(stateDismissed.isGranted).toBe(false);
    expect(stateDismissed.isBlocked).toBe(false);
    expect(stateDismissed.showAiOffBanner).toBe(true);
  });

  it("shows banner and unblocks input when consent is revoked", () => {
    const revokedData: ConsentResponse = {
      status: "REVOKED",
      version: "1.0",
      requiredVersion: "1.0",
    };
    const state = computeConsentState(revokedData, false, true, false);
    expect(state.isGranted).toBe(false);
    expect(state.isBlocked).toBe(false);
    expect(state.showAiOffBanner).toBe(true);
  });
});

describe("Language Resolver & i18n Fallback", () => {
  it("resolves Hindi and Kannada prefixes", () => {
    expect(resolveLanguage("hi")).toBe("hi");
    expect(resolveLanguage("hi-IN")).toBe("hi");
    expect(resolveLanguage("kn")).toBe("kn");
    expect(resolveLanguage("kn-IN")).toBe("kn");
  });

  it("falls back to English for unknown languages or undefined", () => {
    expect(resolveLanguage("en")).toBe("en");
    expect(resolveLanguage("es")).toBe("en");
    expect(resolveLanguage("fr")).toBe("en");
    expect(resolveLanguage(undefined)).toBe("en");
    expect(resolveLanguage("")).toBe("en");
  });

  it("retrieves assistant strings matching language with English fallback", () => {
    const en = getAssistantStrings("en");
    expect(en.agreeButton).toBe("I agree");
    expect(en.declineButton).toBe("No thanks");

    const hi = getAssistantStrings("hi");
    expect(hi.agreeButton).toBe("मैं सहमत हूँ");

    const kn = getAssistantStrings("kn");
    expect(kn.agreeButton).toBe("ನಾನು ಒಪ್ಪುತ್ತೇನೆ");

    const fallback = getAssistantStrings("de");
    expect(fallback.agreeButton).toBe("I agree");
  });

  it("ensures careTeamRejectedNotice contains no literal [REVIEW] placeholder", () => {
    const en = getAssistantStrings("en");
    const hi = getAssistantStrings("hi");
    const kn = getAssistantStrings("kn");
    expect(en.careTeamRejectedNotice.includes("[REVIEW]")).toBe(false);
    expect(hi.careTeamRejectedNotice.includes("[REVIEW]")).toBe(false);
    expect(kn.careTeamRejectedNotice.includes("[REVIEW]")).toBe(false);
  });
});
