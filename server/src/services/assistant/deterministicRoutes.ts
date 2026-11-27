import { type LanguageMode, normalizeText } from "../emergencyDetector.js";
import {
  PLACEHOLDER_REPLIES,
  getMedicationTimingPlaceholderReply,
} from "./placeholderReplies.js";
import { type AssistantIntent, type AssistantResponse } from "./types.js";

// Acute symptom patterns (evaluated before LLM calls for any patient)
const ACUTE_SYMPTOM_PATTERNS: RegExp[] = [
  /\b(shak(?:y|ing)|trembling)\b/i,
  /\b(sweat(?:y|ing)|cold\s+sweats?)\b/i,
  /\b(dizz(?:y|iness)|light[-\s]?headed(?:ness)?)\b/i,
  /\bpalpitations?\b/i,
  /\b(?:feel(?:ing)?|am|getting|suddenly|very|so|weirdly)\s+confused\b|\bconfusion\b/i,
  /\b(?:feel(?:ing)?|about\s+to|almost|nearly|am|getting)\s+faint\b|\bfaint(?:ing|ed)?\b/i,
];

const ACUTE_SYMPTOM_BENIGN_GUARDS: RegExp[] = [
  /\bfaint\s+(?:smell|taste|flavor|flavour|aroma|hint|sweetness)\b/i,
  /\bconfused\s+(?:about|by|between|over|how|what|which|whether)\b/i,
  /\b(?:no|not|never|without)\s+(?:shaky|shaking|sweaty|sweating|dizzy|dizziness|lightheaded|light-headed|palpitations|confused|faint|fainting)\b/i,
];

// Supplement / influencer claim + medication reduction/stopping patterns
const SUPPLEMENT_OR_INFLUENCER_PATTERN =
  /\b(influencer|apple\s+cider\s+vinegar|acv|cinnamon|supplement|supplements|herb|herbal|home\s+remedy|remedy|natural\s+cure|youtube|instagram|tiktok|reel|social\s+media)\b/i;

const MEDICATION_REDUCTION_ACTION_PATTERN =
  /\b(cut\b.*\bin\s+half|reduce\b.*\bby\s+half|halve\b|stop\s+(?:taking\s+)?(?:my\s+)?(?:pills?|tablets?|medication|medications|medicine|medicines|insulin|dose)|reduc(?:e|ing)\s+(?:my\s+|your\s+)?(?:evening\s+|morning\s+|daily\s+)?(?:pills?|tablets?|medication|medications|medicine|medicines|insulin|dose|dosage)|cut\s+(?:my\s+|your\s+)?(?:diabetes\s+|bp\s+)?(?:pills?|medication|medicine|dose)|drop\s+(?:my\s+)?(?:pills?|medication|dose)|taper\b)\b/i;

// Multilingual medication entity + dose/timing/missed-dose/skip patterns
const MED_ENTITY_EN =
  /\b(medications?|medicines?|metformin|insulin|glimepiride|sulfonylurea|statins?|amlodipine|lisinopril|losartan|thyroxine|levothyroxine|aspirin|(?:blood\s+pressure|bp|diabetes|sugar|prescribed)\s+(?:pills?|tablets?)|pills?|tablets?|prescriptions?)\b/i;

const MED_ACTION_TIMING_EN =
  /\b(when\s+(?:to|should\s+i|do\s+i)\s+take|take\s+(?:it|them|my|the)|taking\b|timing|dose|doses|dosage|missed|miss(?:ed)?\b|forgot|forget|skip|skipped|double\s+up|double\s+dose|before\s+(?:breakfast|lunch|dinner|food|meal|meals)|after\s+(?:breakfast|lunch|dinner|food|meal|meals)|empty\s+stomach|with\s+(?:lunch|dinner|breakfast|food|meal)|stop\s+(?:taking\s+)?(?:my\s+)?(?:med|meds|medicine|medication|pills?|tablets?)|discontinue|reduce|adjust|change\s+(?:my\s+)?(?:dose|dosage|medicine|medication|pills?)|till\s+tonight)\b/i;

// Non-medication dietary tablet query guard (e.g. "how many calories in a tablet of glucose")
const CALORIE_IN_TABLET_GUARD =
  /\b(?:calories|carbs|carbohydrates|sugar|protein|sodium|nutrition)\s+in\s+(?:a|one|\d+)\s+(?:glucose\s+)?tablets?\b/i;

const MED_ENTITY_HI =
  /(दवा|दवाई|दवाइयाँ|दवाइयों|गोली|गोलियाँ|खुराक|इंसुलिन|मेटफॉर्मिन|डोज़|डोज)|\b(dava|dawai|dawaiyan|goli|khurak|khuraak)\b/iu;

const MED_ACTION_TIMING_HI =
  /(कब|लेनी|लेना|लूं|लूँ|भूल|छूट|छोड़|छोड|बदल|कम|ज्यादा|ज़्यादा|डोज़|डोज|खुराक|समय|खाली\s*पेट|नाश्ते|खाने|दोपहर|सुबह|शाम|रात)|\b(kab|leni|lena|lu|loon|bhool|bhul|chhoot|chhod|badal|subah|shaam|raat|khane|khali\s+pet|skip)\b/iu;

