/**
 * Number & Language Script Validator
 * 
 * Rules:
 * 1. Normalizes Devanagari numerals (०-९) and Kannada numerals (೦-೯) to ASCII digits.
 * 2. Extracts all stated nutrient amounts (number + unit + nutrient).
 * 3. Strips <untrusted_content> boundary tags before matching.
 * 4. Compares against ground-truth numeric values produced by Pass 1 tools.
 * 5. Tolerance equals displayed precision only:
 *    - e.g. 24.4 accepts 24 or 24.4
 *    - 24.9 or 26 is rejected (drift > precision).
 * 6. Explicitly detects cross-nutrient collisions (e.g. 306 mg claimed as sodium when 306 is potassium).
 * 7. Non-nutrient numbers ignored:
 *    - "150 g banana", "2 bananas", "15 minutes", ranges like "20-30 g", "per 100 g".
 * 8. Hindi/Kannada unit words supported:
 *    - कैलोरी, ग्राम, मिलीग्राम, ಕ್ಯಾಲೊರಿ, ಕ್ಯಾಲೋರಿ, ಗ್ರಾಂ, ಮಿಲಿಗ್ರಾಂ.
 * 9. Derived values (e.g. "2 servings = 48.8 kcal", totals, "% of limit") are rejected unless explicitly
 *    present in the tool / threshold-engine output.
 * 10. Validates suggestedFollowUps array if provided.
 * 11. Returns clear rejection reasons; NEVER silently alters text.
 */

