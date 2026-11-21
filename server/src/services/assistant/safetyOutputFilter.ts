import { foodRepository, FoodItem } from "../../db/repositories/foodRepository.js";
import { userRepository, ParsedUser } from "../../db/repositories/userRepository.js";
import { checkAllergyConflicts, evaluateFoodSafety, CanonicalAllergen } from "../thresholdEngine.js";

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
  referencedFoodIds: string[] = []
): SafetyCheckResult {
  const user = userRepository.getById(userId);
  const patientAllergies = (user?.allergies || []).map((a) => a.toUpperCase());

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
  if (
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

  // Diagnosis prohibition
  if (/\b(you (definitely )?have|diagnosed with|you are suffering from)\s+(diabetes|ckd|chronic kidney disease|kidney disease|hypertension|heart disease|cancer)\b/i.test(sanitized)) {
    sanitized = sanitized.replace(
      /\b(you (definitely )?have|diagnosed with|you are suffering from)\s+(diabetes|ckd|chronic kidney disease|kidney disease|hypertension|heart disease|cancer)\b/gi,
      "symptoms that warrant consultation with a doctor"
    );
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

  // 3. Clinical Limits & Conditions Check for Referenced Foods
  if (user && referencedFoodIds.length > 0) {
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

  return {
    passed: true,
    sanitizedText: sanitized,
    rejectionReason: null,
    requiresDoctorReview,
    forcedTrustLabel,
    reviewReasons: reasons.length > 0 ? Array.from(new Set(reasons)) : undefined,
  };
}
