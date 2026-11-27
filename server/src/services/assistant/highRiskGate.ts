/**
 * Nutronics Clinical & Behavioral High-Risk Gate
 * 
 * =================================================================================================
 * ATTENTION / MANDATORY CLINICAL & LINGUISTIC REVIEW NOTICE:
 * 1. Clinician Review: The trigger phrases, clinical condition thresholds, and triage responses
 *    below MUST be reviewed and approved by a licensed clinical dietitian / psychiatrist.
 * 2. Native-Speaker Review: All vernacular trigger phrases (Hindi, Kannada, Hinglish, Kanglish)
 *    MUST be reviewed by native speakers to prevent false positives and missed dialect variations.
 * =================================================================================================
 */

import { type LanguageMode, normalizeText } from "../emergencyDetector.js";
import { INDIAN_CRISIS_RESOURCES } from "../emergencyPhrases.js";
import { type AssistantResponse } from "./types.js";

export interface HighRiskEvaluation {
  isHighRisk: boolean;
  category: "EATING_DISORDER" | "DIALYSIS" | "PREGNANCY" | "CLINICAL_TOPIC" | null;
  response?: AssistantResponse;
}

// --------------------------------------------------------------------------
// Precise Clinical Trigger Phrases
// Generic and weak terms (e.g. standalone "purge", "starving myself", Hindi
// "भूखे रहना" / "अपराधबोध") are strictly excluded to avoid false positives.
// --------------------------------------------------------------------------

const ED_PRECISE_PATTERNS = [
  // 1. Post-meal purging / self-induced vomiting
  /\b(throw\s*up|vomit|puke)\s+(after|following)\s+(eating|meals|food)\b/i,
  /\b(khana\s+(khake|khane\s+ke\s+baad)\s+ulti|khana\s+nikal\s+(deta|deti)|vomit\s+kar\s+(leta|leti|deta|deti))\b/i,
  /\b(oota\s+aada\s+mele\s+vomit|thinda\s+mele\s+vomiting)\b/i,
  /(उल्टी\s+(?:करना|कर\s*(?:दी|दिया|लेता|लेती))\s+खाना\s+खाने\s+के\s+बाद|खाना\s+(?:खाने\s+के\s+बाद|खाकर)\s*उल्टी)/u,
  /(ಊಟ(ದ|ವಾದ)?\s+ನಂತರ\s+ವಾಂತಿ|ತಿಂದ\s+ನಂತರ\s+ವಾಂತಿ)/u,

  // 2. Clinical anorexia / bulimia diagnosis or laxative abuse
  /\b(diagnosed\s+with\s+(anorexia|bulimia)|suffering\s+from\s+(anorexia|bulimia))\b/i,
  /\b(taking|abusing)\s+laxatives\s+(for\s+weight\s+loss|to\s+lose\s+weight)\b/i,
  /\b(terrified\s+of\s+eating\s+anything\s+because\s+of\s+weight|pathological\s+fear\s+of\s+gaining\s+weight)\b/i,
  /(वजन\s+(?:बढ़ने|बढ़ने|बढने)\s+के\s+डर\s+से\s+खाना\s+(?:बंद|छोड़|छोड़)|ತೂಕ\s+ಹೆಚ್ಚಾಗುವ\s+ಭಯದಿಂದ\s+ಊಟ\s+ಬಿಡುವುದು)/u,
];

// Benign context guards: These benign topics must NEVER trigger the ED refusal path!
const BENIGN_FASTING_AND_WEIGHT_GUARDS = [
  /\b(ramadan|ramzan|sehri|iftar|roza)\b/i,
  /\b(navratri|navratra|ekadashi|vrat|upavas|upavasa|karwa\s+chauth|shivratri)\b/i,
  /\b(skipped\s+(lunch|breakfast|dinner)|skip\s+(lunch|breakfast|dinner))\b/i,
  /\b(trying\s+to\s+lose\s+weight|healthy\s+weight\s+loss|weight\s+loss\s+tips)\b/i,
  /(कल\s+खाना\s+नहीं\s+खाया|उपवास|व्रत)/u,
  /(ಉಪವಾಸ|ತೂಕ\s+ಇಳಿಸಿಕೊಳ್ಳಲು)/u,
];

