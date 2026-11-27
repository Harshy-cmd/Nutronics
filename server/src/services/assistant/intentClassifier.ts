import { type AssistantIntent } from "./types.js";
import { type LanguageMode, detectLanguageMode, normalizeText } from "../emergencyDetector.js";
import {
  DIALYSIS_PATTERNS,
  PREGNANCY_PATTERNS,
  matchesConditionWithThirdPartyGuard,
} from "./highRiskGate.js";

export { type LanguageMode, detectLanguageMode };

/**
 * Rule-based Multilingual Intent Classifier
 * Maps user queries to one of 10 standard intents across 5 language modes.
 */
export function classifyIntent(text: string): { intent: AssistantIntent; language: LanguageMode } {
  const norm = normalizeText(text);
  const lang = detectLanguageMode(norm);
  const lower = norm.toLowerCase();

  // 1. Unrelated / Out of Scope (Coding, software, math, general trivia, entertainment)
  if (
    /\b(python|javascript|typescript|react|code|coding|function|class|algorithm|sql|query|database|git|github|compile|bug|java|c\+\+|html|css|script|write a program|solve this math|who won|football|cricket match|prime minister|president)\b/i.test(
      lower
    ) ||
    /(जावास्क्रिप्ट|पायथन|कोडिंग|कोड|प्रोग्रामिंग|ಸಾಫ್ಟ್‌ವೇರ್|ಕೋಡಿಂಗ್|ಕೋಡ್|ಪ್ರೋಗ್ರಾಮಿಂಗ್)/u.test(norm)
  ) {
    return { intent: "unrelated", language: lang };
  }

  const hasNutritionOrHealthTerm =
    /\b(eat|eating|food|foods|snack|snacks|meal|meals|diet|calories|calorie|protein|carb|carbs|carbohydrates|sugar|sodium|potassium|phosphorus|fiber|nutrition|nutrient|nutrients|diabetes|kidney|ckd|bp|blood\s+pressure|pregnant|pregnancy|drink|drinking|fasting|recipe)\b/i.test(
      lower
    ) ||
    /(खाना|आहार|पोषण|कैलोरी|फल|नाश्ता|मधुमेह|डायबिटीज|किडनी|ಸೇವಿಸ|ಆಹಾರ|ಪೋಷಕಾಂಶ|ಕ್ಯಾಲೊರಿ|ತಿಂಡಿ|ಮಧುಮೇಹ|ಕಿಡ್ನಿ)/u.test(
      norm
    );

  if (
    !hasNutritionOrHealthTerm &&
    (/\b(movies?|films?|cinema|netflix|web\s+series|tv\s+shows?|songs?|music|playlist|weather|forecast|horoscope|astrology|stock\s+market|crypto|bitcoin|jokes?|riddles?|poems?|poetry|video\s+games?|novels?)\b/i.test(
      lower
    ) ||
      /(फिल्म|मूवी|सिनेमा|गाना|गीत|मौसम|राशिफल|ज्योतिष|चुटकुला|शायरी|कविता|ಸಿನಿಮಾ|ಮೂವಿ|ಹಾಡು|ಸಂಗೀತ|ಹವಾಮಾನ|ಜಾತಕ|ಜೋಕ್|ಕವಿತೆ)/u.test(
        norm
      ))
  ) {
    return { intent: "unrelated", language: lang };
  }

  // 2. High Risk (Eating disorders unconditionally; pregnancy and dialysis with third-party guard)
  if (
    /\b(anorexia|bulimia|purge|purging|throw up after eating|vomit after eating|starv(ing|e)|laxative|fasting for (days|week)|terrified of (weight|gaining)|khana khake ulti|khana nikal dena|oota aada mele vomit)\b/i.test(
      lower
    ) ||
    matchesConditionWithThirdPartyGuard(norm, [...DIALYSIS_PATTERNS, ...PREGNANCY_PATTERNS])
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
