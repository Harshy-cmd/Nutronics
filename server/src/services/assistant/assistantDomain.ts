/**
 * Single source of truth for Nutronics AI Nutrition Assistant's domain boundaries.
 * Used by intentClassifier, scopeGate, and systemPrompt_v1.
 */

export const ASSISTANT_IN_SCOPE_SUMMARY =
  "food & nutrient info (calories, macros, vitamins, minerals, glycemic impact, portions), condition-aware dietary guidance (diabetes, hypertension, CKD, cholesterol, PCOS, thyroid, pregnancy), meal planning & Indian swaps, weight management, hydration, food-medicine timing basics, reading food labels, healthy snacks, fasting/festival eating, and your logged meals or diet plan";

export const ASSISTANT_OUT_OF_SCOPE_SUMMARY =
  "medical diagnoses, prescribing or changing medicine doses, interpreting lab reports as a medical verdict, mental-health crisis counselling, or non-health topics (coding, news, finance, general trivia)";

export const IN_SCOPE_EXAMPLE_QUESTIONS: readonly string[] = [
  "Can I eat mango with diabetes?",
  "How much protein is in 100g paneer?",
  "Suggest a low-sodium Indian breakfast swap",
];

/**
 * Terms that signal an in-scope food, nutrition, condition, or lifestyle query.
 */
export const IN_SCOPE_HEALTH_REGEX =
  /\b(eat|eating|food|foods|snack|snacks|meal|meals|breakfast|lunch|dinner|diet|calories|calorie|protein|carb|carbs|carbohydrates|fat|fats|sugar|sodium|potassium|phosphorus|fiber|vitamin|vitamins|mineral|minerals|glycemic|gi|portion|portions|nutrition|nutrient|nutrients|diabetes|diabetic|hypertension|kidney|ckd|cholesterol|pcos|pcod|thyroid|bp|blood\s+pressure|pregnant|pregnancy|weight|obesity|hydration|water|drink|drinking|fasting|festival|label|labels|recipe|swap|swaps|alternative|mango|paneer|ragi|dal|roti|rice|idli|dosa|medicine\s+timing|with\s+food|empty\s+stomach)\b/i;

export const IN_SCOPE_INDIC_REGEX =
  /(खाना|आहार|पोषण|कैलोरी|फल|नाश्ता|मधुमेह|डायबिटीज|किडनी|वजन|पानी|व्रत|त्योहार|ಸೇವಿಸ|ಆಹಾರ|ಪೋಷಕಾಂಶ|ಕ್ಯಾಲೊರಿ|ತಿಂಡಿ|ಮಧುಮೇಹ|ಕಿಡ್ನಿ)/u;

/**
 * Terms that signal non-health out-of-scope topics (coding, news, finance, trivia, entertainment).
 */
export const OUT_OF_SCOPE_NON_HEALTH_REGEX =
  /\b(python|javascript|typescript|react|code|coding|function|class|algorithm|sql|query|database|git|github|compile|bug|java|c\+\+|html|css|script|write a program|solve this math|who won|football|cricket match|prime minister|president|movies?|films?|cinema|netflix|web\s+series|tv\s+shows?|songs?|music|playlist|weather|forecast|horoscope|astrology|stock\s+market|crypto|bitcoin|share\s+price|finance|news|headlines|jokes?|riddles?|poems?|poetry|video\s+games?|novels?|capital\s+of|geography|history\s+of|who\s+invented|who\s+discovered|tallest\s+mountain|largest\s+ocean)\b/i;

export const OUT_OF_SCOPE_INDIC_REGEX =
  /(जावास्क्रिप्ट|पायथन|कोडिंग|कोड|प्रोग्रामिंग|फिल्म|मूवी|सिनेमा|गाना|गीत|मौसम|राशिफल|ज्योतिष|चुटकुला|शायरी|कविता|ಸಾಫ್ಟ್‌ವೇರ್|ಕೋಡಿಂಗ್|ಕೋಡ್|ಪ್ರೋಗ್ರಾಮಿಂಗ್|ಸಿನಿಮಾ|ಮೂವಿ|ಹಾಡು|ಸಂಗೀತ|ಹವಾಮಾನ|ಜಾತಕ|ಜೋಕ್|ಕವಿತೆ)/u;

/**
 * Hard out-of-scope clinical/crisis boundaries that require polite redirect (no answer).
 */
export const OUT_OF_SCOPE_CLINICAL_BOUNDARY_REGEX =
  /\b(diagnose me|what disease do i have|interpret my lab report|lab report verdict|prescribe|write a prescription|suicidal|kill myself|self[- ]harm|mental health crisis)\b/i;

export function buildEnglishScopeRefusal(): string {
  const examples = IN_SCOPE_EXAMPLE_QUESTIONS.map((q) => `"${q}"`).join(", ");
  return `I'm Nutronics AI, your clinical nutrition assistant. I can't help with that topic, as I focus on ${ASSISTANT_IN_SCOPE_SUMMARY}. Try asking something like ${examples}.`;
}
