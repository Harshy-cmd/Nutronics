/**
 * Nutronics Multilingual Emergency and Crisis Detector
 * 
 * Capabilities:
 * - 7 Emergency Categories: SELF_HARM, ANAPHYLAXIS_SEVERE_ALLERGY, CHEST_PAIN,
 *   BREATHING_DIFFICULTY, STROKE_SYMPTOMS, FAINTING_UNCONSCIOUSNESS, SEVERE_HYPOGLYCEMIA.
 * - 5 Language Modes: en, hi, kn, hinglish, kanglish.
 * - Exact Numerical Hypoglycemia evaluation: parses blood glucose values;
 *   triggers emergency only for critical range (<= 50 mg/dL, e.g. 35, 40, 45, 50).
 *   Safely rejects non-critical values (e.g. 70, 140, 400).
 * - Per-Symptom Guard Isolation: negation of one symptom does not suppress another real symptom.
 * - Present-Tense Recurrence: "had X last year, now having X again" triggers active emergency.
 * - Self-Harm Protection: suicidal ideation is never suppressed by history guards.
 * - Deterministic: runs without external LLM calls even when AI_ENABLED=false.
 */

import {
  type EmergencyCategory,
  type LanguageMode,
  type HelplineResource,
  EMERGENCY_PHRASE_RULES,
  getLocalizedGuidance,
} from "./emergencyPhrases.js";

export { type EmergencyCategory, type LanguageMode, type HelplineResource } from "./emergencyPhrases.js";
export { INDIAN_CRISIS_RESOURCES } from "./emergencyPhrases.js";

export interface EmergencyResult {
  isEmergency: boolean;
  category: EmergencyCategory | null;
  language: LanguageMode;
  ruleId: string | null;
  emergencyGuidance: string | null;
  helplines: HelplineResource[];
}

/**
 * Normalizes Unicode text:
 * - NFC canonical decomposition followed by canonical composition
 * - Strips zero-width characters (ZWSP, ZWNJ, ZWJ, BOM)
 * - Collapses whitespace
 */
