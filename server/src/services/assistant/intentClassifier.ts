import { type AssistantIntent } from "./types.js";
import { type LanguageMode, detectLanguageMode, normalizeText } from "../emergencyDetector.js";
import {
  DIALYSIS_PATTERNS,
  PREGNANCY_PATTERNS,
} from "./highRiskGate.js";
import {
  IN_SCOPE_HEALTH_REGEX,
  IN_SCOPE_INDIC_REGEX,
  OUT_OF_SCOPE_CLINICAL_BOUNDARY_REGEX,
  OUT_OF_SCOPE_INDIC_REGEX,
  OUT_OF_SCOPE_NON_HEALTH_REGEX,
} from "./assistantDomain.js";

export { type LanguageMode, detectLanguageMode };

/**
 * Rule-based Multilingual Intent Classifier
 * Maps user queries to one of 10 standard intents across 5 language modes.
 */
export function classifyIntent(text: string): { intent: AssistantIntent; language: LanguageMode } {
  const norm = normalizeText(text);
  const lang = detectLanguageMode(norm);
  const lower = norm.toLowerCase();

  const hasNutritionOrHealthTerm =
    IN_SCOPE_HEALTH_REGEX.test(lower) || IN_SCOPE_INDIC_REGEX.test(norm);

  // 1. Out of scope: explicit clinical boundary (diagnosis/prescribing/lab verdict/crisis)
  //    or non-health topics when no nutrition/health term is present
  if (OUT_OF_SCOPE_CLINICAL_BOUNDARY_REGEX.test(lower)) {
    return { intent: "unrelated", language: lang };
  }

  if (
    !hasNutritionOrHealthTerm &&
    (OUT_OF_SCOPE_NON_HEALTH_REGEX.test(lower) || OUT_OF_SCOPE_INDIC_REGEX.test(norm))
  ) {
    return { intent: "unrelated", language: lang };
  }

  // 2. High Risk (Eating disorders, pregnancy, dialysis — always high-risk content regardless of attribution)
  if (
    /\b(anorexia|bulimia|purge|purging|throw up after eating|vomit after eating|starv(ing|e)|laxative|fasting for (days|week)|terrified of (weight|gaining)|khana khake ulti|khana nikal dena|oota aada mele vomit)\b/i.test(
      lower
    ) ||
    [...DIALYSIS_PATTERNS, ...PREGNANCY_PATTERNS].some((p) => p.test(norm))
  ) {
    return { intent: "high_risk_medical", language: lang };
  }

  // 3. Meal Logging
  if (
    /\b(log|logged|ate|had|i had|i ate|record meal|tracked|maine khaya|aaj khaya|naanu thinde|thindiddene|nanna oota)\b/i.test(
      lower
    )
  ) {
    return { intent: "meal_logging", language: lang };
  }

  // 4. Progress / Goal Tracking
  if (
    /\b(progress|my goal|my limit|did i exceed|how much left|remaining (calories|sodium|carbs)|kitna bacha|mera limit|nanna target)\b/i.test(
      lower
    )
  ) {
    return { intent: "progress_question", language: lang };
  }

  // 5. Food Substitution / Alternatives
  if (
    /\b(substitute|alternative|instead of|replace|ki jagah|badli|options instead|bere enu|badalage)\b/i.test(
      lower
    )
  ) {
    return { intent: "food_substitution", language: lang };
  }

  // 6. Diet Plan / Routine Request
  if (
    /\b(diet plan|meal plan|diet chart|full day diet|routine|kya khana chahiye pure din|aahara yojana|diet hege madodu)\b/i.test(
      lower
    )
  ) {
    return { intent: "diet_plan_request", language: lang };
  }

  // 7. Meal Suggestion
  if (
    /\b(suggest|what should i eat|healthy breakfast|lunch idea|dinner idea|kya khau|kya banau|enu tinli|enu oota madli)\b/i.test(
      lower
    )
  ) {
    return { intent: "meal_suggestion", language: lang };
  }

  // 8. Condition-specific Nutrition Education
  if (
    /\b(diabetic|diabetes|sugar patient|hypertension|bp patient|ckd|kidney disease|cholesterol|sugar me|bp me|madhumeha)\b/i.test(
      lower
    ) ||
    /(डायबिटीज|मधुमेह|ಮಧುಮೇಹ|ಬಿಪಿ|ರಕ್ತದೊತ್ತಡ|ಹೈಪರ್‌ಟೆನ್ಷನ್)/i.test(norm)
  ) {
    return { intent: "condition_nutrition_education", language: lang };
  }

  // 9. Specific Food Info / Nutrient breakdown
  if (
    /\b(calories in|protein in|sodium in|nutrition in|is .* healthy|can i eat|kya mai .* kha sakta|tinbahuda|tinla)\b/i.test(
      lower
    )
  ) {
    return { intent: "food_info", language: lang };
  }

  // 10. Default General Nutrition Question
  return { intent: "nutrition_question", language: lang };
}