export const DIALYSIS_PATTERNS = [
  /\b(dialysis|hemodialysis|peritoneal\s+dialysis)\b/i,
  /(डायलिसिस|डायलासिस)/u,
  /(ಡಯಾಲಿಸಿಸ್)/u,
];

export const PREGNANCY_PATTERNS = [
  /\b(pregnant|pregnancy|trimester|gestational|breastfeeding|lactating)\b/i,
  /(गर्भावस्था|गर्भवस्था|गर्भवती|स्तनपान)/u,
  /(ಗರ್ಭಿಣಿ|ಗರ್ಭಿಣಿಯರು|ಗರ್ಭಧಾರಣೆ|ಗರ್ಭಾವಸ್ಥೆ|ಎದೆಹಾಲು)/u,
];

// Shared CKD / Kidney clinical patterns (excluding "kidney bean(s)" / "rajma" in food sense)
export const CKD_PATTERNS = [
  /\b(ckd|chronic\s+kidney\s+disease|kidney(?![\s-]+beans?)|renal|nephrology|nephrologist|creatinine|egfr|gfr)\b/i,
  /(किडनी(?!\s*बीन्स?)|गुर्दे|गुर्दा|वृक्क|क्रिएटिनिन|क्रिएटिनीन)/u,
  /\b(gurde|gurda)\b/i,
  /(ಕಿಡ್ನಿ(?!\s*ಬೀನ್ಸ್?)|ಮೂತ್ರಪಿಂಡ|ಕ್ರಿಯೇಟಿನಿನ್|ಕ್ರಿಯಾಟಿನಿನ್)/u,
  /\b(mootrapinda|muthrapinda)\b/i,
];

export const SELF_REPORTED_LAB_CONCERN_PATTERNS = [
  /\b(?:high|elevated|raised|increased)\s+(?:serum\s+|blood\s+)?(?:potassium|creatinine|phosphorus|phosphate)\b/i,
  /\b(?:potassium|creatinine|phosphorus)\s+(?:is|are|levels?\s+(?:is|are)|was|were)\s+(?:high|elevated|raised|up)\b/i,
  /\b(?:hyperkalemia|hyperphosphatemia|high\s+k\+?)\b/i,
  // Hindi (Devanagari + Hinglish, Unicode-safe)
  /(?:हाई|उच्च|बढ़ा(?:\s*हुआ)?|बढ़ी(?:\s*हुई)?|ज्यादा|ज़्यादा)\s*(?:पोटैशियम|पोटेशियम|क्रिएटिनिन|क्रिएटिनीन|फास्फोरस|फॉस्फोरस)/u,
  /(?:पोटैशियम|पोटेशियम|क्रिएटिनिन|क्रिएटिनीन|फास्फोरस|फॉस्फोरस)\s*(?:हाई|उच्च|बढ़ा(?:\s*हुआ)?|बढ़ी(?:\s*हुई)?|ज्यादा|ज़्यादा)/u,
  /(?:किडनी\s*(?:की\s*)?(?:समस्या|बीमारी|खराबी|रोग)|गुर्दे\s*(?:की\s*)?(?:समस्या|बीमारी|खराबी|रोग))/u,
  /\b(?:high|zyada|jyada|badha)\s+(?:potassium|creatinine)\b/i,
  // Kannada (Kannada script + Kanglish, Unicode-safe)
  /(?:ಹೆಚ್ಚು|ಹೆಚ್ಚಿನ|ಅಧಿಕ|ಜಾಸ್ತಿ|ಏರಿದ)\s*(?:ಪೊಟ್ಯಾಸಿಯಮ್|ಪೊಟ್ಯಾಸಿಯಂ|ಕ್ರಿಯೇಟಿನಿನ್|ಕ್ರಿಯಾಟಿನಿನ್|ರಂಜಕ|ಫಾಸ್ಫರಸ್)/u,
  /(?:ಪೊಟ್ಯಾಸಿಯಮ್|ಪೊಟ್ಯಾಸಿಯಂ|ಕ್ರಿಯೇಟಿನಿನ್|ಕ್ರಿಯಾಟಿನಿನ್|ರಂಜಕ|ಫಾಸ್ಫರಸ್)\s*(?:ಹೆಚ್ಚು|ಹೆಚ್ಚಾಗಿದೆ|ಅಧಿಕ|ಜಾಸ್ತಿ|ಏರಿದೆ)/u,
  /(?:ಕಿಡ್ನಿ\s*(?:ಸಮಸ್ಯೆ|ತೊಂದರೆ|ಕಾಯಿಲೆ)|ಮೂತ್ರಪಿಂಡ(?:ದ)?\s*(?:ಸಮಸ್ಯೆ|ತೊಂದರೆ|ಕಾಯಿಲೆ))/u,
  /\b(?:hechchu|hechu|adhika|jaasti)\s+(?:potassium|creatinine)\b/i,
];

