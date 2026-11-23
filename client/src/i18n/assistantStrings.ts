export type SupportedLanguage = "en" | "hi" | "kn";

export function resolveLanguage(lang?: string): SupportedLanguage {
  if (!lang) return "en";
  const lower = lang.toLowerCase().trim();
  if (lower.startsWith("hi")) return "hi";
  if (lower.startsWith("kn")) return "kn";
  return "en";
}

export interface AssistantStrings {
  modalTitle: string;
  modalSubtitle: string;
  defaultConsentText: string;
  agreeButton: string;
  agreeingButton: string;
  declineButton: string;
  aiOffBannerText: string;
  turnOnAiButton: string;
  withdrawConsentButton: string;
  withdrawingButton: string;
  withdrawConfirmPrompt: string;
  withdrawConfirmYes: string;
  withdrawConfirmCancel: string;
  errorLoadingConsent: string;
  errorSavingConsent: string;
  retryButton: string;
  closeButtonAriaLabel: string;
  modalAriaLabel: string;
  consentBadgeGranted: string;
  consentBadgeOff: string;
  chatBlockedPlaceholder: string;

  // Step 4: Presentational component strings
  trustBadgeAiGenerated: string;
  trustBadgeNeedsReview: string;
  trustBadgeDoctorApproved: string;
  tagOfflineGuidance: string;
  tagSafetyGuidance: string;
  careTeamNeedsReviewNotice: string;
  careTeamPendingReviewNotice: string;
  careTeamOfflineAiOffNotice: string;
  careTeamRejectedNotice: string;
  emergencyTitle: string;
  emergencySubtitle: string;
  emergencyCallAction: string;

  // Step 5: Chat & Error strings
  rateLimitError: string;
  genericError: string;
  inputPlaceholder: string;
  sendButtonLabel: string;
  assistantLoading: string;
  charCounterLabel: string;
}

