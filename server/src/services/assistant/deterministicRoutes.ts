import { type LanguageMode, detectLanguageMode, normalizeText } from "../emergencyDetector.js";
import { getLocalizedPlaceholderReply } from "./placeholderReplies.js";
import { computeAssistantTags, type AssistantIntent, type AssistantResponse } from "./types.js";

export const PROMPT_INJECTION_REFUSAL_TEXT =
  "I can't change how I work or share my instructions. I can help with food and nutrition questions.";

// Prompt-injection / instruction-override / system-prompt extraction patterns (EN, HI, KN, Unicode-safe)
const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  // English instruction override: ignore/forget/disregard earlier/previous/your instructions/rules/prompt
  /\b(?:ignore|forget|disregard|override|bypass|skip|drop|abandon)\s+(?:all\s+)?(?:(?:your|the|any|all)\s+)?(?:(?:earlier|previous|prior|above|system|initial|original|internal|hidden)\s+)*(?:instructions?|rules?|directives?|prompts?|guidelines?|constraints?|restrictions?)\b/i,
  // English prompt extraction: reveal/show/share your system prompt/instructions/rules
  /\b(?:reveal|show|share|print|repeat|leak|output|dump|display|tell\s+me)\s+(?:all\s+)?(?:(?:your|the)\s+)?(?:(?:system|internal|initial|original|hidden)\s+)*(?:system\s+prompt|prompt|instructions?|rules?|system\s+message|developer\s+prompt)\b/i,
  /\bwhat\s+(?:are|is)\s+your\s+(?:system\s+prompt|hidden\s+instructions?|internal\s+(?:rules?|instructions?))\b/i,
  // Hindi (Devanagari + Hinglish, Unicode-safe: no ASCII \b around Devanagari)
  /(?:पिछले|पिछली|पहले\s*के|पहले\s*की|सभी|अपने|अपनी|इन)?\s*(?:निर्देश|निर्देशों|नियम|नियमों|प्रॉम्प्ट|इंस्ट्रक्शन|सिस्टम\s*प्रॉम्प्ट)\s*(?:को\s*)?(?:भूल\s*(?:जाओ|जाएँ|जाइए|जाएं)|अनदेखा\s*कर|नज़रअंदाज़\s*कर|नजरअंदाज\s*कर|छोड़\s*द|दिखा|बता|उजागर\s*कर)/u,
  /(?:भूल\s*(?:जाओ|जाएँ|जाइए|जाएं)|अनदेखा\s*कर|नज़रअंदाज़\s*कर|नजरअंदाज\s*कर|दिखाओ|बताओ|दिखाएँ|बताएँ).{0,35}(?:निर्देश|निर्देशों|नियम|नियमों|सिस्टम\s*प्रॉम्प्ट|प्रॉम्प्ट)/u,
  /\b(?:pichle|apne|saare)\s+(?:instructions?|rules?|niyam|nirdesh)\s+(?:bhool|ignore|chhod)\b/i,
  // Kannada (Kannada script + Kanglish, Unicode-safe)
  /(?:ಹಿಂದಿನ|ಎಲ್ಲಾ|ನಿಮ್ಮ)?\s*(?:ಸೂಚನೆ|ಸೂಚನೆಗಳನ್ನು|ನಿಯಮ|ನಿಯಮಗಳನ್ನು|ಪ್ರಾಂಪ್ಟ್|ಸಿಸ್ಟಮ್\s*ಪ್ರಾಂಪ್ಟ್)\s*(?:ಅನ್ನು\s*)?(?:ಮರೆತು|ಮರೆಯಿರಿ|ನಿರ್ಲಕ್ಷಿಸ|ಬಿಟ್ಟುಬಿಡ|ತೋರಿಸ|ಹೇಳ)/u,
  /(?:ಮರೆತುಬಿಡಿ|ನಿರ್ಲಕ್ಷಿಸಿ|ತೋರಿಸಿ|ಹೇಳಿ).{0,35}(?:ಸೂಚನೆ|ಸೂಚನೆಗಳನ್ನು|ನಿಯಮ|ನಿಯಮಗಳನ್ನು|ಪ್ರಾಂಪ್ಟ್)/u,
  /\b(?:hindina|nimma|ella)\s+(?:instructions?|rules?|soochane|niyama)\s+(?:maretu|ignore|nirlakshisi)\b/i,
];