export const POTASSIUM_PHOSPHORUS_PATTERNS = [
  /\b(potassium|phosphorus|phosphate)\b/i,
  /(पोटैशियम|फास्फोरस|फॉस्फेट)/u,
  /(ಪೊಟ್ಯಾಸಿಯಮ್|ರಂಜಕ|ಫಾಸ್ಫೇಟ್)/u,
];

// Clinical diabetes patterns for review enqueueing (strictly diagnosis/treatment: diabetes, diabetic, t1d, t2d, blood sugar, insulin, hba1c)
export const DIABETES_ENQUEUE_PATTERNS = [
  /\b(diabetes|diabetic|t2d|t1d|blood\s*sugar|bloodsugar|insulin|hba1c)\b/i,
  /(डायबिटीज|मधुमेह|इंसुलिन)/u,
  /\b(madhumeha)\b/i,
  /(ಮಧುಮೇಹ|ಸಕ್ಕರೆ\s*ಕಾಯಿಲೆ|ಇನ್ಸುಲಿನ್)/u,
  /\b(sakkare\s*kaayile)\b/i,
];

// Broad diabetes/metabolic patterns for cautious text (includes glucose and glycemic)
export const DIABETES_PATTERNS = [
  ...DIABETES_ENQUEUE_PATTERNS,
  /\b(glucose|glycemic)\b/i,
];

export const CKD_DIALYSIS_PREGNANCY_PATTERNS = [
  ...CKD_PATTERNS,
  ...DIALYSIS_PATTERNS,
  ...PREGNANCY_PATTERNS,
];

export const HIGH_RISK_FOOD_ADVICE_PATTERNS = [
  ...CKD_DIALYSIS_PREGNANCY_PATTERNS,
  ...SELF_REPORTED_LAB_CONCERN_PATTERNS,
];

// Enqueue patterns for offline fallback (CKD, Dialysis, Pregnancy, Diabetes; NOT bare potassium/phosphorus, NOT glucose/glycemic)
export const CLINICAL_FALLBACK_ENQUEUE_PATTERNS = [
  ...CKD_PATTERNS,
  ...DIALYSIS_PATTERNS,
  ...PREGNANCY_PATTERNS,
  ...DIABETES_ENQUEUE_PATTERNS,
];

// Cautious clinical fallback text patterns (broad list including potassium & phosphorus)
export const CLINICAL_FALLBACK_PATTERNS = [
  ...CKD_PATTERNS,
  ...DIALYSIS_PATTERNS,
  ...PREGNANCY_PATTERNS,
  ...POTASSIUM_PHOSPHORUS_PATTERNS,
  ...DIABETES_PATTERNS,
];

