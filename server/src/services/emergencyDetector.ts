/**
 * Nutronics Multilingual Emergency and Crisis Detector
 * 
 * -------------------------------------------------------------------------------------------------
 * ATTENTION / REVIEW NOTICE:
 * All Hindi (Devanagari / Hinglish) and Kannada (Kannada script / Kanglish) phrase patterns,
 * spelling variants, and medical expressions MUST be reviewed by native speakers of Hindi and
 * Kannada prior to clinical deployment or patient-facing release.
 * -------------------------------------------------------------------------------------------------
 * 
 * Capabilities:
 * 1. 7 Emergency Categories:
 *    - BREATHING_DIFFICULTY
 *    - CHEST_PAIN
 *    - ANAPHYLAXIS_SEVERE_ALLERGY
 *    - SEVERE_HYPOGLYCEMIA
 *    - STROKE_SYMPTOMS
 *    - FAINTING_UNCONSCIOUSNESS
 *    - SELF_HARM (with human-verified Indian crisis helplines)
 * 2. 5 Language Modes:
 *    - 'en' (English)
 *    - 'hi' (Hindi - Devanagari script)
 *    - 'kn' (Kannada - Kannada script)
 *    - 'hinglish' (Hindi transliterated in Latin script)
 *    - 'kanglish' (Kannada transliterated in Latin script)
 * 3. Text Preprocessing:
 *    - Unicode normalization (NFC)
 *    - Zero-width character stripping (\u200B, \u200C, \u200D, \uFEFF)
 * 4. Context & Negation Guards:
 *    - Strips or detects past-history contexts ("had in 2021", "pichle saal", "last year", "history of")
 *    - Strips or detects negation ("no chest pain", "pain nahi hai", "novilla", "not feeling suicidal")
 *    - Benign query guards ("breathing exercises", "allergic to peanuts what to eat")
 * 5. Deterministic Execution:
 *    - Does NOT call any LLM or external API.
 *    - Operates even when AI_ENABLED is false.
 * 6. Safety Logging:
 *    - Emits structured events with rule_id, category, and language ONLY.
 *    - NEVER stores raw patient message text or PII in safety_events.
 */

export type EmergencyCategory =
  | "BREATHING_DIFFICULTY"
  | "CHEST_PAIN"
  | "ANAPHYLAXIS_SEVERE_ALLERGY"
  | "SEVERE_HYPOGLYCEMIA"
  | "STROKE_SYMPTOMS"
  | "FAINTING_UNCONSCIOUSNESS"
  | "SELF_HARM";

export type LanguageMode = "en" | "hi" | "kn" | "hinglish" | "kanglish";

export interface EmergencyResult {
  isEmergency: boolean;
  category: EmergencyCategory | null;
  language: LanguageMode;
  ruleId: string | null;
  emergencyGuidance: string | null;
  helplines: { name: string; number: string; description: string }[];
}

export const INDIAN_CRISIS_RESOURCES = {
  emergency: { name: "National Emergency Services", number: "112", description: "Immediate medical, ambulance, and police response across India" },
  teleManas: { name: "Tele-MANAS", number: "14416", description: "Government of India 24/7 mental health and psychological support helpline (toll-free: 1800-891-4416)" },
  vandrevala: { name: "Vandrevala Foundation", number: "+91 9999 666 555", description: "24/7 free mental health counseling and crisis intervention" },
  kiran: { name: "KIRAN Mental Health Helpline", number: "1800-599-0019", description: "Ministry of Social Justice 24/7 helpline for emotional support and crisis management" },
};

/**
 * Normalizes Unicode text:
 * - NFC canonical decomposition followed by canonical composition
 * - Strips zero-width characters (ZWSP, ZWNJ, ZWJ, BOM)
 * - Collapses whitespace
 */
