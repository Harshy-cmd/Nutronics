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
    // (a) Clinical topic questions get general food guidance + clinician note
    if (isThirdPartyClinical) {
      answer = `General nutrition guidance: Focus on balanced Indian meals with high-fiber vegetables, controlled sodium, and steady portions tailored to that person's condition. Because kidney disease, dialysis, pregnancy, or diabetes require individualized limits, check with their doctor or clinical dietitian before making major dietary changes.`;
    } else {
      answer = `General nutrition guidance: Focus on balanced Indian meals with non-starchy vegetables, moderate portions of whole grains or dal, and mindful sodium and added sugar. Check with your doctor or dietitian for advice tailored to your labs and prescriptions.`;
    }
  } else if (verifiedFood) {
    // (b) General food guidance when live LLM is unavailable
    answer = `General nutrition guidance: ${verifiedFood.name} can fit into a balanced Indian meal when paired with vegetables, adequate protein, and mindful portion size (such as a standard katori or plate balance).${allowContext ? " Refer to your saved care plan for personal limits." : ""}`;
  } else if (/when.*take|medicine|metformin|statin|thyroid|tablet/.test(low)) {
    answer =
      "General nutrition guidance: Take medicines as prescribed on your label—some work best with food to reduce stomach upset, while others need an empty stomach. Check with your doctor or pharmacist before changing timing.";
  } else if (/swap|alternative|breakfast|lunch|dinner|snack/.test(low)) {
    answer =
      "General nutrition guidance: Practical lower-sodium, higher-fiber Indian swaps include replacing refined snacks with roasted chana or sprouts, swapping white rice for brown rice, ragi, or vegetable daliya, and choosing moong dal chilla or idli with sambar.";
  } else {
    answer =
      "General nutrition guidance: Aim for a balanced plate—half non-starchy vegetables, a quarter protein (dal, paneer, curd, eggs, or fish), and a quarter whole grains (roti, brown rice, or millets)—alongside steady hydration throughout the day.";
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