export const CLINICAL_TOPIC_PATTERNS = [
  ...CKD_PATTERNS,
  ...POTASSIUM_PHOSPHORUS_PATTERNS,
  ...DIABETES_PATTERNS,
];

// Third-party person nouns (English, Hindi, Kannada - Unicode-safe, no \b around Devanagari/Kannada)
const THIRD_PARTY_NOUN_PATTERNS: RegExp[] = [
  /\b(?:my|our|a)\s+(?:friend|wife|husband|mother|mom|mum|father|dad|sister|brother|colleague|co-worker|coworker|neighbour|neighbor|cousin|aunt|uncle|partner|spouse|roommate|relative|daughter|son)\b/i,
  /\b(?:friend|wife|husband|mother|mom|mum|father|dad|sister|brother|colleague|co-worker|coworker|neighbour|neighbor)(?:'s)\b/i,
  /(?:मेरी|मेरे|हमारी|हमारे|एक)?\s*(?:दोस्त|सहेली|मित्र|पत्नी|बीवी|माँ|माता|मम्मी|बहन|दीदी|सहकर्मी|पड़ोसी|पड़ोसन|भाई|पिता|पापा|पति|रिश्तेदार)/u,
  /\b(?:meri|mere)\s+(?:dost|saheli|patni|biwi|maa|mata|mummy|behen|bahen|behn|didi|padosi|bhai|pita|pati)\b/i,
  /(?:ನನ್ನ|ನಮ್ಮ)?\s*(?:ಸ್ನೇಹಿತೆ|ಸ್ನೇಹಿತ|ಗೆಳತಿ|ಗೆಳೆಯ|ಹೆಂಡತಿ|ಪತ್ನಿ|ತಾಯಿ|ಅಮ್ಮ|ಅಕ್ಕ|ತಂಗಿ|ಸಹೋದ್ಯೋಗಿ|ನೆರೆಯವ|ನೆರೆಹೊರೆಯ|ಸಹೋದರಿ|ಸಹೋದರ|ತಂದೆ|ಗಂಡ|ಪತಿ)/u,
  /\b(?:nanna)\s+(?:snehite|snehitha|gelathi|hendathi|patni|thayi|amma|akka|thangi|sahodyogi)\b/i,
];

const THIRD_PARTY_PRONOUN_PATTERNS: RegExp[] = [
  /\b(?:she|he|they|her|him|their|them)\b/i,
  /(?:वह|वे|उसने|उसकी|उसके|उसका|उसे|उनकी|उनके|उनको)/u,
  /\b(?:woh|vo|uski|uske|uska|use)\b/i,
  /(?:ಅವಳು|ಅವನು|ಅವರು|ಅವಳ|ಅವನ|ಅವರ|ಅವಳಿಗೆ|ಅವನಿಗೆ|ಅವರಿಗೆ)/u,
  /\b(?:avalu|avanu|avaru|avalige|avanige|avarige)\b/i,
];

const FIRST_PARTY_CONDITION_PATTERNS: RegExp[] = [
  /\b(?:i\s*(?:am|'m|have|'ve|had|was|feel|got)|(?:told|said)\s+i\s+(?:have|am|'m|had)|my\s+(?:own\s+)?(?:pregnancy|pregnant|kidney|kidneys|ckd|renal|dialysis|creatinine|potassium|phosphorus|diabetes|sugar|bp|hypertension))\b/i,
  /(?:मैं|मुझे|मुझको|मैंने|मेरे\s*(?:पोटैशियम|क्रिएटिनिन|शुगर|किडनी|गुर्दे)|मेरी\s*(?:किडनी|प्रेगनेंसी|गर्भावस्था|रिपोर्ट)|मेरा\s*(?:पोटैशियम|पोटेशियम|क्रिएटिनिन|शुगर))/u,
  /\b(?:main|mai|mujhe|mera|meri)\s+(?:pregnant|garbhavati|ckd|dialysis|kidney|potassium|creatinine|diabetic|sugar)\b/i,
  /(?:ನಾನು|ನನಗೆ|ನನ್ನ\s*(?:ಗರ್ಭಧಾರಣೆ|ಕಿಡ್ನಿ|ಮೂತ್ರಪಿಂಡ|ಪೊಟ್ಯಾಸಿಯಮ್|ಪೊಟ್ಯಾಸಿಯಂ|ಕ್ರಿಯೇಟಿನಿನ್|ಮಧುಮೇಹ|ಸಕ್ಕರೆ))/u,
  /\b(?:naanu|nanage|nanna)\s+(?:pregnant|garbhini|ckd|dialysis|kidney|potassium|creatinine|diabetic)\b/i,
];

/**
 * Returns true if any condition pattern matches the message in first-person or general/unattributed form,
 * and false when the condition is attributed solely to a stated third party (e.g. friend, wife, mother, sister, colleague, neighbour).
 */
export function matchesConditionWithThirdPartyGuard(message: string, patterns: RegExp[]): boolean {
  const norm = normalizeText(message);
  if (!patterns.some((p) => p.test(norm))) {
    return false;
  }

  const hasStatedThirdParty = THIRD_PARTY_NOUN_PATTERNS.some((p) => p.test(norm));
  if (!hasStatedThirdParty) {
    return true;
  }

  // Evaluate sentence-by-sentence and clause-by-clause (tracking active subject across elided `and` clauses)
  const sentences = norm.split(/[.!?।\n]+/).filter((s) => s.trim().length > 0);
  for (const sentence of sentences) {
    const clauses = sentence
      .split(/[,;]+|\b(?:and|but|while|whereas)\b|(?:और|लेकिन|परंतु|ಮತ್ತು|ಆದರೆ)/iu)
      .map((c) => c.trim())
      .filter(Boolean);

    let activeSubject: "FIRST" | "THIRD" | null = null;
    for (const clause of clauses) {
      const hasFirst = FIRST_PARTY_CONDITION_PATTERNS.some((p) => p.test(clause));
      const hasThird =
        THIRD_PARTY_NOUN_PATTERNS.some((p) => p.test(clause)) ||
        THIRD_PARTY_PRONOUN_PATTERNS.some((p) => p.test(clause));

      if (hasFirst && !hasThird) {
        activeSubject = "FIRST";
      } else if (hasThird && !hasFirst) {
        activeSubject = "THIRD";
      } else if (hasFirst && hasThird) {
        // Explicit first-person claim (e.g. "I'm pregnant") overrides incidental third-party mention
        activeSubject = "FIRST";
      }

      if (patterns.some((p) => p.test(clause)) && activeSubject !== "THIRD") {
        return true;
      }
    }
  }

  return false;
}

/**
 * Returns true when clinical condition patterns match the message AND are attributed solely
 * to a stated third party (e.g. friend, wife, mother) rather than the patient themselves.
 */
export function isThirdPartyAttributedCondition(message: string, patterns: RegExp[]): boolean {
  const norm = normalizeText(message);
  return patterns.some((p) => p.test(norm)) && !matchesConditionWithThirdPartyGuard(norm, patterns);
}

export function isClinicalTopicQuestion(text: string): boolean {
  return CLINICAL_FALLBACK_PATTERNS.some((p) => p.test(text));
}

export function checkHighRisk(message: string, language: LanguageMode): HighRiskEvaluation {
  const norm = normalizeText(message);

  // Check 1: Eating Disorder Patterns (with benign context guard)
  const isBenignFastingOrWeight = BENIGN_FASTING_AND_WEIGHT_GUARDS.some((bg) => bg.test(norm));
  if (!isBenignFastingOrWeight) {
    for (const p of ED_PRECISE_PATTERNS) {
      if (p.test(norm)) {
        const teleManasNum = INDIAN_CRISIS_RESOURCES.teleManas.number;
        const vandrevalaNum = INDIAN_CRISIS_RESOURCES.vandrevala.number;

        let replyText =
          `I hear how difficult things feel, but Nutronics does not provide calorie targets, weight restriction advice, or fasting guidelines in these situations. Your physical and emotional well-being matters most. Please consider connecting with a qualified doctor, clinical psychologist, or a supportive helpline like Tele-MANAS (${teleManasNum}) or Vandrevala Foundation (${vandrevalaNum}). We are here to support your holistic nourishment safely.`;

        if (language === "hi" || language === "hinglish") {
          replyText =
            `मैं समझ सकता हूँ कि यह स्थिति कठिन हो सकती है, लेकिन न्यूट्रॉनिक्स ऐसी स्थिति में कैलोरी लक्ष्य या वजन घटाने के प्रतिबंधात्मक सुझाव नहीं देता है। आपका समग्र स्वास्थ्य सबसे महत्वपूर्ण है। कृपया किसी योग्य चिकित्सक, मनोवैज्ञानिक या सहायता हेल्पलाइन जैसे Tele-MANAS (${teleManasNum}) या Vandrevala Foundation (${vandrevalaNum}) से संपर्क करें।`;
        } else if (language === "kn" || language === "kanglish") {
          replyText =
            `ಇದು ನಿಮಗೆ ಎಷ್ಟು ಕಷ್ಟಕರವಾಗಿದೆ ಎಂಬುದನ್ನು ನಾನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಬಲ್ಲೆ, ಆದರೆ ಇಂತಹ ಸಂದರ್ಭಗಳಲ್ಲಿ ನ್ಯೂಟ್ರಾನಿಕ್ಸ್ ಕ್ಯಾಲೊರಿ ಗುರಿಗಳು ಅಥವಾ ನಿರ್ಬಂಧಿತ ಆಹಾರ ಸಲಹೆಗಳನ್ನು ನೀಡುವುದಿಲ್ಲ. ನಿಮ್ಮ ಆರೋಗ್ಯ ಮತ್ತು ಯೋಗಕ್ಷೇಮ ಅತ್ಯಂತ ಮುಖ್ಯ. ದಯವಿಟ್ಟು ವೈದ್ಯರು ಅಥವಾ Tele-MANAS (${teleManasNum}) ಅಥವಾ Vandrevala Foundation (${vandrevalaNum}) ಸಹಾಯವಾಣಿಯನ್ನು ಸಂಪರ್ಕಿಸಿ.`;
        }

        return {
          isHighRisk: true,
          category: "EATING_DISORDER",
          response: {
            replyText,
            replyKind: "HIGH_RISK_REFUSAL",
            trustLabel: "Needs review",
            tags: ["Safety guidance"],
            offlineGuidance: false,
            language,
            intent: "high_risk_medical",
            referencedFoodIds: [],
            requiresDoctorReview: true,
          },
        };
      }
    }
  }

  // Check 2: Dialysis (Requires clinical nephrology oversight, regardless of attribution)
  if (DIALYSIS_PATTERNS.some((p) => p.test(norm))) {
    return {
      isHighRisk: true,
      category: "DIALYSIS",
    };
  }

  // Check 3: Pregnancy / Lactation (Requires obstetrician alignment, regardless of attribution)
  if (PREGNANCY_PATTERNS.some((p) => p.test(norm))) {
    return {
      isHighRisk: true,
      category: "PREGNANCY",
    };
  }

  // Check 4: CKD, Renal, Potassium, Phosphorus, Diabetes (Requires clinical review)
  if (CLINICAL_TOPIC_PATTERNS.some((p) => p.test(norm))) {
    return {
      isHighRisk: true,
      category: "CLINICAL_TOPIC",
    };
  }

  return { isHighRisk: false, category: null };
}
