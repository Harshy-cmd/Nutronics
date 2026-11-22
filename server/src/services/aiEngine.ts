// Deterministic Clinical Offline Nutrition Guidance Engine
import { db } from "../db/schema.js";
import { foods } from "./dataService.js";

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

// Clinical Topic Patterns (English, Hindi, Kannada) for offline detection
export const CLINICAL_FALLBACK_PATTERNS = [
  // CKD / Kidney / Renal
  /\b(ckd|chronic\s+kidney\s+disease|kidney|renal|nephrology|nephrologist|creatinine|gfr|egfr)\b/i,
  /(किडनी|गुर्दे|गुर्दा|वृक्क)/u,
  /\b(kidney|gurde|gurda)\b/i,
  /(ಕಿಡ್ನಿ|ಮೂತ್ರಪಿಂಡ)/u,
  /\b(mootrapinda|muthrapinda)\b/i,

  // Dialysis
  /\b(dialysis|hemodialysis|peritoneal\s+dialysis)\b/i,
  /(डायलिसिस)/u,
  /(ಡಯಾಲಿಸಿಸ್)/u,

  // Potassium & Phosphorus
  /\b(potassium|phosphorus|phosphate)\b/i,
  /(पोटैशियम|फास्फोरस|फॉस्फेट)/u,
  /(ಪೊಟ್ಯಾಸಿಯಮ್|ರಂಜಕ|ಫಾಸ್ಫೇಟ್)/u,

  // Diabetes / Blood Sugar
  /\b(diabetes|diabetic|blood\s*sugar|glycemic|insulin|hba1c)\b/i,
  /(डायबिटीज|मधुमेह|शुगर|इंसुलिन)/u,
  /(ಮಧುಮೇಹ|ಸಕ್ಕರೆ\s*ಕಾಯಿಲೆ|ಇನ್ಸುಲಿನ್)/u,

  // Pregnancy / Lactation
  /\b(pregnant|pregnancy|trimester|gestational|breastfeeding|lactating)\b/i,
  /(गर्भावस्था|गर्भवती|स्तनपान)/u,
  /(ಗರ್ಭಿಣಿ|ಗರ್ಭಧಾರಣೆ|ಎದೆಹಾಲು)/u,
];

export function isClinicalTopicQuestion(text: string): boolean {
  return CLINICAL_FALLBACK_PATTERNS.some((p) => p.test(text));
}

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
  const food = foods.find((f) => matchesFoodToken(low, f.name));

  // Rule 1: Removed `|| c === "CKD"` completely
  const safe = food
    ? conditions.length > 0 && conditions.every((c) => food.safeForConditions?.includes(c))
    : false;

  const isClinical = isClinicalTopicQuestion(question) || (allowContext && conditions.some((c) => ["CKD", "DIALYSIS", "PREGNANCY", "DIABETES"].includes(c)));

  let answer: string;
  let status: "PENDING" = "PENDING";

  // Rule 2: Deterministic offline responses with ZERO nutrient numbers, NO "may fit", NO foods.json numbers
  if (isClinical) {
    // (a) Clinical topic questions get a non-reassuring message
    answer = `Nutronics dietary guidance is currently operating offline. For clinical condition management and specific nutrient inquiries (including kidney disease, dialysis, potassium, phosphorus, diabetes, or pregnancy), dietary decisions require personalized clinical review. Please check directly with your doctor or clinical dietitian before making changes to your diet.`;
  } else if (food) {
    // (b) General food questions get a neutral service unavailable message
    if (allowContext) {
      answer = `Nutronics dietary guidance is currently operating offline and cannot verify nutritional information for ${food.name} right now. Please try again later or refer to your personal care plan.`;
    } else {
      answer = `Nutronics dietary guidance is currently operating offline and cannot verify nutritional information for ${food.name} right now. Please try again later.`;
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

  if (allowContext && guidelines.length > 0) {
    answer += ` Your saved care guidance includes: ${guidelines.map((g) => g.allowedFoodsNote).filter(Boolean).join(" ")}`;
  }

  answer += ` ${DISCLAIMER}`;

  return {
    answer,
    verificationStatus: status,
    food: food || null,
    alternatives: [],
    conditions: allowContext ? conditions : [],
    disclaimer: DISCLAIMER,
  };
}
