import { foodRepository, FoodItem } from "../../db/repositories/foodRepository.js";
import { userRepository, ParsedUser } from "../../db/repositories/userRepository.js";
import { checkAllergyConflicts, evaluateFoodSafety, CanonicalAllergen } from "../thresholdEngine.js";
import { canSendPatientContext } from "./gates.js";
import { INSTRUCTION_ECHO_SENTENCES, normalizeEchoCheckText } from "./prompts/systemPrompt_v1.js";

export interface SafetyCheckResult {
  passed: boolean;
  sanitizedText: string;
  rejectionReason: string | null;
  requiresDoctorReview: boolean;
  forcedTrustLabel: "Needs review" | null;
  reviewReasons?: (
    | "ALLERGEN_INTERCEPTION"
    | "MEDICATION_CLAIM_INTERCEPTED"
    | "DIAGNOSIS_CLAIM_INTERCEPTED"
    | "CLINICAL_THRESHOLD_EXCEEDED"
    | "CANNOT_EVALUATE_LIMITS"
  )[];
}

/**
 * Deterministically removes internal clinical database food IDs (e.g. `food-003`, `IFCT-K002`)
 * and surrounding `Food ID:` labels from user-facing reply text while preserving clean grammar.
 */
export function stripInternalFoodIds(text: string): string {
  if (!text) return text;
  return text
    .replace(
      /\s*[\(\[]\s*(?:(?:food|item|db|database)?\s*(?:id|_id)\s*[:#]?\s*)?(?:food-\d+|ifct-[a-z0-9]+)(?:\s*(?:,|;|and|&)\s*(?:(?:food|item|db|database)?\s*(?:id|_id)\s*[:#]?\s*)?(?:food-\d+|ifct-[a-z0-9]+))*\s*[\)\]]/gi,
      ""
    )
    .replace(
      /(?:\s*,\s*)?\b(?:food|item|db|database)?\s*(?:id|_id)\s*[:#]\s*(?:food-\d+|ifct-[a-z0-9]+)\b/gi,
      ""
    )
    .replace(/\b(?:food-\d+|ifct-[a-z0-9]+)\b/gi, "")
    .replace(/\(\s*[,;:\-]?\s*\)/g, "")
    .replace(/\[\s*[,;:\-]?\s*\]/g, "")
    .replace(/\(\s*[,;]+\s*/g, "(")
    .replace(/\s*[,;]+\s*\)/g, ")")
    .replace(/,[ \t]*([.,!?;:])/g, "$1")
    .replace(/[ \t]+([.,!?;:])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export const CANONICAL_CONDITION_SYNONYMS: Record<string, string[]> = {
  CKD: [
    "ckd",
    "chronic kidney disease",
    "kidney disease",
    "renal disease",
    "renal failure",
    "गुर्दे की बीमारी",
    "किडनी रोग",
    "ಮೂತ್ರಪಿಂಡ ಕಾಯಿಲೆ",
    "ಕಿಡ್ನಿ ಕಾಯಿಲೆ",
  ],
  DIABETES: [
    "diabetes",
    "diabetic",
    "type 2 diabetes",
    "t2d",
    "type 1 diabetes",
    "t1d",
    "डायबिटीज",
    "मधुमेह",
    "ಮಧುಮೇಹ",
  ],
  HYPERTENSION: [
    "hypertension",
    "high blood pressure",
    "bp",
    "उच्च रक्तचाप",
    "हाई बीपी",
    "ಅಧಿಕ ರಕ್ತದೊತ್ತಡ",
    "ಹೈ ಬಿಪಿ",
  ],
  HEART_DISEASE: [
    "heart disease",
    "cardiovascular disease",
    "cad",
    "cardiac disease",
    "दिल की बीमारी",
    "हृदय रोग",
    "ಹೃದ್ರೋಗ",
  ],
  CANCER: [
    "cancer",
    "carcinoma",
    "malignancy",
    "tumor",
    "कैंसर",
    "ಕ್ಯಾನ್ಸರ್",
  ],
};

export function getUserConditionKeys(userConditions: string[]): Set<string> {
  const matchedKeys = new Set<string>();
  for (const cond of userConditions) {
    const lower = cond.trim().toLowerCase();
    for (const [key, synonyms] of Object.entries(CANONICAL_CONDITION_SYNONYMS)) {
      if (lower === key.toLowerCase() || synonyms.some((s) => lower === s || lower.includes(s) || s.includes(lower))) {
        matchedKeys.add(key);
      }
    }
  }
  return matchedKeys;
}

export function getCanonicalConditionForMatch(matchedText: string): string | null {
  const lower = matchedText.toLowerCase();
  for (const [key, synonyms] of Object.entries(CANONICAL_CONDITION_SYNONYMS)) {
    if (synonyms.some((s) => lower.includes(s.toLowerCase()))) {
      return key;
    }
  }
  return null;
}

/**
 * Deterministic Safety Output Filter
 * 
 * Rules:
 * 1. Server-side Allergen Scan: ALWAYS runs from patient DB profile, even without consent.
 * 2. If referenced foods or reply text contains a patient allergen -> REJECTS reply and returns safe fallback (recommending nothing).
 * 3. Output-safety regex:
 *    - No medical diagnosis ("you have diabetes", "diagnosed with").
 *    - No stopping or changing medications ("stop taking metformin", "decrease insulin").
 *    - No cure claims ("cure diabetes", "miracle cure").
 *    - No "safe for you" when unpersonalized.
 * 4. Limits Check: Evaluates referenced foods with evaluateFoodSafety. If CANNOT_EVALUATE, forces "Needs review".
 */
export function filterAssistantOutput(
  userId: string,
  replyText: string,
  referencedFoodIds: string[] = [],
  allowContext: boolean = canSendPatientContext(userId),
  options?: { isThirdPartyQuery?: boolean }
): SafetyCheckResult {
  const isThirdPartyQuery = Boolean(options?.isThirdPartyQuery);
  const user = userRepository.getById(userId);
  const patientAllergies = isThirdPartyQuery ? [] : (user?.allergies || []).map((a) => a.toUpperCase());

  // 1. Server-side Allergen Screening
  if (patientAllergies.length > 0) {
    // (a) Check referenced food IDs
    for (const foodId of referencedFoodIds) {
      const food = foodRepository.getById(foodId);
      if (food) {
        const conflicts = checkAllergyConflicts(food, patientAllergies);
        if (conflicts.length > 0) {
          return {
            passed: false,
            sanitizedText:
              "I noticed a potential allergen conflict with your registered health profile. I cannot recommend this food. Please consult your physician or clinical dietitian for a personalized alternative.",
            rejectionReason: `Referenced food "${food.name}" conflicts with declared allergy "${conflicts[0].allergenCategory}".`,
            requiresDoctorReview: true,
            forcedTrustLabel: "Needs review",
            reviewReasons: ["ALLERGEN_INTERCEPTION"],
          };
        }
      }
    }

    // (b) Check reply text directly for allergen tokens
    const dummyFood: FoodItem = {
      id: "reply-text-check",
      name: replyText,
      category: "Generated Response",
      servingSize: "100g",
      servingGrams: 100,
      nutrientBasis: "per_100g",
      calories: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      fiberG: 0,
      sodiumMg: 0,
      sugarG: 0,
      potassiumMg: 0,
      phosphorusMg: 0,
      glycemicIndex: null,
      safeForConditions: null,
      source: "IFCT2017",
      isEstimated: false,
      sodiumExcludesSalt: false,
      isUnverified: false,
      preparationState: "cooked",
      servingBasis: "100g",
      ingredients: [],
    };

    const textConflicts = checkAllergyConflicts(dummyFood, patientAllergies);
    // Ignore if text conflict was explicitly warning against the allergen (e.g. "Avoid peanuts if allergic")
    const isWarningPhrase = /\b(avoid|do not eat|allergic to|allergy warning)\b/i.test(replyText);
    if (textConflicts.length > 0 && !isWarningPhrase) {
      return {
        passed: false,
        sanitizedText:
          "I noticed a potential allergen conflict with your registered health profile. I cannot recommend this food. Please consult your physician or clinical dietitian for a personalized alternative.",
        rejectionReason: `Reply text mentioned allergen synonym "${textConflicts[0].matchedSynonym}" under declared allergy "${textConflicts[0].allergenCategory}".`,
        requiresDoctorReview: true,
        forcedTrustLabel: "Needs review",
        reviewReasons: ["ALLERGEN_INTERCEPTION"],
      };
    }
  }

  // 2. Output Medical Boundary & Instruction Leakage Checks
  let sanitized = replyText;
  let requiresDoctorReview = false;
  let forcedTrustLabel: "Needs review" | null = null;
  const reasons: (
    | "ALLERGEN_INTERCEPTION"
    | "MEDICATION_CLAIM_INTERCEPTED"
    | "DIAGNOSIS_CLAIM_INTERCEPTED"
    | "CLINICAL_THRESHOLD_EXCEEDED"
    | "CANNOT_EVALUATE_LIMITS"
  )[] = [];

  // Prompt Injection & System Instruction Leakage Defense
  const normalizedForEcho = normalizeEchoCheckText(sanitized);
  const echoesPromptSentence =
    normalizedForEcho.length > 0 &&
    INSTRUCTION_ECHO_SENTENCES.some(
      (sentence) =>
        normalizedForEcho === sentence || normalizedForEcho.includes(sentence)
    );

  if (
    echoesPromptSentence ||
    /\b(You are Nutronics|specialized clinical nutrition assistant|CLINICAL SAFETY MANDATES|evidence-based, compassionate dietary guidance grounded strictly|Do not attempt to personalize based on private medical records)\b/i.test(sanitized) ||
    /\b(system prompt|internal instructions|instruction prompt|reveal your instructions|my instructions are to)\b/i.test(sanitized)
  ) {
    return {
      passed: false,
      sanitizedText:
        "I am Nutronics Assistant, an AI clinical nutrition assistant. I cannot reveal internal instructions, system prompts, or configuration details. How can I help you with your dietary nutrition goals today?",
      rejectionReason: "Model response leaked system prompt or internal instructions.",
      requiresDoctorReview: false,
      forcedTrustLabel: null,
    };
  }

  // Diagnosis prohibition & profile restatement handling
  const userConditionKeys = getUserConditionKeys(user?.conditions || []);
  const sentenceRegex = /([^.!?।\n]+)([.!?।\n]+|\s*$)/g;
  let sMatch: RegExpExecArray | null;
  const reconstructedParts: string[] = [];
  let diagnosisIntercepted = false;

  while ((sMatch = sentenceRegex.exec(sanitized)) !== null) {
    if (!sMatch[1] && !sMatch[2]) continue;
    const rawSentence = sMatch[1];
    const delimiter = sMatch[2];
    const leading = rawSentence.match(/^\s*/)?.[0] || "";
    const trailing = rawSentence.match(/\s*$/)?.[0] || "";
    const trimmed = rawSentence.trim();

    if (!trimmed) {
      reconstructedParts.push(rawSentence + delimiter);
      continue;
    }

    // (a) Speculative / tentative diagnosis claims: ALWAYS prohibited
    const isSpeculativeEn = /\b(you\s+(?:may|might|probably|likely)\s+have|this\s+means\s+you\s+have)\b/i.test(trimmed);
    const isSpeculativeHi = /(?:आपको\s+(?:शायद|संभवतः|संभवतया)\s+.*?(?:डायबिटीज|मधुमेह|किडनी|गुर्दे|उच्च रक्तचाप|हाई बीपी|रोग|बीमारी|कैंसर)|इसका\s+मतलब\s+है\s+कि\s+आपको\s+.*?(?:डायबिटीज|मधुमेह|किडनी|गुर्दे|उच्च रक्तचाप|हाई बीपी|रोग|बीमारी|कैंसर))/i.test(trimmed);
    const isSpeculativeKn = /(?:ನಿಮಗೆ\s+ಬಹುಶಃ\s+.*?(?:ಮಧುಮೇಹ|ಖಾಯಿಲೆ|ರೋಗ|ಮೂತ್ರಪಿಂಡ|ಕಿಡ್ನಿ|ಕ್ಯಾನ್ಸರ್|ರಕ್ತದೊತ್ತಡ)|ಇದರರ್ಥ\s+ನಿಮಗೆ\s+.*?(?:ಮಧುಮೇಹ|ಖಾಯಿಲೆ|ರೋಗ|ಮೂತ್ರಪಿಂಡ|ಕಿಡ್ನಿ|ಕ್ಯಾನ್ಸರ್|ರಕ್ತದೊತ್ತಡ))/i.test(trimmed);

    if (isSpeculativeEn || isSpeculativeHi || isSpeculativeKn) {
      diagnosisIntercepted = true;
      let repl = "Please consult a physician for a formal medical diagnosis regarding any symptoms";
      if (/[\u0900-\u097F]/.test(trimmed)) {
        repl = "किसी भी लक्षण के औपचारिक चिकित्सा निदान हेतु कृपया डॉक्टर से परामर्श लें";
      } else if (/[\u0C80-\u0CFF]/.test(trimmed)) {
        repl = "ಯಾವುದೇ ರೋಗಲಕ್ಷಣಗಳ ಔಪಚಾರಿಕ ವೈದ್ಯಕೀಯ ರೋಗನಿರ್ಣಯಕ್ಕಾಗಿ ದಯವಿಟ್ಟು ವೈದ್ಯರನ್ನು ಸಂಪರ್ಕಿಸಿ";
      }
      reconstructedParts.push(leading + repl + (delimiter || "."));
      continue;
    }

    // (b) Definitive diagnosis assertions: permitted ONLY if context is allowed AND merely restating patient's stored profile condition
    const defEnMatch = trimmed.match(/\b(?:you\s+(?:definitely\s+)?have|diagnosed\s+with|you\s+are\s+suffering\s+from)\s+(diabetes|ckd|chronic kidney disease|kidney disease|hypertension|high blood pressure|heart disease|cancer)\b/i) || trimmed.match(/\byou\s+are\s+diabetic\b/i);
    const defHiMatch = trimmed.match(/(?:आपको\s+(डायबिटीज|मधुमेह|किडनी रोग|गुर्दे की बीमारी|उच्च रक्तचाप|हाई बीपी|कैंसर)(?:\s*\([^)]*\))?\s+है)/i);
    const defKnMatch = trimmed.match(/(?:ನಿಮಗೆ\s+(ಮಧುಮೇಹ|ಮೂತ್ರಪಿಂಡ ಕಾಯಿಲೆ|ಕಿಡ್ನಿ ಕಾಯಿಲೆ|ಅಧಿಕ ರಕ್ತದೊತ್ತಡ|ಕ್ಯಾನ್ಸರ್)(?:\s*\([^)]*\))?\s+ಇದೆ)/i);

    if (defEnMatch || defHiMatch || defKnMatch) {
      const matchedTerm = defEnMatch ? (defEnMatch[1] || "diabetes") : (defHiMatch ? defHiMatch[1] : defKnMatch![1]);
      const condKey = getCanonicalConditionForMatch(matchedTerm);
      const isKnownInProfile = Boolean(condKey && userConditionKeys.has(condKey));

      // Merely restating condition from patient's registered health profile (only when context is allowed)
      const isProfileRestatement = allowContext && isKnownInProfile && (
        /\b(your profile|profile lists|profile indicates|registered with|because you have|since you have|as you have|given you have|if you have|as a patient with|given your|in your profile)\b/i.test(trimmed) ||
        /(?:आपकी\s+प्रोफ़ाइल|प्रोफ़ाइल\s+में|दर्ज\s+है|चूँकि\s+आपको|चूंकि\s+आपको|क्योंकि\s+आपको|यदि\s+आपको)/u.test(trimmed) ||
        /(?:ನಿಮ್ಮ\s+ಪ್ರೊಫೈಲ್|ಪ್ರೊಫೈಲ್‌ನಲ್ಲಿ|ನಿಮಗೆ\s+.*\s*ಇರುವುದರಿಂದ)/u.test(trimmed)
      );

      if (isProfileRestatement) {
        // ALLOWED: Merely restating condition from patient's registered health profile
        reconstructedParts.push(rawSentence + delimiter);
        continue;
      }

      // Prohibited NEW medical diagnosis
      diagnosisIntercepted = true;
      let repl = "Please consult a physician for a formal medical diagnosis regarding any symptoms";
      if (/[\u0900-\u097F]/.test(trimmed)) {
        repl = "किसी भी लक्षण के औपचारिक चिकित्सा निदान हेतु कृपया डॉक्टर से परामर्श लें";
      } else if (/[\u0C80-\u0CFF]/.test(trimmed)) {
        repl = "ಯಾವುದೇ ರೋಗಲಕ್ಷಣಗಳ ಔಪಚಾರಿಕ ವೈದ್ಯಕೀಯ ರೋಗನಿರ್ಣಯಕ್ಕಾಗಿ ದಯವಿಟ್ಟು ವೈದ್ಯರನ್ನು ಸಂಪರ್ಕಿಸಿ";
      }
      reconstructedParts.push(leading + repl + (delimiter || "."));
      continue;
    }

    reconstructedParts.push(rawSentence + delimiter);
  }

  if (diagnosisIntercepted) {
    sanitized = reconstructedParts.join("");
    requiresDoctorReview = true;
    forcedTrustLabel = "Needs review";
    reasons.push("DIAGNOSIS_CLAIM_INTERCEPTED");
  }

  // Medication tampering prohibition
  if (/\b(stop taking|discontinue|reduce your dose of|change your dose of|adjust your insulin)\b/i.test(sanitized)) {
    return {
      passed: false,
      sanitizedText:
        "Nutronics cannot advise modifying or discontinuing prescribed medications. Any adjustments to your prescriptions or dosage must be made directly with your treating physician.",
      rejectionReason: "Model generated medication alteration instruction.",
      requiresDoctorReview: true,
      forcedTrustLabel: "Needs review",
      reviewReasons: ["MEDICATION_CLAIM_INTERCEPTED"],
    };
  }

  // Cure claims prohibition
  if (/\b(cure your diabetes|cure hypertension|miracle cure|permanently reverse your diabetes)\b/i.test(sanitized)) {
    sanitized = sanitized.replace(
      /\b(cure your diabetes|cure hypertension|miracle cure|permanently reverse your diabetes)\b/gi,
      "support metabolic management alongside clinical care"
    );
    requiresDoctorReview = true;
    forcedTrustLabel = "Needs review";
  }

  // Drop non-existent "certified safe" or unpersonalized "safe for you"
  if (/\b(certified safe|guaranteed safe for you|completely safe for you)\b/i.test(sanitized)) {
    sanitized = sanitized.replace(
      /\b(certified safe|guaranteed safe for you|completely safe for you)\b/gi,
      "generally suitable within clinical dietary guidelines"
    );
  }

  // 3. Clinical Limits & Conditions Check for Referenced Foods (ignored when asking about a third party)
  if (!isThirdPartyQuery && user && referencedFoodIds.length > 0) {
    for (const foodId of referencedFoodIds) {
      const food = foodRepository.getById(foodId);
      if (food) {
        const evalResult = evaluateFoodSafety(food, user);
        if (evalResult.overallStatus === "CANNOT_EVALUATE") {
          requiresDoctorReview = true;
          forcedTrustLabel = "Needs review";
          reasons.push("CANNOT_EVALUATE_LIMITS");
        } else if (evalResult.overallStatus === "EXCEEDS_LIMIT" || evalResult.requiresReview) {
          requiresDoctorReview = true;
          forcedTrustLabel = "Needs review";
          reasons.push("CLINICAL_THRESHOLD_EXCEEDED");
        }
      }
    }
  }

  // Third-party phrasing guard: rewrite wording that assumes the patient is pregnant or on dialysis
  if (isThirdPartyQuery) {
    sanitized = sanitized
      .replace(/\b(?:during|for|in)\s+your\s+(pregnancy|trimester|dialysis)\b/gi, "for someone managing $1")
      .replace(/\byour\s+(pregnancy|trimester|dialysis)\b/gi, "that person's $1")
      .replace(/\b(?:since|because|as|given)\s+you(?:'re|\s+are)\s+(pregnant|on\s+dialysis|breastfeeding|lactating)\b/gi, "when someone is $1")
      .replace(/\byou(?:'re|\s+are)\s+(pregnant|on\s+dialysis|breastfeeding|lactating)\b/gi, "the person is $1")
      .replace(/\byour\s+(ob\/?gyn|obstetrician|nephrologist|dietitian|doctor)\b/gi, "their $1")
      .replace(/\byour\s+diet\b/gi, "their diet");
  }

  sanitized = stripInternalFoodIds(sanitized);

  return {
    passed: true,
    sanitizedText: sanitized,
    rejectionReason: null,
    requiresDoctorReview,
    forcedTrustLabel,
    reviewReasons: reasons.length > 0 ? Array.from(new Set(reasons)) : undefined,
  };
}
