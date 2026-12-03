import { classifyIntent } from "./intentClassifier.js";
import { type AssistantIntent, type ReplyKind } from "./types.js";

export const MAX_SUGGESTION_LENGTH = 70;

export const DEFAULT_SAFE_SUGGESTIONS: readonly string[] = [
  "What is a balanced Indian lunch plate?",
  "Which low-sodium snacks are heart-healthy?",
  "How can I add more fiber to my meals?",
  "What are healthy Indian breakfast options?",
  "How should I read nutrition labels?",
  "Can you suggest a light, healthy dinner?",
];

function normalizeKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeCandidate(raw: string): string | null {
  if (typeof raw !== "string") return null;
  let cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  if (!cleaned.endsWith("?")) {
    cleaned = `${cleaned.replace(/[.!]+$/, "")}?`;
  }
  if (cleaned.length > MAX_SUGGESTION_LENGTH || cleaned.length < 10) {
    return null;
  }
  // Ensure the suggested question is strictly in-scope
  if (classifyIntent(cleaned).intent === "unrelated") {
    return null;
  }
  return cleaned;
}

function getContextFallbacks(params: {
  userMessage: string;
  replyText: string;
  replyKind: ReplyKind;
  intent: AssistantIntent;
  conditions?: string[];
}): string[] {
  const combined = `${params.userMessage} ${params.replyText}`.toLowerCase();
  const conds = (params.conditions || []).map((c) => c.toLowerCase());
  const hasDiabetes = conds.some((c) => c.includes("diabetes")) || /\b(diabetes|blood sugar|glucose|gi|glycemic)\b/i.test(combined);
  const hasCkd = conds.some((c) => c.includes("ckd") || c.includes("kidney")) || /\b(ckd|kidney|potassium|phosphorus|renal)\b/i.test(combined);
  const hasBp = conds.some((c) => c.includes("hypertension") || c.includes("bp")) || /\b(hypertension|blood pressure|sodium|salt)\b/i.test(combined);

  // Refusals / out-of-scope / emergency -> safe starter suggestions
  if (params.replyKind === "OUT_OF_SCOPE" || params.replyKind === "EMERGENCY" || params.intent === "unrelated") {
    return [...DEFAULT_SAFE_SUGGESTIONS];
  }

  const pool: string[] = [];

  if (/mango|fruit/i.test(combined) && hasDiabetes) {
    pool.push(
      "What portion size of mango is safer?",
      "Which lower-GI fruits work for diabetes?",
      "When is the best time of day to eat fruit?",
    );
  }
  if (/paneer|protein|dal/i.test(combined)) {
    pool.push(
      "What are good vegetarian protein swaps?",
      "How much dal is a balanced serving?",
      "Is low-fat paneer better for dinner?",
    );
  }
  if (/ragi|millet|weight/i.test(combined)) {
    pool.push(
      "How can I include ragi at breakfast?",
      "Is ragi roti better than wheat roti?",
      "What healthy snacks help weight goals?",
    );
  }
  if (/breakfast|idli|poha|dosa|upma/i.test(combined)) {
    pool.push(
      "Can you suggest a high-protein breakfast?",
      "How do I make idli sambar more filling?",
      "What is a low-sodium breakfast swap?",
    );
  }
  if (hasCkd) {
    pool.push(
      "Which vegetables are lower in potassium?",
      "Does boiling vegetables reduce potassium?",
      "What snacks are safer for Stage 3 CKD?",
    );
  }
  if (hasDiabetes) {
    pool.push(
      "How can I pair carbs to steady glucose?",
      "What are diabetes-friendly evening snacks?",
      "How much rice fits a balanced thali?",
    );
  }
  if (hasBp) {
    pool.push(
      "How can I flavor food with less salt?",
      "Which packaged foods hide extra sodium?",
      "What are low-sodium Indian lunch ideas?",
    );
  }

  return [...pool, ...DEFAULT_SAFE_SUGGESTIONS];
}

/**
 * Guarantees exactly 3 unique, in-scope follow-up questions under 70 characters
 * that never repeat questions already asked in the conversation.
 */
export function buildFollowUpSuggestions(params: {
  modelSuggestions?: string[];
  userMessage: string;
  replyText: string;
  replyKind: ReplyKind;
  intent: AssistantIntent;
  conditions?: string[];
  askedQuestions?: string[];
}): string[] {
  const seen = new Set<string>();
  for (const asked of params.askedQuestions || []) {
    const key = normalizeKey(asked);
    if (key) seen.add(key);
  }
  const currentKey = normalizeKey(params.userMessage);
  if (currentKey) seen.add(currentKey);

  const selected: string[] = [];

  const tryAdd = (candidate: string) => {
    if (selected.length >= 3) return;
    const clean = sanitizeCandidate(candidate);
    if (!clean) return;
    const key = normalizeKey(clean);
    if (!key || seen.has(key)) return;
    seen.add(key);
    selected.push(clean);
  };

  if (
    params.replyKind === "NORMAL" &&
    Array.isArray(params.modelSuggestions)
  ) {
    for (const s of params.modelSuggestions) {
      tryAdd(s);
    }
  }

  if (selected.length < 3) {
    const fallbacks = getContextFallbacks(params);
    for (const f of fallbacks) {
      tryAdd(f);
      if (selected.length >= 3) break;
    }
  }

  return selected.slice(0, 3);
}