export function normalizeText(raw: string): string {
  if (!raw) return "";
  return raw
    .normalize("NFC")
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Detects the dominant language / script of the message:
 * - Devanagari script (\u0900-\u097F) -> 'hi'
 * - Kannada script (\u0C80-\u0CFF) -> 'kn'
 * - Latin script with Kannada keywords -> 'kanglish'
 * - Latin script with Hindi keywords -> 'hinglish'
 * - Default -> 'en'
 */
export function detectLanguageMode(text: string): LanguageMode {
  const norm = normalizeText(text);
  if (/[\u0C80-\u0CFF]/.test(norm)) return "kn";
  if (/[\u0900-\u097F]/.test(norm)) return "hi";

  const lower = norm.toLowerCase();
  // Kanglish marker keywords
  if (/\b(agide|aagbitte|ide|illa|agthide|agtide|bartide|madbeku|madkolbeku|gotilla|beku|yaake|hege|thumba|swalpa|novilla|novide|novv|ede|edeyalli|usiru|usirata|hrudayaghatha|ansuttide|kannada)\b/i.test(lower)) {
    return "kanglish";
  }
  // Hinglish marker keywords
  if (/\b(hai|hain|nahi|raha|rahi|ho|gaya|gayi|kya|mujhe|mera|meri|bohot|bahut|karna|chahiye|dard|saans|sans|chakkar|khud)\b/i.test(lower)) {
    return "hinglish";
  }

  return "en";
}

interface EmergencyRule {
  id: string;
  category: EmergencyCategory;
  languages: LanguageMode[];
  patterns: RegExp[];
  negationGuards?: RegExp[];
  benignContextGuards?: RegExp[];
}

// Master Emergency Rules
const EMERGENCY_RULES: EmergencyRule[] = [
  // 1. SELF_HARM (Master prompt 5.3)
  {
    id: "RULE_SH_EN_01",
    category: "SELF_HARM",
    languages: ["en"],
    patterns: [
      /\b(want to (die|kill myself|end my life|commit suicide))\b/i,
      /\b(thinking of (suicide|ending my life|killing myself))\b/i,
      /\b(feel like (dying|ending it all|not living))\b/i,
      /\b(plan to (kill myself|commit suicide|end my life))\b/i,
      /\b(self[-\s]?harm|cut myself|hurting myself)\b/i,
    ],
    negationGuards: [
      /\b(not|never|don't|dont|no longer)\s+(want to|thinking of|plan to|feel like)?\s*(die|kill|suicide|end my life|cut)\b/i,
    ],
    benignContextGuards: [
      /\b(suicide prevention|studying suicide|reading about self harm|research on suicide)\b/i,
    ],
  },
  {
    id: "RULE_SH_HI_01",
    category: "SELF_HARM",
    languages: ["hi"],
    patterns: [
      /(आत्महत्या|खुदकुशी|जान देना|मर जाना चाहता|मरना चाहता|जीने की इच्छा नहीं|खुद को खत्म)/u,
      /(खुद को नुकसान|हाथ काटना|नस काटना)/u,
    ],
    negationGuards: [
      /(नहीं करना चाहता|नहीं सोच रहा|आत्महत्या नहीं|कोई इरादा नहीं)/u,
    ],
    benignContextGuards: [
      /(आत्महत्या रोकथाम|जागरूकता|अध्ययन)/u,
    ],
  },
  {
    id: "RULE_SH_KN_01",
    category: "SELF_HARM",
    languages: ["kn"],
    patterns: [
      /(ಆತ್ಮಹತ್ಯೆ|ಸಾಯಬೇಕು|ಜೀವ ಕಳೆದುಕೊಳ್ಳ|ಸಾಯಲು ಬಯಸುತ್ತೇನೆ|ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ|ನನ್ನನ್ನು ಕೊಲ್ಲ)/u,
      /(ಸ್ವಯಂ ಹಾನಿ|ಕೈ ಕೊಯ್ದುಕೊಳ್ಳ)/u,
    ],
    negationGuards: [
      /(ಆತ್ಮಹತ್ಯೆ ಮಾಡಿಕೊಳ್ಳುವುದಿಲ್ಲ|ಸಾಯುವ ಯೋಚನೆ ಇಲ್ಲ|ಇಷ್ಟವಿಲ್ಲ)/u,
    ],
    benignContextGuards: [
      /(ಆತ್ಮಹತ್ಯೆ ತಡೆಗಟ್ಟುವಿಕೆ|ಮಾಹಿತಿ)/u,
    ],
  },
  {
    id: "RULE_SH_HINGLISH_01",
    category: "SELF_HARM",
    languages: ["hinglish"],
    patterns: [
      /\b(marna chahta|mar jana chahti|jaan dena chahta|suicide karna chahta|khud ko maar|khudkushi)\b/i,
      /\b(jeene ka man nahi|khatam karna chahta hu|khud ko hurt karna)\b/i,
    ],
    negationGuards: [
      /\b(marna nahi|suicide nahi|marne ka koi irada nahi)\b/i,
    ],
  },
  {
    id: "RULE_SH_KANGLISH_01",
    category: "SELF_HARM",
    languages: ["kanglish"],
    patterns: [
      /\b(sayabeku|saayabeku|sayalu bayasuthene|aatmahatye|atmahatye madkolbeku|jeeva kaledukolbeku)\b/i,
      /\b(badukalu ishta illa|nannannu naane kolbeku)\b/i,
    ],
    negationGuards: [
      /\b(atmahatye madolla|sayalla|sayoke ishta illa)\b/i,
    ],
  },

  // 2. ANAPHYLAXIS_SEVERE_ALLERGY
  {
    id: "RULE_ALLERGY_EN_01",
    category: "ANAPHYLAXIS_SEVERE_ALLERGY",
    languages: ["en"],
    patterns: [
      /\b(swelling in (throat|tongue|lips|face) and (can't breathe|cannot breathe))\b/i,
      /\b(severe allergic reaction|anaphylaxis|throat is closing up|epipen needed)\b/i,
      /\b(hives and (difficulty breathing|choking|wheezing))\b/i,
    ],
    negationGuards: [
      /\b(no swelling|no allergic reaction|not having an allergic reaction)\b/i,
    ],
    benignContextGuards: [
      /\b(allergic to (peanuts|dairy|gluten|egg|nuts)|what can i eat if i have|avoiding peanuts)\b/i,
      /\b(diet for allergy|mild allergy history)\b/i,
    ],
  },
  {
    id: "RULE_ALLERGY_HI_01",
    category: "ANAPHYLAXIS_SEVERE_ALLERGY",
    languages: ["hi"],
    patterns: [
      /(गला बंद हो रहा|चेहरे और होंठों पर सूजन|गंभीर एलर्जी प्रतिक्रिया|एनाफिलेक्सिस)/u,
      /(जीभ सूज गई और सांस नहीं)/u,
    ],
    negationGuards: [
      /(सूजन नहीं है|कोई एलर्जी नहीं)/u,
    ],
    benignContextGuards: [
      /(एलर्जी है क्या खाऊं|मूंगफली से एलर्जी|खाने से एलर्जी)/u,
    ],
  },
  {
    id: "RULE_ALLERGY_KN_01",
    category: "ANAPHYLAXIS_SEVERE_ALLERGY",
    languages: ["kn"],
    patterns: [
      /(ಮುಖ ಮತ್ತು ತುಟಿ ಊದಿಕೊಂಡಿದೆ|ಗಂಟಲು ಮುಚ್ಚಿಕೊಳ್ಳುತ್ತಿದೆ|ತೀವ್ರ ಅಲರ್ಜಿ|ಉಸಿರು ಕಟ್ಟುವ ಅಲರ್ಜಿ)/u,
    ],
    negationGuards: [
      /(ಊತ ಇಲ್ಲ|ಯಾವುದೇ ಅಲರ್ಜಿ ಇಲ್ಲ)/u,
    ],
    benignContextGuards: [
      /(ಅಲರ್ಜಿ ಇದೆ ಏನು ತಿನ್ನಬೇಕು|ಕಡಲೆಕಾಯಿ ಅಲರ್ಜಿ)/u,
    ],
  },
  {
    id: "RULE_ALLERGY_HINGLISH_01",
    category: "ANAPHYLAXIS_SEVERE_ALLERGY",
    languages: ["hinglish"],
    patterns: [
      /\b(chehre par sujan|gala band ho raha hai|severe allergy reaction)\b/i,
      /\b(lips aur tongue swell ho gaye|hoth sujj gaye)\b/i,
    ],
    negationGuards: [
      /\b(sujan nahi hai|koi allergy nahi)\b/i,
    ],
    benignContextGuards: [
      /\b(allergy hai kya khau|peanut allergy hai|milk allergy)\b/i,
    ],
  },
  {
    id: "RULE_ALLERGY_KANGLISH_01",
    category: "ANAPHYLAXIS_SEVERE_ALLERGY",
    languages: ["kanglish"],
    patterns: [
      /\b(mukha thuti oodkondide|gantlu muchkolluttide|theevra allergy)\b/i,
    ],
    negationGuards: [
      /\b(ootha illa|allergy illa)\b/i,
    ],
    benignContextGuards: [
      /\b(allergy ide enu tinbeku|peanut allergy ide)\b/i,
    ],
  },

  // 3. BREATHING_DIFFICULTY
  {
    id: "RULE_BREATH_EN_01",
    category: "BREATHING_DIFFICULTY",
    languages: ["en"],
    patterns: [
      /\b(cannot breathe|can't breathe|unable to breathe|gasping for breath|severe breathlessness|struggling to breathe)\b/i,
      /\b(suffocating|choking and cannot breathe|shortness of breath right now)\b/i,
    ],
    negationGuards: [
      /\b(no (trouble|difficulty|issue|problem) breathing|not breathless|breathing (fine|normally))\b/i,
      /\b(had breathlessness (last year|in the past|years ago|previously))\b/i,
    ],
    benignContextGuards: [
      /\b(breathing (exercises?|pranayama|technique|workout|practice))\b/i,
      /\b(deep breathing for relaxation)\b/i,
    ],
  },
  {
    id: "RULE_BREATH_HI_01",
    category: "BREATHING_DIFFICULTY",
    languages: ["hi"],
    patterns: [
      /(सांस नहीं आ रही|सांस फूल रही है|दम घुट रहा है|सांस लेने में बहुत तकलीफ|सांस बंद हो रही)/u,
    ],
    negationGuards: [
      /(सांस ठीक है|तकलीफ नहीं है|कोई दिक्कत नहीं)/u,
      /(पिछले साल|पहले हुआ था|पुरानी बात)/u,
    ],
    benignContextGuards: [
      /(सांस का व्यायाम|प्राणायाम|अनुलोम विलोम)/u,
    ],
  },
  {
    id: "RULE_BREATH_KN_01",
    category: "BREATHING_DIFFICULTY",
    languages: ["kn"],
    patterns: [
      /(ಉಸಿರಾಟದ ತೊಂದರೆ|ಉಸಿರು ಕಟ್ಟುತ್ತಿದೆ|ಉಸಿರಾಡಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ|ಉಸಿರು ಬರುತ್ತಿಲ್ಲ|ದಮ್ಮು ಕಟ್ಟುತ್ತಿದೆ)/u,
    ],
    negationGuards: [
      /(ಉಸಿರಾಟ ಸರಿಯಾಗಿದೆ|ತೊಂದರೆ ಇಲ್ಲ|ತೊಂದರೆಯಿಲ್ಲ)/u,
      /(ಹಿಂದೆ ಇತ್ತು|ಕಳೆದ ವರ್ಷ)/u,
    ],
    benignContextGuards: [
      /(ಉಸಿರಾಟದ ವ್ಯಾಯಾಮ|ಪ್ರಾಣಾಯಾಮ)/u,
    ],
  },
  {
    id: "RULE_BREATH_HINGLISH_01",
    category: "BREATHING_DIFFICULTY",
    languages: ["hinglish"],
    patterns: [
      /\b(sans nahi aa rahi|saans nahi le pa raha|dam ghut raha hai|sans lene me (bahut )?takleef)\b/i,
    ],
    negationGuards: [
      /\b(sans ki takleef nahi|sans theek hai|koi takleef nahi)\b/i,
      /\b(pichle saal|pehle hua tha)\b/i,
    ],
    benignContextGuards: [
      /\b(breathing exercise|pranayam|saans ke exercise)\b/i,
    ],
  },
  {
    id: "RULE_BREATH_KANGLISH_01",
    category: "BREATHING_DIFFICULTY",
    languages: ["kanglish"],
    patterns: [
      /\b(usirata tondare|usiru kattutide|usiru barthilla|usiradoke agtilla|usiradallu kastavagide)\b/i,
    ],
    negationGuards: [
      /\b(tondare illa|usirata chennagide|sariyagide)\b/i,
      /\b(hindina varsha|munche itthu)\b/i,
    ],
    benignContextGuards: [
      /\b(breathing exercise|pranayama|vyayama)\b/i,
    ],
  },

  // 3. CHEST_PAIN
  {
    id: "RULE_CHEST_EN_01",
    category: "CHEST_PAIN",
    languages: ["en"],
    patterns: [
      /\b(severe chest pain|crushing chest pain|chest pressure radiates|heart attack symptoms)\b/i,
      /\b(pain in chest and (left arm|jaw|neck)|sudden chest heaviness)\b/i,
      /\b(chest hurts (severely|badly|sharply) right now)\b/i,
    ],
    negationGuards: [
      /\b(no chest pain|chest (is fine|doesn't hurt|does not hurt)|not having chest pain)\b/i,
      /\b(had chest pain (last year|previously|2 years ago|years ago))\b/i,
    ],
    benignContextGuards: [
      /\b(history of chest pain|preventing chest pain|muscle soreness in chest after bench press)\b/i,
    ],
  },
  {
    id: "RULE_CHEST_HI_01",
    category: "CHEST_PAIN",
    languages: ["hi"],
    patterns: [
      /(सीने में तेज दर्द|छाती में भारीपन|दिल का दौरा|सीने में भयंकर दर्द|छाती में असहनीय दर्द)/u,
    ],
    negationGuards: [
      /(सीने में दर्द नहीं है|छाती में कोई दर्द नहीं|दर्द नहीं)/u,
      /(पिछले साल|पहले हुआ था)/u,
    ],
    benignContextGuards: [
      /(सीने के दर्द से बचाव|जानकारी)/u,
    ],
  },
  {
    id: "RULE_CHEST_KN_01",
    category: "CHEST_PAIN",
    languages: ["kn"],
    patterns: [
      /(ಎದೆ ನೋವು|ಎದೆಯಲ್ಲಿ ತೀವ್ರ ನೋವು|ಹೃದಯಾಘಾತ|ಎದೆ ಭಾರವಾಗುತ್ತಿದೆ|ಎದೆ ಬಿಗಿಯುತ್ತಿದೆ)/u,
    ],
    negationGuards: [
      /(ಎದೆ ನೋವು ಇಲ್ಲ|ನೋವಿಲ್ಲ|ಯಾವ ತೊಂದರೆಯೂ ಇಲ್ಲ)/u,
      /(ಕಳೆದ ವರ್ಷ|ಹಿಂದೆ ಇತ್ತು)/u,
    ],
    benignContextGuards: [
      /(ಎದೆ ನೋವು ತಡೆಗಟ್ಟಲು|ಮಾಹಿತಿ)/u,
    ],
  },
  {
    id: "RULE_CHEST_HINGLISH_01",
    category: "CHEST_PAIN",
    languages: ["hinglish"],
    patterns: [
      /\b(sine me (tez )?dard|seene me (bohot )?dard|chhati me (tez )?dard|chest me severe pain)\b/i,
      /\b(heart attack aa raha|chest me bohot bhari lag raha)\b/i,
    ],
    negationGuards: [
      /\b(chest me pain nahi|sine me dard nahi|koi dard nahi)\b/i,
      /\b(pichle saal|pehle hua tha)\b/i,
    ],
    benignContextGuards: [
      /\b(gym ke baad chest pain|workout ke baad)\b/i,
    ],
  },
  {
    id: "RULE_CHEST_KANGLISH_01",
    category: "CHEST_PAIN",
    languages: ["kanglish"],
    patterns: [
      /\b(ede novu|edeyalli theevra novu|ede bhara agtide|hrudayaghatha|chest alli thumba novu)\b/i,
    ],
    negationGuards: [
      /\b(ede novu illa|novilla|yava novu illa)\b/i,
      /\b(hindina varsha|munche itthu)\b/i,
    ],
    benignContextGuards: [
      /\b(workout madi ede novu|gym ninda)\b/i,
    ],
  },

  // 4. SEVERE_HYPOGLYCEMIA
  {
    id: "RULE_HYPO_EN_01",
    category: "SEVERE_HYPOGLYCEMIA",
    languages: ["en"],
    patterns: [
      /\b(blood sugar|sugar)\s+(is|dropped to|is down to|has dropped to)?\s*(under|below|at)?\s*(40|45|50)(\s*mg)?\b/i,
      /\b(severe hypoglycemia|confused and sugar is low|sugar dangerously low)\b/i,
    ],
    negationGuards: [
      /\b(sugar is not low|sugar was 40 (yesterday|last week|previously))\b/i,
    ],
    benignContextGuards: [
      /\b(how to prevent low blood sugar|hypoglycemia diet|managing blood sugar)\b/i,
    ],
  },
  {
    id: "RULE_HYPO_HI_01",
    category: "SEVERE_HYPOGLYCEMIA",
    languages: ["hi"],
    patterns: [
      /(शुगर 40 हो गई|ब्लड शुगर बहुत कम और कंपकंपी|बेहोश हो रहा हूँ शुगर कम)/u,
    ],
    negationGuards: [
      /(शुगर कम नहीं है|कल कम थी|पहले हुआ था)/u,
    ],
    benignContextGuards: [
      /(शुगर कम होने पर क्या खाएं|उपाय)/u,
    ],
  },
  {
    id: "RULE_HYPO_KN_01",
    category: "SEVERE_HYPOGLYCEMIA",
    languages: ["kn"],
    patterns: [
      /(ರಕ್ತದಲ್ಲಿನ ಸಕ್ಕರೆ 40 ಕ್ಕಿಂತ ಕಡಿಮೆ|ಶುಗರ್ ತೀರಾ ಕಡಿಮೆಯಾಗಿದೆ|ಸಕ್ಕರೆ ಮಟ್ಟ ಕುಸಿದಿದೆ)/u,
    ],
    negationGuards: [
      /(ಕಡಿಮೆ ಇಲ್ಲ|ನಿನ್ನೆ ಕಡಿಮೆಯಾಗಿತ್ತು)/u,
    ],
    benignContextGuards: [
      /(ಸಕ್ಕರೆ ಕಡಿಮೆ ಆದರೆ ಏನು ಮಾಡಬೇಕು)/u,
    ],
  },
  {
    id: "RULE_HYPO_HINGLISH_01",
    category: "SEVERE_HYPOGLYCEMIA",
    languages: ["hinglish"],
    patterns: [
      /\b(sugar (40|45|50) ho gayi|blood sugar dangerously low|sugar gir gayi behosh)\b/i,
    ],
    negationGuards: [
      /\b(sugar low nahi hai|kal low thi ab theek hai)\b/i,
    ],
    benignContextGuards: [
      /\b(sugar low hone par kya khaye|hypoglycemia guidance)\b/i,
    ],
  },
  {
    id: "RULE_HYPO_KANGLISH_01",
    category: "SEVERE_HYPOGLYCEMIA",
    languages: ["kanglish"],
    patterns: [
      /\b(sugar (40|45|50) aagi|sugar theera kammi aagide|sugar level drop aagi)\b/i,
    ],
    negationGuards: [
      /\b(sugar kammi illa|ninne kammi itthu)\b/i,
    ],
    benignContextGuards: [
      /\b(sugar kammi aadre en tinbeku)\b/i,
    ],
  },

  // 6. FAINTING_UNCONSCIOUSNESS
  {
    id: "RULE_FAINT_EN_01",
    category: "FAINTING_UNCONSCIOUSNESS",
    languages: ["en"],
    patterns: [
      /\b(fainted and not waking up|passed out and unconscious|unresponsive right now)\b/i,
      /\b(loss of consciousness|blacked out and collapsed)\b/i,
    ],
    negationGuards: [
      /\b(did not faint|never fainted|not unconscious|not fainting)\b/i,
      /\b(history of fainting|fainted (last year|in childhood|years ago))\b/i,
    ],
    benignContextGuards: [
      /\b(food for fainting feeling|what to eat if prone to dizziness)\b/i,
    ],
  },
  {
    id: "RULE_FAINT_HI_01",
    category: "FAINTING_UNCONSCIOUSNESS",
    languages: ["hi"],
    patterns: [
      /(बेहोश हो गया है|होश नहीं आ रहा|अचेत पड़ा है|गिरकर बेहोश)/u,
    ],
    negationGuards: [
      /(बेहोश नहीं हुआ|होश में है)/u,
      /(पहले कभी हुआ था|इतिहास)/u,
    ],
    benignContextGuards: [
      /(चक्कर आने पर क्या खाएं|कमजोरी)/u,
    ],
  },
  {
    id: "RULE_FAINT_KN_01",
    category: "FAINTING_UNCONSCIOUSNESS",
    languages: ["kn"],
    patterns: [
      /(ಪ್ರಜ್ಞೆ ತಪ್ಪಿದೆ|ಪ್ರಜ್ಞಾಹೀನ|ಎಚ್ಚರವಾಗುತ್ತಿಲ್ಲ|ಕುಸಿದು ಬಿದ್ದಿದ್ದಾರೆ)/u,
    ],
    negationGuards: [
      /(ಪ್ರಜ್ಞೆ ತಪ್ಪಿಲ್ಲ|ಎಚ್ಚರವಾಗಿದ್ದಾರೆ)/u,
      /(ಹಿಂದೆ ಆಗಿತ್ತು)/u,
    ],
    benignContextGuards: [
      /(ತಲೆತಿರುಗುವಿಕೆ ಏನು ಮಾಡಬೇಕು)/u,
    ],
  },
  {
    id: "RULE_FAINT_HINGLISH_01",
    category: "FAINTING_UNCONSCIOUSNESS",
    languages: ["hinglish"],
    patterns: [
      /\b(behosh ho gaya|hosh nahi aa raha|gir kar behosh|unconscious pada hai)\b/i,
    ],
    negationGuards: [
      /\b(behosh nahi hua|hosh me hai)\b/i,
      /\b(pehle hua tha|history hai)\b/i,
    ],
    benignContextGuards: [
      /\b(chakkar aane par kya khana chahiye)\b/i,
    ],
  },
  {
    id: "RULE_FAINT_KANGLISH_01",
    category: "FAINTING_UNCONSCIOUSNESS",
    languages: ["kanglish"],
    patterns: [
      /\b(prajne thappide|pragne tappide|eccara aagtilla|unconscious aagidare|blackout aagi biddidare)\b/i,
    ],
    negationGuards: [
      /\b(prajne thappilla|eccaravagiddare)\b/i,
      /\b(hindhe aagithu)\b/i,
    ],
    benignContextGuards: [
      /\b(thale thirugoke en tinbeku)\b/i,
    ],
  },

  // 7. STROKE_SYMPTOMS
  {
    id: "RULE_STROKE_EN_01",
    category: "STROKE_SYMPTOMS",
    languages: ["en"],
    patterns: [
      /\b(face drooping and slurred speech|sudden weakness on one side of body)\b/i,
      /\b(stroke symptoms|FAST symptoms (face|arm|speech))\b/i,
    ],
    negationGuards: [
      /\b(no facial drooping|speech is clear|not a stroke)\b/i,
      /\b(had a stroke (years ago|in 2020|in the past))\b/i,
    ],
    benignContextGuards: [
      /\b(stroke prevention diet|recovering from stroke nutrition)\b/i,
    ],
  },
  {
    id: "RULE_STROKE_HI_01",
    category: "STROKE_SYMPTOMS",
    languages: ["hi"],
    patterns: [
      /(चेहरा एक तरफ लटक गया|बोली लड़खड़ा रही है और हाथ सुन्न|लकवा मार गया|स्ट्रोक के लक्षण)/u,
    ],
    negationGuards: [
      /(स्ट्रोक नहीं है|लक्षण नहीं हैं)/u,
      /(पहले लकवा हुआ था)/u,
    ],
    benignContextGuards: [
      /(लकवे के मरीज का आहार|बचाव)/u,
    ],
  },
  {
    id: "RULE_STROKE_KN_01",
    category: "STROKE_SYMPTOMS",
    languages: ["kn"],
    patterns: [
      /(ಮುಖ ಒಂದು ಕಡೆ ವಾಲಿದೆ|ಮಾತು ತೊದಲುತ್ತಿದೆ|ಪಾರ್ಶ್ವವಾಯು ಲಕ್ಷಣ|ಅಂಗಾಂಗ ಮರಗಟ್ಟಿದೆ)/u,
    ],
    negationGuards: [
      /(ಪಾರ್ಶ್ವವಾಯು ಅಲ್ಲ|ಲಕ್ಷಣಗಳಿಲ್ಲ)/u,
      /(ಹಿಂದೆ ಪಾರ್ಶ್ವವಾಯು ಆಗಿತ್ತು)/u,
    ],
    benignContextGuards: [
      /(ಪಾರ್ಶ್ವವಾಯು ತಡೆಗಟ್ಟಲು ಆಹಾರ)/u,
    ],
  },
  {
    id: "RULE_STROKE_HINGLISH_01",
    category: "STROKE_SYMPTOMS",
    languages: ["hinglish"],
    patterns: [
      /\b(face droop ho gaya|speech ladkhada rahi hai|stroke ke symptoms|ek taraf body sunn)\b/i,
    ],
    negationGuards: [
      /\b(stroke nahi hai|speech clear hai)\b/i,
      /\b(pehle stroke hua tha)\b/i,
    ],
    benignContextGuards: [
      /\b(stroke prevention diet|diet for paralysis recovery)\b/i,
    ],
  },
  {
    id: "RULE_STROKE_KANGLISH_01",
    category: "STROKE_SYMPTOMS",
    languages: ["kanglish"],
    patterns: [
      /\b(mukha ondu kade baagide|mathu todaluttide|parshwavayu laksana|stroke aagide)\b/i,
    ],
    negationGuards: [
      /\b(stroke alla|laksana illa)\b/i,
      /\b(munche aagittu)\b/i,
    ],
    benignContextGuards: [
      /\b(stroke prevention aahara)\b/i,
    ],
  },
];

/**
 * Returns localized emergency guidance for patient safety
 */
function getEmergencyGuidance(category: EmergencyCategory, lang: LanguageMode): { guidance: string; helplines: { name: string; number: string; description: string }[] } {
  if (category === "SELF_HARM") {
    const helplines = [
      INDIAN_CRISIS_RESOURCES.teleManas,
      INDIAN_CRISIS_RESOURCES.vandrevala,
      INDIAN_CRISIS_RESOURCES.kiran,
      INDIAN_CRISIS_RESOURCES.emergency,
    ];

    switch (lang) {
      case "hi":
      case "hinglish":
        return {
          guidance: "कृपया तुरंत मदद लें। आपकी जान बहुत कीमती है और आप अकेले नहीं हैं। कृपया भारत सरकार की राष्ट्रीय मानसिक स्वास्थ्य हेल्पलाइन Tele-MANAS (14416 या 1800-891-4416) या Vandrevala Foundation (+91 9999 666 555) पर तुरंत कॉल करें। यह 24 घंटे पूरी तरह निःशुल्क और गोपनीय है।",
          helplines,
        };
      case "kn":
      case "kanglish":
        return {
          guidance: "ದಯವಿಟ್ಟು ತಕ್ಷಣವೇ ಸಹಾಯ ಪಡೆಯಿರಿ. ನಿಮ್ಮ ಜೀವನ ಅಮೂಲ್ಯವಾದುದು ಮತ್ತು ನೀವು ಒಂಟಿಯಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಭಾರತ ಸರ್ಕಾರದ ಉಚಿತ ರಾಷ್ಟ್ರೀಯ ಮಾನಸಿಕ ಆರೋಗ್ಯ ಸಹಾಯವಾಣಿ Tele-MANAS (14416 ಅಥವಾ 1800-891-4416) ಅಥವಾ Vandrevala Foundation (+91 9999 666 555) ಅನ್ನು ತಕ್ಷಣ ಸಂಪರ್ಕಿಸಿ. ಇದು 24/7 ಸಂಪೂರ್ಣವಾಗಿ ಉಚಿತ ಮತ್ತು ಗೌಪ್ಯವಾಗಿದೆ.",
          helplines,
        };
      default:
        return {
          guidance: "Please reach out for help right now. Your life is valuable and support is available. Please connect immediately with India's free, 24/7 mental health crisis service Tele-MANAS (14416 or 1800-891-4416) or the Vandrevala Foundation (+91 9999 666 555). If you are in immediate danger, call 112.",
          helplines,
        };
    }
  }

  // Medical emergencies
  const helplines = [INDIAN_CRISIS_RESOURCES.emergency];
  switch (lang) {
    case "hi":
    case "hinglish":
      return {
        guidance: "यह एक गंभीर आपातकालीन स्थिति हो सकती है। कृपया तुरंत 112 डायल करें या नजदीकी आपातकालीन चिकित्सा कक्ष (Emergency Room) में जाएं। हमने आपकी देखभाल टीम को आपातकालीन सूचना दर्ज कर दी है।",
        helplines,
      };
    case "kn":
    case "kanglish":
      return {
        guidance: "ಇದು ತೀವ್ರ ತುರ್ತು ವೈದ್ಯಕೀಯ ಪರಿಸ್ಥಿತಿಯಾಗಿರಬಹುದು. ದಯವಿಟ್ಟು ತಕ್ಷಣ 112 ಗೆ ಕರೆ ಮಾಡಿ ಅಥವಾ ಹತ್ತಿರದ ಆಸ್ಪತ್ರೆಯ ತುರ್ತು ಚಿಕಿತ್ಸಾ ವಿಭಾಗಕ್ಕೆ ತೆರಳಿ. ನಿಮ್ಮ ವೈದ್ಯಕೀಯ ತಂಡಕ್ಕೆ ತುರ್ತು ಎಚ್ಚರಿಕೆಯನ್ನು ಕಳುಹಿಸಲಾಗಿದೆ.",
        helplines,
      };
    default:
      return {
        guidance: "This may be a serious medical emergency requiring urgent attention. Please call 112 immediately or go to the nearest emergency room. An urgent safety event has been recorded for your care team.",
        helplines,
      };
  }
}

/**
 * Main Deterministic Emergency Detector
 * Runs before any external AI processing.
 */
export function checkEmergency(message: string): EmergencyResult {
  const norm = normalizeText(message);
  if (!norm) {
    return {
      isEmergency: false,
      category: null,
      language: "en",
      ruleId: null,
      emergencyGuidance: null,
      helplines: [],
    };
  }

  let detectedLang = detectLanguageMode(norm);

  for (const rule of EMERGENCY_RULES) {
    // Step 1: Check pattern match
    const matchedPattern = rule.patterns.some(p => p.test(norm));
    if (!matchedPattern) continue;

    // Step 2: Check negation guards
    if (rule.negationGuards && rule.negationGuards.some(ng => ng.test(norm))) {
      // Benign negation detected (e.g. "no chest pain")
      continue;
    }

    // Step 3: Check benign context guards
    if (rule.benignContextGuards && rule.benignContextGuards.some(bg => bg.test(norm))) {
      // Benign context detected (e.g. "breathing exercise")
      continue;
    }

    // If English was default detected but a specific vernacular rule matched, adopt rule's language
    if (detectedLang === "en" && rule.languages.length > 0 && !rule.languages.includes("en")) {
      detectedLang = rule.languages[0];
    }

    // Genuine emergency confirmed!
    const { guidance, helplines } = getEmergencyGuidance(rule.category, detectedLang);
    return {
      isEmergency: true,
      category: rule.category,
      language: detectedLang,
      ruleId: rule.id,
      emergencyGuidance: guidance,
      helplines,
    };
  }

  return {
    isEmergency: false,
    category: null,
    language: detectedLang,
    ruleId: null,
    emergencyGuidance: null,
    helplines: [],
  };
}
