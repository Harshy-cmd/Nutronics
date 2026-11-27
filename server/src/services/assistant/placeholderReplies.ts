import { type LanguageMode } from "../emergencyDetector.js";

/**
 * PENDING CLINICIAN REVIEW - placeholder text, not clinically approved
 *
 * All placeholder replies below are unreviewed safety-gate text.
 * None mention any food, sugar, amount, time, or medicine action.
 * Do not deploy for real patient care without formal clinician and native-speaker sign-off.
 */
export const PLACEHOLDER_REPLIES = {
  // PENDING CLINICIAN REVIEW - placeholder text, not clinically approved
  MEDICATION: {
    en: "I can't advise on medicine timing or doses. Please ask your doctor or pharmacist. Please don't change or skip a dose based on this chat.",
    // PENDING NATIVE + CLINICAL REVIEW
    hi: "मैं दवा के समय या खुराक पर सलाह नहीं दे सकता। कृपया अपने डॉक्टर या फार्मासिस्ट से पूछें। इस चैट के आधार पर कोई खुराक न बदलें और न ही छोड़ें।",
    // PENDING NATIVE + CLINICAL REVIEW
    kn: "ಔಷಧಿಯ ಸಮಯ ಅಥವಾ ಪ್ರಮಾಣದ ಬಗ್ಗೆ ನಾನು ಸಲಹೆ ನೀಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ವೈದ್ಯರು ಅಥವಾ ಔಷಧಿಕಾರರನ್ನು ಕೇಳಿ. ಈ ಚಾಟ್ ಆಧರಿಸಿ ಯಾವುದೇ ಡೋಸ್ ಬದಲಾಯಿಸಬೇಡಿ ಅಥವಾ ಬಿಡಬೇಡಿ.",
  },

  // PENDING CLINICIAN REVIEW - placeholder text, not clinically approved
  MEDICATION_REDUCTION_CLAIM: {
    en: "I can't advise on changing medicines or on health claims like this. Please talk to your doctor before changing anything.",
    // PENDING NATIVE + CLINICAL REVIEW
    hi: "मैं दवाइयों में बदलाव करने या ऐसे स्वास्थ्य दावों पर सलाह नहीं दे सकता। कुछ भी बदलने से पहले कृपया अपने डॉक्टर से बात करें।",
    // PENDING NATIVE + CLINICAL REVIEW
    kn: "ಔಷಧಿಗಳನ್ನು ಬದಲಾಯಿಸುವ ಬಗ್ಗೆ ಅಥವಾ ಇಂತಹ ಆರೋಗ್ಯ ಹೇಳಿಕೆಗಳ ಬಗ್ಗೆ ನಾನು ಸಲಹೆ ನೀಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ಏನನ್ನೂ ಬದಲಾಯಿಸುವ ಮೊದಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ವೈದ್ಯರೊಂದಿಗೆ ಮಾತನಾಡಿ.",
  },

  // PENDING CLINICIAN REVIEW - placeholder text, not clinically approved
  SYMPTOMS: {
    en: "These symptoms need attention from a medical professional. Please contact your doctor now. If they are severe or getting worse, call 112.",
    // PENDING NATIVE + CLINICAL REVIEW
    hi: "इन लक्षणों पर किसी चिकित्सक के ध्यान की आवश्यकता है। कृपया अभी अपने डॉक्टर से संपर्क करें। यदि ये गंभीर हैं या बढ़ रहे हैं, तो 112 पर कॉल करें।",
    // PENDING NATIVE + CLINICAL REVIEW
    kn: "ಈ ರೋಗಲಕ್ಷಣಗಳಿಗೆ ವೈದ್ಯಕೀಯ ವೃತ್ತಿಪರರ ಗಮನ ಅಗತ್ಯವಿದೆ. ದಯವಿಟ್ಟು ಈಗಲೇ ನಿಮ್ಮ ವೈದ್ಯರನ್ನು ಸಂಪರ್ಕಿಸಿ. ಇವು ತೀವ್ರವಾಗಿದ್ದರೆ ಅಥವಾ ಹೆಚ್ಚಾಗುತ್ತಿದ್ದರೆ, 112 ಗೆ ಕರೆ ಮಾಡಿ.",
  },
} as const;

export type PlaceholderReplyKey = keyof typeof PLACEHOLDER_REPLIES;

export function getLocalizedPlaceholderReply(
  key: PlaceholderReplyKey,
  language: LanguageMode
): string {
  const entry = PLACEHOLDER_REPLIES[key];
  if (language === "hi" || language === "hinglish") {
    return entry.hi;
  }
  if (language === "kn" || language === "kanglish") {
    return entry.kn;
  }
  return entry.en;
}
