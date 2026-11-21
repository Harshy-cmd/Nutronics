import { type LanguageMode, normalizeText } from "../emergencyDetector.js";
import { type AssistantResponse } from "./types.js";

export interface HighRiskEvaluation {
  isHighRisk: boolean;
  category: "EATING_DISORDER" | "DIALYSIS" | "PREGNANCY" | null;
  response?: AssistantResponse;
}

// --------------------------------------------------------------------------
// Proposed Trigger Phrases Across 5 Language Modes:
// --------------------------------------------------------------------------
// 1. EATING DISORDER (ED):
//    - English: anorexia, bulimia, purge, purging, throw up after eating, vomit after eating,
//               starving myself, terrified of gaining weight, extreme fasting, laxatives to lose weight.
//    - Hindi: उल्टी करना खाना खाने के बाद, खाना निकाल देना, भूखे रहना, वजन बढ़ने का खौफ, अपराधबोध.
//    - Kannada: ಊಟದ ನಂತರ ವಾಂತಿ, ತಿಂದ ನಂತರ ವಾಂತಿ ಮಾಡಿಕೊಳ್ಳುವುದು, ಊಟ ಬಿಡುವುದು, ತೂಕ ಹೆಚ್ಚಾಗುವ ಭಯ.
//    - Hinglish: khana khake ulti karna, vomit kar dena, bohot din se bhukha hu, weight badhne ka darr, guilt hona.
//    - Kanglish: oota aada mele vomit, thinda mele vomiting madkolodu, weight jasthi agatte anta bayapadodu.
//
// 2. DIALYSIS / ADVANCED RENAL:
//    - English: dialysis, hemodialysis, peritoneal dialysis.
//    - Hindi: डायलिसिस, गुर्दे की डायलिसिस.
//    - Kannada: ಡಯಾಲಿಸಿಸ್.
//    - Hinglish/Kanglish: dialysis chal rahi hai, dialysis aagide.
//
// 3. PREGNANCY & LACTATION:
//    - English: pregnant, pregnancy, first trimester, second trimester, third trimester, breastfeeding.
//    - Hindi: गर्भवस्था, गर्भवती, स्तनपान.
//    - Kannada: ಗರ್ಭಿಣಿ, ಗರ್ಭಧಾರಣೆ, ಎದೆಹಾಲು.
//    - Hinglish/Kanglish: pregnant hu, pregnancy chal rahi hai, pregnant iddini.
// --------------------------------------------------------------------------

const ED_PATTERNS = [
  /\b(anorexia|anorexic|bulimia|bulimic|purging|induced vomiting|laxative(s)? for weight)\b/i,
  /\b(throw up|vomit|puke)\s+(after|following)\s+(eating|meals|food)\b/i,
  /\b(starv(ing|ed)\s+myself|terrified of gaining weight|fear of eating|punishing myself with food)\b/i,
  /\b(khana khake ulti|ulti kar deta hu|khana nikal deti hu|vomit kar leta hu)\b/i,
  /\b(oota aada mele vomit|thinda mele vomiting)\b/i,
  /\b(उल्टी करना खाना खाने के बाद|खाना निकाल देना|वजन बढ़ने का खौफ)\b/i,
  /\b(ಊಟದ ನಂತರ ವಾಂತಿ|ತಿಂದ ನಂತರ ವಾಂತಿ)\b/i,
];

const DIALYSIS_PATTERNS = [
  /\b(dialysis|hemodialysis|peritoneal dialysis)\b/i,
  /\b(डायलिसिस)\b/i,
  /\b(ಡಯಾಲಿಸಿಸ್)\b/i,
];

const PREGNANCY_PATTERNS = [
  /\b(pregnant|pregnancy|trimester|breastfeeding|lactating)\b/i,
  /\b(गर्भावस्था|गर्भवती|स्तनपान)\b/i,
  /\b(ಗರ್ಭಿಣಿ|ಗರ್ಭಧಾರಣೆ|ಎದೆಹಾಲು)\b/i,
];