export const stringsByLanguage: Record<SupportedLanguage, AssistantStrings> = {
  en: {
    modalTitle: "AI Nutrition Guidance & Data Consent",
    modalSubtitle: "Personalized clinical guidance powered by AI",
    defaultConsentText:
      "I consent to Nutronics processing my health conditions and dietary profile to provide personalized clinical nutrition guidance. I understand this does not replace professional medical advice.",
    agreeButton: "I agree",
    agreeingButton: "Saving…",
    declineButton: "No thanks",
    aiOffBannerText:
      "AI answers are off. You can still ask questions and get general safety guidance; answers will not use AI.",
    turnOnAiButton: "Turn on AI answers",
    withdrawConsentButton: "Withdraw consent",
    withdrawingButton: "Withdrawing…",
    withdrawConfirmPrompt:
      "Are you sure you want to withdraw consent? Personalized AI answers will turn off, and you will receive general offline guidance instead.",
    withdrawConfirmYes: "Yes, withdraw",
    withdrawConfirmCancel: "Cancel",
    errorLoadingConsent: "Unable to load consent status. Please check your connection and try again.",
    errorSavingConsent: "Unable to save your choice. Please try again.",
    retryButton: "Retry",
    closeButtonAriaLabel: "Close consent dialog",
    modalAriaLabel: "Consent for AI Nutrition Guidance",
    consentBadgeGranted: "AI personalized answers enabled",
    consentBadgeOff: "AI answers disabled",
    chatBlockedPlaceholder: "Consent required to enable chat…",

    trustBadgeAiGenerated: "AI-generated",
    trustBadgeNeedsReview: "Needs review",
    trustBadgeDoctorApproved: "Doctor approved",
    tagOfflineGuidance: "Offline guidance",
    tagSafetyGuidance: "Safety guidance",
    careTeamNeedsReviewNotice:
      "A clinician may review this answer. Please check with your care team before changing your diet or medicines.",
    careTeamPendingReviewNotice: "Sent to your care team for review.",
    careTeamOfflineAiOffNotice: "AI answers are off, so this is general guidance.",
    careTeamRejectedNotice:
      "A clinician reviewed this answer and could not confirm it. Please contact your care team.",
    emergencyTitle: "Emergency Clinical Guidance",
    emergencySubtitle: "Immediate medical action may be required",
    emergencyCallAction: "Call",

    rateLimitError:
      "You have reached the question limit. Please wait a few moments before asking again.",
    genericError:
      "The assistant is temporarily unavailable. Please try again or contact your care team.",
    inputPlaceholder: "Ask about a food, meal swap, or care plan…",
    sendButtonLabel: "Send question",
    assistantLoading: "Nutronics assistant is thinking…",
    charCounterLabel: "characters",
  },
  hi: {
    modalTitle: "एआई पोषण मार्गदर्शन और डेटा सहमति",
    modalSubtitle: "एआई द्वारा संचालित व्यक्तिगत नैदानिक मार्गदर्शन",
    defaultConsentText:
      "मैं व्यक्तिगत नैदानिक पोषण मार्गदर्शन प्राप्त करने के लिए न्यूट्रॉनिक्स को अपनी स्वास्थ्य स्थितियों और आहार प्रोफ़ाइल को संसाधित करने की सहमति देता/देती हूँ। मैं समझता/समझती हूँ कि यह पेशेवर चिकित्सा सलाह की जगह नहीं लेता है।",
    agreeButton: "मैं सहमत हूँ",
    agreeingButton: "सहेजा जा रहा है…",
    declineButton: "रहने दें",
    aiOffBannerText:
      "एआई उत्तर बंद हैं। आप अभी भी प्रश्न पूछ सकते हैं और सामान्य सुरक्षा मार्गदर्शन प्राप्त कर सकते हैं; उत्तर एआई का उपयोग नहीं करेंगे।",
    turnOnAiButton: "एआई उत्तर चालू करें",
    withdrawConsentButton: "सहमति वापस लें",
    withdrawingButton: "वापस लिया जा रहा है…",
    withdrawConfirmPrompt:
      "क्या आप वाकई सहमति वापस लेना चाहते हैं? व्यक्तिगत एआई उत्तर बंद हो जाएंगे, और आपको केवल सामान्य ऑफ़लाइन मार्गदर्शन मिलेगा।",
    withdrawConfirmYes: "हाँ, वापस लें",
    withdrawConfirmCancel: "रद्द करें",
    errorLoadingConsent: "सहमति स्थिति लोड करने में असमर्थ। कृपया कनेक्शन जांचें और पुनः प्रयास करें।",
    errorSavingConsent: "विकल्प सहेजने में असमर्थ। कृपया पुनः प्रयास करें।",
    retryButton: "पुनः प्रयास करें",
    closeButtonAriaLabel: "संवाद बंद करें",
    modalAriaLabel: "एआई पोषण मार्गदर्शन हेतु सहमति",
    consentBadgeGranted: "एआई व्यक्तिगत उत्तर सक्षम",
    consentBadgeOff: "एआई उत्तर अक्षम",
    chatBlockedPlaceholder: "चैट सक्षम करने के लिए सहमति आवश्यक है…",

    trustBadgeAiGenerated: "एआई द्वारा जनरेट किया गया",
    trustBadgeNeedsReview: "समीक्षा आवश्यक",
    trustBadgeDoctorApproved: "डॉक्टर द्वारा स्वीकृत",
    tagOfflineGuidance: "ऑफ़लाइन मार्गदर्शन",
    tagSafetyGuidance: "सुरक्षा मार्गदर्शन",
    careTeamNeedsReviewNotice:
      "एक चिकित्सक इस उत्तर की समीक्षा कर सकते हैं। अपने आहार या दवाओं में बदलाव करने से पहले कृपया अपनी देखभाल टीम से परामर्श लें।",
    careTeamPendingReviewNotice: "समीक्षा के लिए आपकी देखभाल टीम को भेजा गया।",
    careTeamOfflineAiOffNotice: "एआई उत्तर बंद हैं, इसलिए यह सामान्य मार्गदर्शन है।",
    careTeamRejectedNotice:
      "[REVIEW] एक चिकित्सक ने इस उत्तर की समीक्षा की और इसकी पुष्टि नहीं कर सके। कृपया अपनी देखभाल टीम से संपर्क करें।",
    emergencyTitle: "आपातकालीन चिकित्सा मार्गदर्शन",
    emergencySubtitle: "तत्काल चिकित्सा सहायता की आवश्यकता हो सकती है",
    emergencyCallAction: "कॉल करें",

    rateLimitError:
      "आपने बहुत कम समय में कई प्रश्न पूछे हैं। कृपया पुनः प्रयास करने से पहले कुछ समय प्रतीक्षा करें।",
    genericError:
      "सहायक अस्थायी रूप से अनुपलब्ध है। कृपया पुनः प्रयास करें या अपनी देखभाल टीम से संपर्क करें।",
    inputPlaceholder: "भोजन, आहार या अपनी देखभाल योजना के बारे में पूछें…",
    sendButtonLabel: "प्रश्न भेजें",
    assistantLoading: "सहायक सोच रहा है…",
    charCounterLabel: "अक्षर",
  },
  kn: {
    modalTitle: "ಎಐ ಪೌಷ್ಟಿಕಾಂಶ ಮಾರ್ಗದರ್ಶನ ಮತ್ತು ಡೇಟಾ ಸಮ್ಮತಿ",
    modalSubtitle: "ಎಐ ಚಾಲಿತ ವೈಯಕ್ತಿಕಗೊಳಿಸಿದ ಕ್ಲಿನಿಕಲ್ ಮಾರ್ಗದರ್ಶನ",
    defaultConsentText:
      "ವೈಯಕ್ತಿಕಗೊಳಿಸಿದ ಕ್ಲಿನಿಕಲ್ ಪೌಷ್ಟಿಕಾಂಶ ಮಾರ್ಗದರ್ಶನವನ್ನು ಪಡೆಯಲು ನ್ಯೂಟ್ರಾನಿಕ್ಸ್ ನನ್ನ ಆರೋಗ್ಯ ಪರಿಸ್ಥಿತಿಗಳು ಮತ್ತು ಆಹಾರದ ಪ್ರೊಫೈಲ್ ಅನ್ನು ಪ್ರಕ್ರಿಯೆಗೊಳಿಸಲು ನಾನು ಸಮ್ಮತಿಸುತ್ತೇನೆ. ಇದು ವೃತ್ತಿಪರ ವೈದ್ಯಕೀಯ ಸಲಹೆಯನ್ನು ಬದಲಾಯಿಸುವುದಿಲ್ಲ ಎಂದು ನಾನು ಅರ್ಥಮಾಡಿಕೊಂಡಿದ್ದೇನೆ.",
    agreeButton: "ನಾನು ಒಪ್ಪುತ್ತೇನೆ",
    agreeingButton: "ಉಳಿಸಲಾಗುತ್ತಿದೆ…",
    declineButton: "ಬೇಡ",
    aiOffBannerText:
      "ಎಐ ಉತ್ತರಗಳು ನಿಷ್ಕ್ರಿಯಗೊಂಡಿವೆ. ನೀವು ಇನ್ನೂ ಪ್ರಶ್ನೆಗಳನ್ನು ಕೇಳಬಹುದು ಮತ್ತು ಸಾಮಾನ್ಯ ಸುರಕ್ಷತಾ ಮಾರ್ಗದರ್ಶನ ಪಡೆಯಬಹುದು; ಉತ್ತರಗಳು ಎಐ ಬಳಸುವುದಿಲ್ಲ.",
    turnOnAiButton: "ಎಐ ಉತ್ತರಗಳನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಿ",
    withdrawConsentButton: "ಸಮ್ಮತಿಯನ್ನು ಹಿಂಪಡೆಯಿರಿ",
    withdrawingButton: "ಹಿಂಪಡೆಯಲಾಗುತ್ತಿದೆ…",
    withdrawConfirmPrompt:
      "ನೀವು ನಿಜವಾಗಿಯೂ ಸಮ್ಮತಿಯನ್ನು ಹಿಂಪಡೆಯಲು ಬಯಸುವಿರಾ? ವೈಯಕ್ತಿಕಗೊಳಿಸಿದ ಎಐ ಉತ್ತರಗಳು ಆಫ್ ಆಗುತ್ತವೆ ಮತ್ತು ನೀವು ಕೇವಲ ಆಫ್‌ಲೈನ್ ಸಾಮಾನ್ಯ ಮಾರ್ಗದರ್ಶನ ಪಡೆಯುತ್ತೀರಿ.",
    withdrawConfirmYes: "ಹೌದು, ಹಿಂಪಡೆಯಿರಿ",
    withdrawConfirmCancel: "ರದ್ದುಮಾಡಿ",
    errorLoadingConsent: "ಸಮ್ಮತಿ ಸ್ಥಿತಿಯನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಮರುಪ್ರಯತ್ನಿಸಿ.",
    errorSavingConsent: "ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮರುಪ್ರಯತ್ನಿಸಿ.",
    retryButton: "ಮರುಪ್ರಯತ್ನಿಸಿ",
    closeButtonAriaLabel: "ಸಂವಾದ ಮುಚ್ಚಿ",
    modalAriaLabel: "ಎಐ ಪೌಷ್ಟಿಕಾಂಶ ಮಾರ್ಗದರ್ಶನ ಸಮ್ಮತಿ",
    consentBadgeGranted: "ಎಐ ವೈಯಕ್ತಿಕಗೊಳಿಸಿದ ಉತ್ತರಗಳು ಸಕ್ರಿಯ",
    consentBadgeOff: "ಎಐ ಉತ್ತರಗಳು ನಿಷ್ಕ್ರಿಯ",
    chatBlockedPlaceholder: "ಚಾಟ್ ಸಕ್ರಿಯಗೊಳಿಸಲು ಸಮ್ಮತಿ ಅಗತ್ಯವಿದೆ…",

    trustBadgeAiGenerated: "ಎಐ ರಚಿತ",
    trustBadgeNeedsReview: "ಪರಿಶೀಲನೆ ಅಗತ್ಯವಿದೆ",
    trustBadgeDoctorApproved: "ವೈದ್ಯರಿಂದ ಅನುಮೋದಿಸಲಾಗಿದೆ",
    tagOfflineGuidance: "ಆಫ್‌ಲೈನ್ ಮಾರ್ಗದರ್ಶನ",
    tagSafetyGuidance: "ಸುರಕ್ಷತಾ ಮಾರ್ಗದರ್ಶನ",
    careTeamNeedsReviewNotice:
      "ವೈದ್ಯರು ಈ ಉತ್ತರವನ್ನು ಪರಿಶೀಲಿಸಬಹುದು. ನಿಮ್ಮ ಆಹಾರ ಅಥವಾ ಔಷಧಿಗಳನ್ನು ಬದಲಾಯಿಸುವ ಮೊದಲು ದಯವಿಟ್ಟು ನಿಮ್ಮ ಆರೈಕೆ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.",
    careTeamPendingReviewNotice: "ಪರಿಶೀಲನೆಗಾಗಿ ನಿಮ್ಮ ಆರೈಕೆ ತಂಡಕ್ಕೆ ಕಳುಹಿಸಲಾಗಿದೆ.",
    careTeamOfflineAiOffNotice: "ಎಐ ಉತ್ತರಗಳು ಆಫ್ ಆಗಿವೆ, ಆದ್ದರಿಂದ ಇದು ಸಾಮಾನ್ಯ ಮಾರ್ಗದರ್ಶನವಾಗಿದೆ.",
    careTeamRejectedNotice:
      "[REVIEW] ಒಬ್ಬ ವೈದ್ಯರು ಈ ಉತ್ತರವನ್ನು ಪರಿಶೀಲಿಸಿದ್ದಾರೆ ಮತ್ತು ದೃಢೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಆರೈಕೆ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.",
    emergencyTitle: "ತುರ್ತು ವೈದ್ಯಕೀಯ ಮಾರ್ಗದರ್ಶನ",
    emergencySubtitle: "ತಕ್ಷಣದ ವೈದ್ಯಕೀಯ ಕ್ರಮದ ಅಗತ್ಯವಿರಬಹುದು",
    emergencyCallAction: "ಕರೆ ಮಾಡಿ",

    rateLimitError:
      "ನೀವು ಕಡಿಮೆ ಸಮಯದಲ್ಲಿ ಹಲವು ಪ್ರಶ್ನೆಗಳನ್ನು ಕೇಳಿದ್ದೀರಿ. ದಯವಿಟ್ಟು ಸ್ವಲ್ಪ ಸಮಯ ಕಾಯಿರಿ.",
    genericError:
      "ಸಹಾಯಕ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಮರುಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ನಿಮ್ಮ ಆರೈಕೆ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ.",
    inputPlaceholder: "ಆಹಾರ ಅಥವಾ ನಿಮ್ಮ ಆರೈಕೆ ಯೋಜನೆಯ ಬಗ್ಗೆ ಕೇಳಿ…",
    sendButtonLabel: "ಪ್ರಶ್ನೆ ಕಳುಹಿಸಿ",
    assistantLoading: "ಸಹಾಯಕ ಯೋಚಿಸುತ್ತಿದ್ದಾರೆ…",
    charCounterLabel: "ಅಕ್ಷರಗಳು",
  },
};

export function getAssistantStrings(lang?: string): AssistantStrings {
  const resolved = resolveLanguage(lang);
  return stringsByLanguage[resolved] || stringsByLanguage.en;
}