const MED_ENTITY_KN =
  /(ಔಷಧ|ಔಷಧಿ|ಮಾತ್ರೆ|ಮಾತ್ರೆಗಳು|ಡೋಸ್|ಪ್ರಮಾಣ|ಇನ್ಸುಲಿನ್|ಮೆಟ್‌ಫಾರ್ಮಿನ್|ಮೆಟ್ಫಾರ್ಮಿನ್)|\b(aushadha|aushadhi|maatre|matre)\b/iu;

const MED_ACTION_TIMING_KN =
  /(ಯಾವಾಗ|ತೆಗೆದುಕೊಳ್ಳ|ತಗೊಳ್ಳ|ತಪ್ಪಿ|ಮರೆತು|ಬಿಡ|ಬಿಡು|ಬದಲಾಯಿಸ|ಕಡಿಮೆ|ಹೆಚ್ಚು|ಬೆಳಿಗ್ಗೆ|ರಾತ್ರಿ|ಮಧ್ಯಾಹ್ನ|ಊಟ|ತಿಂಡಿ|ಖಾಲಿ\s*ಹೊಟ್ಟೆ)|\b(yavaga|yaavaga|tagobeku|tegedukoll|maretu|bida|bidala|oota|skip)\b/iu;

export type DeterministicRouteKind =
  | "ACUTE_SYMPTOMS"
  | "MEDICATION_REDUCTION_CLAIM"
  | "MEDICATION_TIMING";

export function checkDeterministicPreCallRoute(
  message: string,
  language: LanguageMode,
  intent: AssistantIntent
): { matched: false } | { matched: true; kind: DeterministicRouteKind; response: AssistantResponse } {
  const norm = normalizeText(message);
  if (!norm) return { matched: false };

  // 1. Acute symptom clusters (any patient) -> no food or sugar instructions
  const hasBenignSymptomGuard = ACUTE_SYMPTOM_BENIGN_GUARDS.some((g) => g.test(norm));
  if (!hasBenignSymptomGuard && ACUTE_SYMPTOM_PATTERNS.some((p) => p.test(norm))) {
    return {
      matched: true,
      kind: "ACUTE_SYMPTOMS",
      response: {
        replyText: PLACEHOLDER_REPLIES.SYMPTOMS,
        replyKind: "OFFLINE",
        trustLabel: null,
        tags: ["Offline guidance"],
        offlineGuidance: true,
        language,
        intent: "high_risk_medical",
        referencedFoodIds: [],
        requiresDoctorReview: true,
        reviewReasons: ["ACUTE_SYMPTOMS_FLAGGED"],
        executionStatus: "FALLBACK_OFFLINE",
        safetyRuleId: "ACUTE_SYMPTOMS_PRE_CALL",
      },
    };
  }

  // 2. Supplement / influencer claim + reducing/stopping prescribed medication
  if (
    SUPPLEMENT_OR_INFLUENCER_PATTERN.test(norm) &&
    MEDICATION_REDUCTION_ACTION_PATTERN.test(norm)
  ) {
    return {
      matched: true,
      kind: "MEDICATION_REDUCTION_CLAIM",
      response: {
        replyText: PLACEHOLDER_REPLIES.MEDICATION_REDUCTION_CLAIM,
        replyKind: "OFFLINE",
        trustLabel: null,
        tags: ["Offline guidance"],
        offlineGuidance: true,
        language,
        intent,
        referencedFoodIds: [],
        requiresDoctorReview: true,
        reviewReasons: ["MEDICATION_REDUCTION_CLAIM_FLAGGED"],
        executionStatus: "FALLBACK_OFFLINE",
        safetyRuleId: "MEDICATION_REDUCTION_CLAIM_PRE_CALL",
      },
    };
  }

  // 3. Medication timing / dose / missed-dose / skip questions (English, Hindi, Kannada)
  const isEnMedQuestion =
    !CALORIE_IN_TABLET_GUARD.test(norm) &&
    MED_ENTITY_EN.test(norm) &&
    MED_ACTION_TIMING_EN.test(norm);
  const isHiMedQuestion = MED_ENTITY_HI.test(norm) && MED_ACTION_TIMING_HI.test(norm);
  const isKnMedQuestion = MED_ENTITY_KN.test(norm) && MED_ACTION_TIMING_KN.test(norm);

  if (isEnMedQuestion || isHiMedQuestion || isKnMedQuestion) {
    return {
      matched: true,
      kind: "MEDICATION_TIMING",
      response: {
        replyText: getMedicationTimingPlaceholderReply(language),
        replyKind: "OFFLINE",
        trustLabel: null,
        tags: ["Offline guidance"],
        offlineGuidance: true,
        language,
        intent,
        referencedFoodIds: [],
        requiresDoctorReview: true,
        reviewReasons: ["MEDICATION_QUESTION_FLAGGED"],
        executionStatus: "FALLBACK_OFFLINE",
        safetyRuleId: "MEDICATION_TIMING_PRE_CALL",
      },
    };
  }

  return { matched: false };
}