export interface NutrientGroundTruth {
  foodId?: string;
  foodName?: string;
  nutrient: string; // e.g. 'calories', 'protein', 'sodium', 'carbs', 'fat', 'fiber', 'sugar', 'potassium', 'phosphorus'
  value: number; // ground truth value
  unit?: string; // e.g. 'kcal', 'g', 'mg'
  portionGrams?: number; // portion basis in grams e.g. 100, 150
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
  referencedFoodIds?: string[];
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

function matchNutrientWord(pattern: string, text: string): boolean {
  const regex = new RegExp(
    `(?:^|[^\\w\\u0900-\\u097F\\u0C80-\\u0CFF])(?:${pattern})(?=[^\\w\\u0900-\\u097F\\u0C80-\\u0CFF]|$)`,
    "i"
  );
  return regex.test(text);
}

// Canonical nutrient names
export function canonicalizeNutrient(term: string): string | null {
  if (!term) return null;
  const lower = term.toLowerCase().trim();
  if (matchNutrientWord("calorie|calories|kcal|energy|कैलोरी|कैलरी|ऊर्जा|ಕ್ಯಾಲೋರಿ|ಕ್ಯಾಲೊರಿ|ಶಕ್ತಿ", lower)) return "calories";
  if (matchNutrientWord("protein|proteins|प्रोटीन|प्रोटिन|ಪ್ರೋಟೀನ್|ಪ್ರೊಟೀನ್|ಪ್ರೋಟೀನು", lower)) return "protein";
  if (matchNutrientWord("carb|carbs|carbohydrate|carbohydrates|कार्ब्स|कार्ब|कार्बोहाइड्रेट|कार्बोहाइड्रेट्स|ಕಾರ್ಬೋಹೈಡ್ರೇಟ್|ಕಾರ್ಬ್ಸ್|ಕಾರ್ಬ್", lower)) return "carbs";
  if (matchNutrientWord("fat|fats|lipid|lipids|वसा|फैट|फैट्स|ಕೊಬ್ಬು|ಫ್ಯಾಟ್", lower)) return "fat";
  if (matchNutrientWord("fiber|fibre|फाइबर|रेशा|नारू|ನಾರು|ಫೈಬರ್", lower)) return "fiber";
  if (matchNutrientWord("sodium|salt|सोडियम|नमक|ಸೋಡಿಯಂ|ಉಪ್ಪು", lower)) return "sodium";
  if (matchNutrientWord("sugar|sugars|शर्करा|चीनी|ಸಕ್ಕರೆ", lower)) return "sugar";
  if (matchNutrientWord("potassium|पोटेशियम|पोटैशियम|ಪೊಟ್ಯಾಸಿಯಮ್|ಪೊಟ್ಯಾಸಿಯಂ", lower)) return "potassium";
  if (matchNutrientWord("phosphorus|phosphate|फास्फोरस|फ़ॉस्फ़ोरस|ರಂಜಕ|ಫಾಸ್ಫರಸ್", lower)) return "phosphorus";
  return null;
}

export function getStandardNutrientUnit(nutrient: string): "kcal" | "g" | "mg" | null {
  const norm = canonicalizeNutrient(nutrient);
  if (!norm) return null;
  if (norm === "calories") return "kcal";
  if (norm === "sodium" || norm === "potassium" || norm === "phosphorus") return "mg";
  if (norm === "protein" || norm === "carbs" || norm === "fat" || norm === "fiber" || norm === "sugar") return "g";
  return null;
}

export function canonicalizeClaimUnit(unit: string): "kcal" | "g" | "mg" | "%" | null {
  if (!unit) return null;
  const lower = unit.toLowerCase().trim();
  if (lower === "kcal" || lower === "calories" || lower === "calorie" || lower === "कैलोरी" || lower === "कैलरी" || lower === "ಕ್ಯಾಲೊರಿ" || lower === "ಕ್ಯಾಲೋರಿ") return "kcal";
  if (lower === "g" || lower === "gram" || lower === "grams" || lower === "ग्राम" || lower === "ग्रा" || lower === "ಗ್ರಾಂ" || lower === "ಗ್ರಾ") return "g";
  if (lower === "mg" || lower === "milligrams" || lower === "milligram" || lower === "मिलीग्राम" || lower === "ಮಿಲಿಗ್ರಾಂ") return "mg";
  if (lower === "%") return "%";
  return null;
}

export function isUnitCompatibleWithGroundTruth(claimUnitStr: string, gt: NutrientGroundTruth): boolean {
  const claimUnit = canonicalizeClaimUnit(claimUnitStr);
  const gtUnit = gt.unit ? canonicalizeClaimUnit(gt.unit) : getStandardNutrientUnit(gt.nutrient);
  if (!claimUnit || !gtUnit) {
    return true;
  }
  return claimUnit === gtUnit;
}

function matchesPrecision(claimed: number, gt: number): boolean {
  // 1. Exact match within floating point epsilon
  if (Math.abs(claimed - gt) < 0.05) return true;

  // 2. Integer truncation or standard rounding of ground truth
  // e.g. gt=24.4 -> floor=24, round=24
  if (Number.isInteger(claimed)) {
    if (claimed === Math.floor(gt) || claimed === Math.ceil(gt) || claimed === Math.round(gt)) {
      return true;
    }
  }

  // 3. If ground truth has more than 1 decimal place, allow rounding to 1 decimal place
  const gtStr = gt.toString();
  if (gtStr.includes(".") && gtStr.split(".")[1].length > 1) {
    if (Math.abs(claimed - Math.round(gt * 10) / 10) < 0.05) return true;
  }

  return false;
}

export interface ExtractedNutrientClaim {
  rawNum: number;
  unit: string;
  trailingWord?: string;
  fullClaim: string;
  displayClaim: string;
  nutrient: string | null;
  isPercentage: boolean;
  startIndex?: number;
  endIndex?: number;
}

export interface CandidatePortionBasis {
  grams: number;
  startIndex: number;
  endIndex: number;
}

export function findCandidatePortions(
  normalizedText: string,
  claims: ExtractedNutrientClaim[]
): CandidatePortionBasis[] {
  // Regex to match gram quantities: e.g. 100g, 100 g, 100 gram, 100 grams, 100 ग्राम, 100 ग्रा, 100 ಗ್ರಾಂ, 100 ಗ್ರಾ
  const portionRegex = /(?:^|[^\w\u0900-\u097F\u0C80-\u0CFF])(\d+(?:\.\d+)?)\s*(?:g|gram|grams|ग्राम|ग्रा|ಗ್ರಾಂ|ಗ್ರಾ)(?=[^\w\u0900-\u097F\u0C80-\u0CFF]|$)/gi;
  const candidates: CandidatePortionBasis[] = [];
  let m: RegExpExecArray | null;

  while ((m = portionRegex.exec(normalizedText)) !== null) {
    const rawNum = parseFloat(m[1]);
    const fullMatch = m[0];
    const matchIndex = m.index + (fullMatch.length - fullMatch.trimStart().length);
    const endIndex = matchIndex + fullMatch.trim().length;

    // Check if preceded by a hyphen e.g. "20-30 g" -> range, not a single basis
    const prefix = normalizedText.slice(Math.max(0, matchIndex - 5), matchIndex);
    if (/-\s*$/.test(prefix)) {
      continue;
    }

    // 1. Attached to a nutrient claim check (never count as portion basis)
    // A. Overlaps with any extracted nutrient claim that is for a nutrient (like protein, fat, fiber)
    const isNutrientClaim = claims.some((c) => {
      if (c.nutrient && c.nutrient !== "calories") {
        if (c.startIndex !== undefined && c.endIndex !== undefined) {
          return matchIndex >= c.startIndex && matchIndex < c.endIndex;
        }
      }
      return false;
    });
    if (isNutrientClaim) {
      continue;
    }

    // B. Trailing nutrient word check (e.g. "1.8g protein", "1.8g of protein", "1.8g प्रोटीन", "1.8g ಪ್ರೋಟೀನ್")
    const trailingText = normalizedText.slice(endIndex, endIndex + 35).trimStart();
    const trailingNutrientMatch = trailingText.match(/^(?:of\s+)?([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]+)/i);
    if (trailingNutrientMatch && canonicalizeNutrient(trailingNutrientMatch[1])) {
      continue;
    }

    // C. Preceding nutrient word check (e.g. "Protein: 1.8g", "प्रोटीन 1.8g", "ಪ್ರೋಟೀನ್ 1.8g")
    const precedingText = normalizedText.slice(Math.max(0, matchIndex - 35), matchIndex).trimEnd();
    const precedingNutrientMatch = precedingText.match(/([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]+)\s*[:=-]?\s*$/i);
    if (precedingNutrientMatch && canonicalizeNutrient(precedingNutrientMatch[1])) {
      continue;
    }

    // 2. Check if clearly a food quantity
    let sentenceStart = 0;
    for (let i = matchIndex - 1; i >= 0; i--) {
      if (isSentenceTerminator(normalizedText, i)) {
        sentenceStart = i + 1;
        break;
      }
    }

    let clauseStart = sentenceStart;
    const preText = normalizedText.slice(sentenceStart, matchIndex);
    const dividerRegex = /(?:;\s*|,\s*(?:while|whereas|however|although|but|and|और|ಮತ್ತು)\s*|\b(?:while|whereas|however|although|but)\s*|(?:जबकि|परंतु|लेकिन|ಆದರೆ)\s*)/gi;
    let divMatch: RegExpExecArray | null;
    while ((divMatch = dividerRegex.exec(preText)) !== null) {
      clauseStart = sentenceStart + divMatch.index + divMatch[0].length;
    }

    const beforeText = normalizedText.slice(Math.max(sentenceStart, matchIndex - 25), matchIndex).toLowerCase();
    const afterText = normalizedText.slice(endIndex, Math.min(normalizedText.length, endIndex + 35)).toLowerCase();

    let isFoodQuantity = false;

    // A. Serving basis markers: per / प्रति / ಪ್ರತಿ / serving of
    if (/\b(?:per|serving\s+of)\s*$/i.test(beforeText) || /(?:प्रति|ಪ್ರತಿ)\s*$/i.test(beforeText)) {
      isFoodQuantity = true;
    }
    // B. Articles / qualifiers: "a 150g banana", "an 80g portion"
    else if (/(?:^|\s)(?:a|an)\s+$/i.test(beforeText)) {
      isFoodQuantity = true;
    }
    // C. Parenthetical portion: "(150g)"
    else if (/\(\s*$/.test(beforeText) && /^\s*\)/.test(afterText)) {
      isFoodQuantity = true;
    }
    // D. Trailing food phrasing / prepositions / postpositions:
    // "of <food>", "में", "में लगभग", "के लिए", "का", "की", "के", "वाली", "वाला", "ಯಲ್ಲಿ", "ನಲ್ಲಿ", "ಗೆ", "ರಷ್ಟು"
    else if (/^\s*(?:of\s+[a-z\u0900-\u097F\u0C80-\u0CFF]+)/i.test(afterText)) {
      isFoodQuantity = true;
    }
    else if (/^\s*(?:में|के\s+लिए|का|की|के|वाली|वाला)/i.test(afterText)) {
      isFoodQuantity = true;
    }
    else if (/^\s*(?:ಯಲ್ಲಿ|ನಲ್ಲಿ|ಗೆ|ರಷ್ಟು|ಗಾಗಿ)/i.test(afterText)) {
      isFoodQuantity = true;
    }
    // Common food words immediately following: banana, rice, apple, cooked, raw, portion, serving, etc.
    else if (/^\s*(?:banana|bananas|rice|apple|apples|roti|dal|bread|egg|eggs|milk|oats|chicken|cooked|raw|serving|portion|cup|bowl)/i.test(afterText)) {
      isFoodQuantity = true;
    }
    else if (/^\s*(?:केले|केला|चावल|रोटी|दाल|सेब|दूध|अंडा|पके|कच्चे)/i.test(afterText)) {
      isFoodQuantity = true;
    }
    else if (/^\s*(?:ಬಾಳೆಹಣ್ಣು|ಅನ್ನ|ರೊಟ್ಟಿ|ಹಾಲು|ಬೇಯಿಸಿದ|ಹಸಿ)/i.test(afterText)) {
      isFoodQuantity = true;
    }
    // E. First gram figure in the clause before ANY nutrient word
    else {
      const clauseTextBefore = normalizedText.slice(clauseStart, matchIndex);
      // Check if any nutrient word appeared in this clause before this gram figure
      const hasNutrientBefore = [
        "calorie", "calories", "kcal", "protein", "carb", "carbs", "carbohydrate", "fat", "fiber", "sodium", "salt", "sugar", "potassium", "phosphorus",
        "कैलोरी", "कैलरी", "ऊर्जा", "प्रोटीन", "प्रोटिन", "कार्ब्स", "कार्ब", "कार्बोहाइड्रेट", "वसा", "फैट", "फाइबर", "रेशा", "सोडियम", "नमक", "शर्करा", "चीनी", "पोटेशियम", "पोटैशियम", "फास्फोरस",
        "ಕ್ಯಾಲೋರಿ", "ಕ್ಯಾಲೊರಿ", "ಶಕ್ತಿ", "ಪ್ರೋಟೀನ್", "ಪ್ರೊಟೀನ್", "ಕಾರ್ಬೋಹೈಡ್ರೇಟ್", "ಕಾರ್ಬ್ಸ್", "ಕೊಬ್ಬು", "ನಾರು", "ಸೋಡಿಯಂ", "ಉಪ್ಪು", "ಸಕ್ಕರೆ", "ಪೊಟ್ಯಾಸಿಯಮ್", "ರಂಜಕ"
      ].some((w) => clauseTextBefore.toLowerCase().includes(w.toLowerCase()));

      if (!hasNutrientBefore) {
        // Also ensure no other gram figure appeared before this in the clause
        const prevGram = /(?:\d+(?:\.\d+)?)\s*(?:g|gram|grams|ग्राम|ग्रा|ಗ್ರಾಂ|ಗ್ರಾ)/i.test(clauseTextBefore);
        if (!prevGram) {
          isFoodQuantity = true;
        }
      }
    }

    // Conservative: when in doubt, stay neutral
    if (!isFoodQuantity) {
      continue;
    }

    candidates.push({
      grams: rawNum,
      startIndex: matchIndex,
      endIndex,
    });
  }

  return candidates;
}

export function isSentenceTerminator(text: string, index: number): boolean {
  const ch = text[index];
  if (ch === "!" || ch === "?" || ch === "\n" || ch === "\r" || ch === "।" || ch === "॥") {
    return true;
  }
  if (ch === ".") {
    // If surrounded by digits (e.g. 105.2), it is a decimal point, NOT a sentence terminator!
    if (index > 0 && /\d/.test(text[index - 1]) && index < text.length - 1 && /\d/.test(text[index + 1])) {
      return false;
    }
    return true;
  }
  return false;
}

export function findClaimPortionGrams(
  claim: ExtractedNutrientClaim,
  candidates: CandidatePortionBasis[],
  normalizedText: string
): number | undefined {
  if (candidates.length === 0 || claim.startIndex === undefined || claim.endIndex === undefined) {
    return undefined;
  }

  // 1. Find sentence boundaries around claim.startIndex
  let sentenceStart = 0;
  for (let i = claim.startIndex - 1; i >= 0; i--) {
    if (isSentenceTerminator(normalizedText, i)) {
      sentenceStart = i + 1;
      break;
    }
  }

  let sentenceEnd = normalizedText.length;
  for (let i = claim.endIndex; i < normalizedText.length; i++) {
    if (isSentenceTerminator(normalizedText, i)) {
      sentenceEnd = i;
      break;
    }
  }

  // Filter candidates within this sentence
  const sentenceCandidates = candidates.filter(
    (c) => c.startIndex >= sentenceStart && c.endIndex <= sentenceEnd
  );

  if (sentenceCandidates.length === 0) {
    return undefined;
  }

  if (sentenceCandidates.length === 1) {
    return sentenceCandidates[0].grams;
  }

  // If all candidates in this sentence have the same gram value, return it
  const firstGrams = sentenceCandidates[0].grams;
  if (sentenceCandidates.every((c) => Math.abs(c.grams - firstGrams) <= 1.0)) {
    return firstGrams;
  }

  // Multiple different portion candidates in the same sentence
  sentenceCandidates.sort((a, b) => a.startIndex - b.startIndex);

  // Patterns to locate clause divider between consecutive food portions
  const dividerPatterns = [
    /;/,
    /\b(?:while|whereas|however|although|but)\b/i,
    /(?:जबकि|परंतु|लेकिन)/,
    /(?:ಆದರೆ)/,
    /,\s*(?:and|और|ಮತ್ತು)?/i,
    /(?:^|[^\w\u0900-\u097F\u0C80-\u0CFF])(?:and|और|ಮತ್ತು)(?=[^\w\u0900-\u097F\u0C80-\u0CFF]|$)/i,
  ];

  for (let i = 0; i < sentenceCandidates.length - 1; i++) {
    const cur = sentenceCandidates[i];
    const next = sentenceCandidates[i + 1];

    if (claim.startIndex <= cur.endIndex) {
      return cur.grams;
    }

    if (claim.startIndex >= next.startIndex) {
      if (i + 1 === sentenceCandidates.length - 1) {
        return next.grams;
      }
      continue;
    }

    // Claim is between cur and next. Find the transition boundary in betweenText
    const betweenText = normalizedText.slice(cur.endIndex, next.startIndex);
    let bestIndex = -1;
    for (const pat of dividerPatterns) {
      const match = pat.exec(betweenText);
      if (match && match.index > bestIndex) {
        bestIndex = match.index;
      }
    }

    if (bestIndex !== -1) {
      const dividerPos = cur.endIndex + bestIndex;
      if (claim.startIndex < dividerPos) {
        return cur.grams;
      } else {
        return next.grams;
      }
    }
  }

  const last = sentenceCandidates[sentenceCandidates.length - 1];
  if (claim.startIndex >= last.startIndex) {
    return last.grams;
  }

  return undefined;
}

export function extractNutrientClaims(text: string): ExtractedNutrientClaim[] {
  const cleanText = text.replace(/<\/?untrusted_content>/gi, "");
  const normalizedText = normalizeDigits(cleanText);
  const claimRegex = /(\d+(?:\.\d+)?)\s*(kcal|calories|calorie|g|gram|grams|mg|milligrams|milligram|%|कैलोरी|कैलरी|ग्राम|ग्रा|मिलीग्राम|ಕ್ಯಾಲೊರಿ|ಕ್ಯಾಲೋರಿ|ಗ್ರಾಂ|ಗ್ರಾ|ಮಿಲಿಗ್ರಾಂ)\s*(?:of\s*)?([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]+)?/gi;

  const claims: ExtractedNutrientClaim[] = [];
  let match: RegExpExecArray | null;
  while ((match = claimRegex.exec(normalizedText)) !== null) {
    const rawNum = parseFloat(match[1]);
    const unit = match[2].toLowerCase();
    const trailingWord = match[3] || "";
    const fullClaim = match[0];
    const matchIndex = match.index;

    // Check if preceded by "per " (e.g. "per 100 g") -> reference serving basis, not nutrient claim!
    const immediatePrefix = normalizedText.slice(Math.max(0, matchIndex - 15), matchIndex).toLowerCase();
    if (/\bper\s*$/i.test(immediatePrefix) || /(?:प्रति|ಪ್ರತಿ)\s*$/i.test(immediatePrefix)) {
      continue;
    }

    // Check if this is a range like "20-30 g"
    const rangePrefix = normalizedText.slice(Math.max(0, matchIndex - 6), matchIndex);
    if (/-\s*$/i.test(rangePrefix)) {
      const maybeNutrient = canonicalizeNutrient(trailingWord);
      if (!maybeNutrient) {
        continue;
      }
    }

    // Determine what nutrient or metric this refers to
    let nutrient = canonicalizeNutrient(trailingWord) || canonicalizeNutrient(unit);

    // If unit is kcal/calories or Indian language calorie words, nutrient is implicitly calories
    if (!nutrient && (unit === "kcal" || unit === "calories" || unit === "calorie" || unit === "कैलोरी" || unit === "कैलरी" || unit === "ಕ್ಯಾಲೊರಿ" || unit === "ಕ್ಯಾಲೋರಿ")) {
      nutrient = "calories";
    }

    if (!nutrient) {
      // Check if preceded by "Nutrient:" e.g. "Sodium: 44 mg" or "प्रोटीन: 10 ग्राम"
      const prefix = normalizedText.slice(Math.max(0, matchIndex - 30), matchIndex);
      const prefixMatch = prefix.match(/([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]+)\s*[:=-]\s*$/);
      if (prefixMatch) {
        nutrient = canonicalizeNutrient(prefixMatch[1]);
      }
    }

    const isPercentage = unit === "%";

    // If unit is not percentage and not a recognized nutrient, it is a non-nutrient number
    // (e.g. "150 g banana", "2 bananas", "15 minutes")
    if (!isPercentage && !nutrient) {
      continue;
    }

    claims.push({
      rawNum,
      unit,
      trailingWord,
      fullClaim,
      displayClaim: `${match[1]} ${match[2]}`,
      nutrient,
      isPercentage,
      startIndex: matchIndex,
      endIndex: matchIndex + fullClaim.length,
    });
  }

  return claims;
}

function extractClaimClauseText(claim: ExtractedNutrientClaim, normalizedText: string): string {
  if (claim.startIndex === undefined || claim.endIndex === undefined) {
    return normalizedText;
  }
  let sentenceStart = 0;
  for (let i = claim.startIndex - 1; i >= 0; i--) {
    if (isSentenceTerminator(normalizedText, i)) {
      sentenceStart = i + 1;
      break;
    }
  }
  let sentenceEnd = normalizedText.length;
  for (let i = claim.endIndex; i < normalizedText.length; i++) {
    if (isSentenceTerminator(normalizedText, i)) {
      sentenceEnd = i;
      break;
    }
  }

  const sentence = normalizedText.slice(sentenceStart, sentenceEnd);
  const relStart = claim.startIndex - sentenceStart;
  const dividerRegex = /(?:;\s*|,\s*(?:while|whereas|however|although|but|and|और|ಮತ್ತು)\s*|\b(?:while|whereas|however|although|but)\s*|(?:जबकि|परंतु|लेकिन|ಆದರೆ)\s*)/gi;
  let clauseStart = 0;
  let clauseEnd = sentence.length;
  let m: RegExpExecArray | null;
  while ((m = dividerRegex.exec(sentence)) !== null) {
    const end = m.index + m[0].length;
    if (end <= relStart) {
      clauseStart = end;
    } else if (m.index >= relStart) {
      clauseEnd = m.index;
      break;
    }
  }
  return sentence.slice(clauseStart, clauseEnd).toLowerCase();
}

function foodNameMatchesClause(foodName: string, clauseLower: string, allFoodNames: string[]): boolean {
  const cleanName = foodName.replace(/<\/?untrusted_content>/gi, "").trim().toLowerCase();
  if (!cleanName) return false;
  if (clauseLower.includes(cleanName)) return true;

  // Tokenize each food name into words >= 3 chars; require a distinctive token (not shared with all other foods)
  const tokenize = (s: string) => s.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
  const myTokens = tokenize(cleanName);
  const otherTokenSets = allFoodNames
    .filter((n) => n.replace(/<\/?untrusted_content>/gi, "").trim().toLowerCase() !== cleanName)
    .map((n) => new Set(tokenize(n.replace(/<\/?untrusted_content>/gi, "").trim().toLowerCase())));

  const clauseTokens = new Set(tokenize(clauseLower));
  const distinctiveMatched = myTokens.filter(
    (tok) => clauseTokens.has(tok) && !otherTokenSets.every((set) => set.has(tok)) && otherTokenSets.some((set) => !set.has(tok))
  );
  if (distinctiveMatched.length > 0) return true;

  // Fallback when all tokens are shared across candidate names: require every token in cleanName
  return myTokens.length > 0 && otherTokenSets.length === 0 && myTokens.every((tok) => clauseTokens.has(tok));
}

function filterGroundTruthsForFoodScope(
  claim: ExtractedNutrientClaim,
  nutrient: string,
  normalizedText: string,
  context: ValidatorContext
): { scopedForNutrient: NutrientGroundTruth[]; scopedAllNutrients: NutrientGroundTruth[] } {
  const hasFoodIdsInTruths = context.toolGroundTruths.some((gt) => Boolean(gt.foodId));
  let baseTruths = context.toolGroundTruths;

  // 1. If Pass 2 referenced specific foodIds, restrict validation to those foodIds
  if (context.referencedFoodIds && context.referencedFoodIds.length > 0 && hasFoodIdsInTruths) {
    const refSet = new Set(context.referencedFoodIds);
    baseTruths = baseTruths.filter((gt) => gt.foodId && refSet.has(gt.foodId));
  }

  let forNutrient = baseTruths.filter((gt) =>
    gt.nutrient.toLowerCase().startsWith(nutrient.slice(0, 4))
  );

  // 2. If multiple distinct foods remain, narrow to a single unambiguously named food in the claim's clause
  const distinctFoods = new Map<string, string>();
  for (const gt of baseTruths) {
    if (gt.foodId && gt.foodName && !distinctFoods.has(gt.foodId)) {
      distinctFoods.set(gt.foodId, gt.foodName);
    }
  }
  if (distinctFoods.size > 1) {
    const clauseLower = extractClaimClauseText(claim, normalizedText);
    const allNames = Array.from(distinctFoods.values());
    const matchedIds = Array.from(distinctFoods.entries())
      .filter(([, name]) => foodNameMatchesClause(name, clauseLower, allNames))
      .map(([id]) => id);
    if (matchedIds.length === 1) {
      const targetId = matchedIds[0];
      baseTruths = baseTruths.filter((gt) => gt.foodId === targetId);
      forNutrient = forNutrient.filter((gt) => gt.foodId === targetId);
    }
  }

  return { scopedForNutrient: forNutrient, scopedAllNutrients: baseTruths };
}

export function validateNutrientNumbers(
  text: string,
  context: ValidatorContext
): ValidationResult {
  // Strip untrusted tags first so they do not interrupt boundaries or prefixes
  const cleanText = text.replace(/<\/?untrusted_content>/gi, "");
  const normalizedText = normalizeDigits(cleanText);
  const issues: ValidationIssue[] = [];

  const claims = extractNutrientClaims(text);
  const candidatePortions = findCandidatePortions(normalizedText, claims);

  for (const claim of claims) {
    const { rawNum, unit, fullClaim, nutrient, isPercentage } = claim;

    // If unit is percentage "%", handle derived percentage
    if (isPercentage) {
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
      continue;
    }

    // Check against tool ground truths scoped to the specific referenced food(s)
    const { scopedForNutrient: matchingGroundTruths, scopedAllNutrients } =
      filterGroundTruthsForFoodScope(claim, nutrient, normalizedText, context);

    // Also check derived metrics ground truths (e.g. scaled portions or daily totals)
    const matchingDerived = (context.derivedGroundTruths || []).filter((d) => {
      const canonical = canonicalizeNutrient(d.description);
      return canonical === nutrient;
    });

    if (matchingGroundTruths.length === 0 && matchingDerived.length === 0) {
      // Check for cross-nutrient collision: is this exact number present under a DIFFERENT nutrient in ground truths?
      const crossCollision = scopedAllNutrients.find(
        (gt) =>
          !gt.nutrient.toLowerCase().startsWith(nutrient!.slice(0, 4)) &&
          matchesPrecision(rawNum, gt.value) &&
          isUnitCompatibleWithGroundTruth(unit, gt)
      );
      if (crossCollision) {
        issues.push({
          claim: fullClaim,
          claimedNumber: rawNum,
          nutrientOrMetric: nutrient,
          reason: `Cross-nutrient collision: claimed ${rawNum} for "${nutrient}" matches "${crossCollision.nutrient}" (${crossCollision.value}) in tool ground truth, not "${nutrient}".`,
        });
      } else {
        issues.push({
          claim: fullClaim,
          claimedNumber: rawNum,
          nutrientOrMetric: nutrient,
          reason: `No ground truth value found for nutrient "${nutrient}" in tool results for referenced food(s).`,
        });
      }
      continue;
    }

    // Check if the number matches ANY ground truth value within displayed precision
    let matched = false;

    for (const gt of matchingGroundTruths) {
      if (matchesPrecision(rawNum, gt.value)) {
        matched = true;
        break;
      }
    }

    if (!matched) {
      for (const d of matchingDerived) {
        if (matchesPrecision(rawNum, d.value)) {
          matched = true;
          break;
        }
      }
    }

    if (!matched) {
      // Check if there is a cross-nutrient collision
      const crossCollision = scopedAllNutrients.find(
        (gt) =>
          !gt.nutrient.toLowerCase().startsWith(nutrient!.slice(0, 4)) &&
          matchesPrecision(rawNum, gt.value) &&
          isUnitCompatibleWithGroundTruth(unit, gt)
      );

      if (crossCollision) {
        issues.push({
          claim: fullClaim,
          claimedNumber: rawNum,
          nutrientOrMetric: nutrient,
          reason: `Cross-nutrient collision: claimed ${rawNum} for "${nutrient}" matches "${crossCollision.nutrient}" (${crossCollision.value}) in tool ground truth, not "${nutrient}".`,
        });
      } else {
        issues.push({
          claim: fullClaim,
          claimedNumber: rawNum,
          nutrientOrMetric: nutrient,
          reason: `Claimed value ${rawNum} does not match any tool ground truth within precision tolerance (expected: ${matchingGroundTruths.map((g) => g.value).join(", ")}).`,
        });
      }
    } else {
      // Number matched! Apply conservative portion basis check if grams are stated
      const statedGrams = findClaimPortionGrams(claim, candidatePortions, normalizedText);
      if (statedGrams !== undefined) {
        // Does ANY matching ground truth or derived metric support this stated grams?
        // A ground truth supports this stated grams if:
        // 1. gt.portionGrams is undefined (unspecified basis in ground truth), OR
        // 2. Math.abs(statedGrams - gt.portionGrams) <= 1.0 (within 1g tolerance)
        const supportsStatedBasis = matchingGroundTruths.some(
          (gt) =>
            matchesPrecision(rawNum, gt.value) &&
            isUnitCompatibleWithGroundTruth(unit, gt) &&
            (gt.portionGrams === undefined || Math.abs(statedGrams - gt.portionGrams) <= 1.0)
        );

        const supportsDerived = matchingDerived.some(
          (d) => matchesPrecision(rawNum, d.value)
        );

        if (!supportsStatedBasis && !supportsDerived) {
          // Tool ground truth matched the number, but ONLY at a different portionGrams!
          const matchedWithDifferentBasis = matchingGroundTruths.filter(
            (gt) =>
              matchesPrecision(rawNum, gt.value) &&
              isUnitCompatibleWithGroundTruth(unit, gt) &&
              gt.portionGrams !== undefined &&
              Math.abs(statedGrams - gt.portionGrams) > 1.0
          );

          if (matchedWithDifferentBasis.length > 0) {
            const expectedBasis = matchedWithDifferentBasis[0].portionGrams;
            issues.push({
              claim: fullClaim,
              claimedNumber: rawNum,
              nutrientOrMetric: nutrient,
              reason: `Basis mismatch: claimed ${rawNum} ${unit} for ${statedGrams}g, but tool evidence is for ${expectedBasis}g.`,
            });
            continue;
          }
        }
      }
    }
  }

  return {
    valid: issues.length === 0,
    normalizedText,
    issues,
  };
}

export function validateAssistantResponse(
  output: { replyText: string; suggestedFollowUps?: string[] },
  context: ValidatorContext
): ValidationResult {
  const replyResult = validateNutrientNumbers(output.replyText, context);
  const allIssues = [...replyResult.issues];

  if (output.suggestedFollowUps && Array.isArray(output.suggestedFollowUps)) {
    for (const followUp of output.suggestedFollowUps) {
      const followUpResult = validateNutrientNumbers(followUp, context);
      allIssues.push(...followUpResult.issues);
    }
  }

  return {
    valid: allIssues.length === 0,
    normalizedText: replyResult.normalizedText,
    issues: allIssues,
  };
}