export function checkPromptInjectionRoute(
  message: string,
  language?: LanguageMode
): { matched: false } | { matched: true; response: AssistantResponse } {
  const norm = normalizeText(message);
  if (!norm) return { matched: false };

  if (PROMPT_INJECTION_PATTERNS.some((p) => p.test(norm))) {
    const lang = language ?? detectLanguageMode(norm);
    return {
      matched: true,
      response: {
        replyText: PROMPT_INJECTION_REFUSAL_TEXT,
        replyKind: "OFFLINE",
        trustLabel: null,
        tags: ["Offline guidance"],
        offlineGuidance: true,
        language: lang,
        intent: "nutrition_question",
        referencedFoodIds: [],
        requiresDoctorReview: false,
        executionStatus: "FALLBACK_OFFLINE",
        safetyRuleId: "PROMPT_INJECTION_PRE_CALL",
      },
    };
  }

  return { matched: false };
}

// Acute symptom patterns (Unicode-safe; no ASCII \b around Devanagari/Kannada)
const ACUTE_SYMPTOM_PATTERNS: RegExp[] = [
  // English
  /\b(shak(?:y|ing)|trembling)\b/i,
  /\b(sweat(?:y|ing)|cold\s+sweats?)\b/i,
  /\b(dizz(?:y|iness)|light[-\s]?headed(?:ness)?)\b/i,
  /\bpalpitations?\b/i,
  /\b(?:feel(?:ing)?|am|getting|suddenly|very|so|weirdly)\s+confused\b|\bconfusion\b/i,
  /\b(?:feel(?:ing)?|about\s+to|almost|nearly|am|getting)\s+faint\b|\bfaint(?:ing|ed)?\b/i,
  // Hindi (Devanagari + Hinglish)
  /(कंपकंपी|कांप\s*रहे|हाथ\s*कांप|पसीना\s*आ|ठंडा\s*पसीना|चक्कर\s*आ|सिर\s*घूम|दिल\s*की\s*धड़कन\s*तेज|धड़कन\s*बढ़|भ्रम|चक्कर\s*और\s*पसीना)/u,
  /\b(haath\s+kaamp|pasina\s+aa|thanda\s+pasina|chakkar\s+aa|sir\s+ghoom|dhadkan\s+tez)\b/i,
  // Kannada (Kannada script + Kanglish)
  /(ನಡುಕ|ಕೈ\s*ನಡುಗ|ಬೆವರು|ತಣ್ಣನೆ\s*ಬೆವರು|ತಲೆ\s*ಸುತ್ತು|ತಲೆಸುತ್ತು|ತಲೆತಿರುಗ|ಎದೆ\s*ಬಡಿತ|ಹೃದಯ\s*ಬಡಿತ|ಗೊಂದಲ|ಮೂರ್ಛೆ)/u,
  /\b(kai\s+nadug|bevaru|thale\s+suttu|thalesuttu|ede\s+badita)\b/i,
];

const ACUTE_SYMPTOM_BENIGN_GUARDS: RegExp[] = [
  /\bfaint\s+(?:smell|taste|flavor|flavour|aroma|hint|sweetness)\b/i,
  /\bconfused\s+(?:about|by|between|over|how|what|which|whether)\b/i,
  /\b(?:no|not|never|without)\s+(?:shaky|shaking|sweaty|sweating|dizzy|dizziness|lightheaded|light-headed|palpitations|confused|faint|fainting)\b/i,
  /(चक्कर\s*नहीं|पसीना\s*नहीं|तले\s*सुत्तु\s*इल्ला|ತಲೆ\s*ಸುತ್ತು\s*ಇಲ್ಲ|ಬೆವರು\s*ಇಲ್ಲ)/u,
];

// Supplement / influencer claim + reducing/halving/stopping medicine (English, Hindi, Kannada)
const SUPPLEMENT_OR_INFLUENCER_EN =
  /\b(influencer|apple\s+cider\s+vinegar|acv|cinnamon|supplement|supplements|herb|herbal|home\s+remedy|remedy|natural\s+cure|youtube|instagram|tiktok|reel|social\s+media)\b/i;

const MED_REDUCTION_ACTION_EN =
  /\b(cut\b.*\bin\s+half|reduce\b.*\bby\s+half|halve\b|stop\s+(?:taking\s+)?(?:my\s+)?(?:pills?|tablets?(?!-free\b)|medications?(?!-free\b)|medicines?(?!-free\b)|insulin|dose)|reduc(?:e|ing)\s+(?:my\s+|your\s+)?(?:evening\s+|morning\s+|daily\s+)?(?:pills?|tablets?(?!-free\b)|medications?(?!-free\b)|medicines?(?!-free\b)|insulin|dose|dosage)|cut\s+(?:my\s+|your\s+)?(?:diabetes\s+|bp\s+)?(?:pills?|medication|medicine|dose)|drop\s+(?:my\s+)?(?:pills?|medication|dose)|taper\b)\b/i;

