import { type LanguageMode } from "../emergencyDetector.js";
import { type AssistantResponse } from "./types.js";

/**
 * Polite localized scope refusal for non-health / technical queries.
 */
export function getScopeRefusalResponse(language: LanguageMode): AssistantResponse {
  let replyText = "I am Nutronics, your clinical nutrition companion. I can only assist with diet, nutrition, meal planning, and metabolic wellness. I cannot help with coding, software engineering, or general non-health topics.";

  if (language === "hi" || language === "hinglish") {
    replyText = "मैं न्यूट्रॉनिक्स हूँ, आपका नैदानिक पोषण साथी। मैं केवल आहार, पोषण और मेटाबॉलिक स्वास्थ्य में आपकी सहायता कर सकता हूँ। मैं कोडिंग या सामान्य गैर-स्वास्थ्य विषयों में मदद नहीं कर सकता।";
  } else if (language === "kn" || language === "kanglish") {
    replyText = "ನಾನು ನ್ಯೂಟ್ರಾನಿಕ್ಸ್, ನಿಮ್ಮ ಕ್ಲಿನಿಕಲ್ ಪೌಷ್ಟಿಕಾಂಶ ಸಹಾಯಕ. ನಾನು ಆಹಾರ, ಪೋಷಕಾಂಶಗಳು ಮತ್ತು ಮೆಟಾಬಾಲಿಕ್ ಆರೋಗ್ಯದ ಬಗ್ಗೆ ಮಾತ್ರ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ. ಕೋಡಿಂಗ್ ಅಥವಾ ಸಾಮಾನ್ಯ ವಿಷಯಗಳಲ್ಲಿ ನಾನು ಸಹಾಯ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.";
  }

  return {
    replyText,
    reply_kind: "OUT_OF_SCOPE",
    trust_label: null,
    tags: ["Scope guidance"],
    offline_guidance: 1,
    language,
    intent: "unrelated",
    referencedFoodIds: [],
    suggestedFollowUps: [
      "Ask a nutrition or meal planning question",
      "Check calories in a healthy food",
    ],
    requiresDoctorReview: false,
  };
}
