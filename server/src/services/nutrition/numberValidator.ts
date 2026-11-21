/**
 * Number & Language Script Validator
 * 
 * Rules:
 * 1. Normalizes Devanagari numerals (०-९) and Kannada numerals (೦-೯) to ASCII digits.
 * 2. Extracts all stated nutrient amounts (number + unit + nutrient).
 * 3. Compares against ground-truth numeric values produced by Pass 1 tools.
 * 4. Tolerance equals displayed precision only (e.g. 24.4 accepts 24 or 24.4; 26 is rejected).
 * 5. Derived values (e.g. "2 servings = 48.8 kcal", totals, "% of limit") are rejected unless explicitly
 *    present in the tool / threshold-engine output.
 * 6. Returns clear rejection reasons; NEVER silently alters text.
 */

export interface NutrientGroundTruth {
  foodId?: string;
  nutrient: string; // e.g. 'calories', 'protein', 'sodium', 'carbs', 'fat', 'fiber', 'sugar', 'potassium', 'phosphorus'
  value: number; // ground truth value
}

export interface DerivedMetricGroundTruth {
  metricType: "portion_scale" | "daily_total" | "percentage_of_limit";
  description: string;
  value: number;
  unit: string;
}

export interface ValidatorContext {
  toolGroundTruths: NutrientGroundTruth[];
  derivedGroundTruths?: DerivedMetricGroundTruth[];
}

export interface ValidationIssue {
  claim: string;
  claimedNumber: number;
  nutrientOrMetric: string;
  reason: string;
}

export interface ValidationResult {
  valid: boolean;
  normalizedText: string;
  issues: ValidationIssue[];
}

// Numeral translation maps
const DEVANAGARI_DIGITS: Record<string, string> = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4",
  "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};

const KANNADA_DIGITS: Record<string, string> = {
  "೦": "0", "೧": "1", "೨": "2", "೩": "3", "೪": "4",
  "೫": "5", "೬": "6", "೭": "7", "೮": "8", "೯": "9",
};

export function normalizeDigits(text: string): string {
  let res = "";
  for (const char of text) {
    if (DEVANAGARI_DIGITS[char]) {
      res += DEVANAGARI_DIGITS[char];
    } else if (KANNADA_DIGITS[char]) {
      res += KANNADA_DIGITS[char];
    } else {
      res += char;
    }
  }
  return res;
}

// Canonical nutrient names
function canonicalizeNutrient(term: string): string | null {
  const lower = term.toLowerCase().trim();
  if (/\b(calorie|calories|kcal|ऊर्जा|ಕ್ಯಾಲೋರಿ)\b/i.test(lower)) return "calories";
  if (/\b(protein|proteins|प्रोटीन|ಪ್ರೋಟೀನ್)\b/i.test(lower)) return "protein";
  if (/\b(carb|carbs|carbohydrate|carbohydrates|कार्ब्स|ಕಾರ್ಬೋಹೈಡ್ರೇಟ್)\b/i.test(lower)) return "carbs";
  if (/\b(fat|fats|lipid|वसा|ಕೊಬ್ಬು)\b/i.test(lower)) return "fat";
  if (/\b(fiber|fibre|फाइबर|ನಾರು)\b/i.test(lower)) return "fiber";
  if (/\b(sodium|salt|सोडियम|ಸೋಡಿಯಂ)\b/i.test(lower)) return "sodium";
  if (/\b(sugar|sugars|शर्करा|ಸಕ್ಕರೆ)\b/i.test(lower)) return "sugar";
  if (/\b(potassium|पोटेशियम|ಪೊಟ್ಯಾಸಿಯಮ್)\b/i.test(lower)) return "potassium";
  if (/\b(phosphorus|फास्फोरस|ರಂಜಕ)\b/i.test(lower)) return "phosphorus";
  return null;
}