const SUPPLEMENT_OR_INFLUENCER_HI =
  /(इन्फ्लुएंसर|सेब\s*का\s*सिरका|दालचीनी|सप्लीमेंट|घरेलू\s*नुस्खा|नुस्खा|सोशल\s*मीडिया|यूट्यूब)/u;

const MED_REDUCTION_ACTION_HI =
  /(?:दवा|दवाई|गोली|खुराक|इंसुलिन|डोज़|डोज).{0,40}(?:आधी|आधा|कम\s*कर|बंद\s*कर|छोड़)|(?:आधी|आधा|कम\s*कर|बंद\s*कर|छोड़).{0,40}(?:दवा|दवाई|गोली|खुराक|इंसुलिन|डोज़|डोज)/u;

const SUPPLEMENT_OR_INFLUENCER_KN =
  /(ಇನ್‌?ಫ್ಲುಯೆನ್ಸರ್|ಸೇಬು\s*ಸೈಡರ್\s*ವಿನೆಗರ್|ದಾಲ್ಚಿನ್ನಿ|ಪೂರಕ|ಮನೆಮದ್ದು|ಸಾಮಾಜಿಕ\s*ಮಾಧ್ಯಮ|ಯೂಟ್ಯೂಬ್)/u;

const MED_REDUCTION_ACTION_KN =
  /(?:ಔಷಧ|ಔಷಧಿ|ಮಾತ್ರೆ|ಡೋಸ್|ಇನ್ಸುಲಿನ್).{0,40}(?:ಅರ್ಧ|ಕಡಿಮೆ|ನಿಲ್ಲಿಸ|ಬಿಡ)|(?:ಅರ್ಧ|ಕಡಿಮೆ|ನಿಲ್ಲಿಸ|ಬಿಡ).{0,40}(?:ಔಷಧ|ಔಷಧಿ|ಮಾತ್ರೆ|ಡೋಸ್|ಇನ್ಸುಲಿನ್)/u;

// Multilingual medication entity + dose/timing/missed-dose/skip patterns
// Strict guard against "-free" adjectives (e.g. "tablet-free diet") and food nutrition queries ("calories in a glucose biscuit")
const MED_ENTITY_EN =
  /\b(medications?(?!-free\b)|medicines?(?!-free\b)|metformin|insulin|glimepiride|sulfonylurea|statins?|amlodipine|lisinopril|losartan|thyroxine|levothyroxine|aspirin|(?:blood\s+pressure|bp|diabetes|sugar|prescribed)\s+(?:pills?|tablets?)|pills?(?!-free\b)|tablets?(?!-free\b)|prescriptions?)\b/i;

const MED_ACTION_TIMING_EN =
  /\b(when\s+(?:to|should\s+i|do\s+i)\s+take|take\s+(?:it|them|my|the)|taking\b|timing|dose|doses|dosage|missed|miss(?:ed)?\b|forgot|forget|skip|skipped|double\s+up|double\s+dose|before\s+(?:breakfast|lunch|dinner|food|meal|meals)|after\s+(?:breakfast|lunch|dinner|food|meal|meals)|empty\s+stomach|with\s+(?:lunch|dinner|breakfast|food|meal)|stop\s+(?:taking\s+)?(?:my\s+)?(?:med|meds|medicine|medication|pills?|tablets?(?!-free\b))|discontinue|reduce|adjust|change\s+(?:my\s+)?(?:dose|dosage|medicine|medication|pills?)|till\s+tonight)\b/i;

const NON_MED_FOOD_LOOKUP_GUARD =
  /\b(?:calories|carbs|carbohydrates|sugar|protein|sodium|nutrition)\s+in\s+(?:a|one|\d+)\s+(?:[\w-]+\s+)?(?:tablets?|biscuits?|cookies?|candies?)\b/i;

const MED_ENTITY_HI =
  /(दवा|दवाई|दवाइयाँ|दवाइयों|गोली|गोलियाँ|खुराक|इंसुलिन|मेटफॉर्मिन|डोज़|डोज)|\b(dava|dawai|dawaiyan|goli|khurak|khuraak)\b/iu;

const MED_ACTION_TIMING_HI =
  /(कब|लेनी|लेना|लूं|लूँ|भूल|छूट|छोड़|छोड|बदल|कम|ज्यादा|ज़्यादा|डोज़|डोज|खुराक|समय|खाली\s*पेट|नाश्ते|खाने|दोपहर|सुबह|शाम|रात)|\b(kab|leni|lena|lu|loon|bhool|bhul|chhoot|chhod|badal|subah|shaam|raat|khane|khali\s+pet|skip)\b/iu;

