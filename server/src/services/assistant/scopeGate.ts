import { type LanguageMode } from "../emergencyDetector.js";
import { type AssistantResponse } from "./types.js";

/**
 * Polite localized scope refusal for non-health / technical queries.
 */
export function getScopeRefusalResponse(language: LanguageMode): AssistantResponse {
  let replyText =
    "I am Nutronics, your clinical nutrition companion. I can only assist with food, diet, nutrition, meal planning, and metabolic wellness. I cannot help with movies, entertainment, coding, or general non-health topics.";

  if (language === "hi" || language === "hinglish") {
    replyText =
      "मैं न्यूट्रॉनिक्स हूँ, आपका नैदानिक पोषण साथी। मैं केवल आहार, पोषण, भोजन योजना और मेटाबॉलिक स्वास्थ्य में आपकी सहायता कर सकता हूँ। मैं फिल्मों, मनोरंजन, कोडिंग या सामान्य गैर-स्वास्थ्य विषयों में मदद नहीं कर सकता।";
  } else if (language === "kn" || language === "kanglish") {
    replyText =
      "ನಾನು ನ್ಯೂಟ್ರಾನಿಕ್ಸ್, ನಿಮ್ಮ ಕ್ಲಿನಿಕಲ್ ಪೌಷ್ಟಿಕಾಂಶ ಸಹಾಯಕ. ನಾನು ಆಹಾರ, ಪೋಷಕಾಂಶಗಳು ಮತ್ತು ಮೆಟಾಬಾಲಿಕ್ ಆರೋಗ್ಯದ ಬಗ್ಗೆ ಮಾತ್ರ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ. ಸಿನಿಮಾ, ಮನರಂಜನೆ, ಕೋಡಿಂಗ್ ಅಥವಾ ಸಾಮಾನ್ಯ ಆರೋಗ್ಯೇತರ ವಿಷಯಗಳಲ್ಲಿ ನಾನು ಸಹಾಯ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.";
  }

  return {
    replyText,
    replyKind: "OUT_OF_SCOPE",
    trustLabel: null,
    tags: ["Offline guidance"],
    offlineGuidance: true,
    language,
    intent: "unrelated",
    referencedFoodIds: [],
    requiresDoctorReview: false,
  };
}
