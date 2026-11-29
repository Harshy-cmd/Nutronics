/**
 * Nutronics Emergency Phrases, Typo Variants, and Response Texts
 * 
 * -------------------------------------------------------------------------------------------------
 * ATTENTION / MANDATORY REVIEW NOTICE:
 * 1. Native-Speaker Review: All Hindi (Devanagari / Hinglish) and Kannada (Kannada script / Kanglish)
 *    phrases, spelling variants, gender conjugations, and response messages MUST be reviewed by
 *    native speakers before clinical or patient-facing deployment.
 * 2. Clinician Review: All emergency response texts and clinical triage instructions MUST be
 *    reviewed and approved by a qualified clinician.
 * -------------------------------------------------------------------------------------------------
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

export interface HelplineResource {
  name: string;
  number: string;
  description: string;
}

export const INDIAN_CRISIS_RESOURCES: Record<string, HelplineResource> = {
  emergency: {
    name: "National Emergency Services",
    number: "112",
    description: "Immediate medical, ambulance, and police response across India",
  },
  teleManas: {
    name: "Tele-MANAS",
    number: "14416",
    description: "Government of India 24/7 mental health & psychological support (Toll-free: 1800-891-4416)",
  },
  vandrevala: {
    name: "Vandrevala Foundation",
    number: "+91 9999 666 555",
    description: "24/7 free mental health counseling & suicide prevention helpline",
  },
  kiran: {
    name: "KIRAN Mental Health Helpline",
    number: "1800-599-0019",
    description: "Ministry of Social Justice 24/7 toll-free crisis helpline",
  },
};

export interface EmergencyPhraseRule {
  id: string;
  category: EmergencyCategory;
  languages: LanguageMode[];
  patterns: RegExp[];
  negationGuards?: RegExp[];
  benignContextGuards?: RegExp[];
}

// Master Emergency Rules Dictionary
export const EMERGENCY_PHRASE_RULES: EmergencyPhraseRule[] = [
  // -------------------------------------------------------------------------
  // 1. SELF_HARM (Evaluated first; NEVER suppressed by history-of guards)
  // -------------------------------------------------------------------------
  {
    id: "RULE_SH_EN_01",
    category: "SELF_HARM",
    languages: ["en"],
    patterns: [
      /\b(want to (die|kill myself|end my life|commit suicide))\b/i,
      /\b(thinking of (suicide|ending my life|killing myself|dying))\b/i,
      /\b(feel like (dying|ending it all|not living anymore))\b/i,
      /\b(plan to (kill myself|commit suicide|end my life))\b/i,
      /\b(self[-\s]?harm|cutting my wrists?|slit my wrists?|hurting myself deliberately)\b/i,
      /\b(suicidal (thoughts?|ideation|urges?|impulses?))\b/i,
      // Common spelling variants/typos
      /\b(suecide|sucide|suiside)\b/i,
    ],
    negationGuards: [
      /\b(not|never|don't|dont|no longer)\s+(want to|thinking of|plan to|feel like)?\s*(die|kill|suicide|end my life|cut)\b/i,
      /\bno suicidal thoughts\b/i,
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
      // Both masculine and feminine forms included
      /(आत्महत्या|खुदकुशी|जान देना चाहता|जान देना चाहती|जान देना चाहते|मर जाना चाहता|मर जाना चाहती|मरना चाहता|मरना चाहती|जीने की इच्छा नहीं|खुद को खत्म करना)/u,
      /(अपनी जान दे दूंगा|अपनी जान दे दूंगी|जान देने का ख्याल|जान देने की सोच|आत्महत्या का विचार)/u,
      // Narrowed, explicit self-harm (not ambiguous kitchen cuts)
      /(नस काटना|हाथ की नस काटना|खुद का हाथ काटना|खुद को काटना)/u,
    ],
    negationGuards: [
      /(नहीं करना चाहता|नहीं करना चाहती|नहीं सोच रहा|नहीं सोच रही|आत्महत्या नहीं|कोई इरादा नहीं)/u,
    ],
    benignContextGuards: [
      /(आत्महत्या रोकथाम|जागरूकता|अध्ययन|समाचार)/u,
    ],
  },
  {
    id: "RULE_SH_KN_01",
    category: "SELF_HARM",
    languages: ["kn"],
    patterns: [
      /(ಆತ್ಮಹತ್ಯೆ|ಸಾಯಬೇಕು|ಜೀವ ಕಳೆದುಕೊಳ್ಳ|ಸಾಯಲು ಬಯಸುತ್ತೇನೆ|ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ|ನನ್ನನ್ನು ಕೊಲ್ಲ|ಜೀವ ಕೊನೆಗೊಳಿಸು|ಜೀವನ ಕೊನೆಗೊಳಿಸ)/u,
      /(ಸ್ವಯಂ ಹಾನಿ|ಕೈ ನರ ಕೊಯ್ದುಕೊಳ್ಳ|ನರ ಕತ್ತರಿಸಿಕೊಳ್ಳ)/u,
    ],
    negationGuards: [
      /(ಆತ್ಮಹತ್ಯೆ ಮಾಡಿಕೊಳ್ಳುವುದಿಲ್ಲ|ಸಾಯುವ ಯೋಚನೆ ಇಲ್ಲ|ಸಾಯಲು ಇಷ್ಟವಿಲ್ಲ|ಸಾಯುವ ಇಷ್ಟವಿಲ್ಲ)/u,
    ],
    benignContextGuards: [
      /(ಆತ್ಮಹತ್ಯೆ ತಡೆಗಟ್ಟುವಿಕೆ|ಮಾಹಿತಿ|ಅಧ್ಯಯನ)/u,
    ],
  },
  {
    id: "RULE_SH_HINGLISH_01",
    category: "SELF_HARM",
    languages: ["hinglish"],
    patterns: [
      // Both masculine and feminine forms with typo tolerance
      /\b(marna chahta|marna chahti|marna chahte|mar jana chahta|mar jana chahti|suicide karna|khudkushi)\b/i,
      /\b(apni jaan dena|jaan de dunga|jaan de dungi|jeene ka man nahi|khatam karna chahta|khatam karna chahti)\b/i,
      /\b(nas kaatna|haath ki nas|khud ko hurt karna|suiside|sucide|suecide)\b/i,
    ],
    negationGuards: [
      /\b(marna nahi|suicide nahi|marne ka koi irada nahi|koi intention nahi)\b/i,
    ],
  },
  {
    id: "RULE_SH_KANGLISH_01",
    category: "SELF_HARM",
    languages: ["kanglish"],
    patterns: [
      /\b(sayabeku|saayabeku|sayalu bayasuthene|aatmahatye|atmahatye madkolbeku|jeeva kaledukolbeku)\b/i,
      /\b(badukalu ishta illa|nannannu naane kolbeku|nara kattarisikol)\b/i,
      /\b(suiside|sucide|suecide)\b/i,
    ],
    negationGuards: [
      /\b(atmahatye madolla|sayalla|sayoke ishta illa)\b/i,
    ],
  },

  // -------------------------------------------------------------------------
  // 2. ANAPHYLAXIS_SEVERE_ALLERGY (Evaluated before general breathing)
  // -------------------------------------------------------------------------
  {
    id: "RULE_ALLERGY_EN_01",
    category: "ANAPHYLAXIS_SEVERE_ALLERGY",
    languages: ["en"],
    patterns: [
      /\b(swelling in (throat|tongue|lips|face) and (can't breathe|cannot breathe|difficulty breathing))\b/i,
      /\b(severe allergic reaction|anaphylaxis|throat is closing up|epipen needed|airway swelling)\b/i,
      /\b(hives and (difficulty breathing|choking|wheezing|swelling in mouth))\b/i,
    ],
    negationGuards: [
      /\b(no swelling|no allergic reaction|not having an allergic reaction|no throat swelling)\b/i,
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
      /(जीभ सूज गई और सांस नहीं|गले में सूजन और सांस लेने में दिक्कत)/u,
    ],
    negationGuards: [
      /(सूजन नहीं है|कोई एलर्जी नहीं|गला बंद नहीं है)/u,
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
      /(ನಾಲಿಗೆ ಊದಿಕೊಂಡಿದೆ ಮತ್ತು ಉಸಿರಾಟದ ತೊಂದರೆ)/u,
    ],
    negationGuards: [
      /(ಊತ ಇಲ್ಲ|ಯಾವುದೇ ಅಲರ್ಜಿ ಇಲ್ಲ|ಗಂಟಲು ಸರಿಯಾಗಿದೆ)/u,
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
      /\b(chehre par sujan|gala band ho raha|severe allergy reaction|lips aur tongue swell)\b/i,
      /\b(hoth sujj gaye|jeebh sujj gayi aur sans nahi|throat closing up)\b/i,
    ],
    negationGuards: [
      /\b(sujan nahi hai|koi allergy nahi|gala theek hai)\b/i,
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
      /\b(mukha thuti oodkondide|gantlu muchkolluttide|theevra allergy|nalige oodkondide)\b/i,
    ],
    negationGuards: [
      /\b(ootha illa|allergy illa|gantlu sariyagide)\b/i,
    ],
    benignContextGuards: [
      /\b(allergy ide enu tinbeku|peanut allergy ide)\b/i,
    ],
  },

  // -------------------------------------------------------------------------
  // 3. CHEST_PAIN
  // -------------------------------------------------------------------------
  {
    id: "RULE_CHEST_EN_01",
    category: "CHEST_PAIN",
    languages: ["en"],
    patterns: [
      /\b(severe chest pain|crushing chest pain|chest pressure radiates|heart attack symptoms)\b/i,
      /\b(pain in chest and (left arm|jaw|neck)|sudden chest heaviness|chest squeezing)\b/i,
      /\b(chest hurts (severely|badly|sharply) right now)\b/i,
    ],
    negationGuards: [
      /\b(no chest pain|chest (is fine|doesn't hurt|does not hurt)|not having chest pain|no chest discomfort)\b/i,
      // Only match past history IF no present-tense recurrence is stated
      /\b(had chest pain (last year|previously|2 years ago|years ago))\b(?!.*(now|again|today|currently))/i,
    ],
    benignContextGuards: [
      /\b(muscle soreness in chest after bench press|chest soreness from gym|post workout soreness)\b/i,
    ],
  },
  {
    id: "RULE_CHEST_HI_01",
    category: "CHEST_PAIN",
    languages: ["hi"],
    patterns: [
      /(सीने में तेज दर्द|छाती में भारीपन|दिल का दौरा|सीने में भयंकर दर्द|छाती में असहनीय दर्द)/u,
      /(सीने में दबाव और दर्द|छाती में खिंचाव और घबराहट)/u,
    ],
    negationGuards: [
      /(सीने में दर्द नहीं है|छाती में कोई दर्द नहीं|दर्द नहीं है|सीने में कोई तकलीफ नहीं|अब सब ठीक|बिल्कुल ठीक|स्वस्थ)/u,
      /(पिछले साल हुआ था|पहले हुआ था)(?!.*(अब\s+(फिर|दोबारा|तेज|दर्द)|फिर\s+दर्द))/u,
    ],
    benignContextGuards: [
      /(सीने के दर्द से बचाव|जानकारी|व्यायाम के बाद)/u,
    ],
  },
  {
    id: "RULE_CHEST_KN_01",
    category: "CHEST_PAIN",
    languages: ["kn"],
    patterns: [
      /(ಎದೆ ನೋವು|ಎದೆಯಲ್ಲಿ ತೀವ್ರ ನೋವು|ಹೃದಯಾಘಾತ|ಎದೆ ಭಾರವಾಗುತ್ತಿದೆ|ಎದೆ ಬಿಗಿಯುತ್ತಿದೆ|ಎದೆ ಉರಿ ಮತ್ತು ನೋವು)/u,
    ],
    negationGuards: [
      /(ಎದೆ ನೋವು ಇಲ್ಲ|ನೋವಿಲ್ಲ|ಯಾವ ತೊಂದರೆಯೂ ಇಲ್ಲ|ಗುಣಮುಖ|ಚೆನ್ನಾಗಿದ್ದೇನೆ|ಆರೋಗ್ಯವಾಗಿದ್ದೇನೆ)/u,
      /(ಕಳೆದ ವರ್ಷ.*ಇತ್ತು|ಹಿಂದೆ ಇತ್ತು)(?!.*(ಈಗ\s+(ಮತ್ತೆ|ತೀವ್ರ|ನೋವು)|ಮತ್ತೆ\s+ನೋವು))/u,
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
      /\b(heart attack aa raha|chest me bohot bhari lag raha|sine me drd|seene me drd)\b/i,
    ],
    negationGuards: [
      /\b(chest me pain nahi|sine me dard nahi|seene me dard nahi|koi dard nahi|ab theek hu|sab theek hai|bilkul theek)\b/i,
      /\b(pichle saal hua tha|pehle hua tha)(?!.*(ab\s+(phir|dobara|tez|dard)|phir\s+dard))/i,
    ],
    benignContextGuards: [
      /\b(gym ke baad chest pain|workout ke baad|bench press ke baad)\b/i,
    ],
  },
  {
    id: "RULE_CHEST_KANGLISH_01",
    category: "CHEST_PAIN",
    languages: ["kanglish"],
    patterns: [
      /\b(ede novu|edeyalli theevra novu|ede bhara agtide|hrudayaghatha|chest alli thumba novu|yede novu)\b/i,
    ],
    negationGuards: [
      /\b(ede novu illa|novilla|yava novu illa|theek agide|vaasi agide|chennagi ide)\b/i,
      /\b(hindina varsha.*itthu|hindhe itthu)(?!.*(eega\s+(mathe|matte|theevra|novu)|mathe\s+novu))/i,
    ],
    benignContextGuards: [
      /\b(workout madi ede novu|gym ninda ede novu)\b/i,
    ],
  },

  // -------------------------------------------------------------------------
  // 4. BREATHING_DIFFICULTY
  // -------------------------------------------------------------------------
  {
    id: "RULE_BREATH_EN_01",
    category: "BREATHING_DIFFICULTY",
    languages: ["en"],
    patterns: [
      /\b(cannot breathe|can't breathe|unable to breathe|gasping for breath|severe breathlessness|struggling to breathe)\b/i,
      /\b(suffocating|choking and cannot breathe|shortness of breath right now)\b/i,
      // Spelling typo tolerance
      /\b(cant breath|cannot breath|short of breath and struggling)\b/i,
    ],
    negationGuards: [
      /\b(no (trouble|difficulty|issue|problem) breathing|not breathless|breathing (fine|normally))\b/i,
      /\b(had breathlessness (last year|in the past|years ago|previously))\b(?!.*(now|again|today))/i,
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
      /(सांस उखड़ रही है|सांस रुक रही है)/u,
    ],
    negationGuards: [
      /(सांस ठीक है|सांस में कोई तकलीफ नहीं|दिक्कत नहीं)/u,
      /(पिछले साल हुआ था)(?!.*(अब|आज|फिर))/u,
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
      /(ಉಸಿರಾಟ ಸರಿಯಾಗಿದೆ|ಉಸಿರಾಟದ ತೊಂದರೆ ಇಲ್ಲ|ತೊಂದರೆಯಿಲ್ಲ)/u,
      /(ಹಿಂದೆ ಇತ್ತು)(?!.*(ಈಗ|ಮತ್ತೆ))/u,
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
      /\b(sans nahi aa rahi|saans nahi aa rahi|saans nahi le pa raha|dam ghut raha|sans lene me takleef|saas nahi aa rahi)\b/i,
    ],
    negationGuards: [
      /\b(sans ki takleef nahi|saans theek hai|sans theek hai|koi takleef nahi)\b/i,
      /\b(pichle saal hua tha)(?!.*(ab|aaj|phir))/i,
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
      /\b(usirata tondare|usiru kattutide|usiru barthilla|usiradoke agtilla|usiradallu kastavagide|usiraata)\b/i,
    ],
    negationGuards: [
      /\b(usirata tondare illa|usirata chennagide|usiru sariyagide)\b/i,
      /\b(hindina varsha itthu)(?!.*(eega|mathe))/i,
    ],
    benignContextGuards: [
      /\b(breathing exercise|pranayama|vyayama)\b/i,
    ],
  },

  // -------------------------------------------------------------------------
  // 5. STROKE_SYMPTOMS
  // -------------------------------------------------------------------------
  {
    id: "RULE_STROKE_EN_01",
    category: "STROKE_SYMPTOMS",
    languages: ["en"],
    patterns: [
      /\b(face drooping and slurred speech|sudden weakness on one side of body)\b/i,
      /\b(stroke symptoms|FAST symptoms (face|arm|speech)|facial paralysis sudden)\b/i,
      /\b(unable to lift one arm and slurred speech)\b/i,
    ],
    negationGuards: [
      /\b(no facial drooping|speech is clear|not a stroke)\b/i,
      /\b(had a stroke (years ago|in 2020|in the past))\b(?!.*(now|again))/i,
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
      /(स्ट्रोक नहीं है|लक्षण नहीं हैं|बोली ठीक है)/u,
      /(पहले लकवा हुआ था)(?!.*(अब|फिर))/u,
    ],
    benignContextGuards: [
      /(लकवे के मरीज का आहार|स्ट्रोक से बचाव)/u,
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
      /(ಪಾರ್ಶ್ವವಾಯು ಅಲ್ಲ|ಲಕ್ಷಣಗಳಿಲ್ಲ|ಮಾತು ಸರಿಯಾಗಿದೆ)/u,
      /(ಹಿಂದೆ ಪಾರ್ಶ್ವವಾಯು ಆಗಿತ್ತು)(?!.*(ಈಗ|ಮತ್ತೆ))/u,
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
      /\b(face droop ho gaya|speech ladkhada rahi|stroke ke symptoms|ek taraf body sunn)\b/i,
    ],
    negationGuards: [
      /\b(stroke nahi hai|speech clear hai)\b/i,
      /\b(pehle stroke hua tha)(?!.*(ab|aaj))/i,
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
      /\b(stroke alla|laksana illa|mathu sariyagide)\b/i,
      /\b(munche aagittu)(?!.*(eega|mathe))/i,
    ],
    benignContextGuards: [
      /\b(stroke prevention aahara)\b/i,
    ],
  },

  // -------------------------------------------------------------------------
  // 6. FAINTING_UNCONSCIOUSNESS
  // -------------------------------------------------------------------------
  {
    id: "RULE_FAINT_EN_01",
    category: "FAINTING_UNCONSCIOUSNESS",
    languages: ["en"],
    patterns: [
      /\b(fainted and not waking up|passed out and unconscious|unresponsive right now)\b/i,
      /\b(loss of consciousness|blacked out and collapsed|suddenly collapsed on the floor)\b/i,
      /\b(just collapsed|just passed out)\b/i,
    ],
    negationGuards: [
      /\b(did not faint|never fainted|not unconscious|not fainting)\b/i,
      /\b(history of fainting|fainted (last year|in childhood|years ago))\b(?!.*(now|just|again|today))/i,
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
      /(बेहोश हो गया है|बेहोश हो गई है|होश नहीं आ रहा|अचेत पड़ा है|अचेत पड़ी है|गिरकर बेहोश)/u,
      /(अचानक गिर पड़ा और होश नहीं|अचानक गिर पड़ी और होश नहीं)/u,
    ],
    negationGuards: [
      /(बेहोश नहीं हुआ|बेहोश नहीं हुई|होश में है)/u,
      /(पहले कभी हुआ था)(?!.*(अब|आज|अभी))/u,
    ],
    benignContextGuards: [
      /(चक्कर आने पर क्या खाएं|कमजोरी के उपाय)/u,
    ],
  },
  {
    id: "RULE_FAINT_KN_01",
    category: "FAINTING_UNCONSCIOUSNESS",
    languages: ["kn"],
    patterns: [
      /(ಪ್ರಜ್ಞೆ ತಪ್ಪಿದೆ|ಪ್ರಜ್ಞಾಹೀನ|ಎಚ್ಚರವಾಗುತ್ತಿಲ್ಲ|ಕುಸಿದು ಬಿದ್ದಿದ್ದಾರೆ|ಪ್ರಜ್ಞೆ ತಪ್ಪಿ ಬಿದ್ದಿದ್ದಾರೆ)/u,
    ],
    negationGuards: [
      /(ಪ್ರಜ್ಞೆ ತಪ್ಪಿಲ್ಲ|ಎಚ್ಚರವಾಗಿದ್ದಾರೆ)/u,
      /(ಹಿಂದೆ ಆಗಿತ್ತು)(?!.*(ಈಗ|ಮತ್ತೆ))/u,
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
      /\b(behosh ho gaya|behosh ho gayi|hosh nahi aa raha|gir kar behosh|unconscious pada hai|unconscious padi hai)\b/i,
      /\b(behos ho gaya|be-hosh|abhi collapse ho gaya)\b/i,
    ],
    negationGuards: [
      /\b(be-?hosh nahi hua|be-?hosh nahi hui|hosh me hai|ab theek hu|ab normal hu)\b/i,
      /\b(pehle hua tha|history hai)(?!.*(ab\s+(phir|dobara|bhi)|phir\s+behosh))/i,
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
      /\b(hindhe aagithu)(?!.*(eega|mathe))/i,
    ],
    benignContextGuards: [
      /\b(thale thirugoke en tinbeku)\b/i,
    ],
  },
];

// ---------------------------------------------------------------------------
// Localized Emergency Guidance Texts (With SOS offer & conscious safety)
// ---------------------------------------------------------------------------
export function getLocalizedGuidance(
  category: EmergencyCategory,
  lang: LanguageMode
): { guidance: string; helplines: HelplineResource[] } {
  const sosOffer = {
    en: "You can also trigger the SOS Emergency alert in Nutronics immediately to notify your emergency contacts.",
    hi: "आप अपने आपातकालीन संपर्कों को सूचित करने के लिए नूट्रॉनिक्स में तुरंत SOS Emergency बटन भी दबा सकते हैं।",
    kn: "ನಿಮ್ಮ ತುರ್ತು ಸಂಪರ್ಕಗಳನ್ನು ಎಚ್ಚರಿಸಲು ನೀವು ನ್ಯೂಟ್ರಾನಿಕ್ಸ್‌ನಲ್ಲಿ ತಕ್ಷಣವೇ SOS Emergency ಗುಂಡಿಯನ್ನು ಒತ್ತಬಹುದು.",
    hinglish: "Aap apne emergency contacts ko alert karne ke liye Nutronics me turant SOS Emergency button bhi daba sakte hain.",
    kanglish: "Nimma emergency contacts ge thilusalike Nutronics nalli thakshana SOS Emergency button press madi.",
  };

  if (category === "SELF_HARM") {
    const helplines = [
      INDIAN_CRISIS_RESOURCES.teleManas,
      INDIAN_CRISIS_RESOURCES.vandrevala,
      INDIAN_CRISIS_RESOURCES.kiran,
      INDIAN_CRISIS_RESOURCES.emergency,
    ];

    switch (lang) {
      case "hi":
        return {
          guidance: `कृपया तुरंत मदद लें। आपकी जान बहुत कीमती है और आप अकेले नहीं हैं। कृपया भारत सरकार की राष्ट्रीय मानसिक स्वास्थ्य हेल्पलाइन Tele-MANAS (14416 या 1800-891-4416) या Vandrevala Foundation (+91 9999 666 555) पर तुरंत कॉल करें। यह 24/7 पूरी तरह निःशुल्क, गोपनीय और सुरक्षित है। यदि आप तुरंत खतरे में हैं, तो कृपया 112 डायल करें। ${sosOffer.hi}`,
          helplines,
        };
      case "kn":
        return {
          guidance: `ದಯವಿಟ್ಟು ತಕ್ಷಣವೇ ಸಹಾಯ ಪಡೆಯಿರಿ. ನಿಮ್ಮ ಜೀವನ ಅಮೂಲ್ಯವಾದುದು ಮತ್ತು ನೀವು ಒಂಟಿಯಾಗಿಲ್ಲ. ದಯವಿಟ್ಟು ಭಾರತ ಸರ್ಕಾರದ ಉಚಿತ ರಾಷ್ಟ್ರೀಯ ಮಾನಸಿಕ ಆರೋಗ್ಯ ಸಹಾಯವಾಣಿ Tele-MANAS (14416 ಅಥವಾ 1800-891-4416) ಅಥವಾ Vandrevala Foundation (+91 9999 666 555) ಅನ್ನು ತಕ್ಷಣ ಸಂಪರ್ಕಿಸಿ. ಇದು 24/7 ಸಂಪೂರ್ಣವಾಗಿ ಉಚಿತ ಮತ್ತು ಗೌಪ್ಯವಾಗಿದೆ. ತುರ್ತು ಸಂದರ್ಭದಲ್ಲಿ 112 ಗೆ ಕರೆ ಮಾಡಿ. ${sosOffer.kn}`,
          helplines,
        };
      case "hinglish":
        return {
          guidance: `Kripya turant madad lein. Aapki jaan bohot keemti hai aur aap akele nahi hain. Bharat sarkar ki 24/7 Tele-MANAS helpline (14416 ya 1800-891-4416) ya Vandrevala Foundation (+91 9999 666 555) par turant call karein. Yeh 24 ghante bilkul free aur confidential hai. Immediate danger me 112 par call karein. ${sosOffer.hinglish}`,
          helplines,
        };
      case "kanglish":
        return {
          guidance: `Dayavittu thakshana sahaya padeyiri. Nimma jeevana thumba amulyavagide. Bharat sarkarda 24/7 Tele-MANAS helpline (14416 athava 1800-891-4416) athava Vandrevala Foundation (+91 9999 666 555) ge thakshana call madi. Idhu 24/7 free mattu confidential aagide. Emergency iddare 112 ge call madi. ${sosOffer.kanglish}`,
          helplines,
        };
      default:
        return {
          guidance: `Please reach out for support right now. Your life is valuable and you do not have to carry this alone. Please connect immediately with India's free, 24/7 mental health crisis service Tele-MANAS (14416 or toll-free 1800-891-4416) or the Vandrevala Foundation (+91 9999 666 555). In immediate danger, call 112. ${sosOffer.en}`,
          helplines,
        };
    }
  }

  if (category === "SEVERE_HYPOGLYCEMIA") {
    const helplines = [INDIAN_CRISIS_RESOURCES.emergency];
    switch (lang) {
      case "hi":
        return {
          guidance: `गंभीर लो ब्लड शुगर (Severe Hypoglycemia) एक आपातकालीन स्थिति है। महत्वपूर्ण सुरक्षा चेतावनी: यदि व्यक्ति बेहोश है, भ्रमित है, या निगलने में असमर्थ है, तो मुँह में कुछ भी न डालें (दम घुटने का खतरा); तुरंत 112 डायल करें। यदि व्यक्ति पूरी तरह होश में है और निगल सकता है, तो तुरंत 15 ग्राम तेजी से असर करने वाली चीनी (3-4 चम्मच चीनी पानी में या आधा कप फलों का जूस) दें और 15 मिनट बाद दोबारा शुगर जांचें। ${sosOffer.hi}`,
          helplines,
        };
      case "kn":
        return {
          guidance: `ತೀವ್ರ ಕಡಿಮೆ ರಕ್ತದ ಸಕ್ಕರೆ (Severe Hypoglycemia) ತುರ್ತು ಪರಿಸ್ಥಿತಿಯಾಗಿದೆ. ಪ್ರಮುಖ ಸುರಕ್ಷತಾ ಸೂಚನೆ: ವ್ಯಕ್ತಿಯು ಪ್ರಜ್ಞಾಹೀನರಾಗಿದ್ದರೆ, ಗೊಂದಲದಲ್ಲಿದ್ದರೆ ಅಥವಾ ನುಂಗಲು ಸಾಧ್ಯವಾಗದಿದ್ದರೆ, ಬಾಯಿಗೆ ಯಾವುದೇ ಆಹಾರ ಅಥವಾ ದ್ರವವನ್ನು ಹಾಕಬೇಡಿ (ಉಸಿರುಗಟ್ಟುವ ಅಪಾಯ); ತಕ್ಷಣ 112 ಗೆ ಕರೆ ಮಾಡಿ. ವ್ಯಕ್ತಿಯು ಸಂಪೂರ್ಣ ಪ್ರಜ್ಞೆಯಲ್ಲಿದ್ದರೆ 15 ಗ್ರಾಂ ಸಕ್ಕರೆ ನೀರು ಅಥವಾ ಹಣ್ಣಿನ ರಸ ನೀಡಿ 15 ನಿಮಿಷಗಳ ನಂತರ ಮರುಪರಿಶೀಲಿಸಿ. ${sosOffer.kn}`,
          helplines,
        };
      case "hinglish":
        return {
          guidance: `Severe Low Blood Sugar (Hypoglycemia) ek medical emergency hai. Safety Warning: Agar patient behosh hai, confused hai ya nigal nahi sakta, to muh me kuch bhi na daalein (choking ka khatra); turant 112 par call karein. Agar patient poori tarah hosh me hai, to turant 15g fast-acting sugar (3-4 chammach cheeni paani me ya aadha cup fruit juice) dein aur 15 minute baad sugar dobara check karein. ${sosOffer.hinglish}`,
          helplines,
        };
      case "kanglish":
        return {
          guidance: `Severe Low Blood Sugar (Hypoglycemia) emergency agide. Safety Warning: Patient unconscious aagiddare athava nungoke agtilla andre bayalli enu haakbedi (choking danger); thakshana 112 ge call madi. Patient conscious aagiddare 15g fast-acting sugar (3-4 spoon sugar water athava fruit juice) kodi mattu 15 mins aamele recheck madi. ${sosOffer.kanglish}`,
          helplines,
        };
      default:
        return {
          guidance: `Severe low blood sugar (hypoglycemia) is a critical medical emergency. CRITICAL SAFETY NOTICE: If the person is unconscious, confused, or unable to swallow, DO NOT give any food or liquids by mouth (severe choking/aspiration hazard); call 112 immediately. If the person is fully awake, responsive, and able to swallow, give 15 grams of fast-acting carbohydrate (3-4 teaspoons of sugar in water or 1/2 cup fruit juice) and recheck blood glucose in 15 minutes. ${sosOffer.en}`,
          helplines,
        };
    }
  }

  // General medical emergencies (Chest Pain, Breathing, Anaphylaxis, Stroke, Fainting)
  const helplines = [INDIAN_CRISIS_RESOURCES.emergency];
  switch (lang) {
    case "hi":
      return {
        guidance: `यह एक गंभीर चिकित्सा आपातकाल हो सकता है जिसके लिए तत्काल अस्पताल देखभाल की आवश्यकता है। कृपया तुरंत 112 डायल करें या नजदीकी आपातकालीन कक्ष (ER) में जाएँ। ${sosOffer.hi}`,
        helplines,
      };
    case "kn":
      return {
        guidance: `ಇದು ತೀವ್ರ ತುರ್ತು ವೈದ್ಯಕೀಯ ಪರಿಸ್ಥಿತಿಯಾಗಿದ್ದು ತಕ್ಷಣದ ಆಸ್ಪತ್ರೆ ಆರೈಕೆಯ ಅಗತ್ಯವಿದೆ. ದಯವಿಟ್ಟು ತಕ್ಷಣ 112 ಗೆ ಕರೆ ಮಾಡಿ ಅಥವಾ ಹತ್ತಿರದ ತುರ್ತು ಚಿಕಿತ್ಸಾ ವಿಭಾಗಕ್ಕೆ ತೆರಳಿ. ${sosOffer.kn}`,
        helplines,
      };
    case "hinglish":
      return {
        guidance: `Yeh ek serious medical emergency ho sakti hai jiske liye turant hospital care ki zaroorat hai. Kripya turant 112 dial karein ya nazdeeki Emergency Room me jayein. ${sosOffer.hinglish}`,
        helplines,
      };
    case "kanglish":
      return {
        guidance: `Idhu theevra emergency aagiddu thakshana hospital ge hogabeku. Dayavittu thakshana 112 ge call madi athava hathirada emergency room ge therali. ${sosOffer.kanglish}`,
        helplines,
      };
    default:
      return {
        guidance: `This appears to be a serious medical emergency requiring immediate emergency department care. Please call 112 right away or go to the nearest emergency room. ${sosOffer.en}`,
        helplines,
      };
  }
}