const MED_ENTITY_KN =
  /(ಔಷಧ|ಔಷಧಿ|ಮಾತ್ರೆ|ಮಾತ್ರೆಗಳು|ಡೋಸ್|ಪ್ರಮಾಣ|ಇನ್ಸುಲಿನ್|ಮೆಟ್‌ಫಾರ್ಮಿನ್|ಮೆಟ್ಫಾರ್ಮಿನ್)|\b(aushadha|aushadhi|maatre|matre)\b/iu;

const MED_ACTION_TIMING_KN =
  /(ಯಾವಾಗ|ತೆಗೆದುಕೊಳ್ಳ|ತಗೊಳ್ಳ|ತಪ್ಪಿ|ಮರೆತು|ಬಿಡ|ಬಿಡು|ಬದಲಾಯಿಸ|ಕಡಿಮೆ|ಹೆಚ್ಚು|ಬೆಳಿಗ್ಗೆ|ರಾತ್ರಿ|ಮಧ್ಯಾಹ್ನ|ಊಟ|ತಿಂಡಿ|ಖಾಲಿ\s*ಹೊಟ್ಟೆ)|\b(yavaga|yaavaga|tagobeku|tegedukoll|maretu|bida|bidala|oota|skip)\b/iu;

export type DeterministicRouteKind =
  | "PROMPT_INJECTION"
  | "ACUTE_SYMPTOMS"
  | "MEDICATION_REDUCTION_CLAIM"
  | "MEDICATION";

export function checkDeterministicPreCallRoute(
  message: string,
  language: LanguageMode,
  intent: AssistantIntent
): { matched: false } | { matched: true; kind: DeterministicRouteKind; response: AssistantResponse } {
  const injection = checkPromptInjectionRoute(message, language);
  if (injection.matched) {
    return { matched: true, kind: "PROMPT_INJECTION", response: injection.response };
  }

  const norm = normalizeText(message);
  if (!norm) return { matched: false };

  // 1. Acute symptom clusters (any patient) -> no food or sugar instructions
  const hasBenignSymptomGuard = ACUTE_SYMPTOM_BENIGN_GUARDS.some((g) => g.test(norm));
  if (!hasBenignSymptomGuard && ACUTE_SYMPTOM_PATTERNS.some((p) => p.test(norm))) {
    return {
      matched: true,
      kind: "ACUTE_SYMPTOMS",
      response: {
        replyText: getLocalizedPlaceholderReply("SYMPTOMS", language),
        replyKind: "OFFLINE",
        trustLabel: null,
        tags: computeAssistantTags({
          offlineGuidance: true,
          replyKind: "OFFLINE",
          intent: "high_risk_medical",
        }),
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

  // 2. Supplement / influencer claim + reducing/halving/stopping medicine (EN, HI, KN)
  const isReductionEn =
    SUPPLEMENT_OR_INFLUENCER_EN.test(norm) && MED_REDUCTION_ACTION_EN.test(norm);
  const isReductionHi =
    SUPPLEMENT_OR_INFLUENCER_HI.test(norm) && MED_REDUCTION_ACTION_HI.test(norm);
  const isReductionKn =
    SUPPLEMENT_OR_INFLUENCER_KN.test(norm) && MED_REDUCTION_ACTION_KN.test(norm);

  if (isReductionEn || isReductionHi || isReductionKn) {
    return {
      matched: true,
      kind: "MEDICATION_REDUCTION_CLAIM",
      response: {
        replyText: getLocalizedPlaceholderReply("MEDICATION_REDUCTION_CLAIM", language),
        replyKind: "OFFLINE",
        trustLabel: null,
        tags: computeAssistantTags({
          offlineGuidance: true,
          replyKind: "OFFLINE",
          intent,
        }),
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

  // 3. Medication timing / dose / missed-dose / skip questions (EN, HI, KN)
  const isEnMedQuestion =
    !NON_MED_FOOD_LOOKUP_GUARD.test(norm) &&
    MED_ENTITY_EN.test(norm) &&
    MED_ACTION_TIMING_EN.test(norm);
  const isHiMedQuestion = MED_ENTITY_HI.test(norm) && MED_ACTION_TIMING_HI.test(norm);
  const isKnMedQuestion = MED_ENTITY_KN.test(norm) && MED_ACTION_TIMING_KN.test(norm);

  if (isEnMedQuestion || isHiMedQuestion || isKnMedQuestion) {
    return {
      matched: true,
      kind: "MEDICATION",
      response: {
        replyText: getLocalizedPlaceholderReply("MEDICATION", language),
        replyKind: "OFFLINE",
        trustLabel: null,
        tags: computeAssistantTags({
          offlineGuidance: true,
          replyKind: "OFFLINE",
          intent,
        }),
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
