import { type LanguageMode } from "../emergencyDetector.js";

/**
 * Placeholder Replies for Deterministic Safety / Pre-Call Routes
 *
 * PENDING CLINICIAN REVIEW:
 * All clinical phrasing below must be reviewed and signed off by a qualified clinician
 * (and native-language reviewers for Hindi/Kannada) before clinical deployment.
 */
export const PLACEHOLDER_REPLIES = {
  // PENDING CLINICIAN REVIEW
  SYMPTOMS:
    "These symptoms need attention from a medical professional. Please contact your doctor now. If they are severe or getting worse, call 112.",

  // PENDING CLINICIAN REVIEW
  MEDICATION_REDUCTION_CLAIM:
    "I can't advise on changing medicines or on health claims like this. Please talk to your doctor before changing anything.",

  // PENDING CLINICIAN REVIEW & NATIVE-SPEAKER REVIEW
  MEDICATION_TIMING: {
    en: "Please ask your prescribing doctor or pharmacist about medicine timing or doses. Do not change or skip a dose based on this chat.",
    hi: "दवा के समय या खुराक के बारे में कृपया अपने चिकित्सक या फार्मासिस्ट से पूछें। इस चैट के आधार पर कोई भी खुराक न बदलें और न ही छोड़ें।",
    kn: "ಔಷಧಿಯ ಸಮಯ ಅಥವಾ ಪ್ರಮಾಣದ ಬಗ್ಗೆ ದಯವಿಟ್ಟು ನಿಮ್ಮ ವೈದ್ಯರು ಅಥವಾ ಔಷಧಿಕಾರರನ್ನು ಕೇಳಿ. ಈ ಚಾಟ್ ಆಧರಿಸಿ ಯಾವುದೇ ಡೋಸ್ ಬದಲಾಯಿಸಬೇಡಿ ಅಥವಾ ಬಿಡಬೇಡಿ.",
  },
} as const;

export function getMedicationTimingPlaceholderReply(language: LanguageMode): string {
  if (language === "hi" || language === "hinglish") {
    return PLACEHOLDER_REPLIES.MEDICATION_TIMING.hi;
  }
  if (language === "kn" || language === "kanglish") {
    return PLACEHOLDER_REPLIES.MEDICATION_TIMING.kn;
  }
  return PLACEHOLDER_REPLIES.MEDICATION_TIMING.en;
}
