// Deterministic Clinical Offline Nutrition Guidance Engine
import { db } from "../db/schema.js";
import { ALLOWED_FOOD_SOURCES } from "../db/repositories/foodRepository.js";

export const DISCLAIMER =
  "General guidance, not a substitute for professional medical advice.";

/**
 * Token-boundary matching for food name
 * Avoids substring false positives like "oil" matching "boiled"
 */
export function matchesFoodToken(text: string, foodName: string): boolean {
  const escaped = foodName.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`(?:^|[^a-zA-Z0-9])${escaped}(?:$|[^a-zA-Z0-9])`, "i");
  return regex.test(text);
}

/**
 * Resolves a food mention against verified foods in the database (IFCT2017, IFCT_RECIPE_ESTIMATE).
 * Strictly avoids reading from legacy foods.json.
 */
function findVerifiedFoodMention(text: string): { name: string } | null {
  const low = text.toLowerCase();
  try {
    const placeholders = ALLOWED_FOOD_SOURCES.map(() => "?").join(",");
    const rows = db
      .prepare(
        `SELECT name FROM foods WHERE source IN (${placeholders})`
      )
      .all(...ALLOWED_FOOD_SOURCES) as { name: string }[];

    for (const r of rows) {
      const mainName = r.name.split(",")[0].trim();
      if (matchesFoodToken(low, mainName) || matchesFoodToken(low, r.name)) {
        return { name: mainName };
      }
    }
  } catch {
    // If DB is not yet available, return null safely
  }
  return null;
}

import {
  CLINICAL_FALLBACK_PATTERNS,
  isClinicalTopicQuestion,
  isThirdPartyAttributedCondition,
} from "./assistant/highRiskGate.js";

export { CLINICAL_FALLBACK_PATTERNS, isClinicalTopicQuestion };

export function answerFor(userId: string, question: string, allowContext: boolean = false) {
  let conditions: string[] = [];
  let guidelines: any[] = [];

  // When patient context is allowed, retrieve user's conditions and guidelines locally
  if (allowContext) {
    const user = db
      .prepare("SELECT conditions FROM users WHERE id=?")
      .get(userId) as any;
    conditions = JSON.parse(user?.conditions || "[]") as string[];
    guidelines = conditions
      .map(
        (c) =>
          db
            .prepare("SELECT data FROM guidelines WHERE condition=?")
            .get(c) as any,
      )
      .filter(Boolean)
      .map((r) => JSON.parse(r.data));
  }

  const low = question.toLowerCase();
  const verifiedFood = findVerifiedFoodMention(question);
  const isThirdPartyClinical = isThirdPartyAttributedCondition(question, CLINICAL_FALLBACK_PATTERNS);

  const isClinical =
    isClinicalTopicQuestion(question) ||
    (!isThirdPartyClinical && allowContext && conditions.some((c) => ["CKD", "DIALYSIS", "PREGNANCY", "DIABETES"].includes(c)));

  let answer: string;
  let status: "PENDING" = "PENDING";

  // Rule 2: Deterministic offline responses with ZERO nutrient numbers, NO "may fit", NO foods.json numbers
  if (isClinical) {
    // (a) Clinical topic questions get a non-reassuring message (third-party aware wording)
    if (isThirdPartyClinical) {
      answer = `Nutronics dietary guidance is currently operating offline. For clinical condition management and specific nutrient inquiries (including kidney disease, dialysis, potassium, phosphorus, diabetes, or pregnancy), dietary decisions require personalized clinical review. Please check directly with that person's doctor, specialist, or clinical dietitian before making dietary changes for them.`;
    } else {
      answer = `Nutronics dietary guidance is currently operating offline. For clinical condition management and specific nutrient inquiries (including kidney disease, dialysis, potassium, phosphorus, diabetes, or pregnancy), dietary decisions require personalized clinical review. Please check directly with your doctor or clinical dietitian before making changes to your diet.`;
    }
  } else if (verifiedFood) {
    // (b) General food questions get a neutral service unavailable message
    if (allowContext) {
      answer = `Nutronics dietary guidance is currently operating offline and cannot verify nutritional information for ${verifiedFood.name} right now. Please try again later or refer to your personal care plan.`;
    } else {
      answer = `Nutronics dietary guidance is currently operating offline and cannot verify nutritional information for ${verifiedFood.name} right now. Please try again later.`;
    }
  } else if (/when.*take|medicine|metformin/.test(low)) {
    answer =
      "Take medicines exactly as prescribed on your label. Food timing differs by medicine and formulation; check with your pharmacist or prescribing clinician before changing timing.";
  } else if (/swap|alternative|breakfast/.test(low)) {
    if (allowContext && conditions.length > 0) {
      answer = `Nutronics dietary guidance is currently operating offline and cannot calculate portion-specific swaps. Please confirm alternatives directly against your clinical care plan.`;
    } else {
      answer = `Nutronics dietary guidance is currently operating offline and cannot calculate portion-specific swaps right now. Please try again later.`;
    }
  } else {
    answer =
      "I can help check a food, suggest a lower-sodium or lower-sugar swap, or explain medicine and food timing. Nutronics dietary guidance is currently operating offline. For severe or sudden symptoms, please seek urgent clinical care.";
  }

  if (allowContext && !isThirdPartyClinical && guidelines.length > 0) {
    answer += ` Your saved care guidance includes: ${guidelines.map((g) => g.allowedFoodsNote).filter(Boolean).join(" ")}`;
  }

  answer += ` ${DISCLAIMER}`;

  return {
    answer,
    verificationStatus: status,
    food: null,
    alternatives: [],
    conditions: allowContext ? conditions : [],
    disclaimer: DISCLAIMER,
  };
}