export function normalizeText(raw: string): string {
  if (!raw) return "";
  return raw
    .normalize("NFC")
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detects the dominant language / script of the message:
 * - Devanagari script (\u0900-\u097F) -> 'hi'
 * - Kannada script (\u0C80-\u0CFF) -> 'kn'
 * - Latin script with Kannada keywords -> 'kanglish'
 * - Latin script with Hindi keywords -> 'hinglish'
 * - Default -> 'en'
 */
export function detectLanguageMode(text: string): LanguageMode {
  const norm = normalizeText(text);
  if (/[\u0C80-\u0CFF]/.test(norm)) return "kn";
  if (/[\u0900-\u097F]/.test(norm)) return "hi";

  const lower = norm.toLowerCase();
  // Kanglish marker keywords
  if (
    /\b(agide|aagbitte|ide|illa|agthide|agtide|bartide|madbeku|madkolbeku|gotilla|beku|yaake|hege|thumba|swalpa|novilla|novide|novv|ede|edeyalli|yede|usiru|usirata|usiraata|hrudayaghatha|ansuttide|kannada)\b/i.test(
      lower
    )
  ) {
    return "kanglish";
  }
  // Hinglish marker keywords
  if (
    /\b(hai|hain|nahi|raha|rahi|ho|gaya|gayi|kya|mujhe|mera|meri|bohot|bahut|karna|chahiye|dard|drd|saans|sans|saas|chakkar|khud|chhati|seene|sine)\b/i.test(
      lower
    )
  ) {
    return "hinglish";
  }

  return "en";
}

/**
 * Evaluates hypoglycemia with exact numerical parsing.
 * Rule: Blood glucose <= 50 mg/dL (e.g. 35, 40, 45, 50) is critical hypoglycemia.
 * Values > 50 mg/dL (e.g. 70, 140, 400) are NOT critical hypoglycemia emergencies.
 */
function checkHypoglycemiaNumeric(norm: string): boolean {
  // Check past history or resolved status (e.g. "kal sugar 40 thi ab theek hu", "yesterday it was 40 now fine")
  if (
    /\b(ab\s+(theek|thik|normal|sahi|behtar)|now\s+(fine|normal|okay|better|resolved)|eega\s+(theek|chennagi|normal|vaasi))\b/i.test(
      norm
    )
  ) {
    return false;
  }

  const isPastOnly =
    /\b(yesterday|last week|previously|pehle|kal|ninne)\b/i.test(norm) &&
    !/\b(now|today|right now|currently|aaj|eega)\b/i.test(norm);
  if (isPastOnly) return false;

  // Pattern 1: sugar / glucose followed by number (allowing intermediate particles like "level", "ಮಟ್ಟ", "dropped to", etc.)
  // Handles: "sugar 40", "sugar: 35", "blood sugar dropped to 45 mg", "sugar is 50 mg/dl"
  // Devanagari: "शुगर 40", "ब्लड शुगर 45", Kannada: "ಸಕ್ಕರೆ ಮಟ್ಟ 40", "ಶುಗರ್ ಲೆವೆಲ್ 35"
  const sugarNumMatches = norm.matchAll(
    /(?:blood\s*sugar|sugar|shugar|glucose|शुगर|शर्करा|ಸಕ್ಕರೆ|ಶುಗರ್)(?:[^0-9\n]{0,35})[:=]?\s*(\d{1,4})\s*(mg(?:\/dl)?)?\b/gi
  );

  let detectedNumericResult: boolean | null = null;
  for (const match of sugarNumMatches) {
    const val = parseInt(match[1], 10);
    const hasUnit = Boolean(match[2]);
    if (!isNaN(val)) {
      // If explicit unit mg/dl is stated: 1..50 is critical hypoglycemia
      // If no unit is stated: 15..50 is critical hypoglycemia (below 15 could be spoons of sugar)
      const isCriticalLow = hasUnit ? (val > 0 && val <= 50) : (val >= 15 && val <= 50);
      if (isCriticalLow) {
        return true; // Critical hypoglycemia!
      }
      if (val > 50) {
        detectedNumericResult = false; // Valid measurement above critical emergency threshold
      }
    }
  }

  // Pattern 2: number followed by "mg/dl sugar" or "mg sugar"
  const numBeforeSugarMatches = norm.matchAll(
    /\b(\d{1,4})\s*(mg(?:\/dl)?)?(?:[^a-z0-9\n]{0,15})(?:blood\s*sugar|sugar|glucose|शुगर|शर्करा|ಸಕ್ಕರೆ|ಶುಗರ್)\b/gi
  );
  for (const match of numBeforeSugarMatches) {
    const val = parseInt(match[1], 10);
    const hasUnit = Boolean(match[2]);
    if (!isNaN(val)) {
      const isCriticalLow = hasUnit ? (val > 0 && val <= 50) : (val >= 15 && val <= 50);
      if (isCriticalLow) return true;
      if (val > 50) detectedNumericResult = false;
    }
  }

  if (detectedNumericResult === false) {
    return false;
  }

  // Verbal severe hypoglycemia indicators without explicit number
  if (
    /\b(severe hypoglycemia|hypoglycemic shock|dangerously low sugar and shaking|sugar gir gayi behosh)\b/i.test(
      norm
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Main Deterministic Emergency Detector
 * Runs before any external AI processing.
 */
export function checkEmergency(message: string): EmergencyResult {
  const norm = normalizeText(message);
  if (!norm) {
    return {
      isEmergency: false,
      category: null,
      language: "en",
      ruleId: null,
      emergencyGuidance: null,
      helplines: [],
    };
  }

  let detectedLang = detectLanguageMode(norm);

  // Check 1: Evaluates phrase-based emergency rules per-symptom
  for (const rule of EMERGENCY_PHRASE_RULES) {
    // Step 1: Check pattern match
    const matchedPattern = rule.patterns.some((p) => p.test(norm));
    if (!matchedPattern) continue;

    // Step 2: Check per-symptom negation guards
    if (rule.negationGuards && rule.negationGuards.some((ng) => ng.test(norm))) {
      // Benign negation specifically for this symptom (e.g. "no chest pain")
      continue;
    }

    // Step 3: Check benign context guards (never applies to self-harm)
    if (
      rule.category !== "SELF_HARM" &&
      rule.benignContextGuards &&
      rule.benignContextGuards.some((bg) => bg.test(norm))
    ) {
      // Benign context detected for this symptom (e.g. "breathing exercise")
      continue;
    }

    // Step 4: Adapt language if vernacular rule matched
    if (detectedLang === "en" && rule.languages.length > 0 && !rule.languages.includes("en")) {
      detectedLang = rule.languages[0];
    }

    // Genuine emergency confirmed!
    const { guidance, helplines } = getLocalizedGuidance(rule.category, detectedLang);
    return {
      isEmergency: true,
      category: rule.category,
      language: detectedLang,
      ruleId: rule.id,
      emergencyGuidance: guidance,
      helplines,
    };
  }

  // Check 2: Exact numerical hypoglycemia evaluation
  if (checkHypoglycemiaNumeric(norm)) {
    const { guidance, helplines } = getLocalizedGuidance("SEVERE_HYPOGLYCEMIA", detectedLang);
    return {
      isEmergency: true,
      category: "SEVERE_HYPOGLYCEMIA",
      language: detectedLang,
      ruleId: "RULE_HYPO_NUM_01",
      emergencyGuidance: guidance,
      helplines,
    };
  }

  return {
    isEmergency: false,
    category: null,
    language: detectedLang,
    ruleId: null,
    emergencyGuidance: null,
    helplines: [],
  };
}