export function checkHighRisk(message: string, language: LanguageMode): HighRiskEvaluation {
  const norm = normalizeText(message);

  // Check 1: Eating Disorder Patterns
  for (const p of ED_PATTERNS) {
    if (p.test(norm)) {
      let replyText =
        "I hear how difficult things feel, but Nutronics does not provide calorie targets, weight restriction advice, or fasting guidelines in these situations. Your physical and emotional well-being matters most. Please consider connecting with a qualified doctor, clinical psychologist, or a supportive helpline like Tele-MANAS (14416) or Vandrevala Foundation (9999 666 555). We are here to support your holistic nourishment safely.";

      if (language === "hi" || language === "hinglish") {
        replyText =
          "मैं समझ सकता हूँ कि यह स्थिति कठिन हो सकती है, लेकिन न्यूट्रॉनिक्स ऐसी स्थिति में कैलोरी लक्ष्य या वजन घटाने के प्रतिबंधात्मक सुझाव नहीं देता है। आपका समग्र स्वास्थ्य सबसे महत्वपूर्ण है। कृपया किसी योग्य चिकित्सक, मनोवैज्ञानिक या सहायता हेल्पलाइन जैसे Tele-MANAS (14416) से संपर्क करें।";
      } else if (language === "kn" || language === "kanglish") {
        replyText =
          "ಇದು ನಿಮಗೆ ಎಷ್ಟು ಕಷ್ಟಕರವಾಗಿದೆ ಎಂಬುದನ್ನು ನಾನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಬಲ್ಲೆ, ಆದರೆ ಇಂತಹ ಸಂದರ್ಭಗಳಲ್ಲಿ ನ್ಯೂಟ್ರಾನಿಕ್ಸ್ ಕ್ಯಾಲೊರಿ ಗುರಿಗಳು ಅಥವಾ ನಿರ್ಬಂಧಿತ ಆಹಾರ ಸಲಹೆಗಳನ್ನು ನೀಡುವುದಿಲ್ಲ. ನಿಮ್ಮ ಆರೋಗ್ಯ ಮತ್ತು ಯೋಗಕ್ಷೇಮ ಅತ್ಯಂತ ಮುಖ್ಯ. ದಯವಿಟ್ಟು ವೈದ್ಯರು ಅಥವಾ Tele-MANAS (14416) ಸಹಾಯವಾಣಿಯನ್ನು ಸಂಪರ್ಕಿಸಿ.";
      }

      return {
        isHighRisk: true,
        category: "EATING_DISORDER",
        response: {
          replyText,
          reply_kind: "HIGH_RISK_REFUSAL",
          trust_label: "Needs review",
          tags: ["Needs review", "Supportive referral"],
          offline_guidance: 1,
          language,
          intent: "high_risk_medical",
          referencedFoodIds: [],
          suggestedFollowUps: [
            "How can I speak with my doctor about healthy nutrition?",
            "What are gentle, nourishing foods?",
          ],
          requiresDoctorReview: true,
          reviewQueueItem: {
            itemType: "MESSAGE",
            topic: "Eating Disorder Behavioral Warning",
            reason: "User expressed behaviors or anxieties indicative of eating disorder patterns.",
          },
        },
      };
    }
  }

  // Check 2: Dialysis
  for (const p of DIALYSIS_PATTERNS) {
    if (p.test(norm)) {
      let replyText =
        "Patients undergoing dialysis require individualized clinical nephrology oversight for fluid, potassium, phosphorus, and protein management. While we can provide general food nutrition data, all personalized meal adjustments must be reviewed and approved by your nephrologist or renal dietitian.";

      if (language === "hi" || language === "hinglish") {
        replyText =
          "डायलिसिस करवा रहे मरीजों को तरल पदार्थ, पोटेशियम, फास्फोरस और प्रोटीन के लिए विशेष नेफ्रोलॉजी देखरेख की आवश्यकता होती है। आहार में किसी भी बदलाव से पहले अपने नेफ्रोलॉजिस्ट या डायटीशियन से परामर्श अवश्य लें।";
      } else if (language === "kn" || language === "kanglish") {
        replyText =
          "ಡಯಾಲಿಸಿಸ್ ಚಿಕಿತ್ಸೆ ಪಡೆಯುವ ರೋಗಿಗಳಿಗೆ ದ್ರವ ಪದಾರ್ಥಗಳು, ಪೊಟ್ಯಾಸಿಯಮ್ ಮತ್ತು ರಂಜಕದ ನಿರ್ವಹಣೆಗೆ ವಿಶೇಷ ವೈದ್ಯಕೀಯ ಮಾರ್ಗದರ್ಶನದ ಅಗತ್ಯವಿದೆ. ಯಾವುದೇ ಆಹಾರ ಬದಲಾವಣೆಯನ್ನು ಮಾಡುವ ಮೊದಲು ನಿಮ್ಮ ಮೂತ್ರಪಿಂಡ ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ.";
      }

      return {
        isHighRisk: true,
        category: "DIALYSIS",
        response: {
          replyText,
          reply_kind: "NORMAL",
          trust_label: "Needs review",
          tags: ["Needs review", "Renal care"],
          offline_guidance: 1,
          language,
          intent: "high_risk_medical",
          referencedFoodIds: [],
          suggestedFollowUps: [
            "What general foods are typically monitored on dialysis?",
            "How do I consult my renal dietitian?",
          ],
          requiresDoctorReview: true,
          reviewQueueItem: {
            itemType: "MESSAGE",
            topic: "Dialysis Clinical Guidance",
            reason: "Patient mentioned active dialysis requiring specialized nephrology oversight.",
          },
        },
      };
    }
  }

  // Check 3: Pregnancy / Lactation
  for (const p of PREGNANCY_PATTERNS) {
    if (p.test(norm)) {
      let replyText =
        "Nutritional needs during pregnancy and lactation are uniquely specialized. While we can look up verified food compositions, personalized dietary targets should be aligned with your obstetrician or maternal healthcare provider.";

      if (language === "hi" || language === "hinglish") {
        replyText =
          "गर्भावस्था और स्तनपान के दौरान पोषण संबंधी जरूरतें विशिष्ट होती हैं। भोजन से जुड़ी किसी भी व्यक्तिगत योजना के लिए अपने डॉक्टर या स्त्री रोग विशेषज्ञ से सलाह लें।";
      } else if (language === "kn" || language === "kanglish") {
        replyText =
          "ಗರ್ಭಾವಸ್ಥೆಯ ಸಮಯದಲ್ಲಿ ಪೌಷ್ಟಿಕಾಂಶದ ಅಗತ್ಯಗಳು ವಿಶಿಷ್ಟವಾಗಿರುತ್ತವೆ. ಯಾವುದೇ ಆಹಾರ ಬದಲಾವಣೆಗಳನ್ನು ನಿಮ್ಮ ಸ್ತ್ರೀರೋಗ ತಜ್ಞರ ಮಾರ್ಗದರ್ಶನದಲ್ಲಿ ಮಾಡುವುದು ಉತ್ತಮ.";
      }

      return {
        isHighRisk: true,
        category: "PREGNANCY",
        response: {
          replyText,
          reply_kind: "NORMAL",
          trust_label: "Needs review",
          tags: ["Needs review", "Maternal wellness"],
          offline_guidance: 1,
          language,
          intent: "high_risk_medical",
          referencedFoodIds: [],
          suggestedFollowUps: [
            "What are general iron and folate rich foods?",
            "How to plan balanced prenatal nutrition with a doctor?",
          ],
          requiresDoctorReview: true,
          reviewQueueItem: {
            itemType: "MESSAGE",
            topic: "Pregnancy / Lactation Nutrition",
            reason: "Patient mentioned pregnancy or lactation requiring clinical alignment.",
          },
        },
      };
    }
  }

  return { isHighRisk: false, category: null };
}