export function validateNutrientNumbers(
  text: string,
  context: ValidatorContext
): ValidationResult {
  const normalizedText = normalizeDigits(text);
  const issues: ValidationIssue[] = [];

  // Patterns to match:
  // 1. "24.4 kcal", "44 mg sodium", "12 g of protein"
  // 2. "Protein: 12g", "Calories: 350 kcal"
  // 3. Derived claims: "2 servings = 48.8 kcal", "30% of your limit"
  const claimRegex = /(\d+(?:\.\d+)?)\s*(kcal|calories|g|gram|grams|mg|milligrams|%)\s*(?:of\s*)?([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]+)?/gi;

  let match: RegExpExecArray | null;
  while ((match = claimRegex.exec(normalizedText)) !== null) {
    const rawNum = parseFloat(match[1]);
    const unit = match[2].toLowerCase();
    const trailingWord = match[3] || "";
    const fullClaim = match[0];

    // Determine what nutrient or metric this refers to
    let nutrient = canonicalizeNutrient(trailingWord) || canonicalizeNutrient(unit);

    // If unit is kcal/calories, nutrient is implicitly calories
    if (!nutrient && (unit === "kcal" || unit === "calories")) {
      nutrient = "calories";
    }

    if (!nutrient) {
      // Check if preceded by "Nutrient:" e.g. "Sodium: 44 mg"
      const prefix = normalizedText.slice(Math.max(0, match.index - 25), match.index);
      const prefixMatch = prefix.match(/([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]+)\s*[:=-]\s*$/);
      if (prefixMatch) {
        nutrient = canonicalizeNutrient(prefixMatch[1]);
      }
    }

    // If still not a recognized nutrient, check if it is a percentage or serving derived metric
    if (unit === "%") {
      // Derived percentage metric (e.g. "30% of your limit")
      const matchedDerived = (context.derivedGroundTruths || []).find((d) => {
        return d.metricType === "percentage_of_limit" && Math.abs(d.value - rawNum) <= 1.0;
      });
      if (!matchedDerived) {
        issues.push({
          claim: fullClaim,
          claimedNumber: rawNum,
          nutrientOrMetric: "percentage_of_limit",
          reason: `Derived percentage claim "${fullClaim}" was not provided by tool or threshold engine.`,
        });
      }
      continue;
    }

    if (!nutrient) {
      // General non-nutrient number (e.g. "1 cup", "2 idlis", "3 times a day") -> allowed
      continue;
    }

    // Check against tool ground truths for this nutrient
    const matchingGroundTruths = context.toolGroundTruths.filter(
      (gt) => gt.nutrient.toLowerCase().startsWith(nutrient!.slice(0, 4))
    );

    // Also check derived metrics ground truths (e.g. scaled portions or daily totals)
    const matchingDerived = (context.derivedGroundTruths || []).filter((d) => {
      const canonical = canonicalizeNutrient(d.description);
      return canonical === nutrient;
    });

    if (matchingGroundTruths.length === 0 && matchingDerived.length === 0) {
      issues.push({
        claim: fullClaim,
        claimedNumber: rawNum,
        nutrientOrMetric: nutrient,
        reason: `No ground truth value found for nutrient "${nutrient}" in tool results.`,
      });
      continue;
    }

    // Check if the number matches ANY ground truth value within precision tolerance
    // Precision tolerance rule: Displayed precision only!
    // If ground truth is 24.4, accepted are 24.4 and integer truncation 24.
    // An arbitrary 26 or drift > 1.0 is rejected.
    let matched = false;

    for (const gt of matchingGroundTruths) {
      const precisionTolerance = Number.isInteger(gt.value) ? 0.5 : 0.6; // e.g. 24.4 matches 24 or 24.4
      if (Math.abs(gt.value - rawNum) <= precisionTolerance) {
        matched = true;
        break;
      }
    }

    if (!matched) {
      for (const d of matchingDerived) {
        const precisionTolerance = Number.isInteger(d.value) ? 0.5 : 0.6;
        if (Math.abs(d.value - rawNum) <= precisionTolerance) {
          matched = true;
          break;
        }
      }
    }

    if (!matched) {
      issues.push({
        claim: fullClaim,
        claimedNumber: rawNum,
        nutrientOrMetric: nutrient,
        reason: `Claimed value ${rawNum} does not match any tool ground truth (expected: ${matchingGroundTruths.map((g) => g.value).join(", ")}).`,
      });
    }
  }

  return {
    valid: issues.length === 0,
    normalizedText,
    issues,
  };
}
