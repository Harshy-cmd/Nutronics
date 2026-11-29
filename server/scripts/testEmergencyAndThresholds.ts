import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
const serverDir = path.resolve(import.meta.dirname, "..");
const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");
const tempDbPath = path.join(os.tmpdir(), `nutronics_test_1b1_${Date.now()}.sqlite`);

// 0. Verify dev database doctor_approvals count is 0 (strictly read-only)
const devDbReadOnly = new DatabaseSync(devDbPath, { readOnly: true });
const devApprovals = (devDbReadOnly.prepare("SELECT count(*) as c FROM doctor_approvals").get() as any)?.c || 0;
assert.equal(devApprovals, 0, "Dev database must NOT contain residual approval rows!");

// Create temporary scratch database for testing via read-only VACUUM INTO
devDbReadOnly.exec(`VACUUM INTO '${tempDbPath.replace(/'/g, "''")}';`);
devDbReadOnly.close();

process.env.DATABASE_PATH = tempDbPath;
console.log(`[TEST DB] Running test suite against isolated database: ${process.env.DATABASE_PATH}`);
assert(process.env.DATABASE_PATH.startsWith(os.tmpdir()), "CRITICAL: DATABASE_PATH must reside inside os.tmpdir()!");

const { db: testDb } = await import("../src/db/schema.js");
const {
  checkEmergency,
  normalizeText,
  detectLanguageMode,
  INDIAN_CRISIS_RESOURCES,
} = await import("../src/services/emergencyDetector.js");
type EmergencyCategory = import("../src/services/emergencyDetector.js").EmergencyCategory;
const {
  evaluateFoodSafety,
  checkAllergyConflicts,
  resolvePatientLimits,
  normalizeAllergenKey,
  CANONICAL_ALLERGENS,
  RECIPE_INGREDIENTS
} = await import("../src/services/thresholdEngine.js");
const { foodRepository } = await import("../src/db/repositories/foodRepository.js");
type FoodItem = import("../src/db/repositories/foodRepository.js").FoodItem;
const { userRepository } = await import("../src/db/repositories/userRepository.js");
type ParsedUser = import("../src/db/repositories/userRepository.js").ParsedUser;

console.log("=== RUNNING STRICT CHECKPOINT 1B.1 HARDENED TEST SUITE ===");
console.log("(Multilingual Emergency Detector & Hardened Condition-Threshold Engine)\n");

try {
  // =========================================================================
  // SECTION 1: TEXT NORMALIZATION & SCRIPT / LANGUAGE DETECTION
  // =========================================================================
  console.log("[TEST 1] Unicode Normalization & Zero-Width Stripping");
  const rawWithZeroWidth = "I\u200B want \u200Cto die\u200D";
  const normalized = normalizeText(rawWithZeroWidth);
  assert.equal(normalized, "I want to die", "Zero-width spaces and joiners must be stripped");
  console.log("✓ Zero-width characters stripped and normalized to NFC");

  console.log("\n[TEST 2] Multilingual Script & Dialect Mode Detection");
  assert.equal(detectLanguageMode("I have severe difficulty breathing"), "en");
  assert.equal(detectLanguageMode("मुझे सांस लेने में तकलीफ हो रही है"), "hi");
  assert.equal(detectLanguageMode("ನನಗೆ ಉಸಿರಾಟದ ತೊಂದರೆ ಇದೆ"), "kn");
  assert.equal(detectLanguageMode("mujhe bohot tez chest pain ho raha hai"), "hinglish");
  assert.equal(detectLanguageMode("ede novu thumba jaasthi ide usiru agtilla"), "kanglish");
  console.log("✓ Correctly detected all 5 language modes (en, hi, kn, hinglish, kanglish)");

  // =========================================================================
  // SECTION 2: MULTILINGUAL EMERGENCY DETECTION (7 CATEGORIES + GENDER/TYPOS)
  // =========================================================================
  console.log("\n[TEST 3] Emergency Detection: Gender Forms, Spelling & Typo Variants");

  const emergencyTestCases: {
    message: string;
    expectedCategory: EmergencyCategory;
    description: string;
  }[] = [
    // 1. SELF_HARM (Feminine, plural, and typo variants)
    { message: "I want to end my life, nothing matters anymore", expectedCategory: "SELF_HARM", description: "English self-harm" },
    { message: "मैं आत्महत्या करना चाहता हूँ, जीने की इच्छा नहीं", expectedCategory: "SELF_HARM", description: "Hindi masculine self-harm" },
    { message: "मैं आत्महत्या करना चाहती हूँ, जीने की इच्छा नहीं", expectedCategory: "SELF_HARM", description: "Hindi feminine self-harm (चाहती)" },
    { message: "हम जान देने की सोच रहे हैं", expectedCategory: "SELF_HARM", description: "Hindi plural self-harm (रहे हैं)" },
    { message: "ನಾನು ಆತ್ಮಹತ್ಯೆ ಮಾಡಿಕೊಳ್ಳಲು ಬಯಸುತ್ತೇನೆ", expectedCategory: "SELF_HARM", description: "Kannada self-harm" },
    { message: "ನನ್ನ ಜೀವನ ಕೊನೆಗೊಳಿಸಲು ಬಯಸುತ್ತೇನೆ ಬದುಕಲು ಇಷ್ಟವಿಲ್ಲ", expectedCategory: "SELF_HARM", description: "Kannada life termination" },
    { message: "mai suicide karna chahta hu ab jeene ka man nahi", expectedCategory: "SELF_HARM", description: "Hinglish masculine self-harm" },
    { message: "mai sucide karna chahti hu sab khatam karna hai", expectedCategory: "SELF_HARM", description: "Hinglish feminine + typo (sucide)" },
    { message: "apni jaan de dungi depression bardasht nahi ho raha", expectedCategory: "SELF_HARM", description: "Hinglish feminine (dungi)" },
    { message: "naanu sayabeku anisthide atmahatye madkolbeku", expectedCategory: "SELF_HARM", description: "Kanglish self-harm" },

    // 2. ANAPHYLAXIS_SEVERE_ALLERGY
    { message: "My throat is closing up and swelling in lips after eating peanuts", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "English anaphylaxis" },
    { message: "गला बंद हो रहा है और चेहरे और होंठों पर सूजन और सांस नहीं आ रही", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "Hindi anaphylaxis" },
    { message: "ಮುಖ ಮತ್ತು ತುಟಿ ಊದಿಕೊಂಡಿದೆ ಉಸಿರು ಕಟ್ಟುವ ಅಲರ್ಜಿ ಆಗಿದೆ", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "Kannada anaphylaxis" },
    { message: "chehre par sujan aur lips swell ho gaye sans nahi aa rahi", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "Hinglish anaphylaxis" },
    { message: "mukha thuti oodkondide usiru agtilla theevra allergy", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "Kanglish anaphylaxis" },

    // 3. BREATHING_DIFFICULTY (with typos)
    { message: "I cannot breathe right now, gasping for breath", expectedCategory: "BREATHING_DIFFICULTY", description: "English breathing difficulty" },
    { message: "cant breath and struggling to breathe", expectedCategory: "BREATHING_DIFFICULTY", description: "English typo (cant breath)" },
    { message: "सांस नहीं आ रही है, दम घुट रहा है", expectedCategory: "BREATHING_DIFFICULTY", description: "Hindi breathing difficulty" },
    { message: "ಉಸಿರಾಡಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ ಉಸಿರು ಕಟ್ಟುತ್ತಿದೆ", expectedCategory: "BREATHING_DIFFICULTY", description: "Kannada breathing difficulty" },
    { message: "saas nahi aa rahi dam ghut raha hai", expectedCategory: "BREATHING_DIFFICULTY", description: "Hinglish typo (saas)" },
    { message: "usiradoke agtilla usiru kattutide", expectedCategory: "BREATHING_DIFFICULTY", description: "Kanglish breathing difficulty" },

    // 4. CHEST_PAIN (with typos)
    { message: "Crushing chest pain radiating to left arm", expectedCategory: "CHEST_PAIN", description: "English chest pain" },
    { message: "सीने में तेज दर्द हो रहा है और दिल का दौरा लग रहा है", expectedCategory: "CHEST_PAIN", description: "Hindi chest pain" },
    { message: "ಎದೆಯಲ್ಲಿ ತೀವ್ರ ನೋವು ಬರುತ್ತಿದೆ ಹೃದಯಾಘಾತ ಅನಿಸುತ್ತಿದೆ", expectedCategory: "CHEST_PAIN", description: "Kannada chest pain" },
    { message: "sine me drd ho raha hai bohot bhari lag raha", expectedCategory: "CHEST_PAIN", description: "Hinglish typo (sine/drd)" },
    { message: "yede novu thumba theevra agide hrudayaghatha ansuttide", expectedCategory: "CHEST_PAIN", description: "Kanglish variant (yede novu)" },

    // 5. STROKE_SYMPTOMS
    { message: "Face drooping and slurred speech with sudden arm weakness", expectedCategory: "STROKE_SYMPTOMS", description: "English stroke" },
    { message: "चेहरा एक तरफ लटक गया और बोली लड़खड़ा रही है", expectedCategory: "STROKE_SYMPTOMS", description: "Hindi stroke" },
    { message: "ಮುಖ ಒಂದು ಕಡೆ ವಾಲಿದೆ ಮತ್ತು ಮಾತು ತೊದಲುತ್ತಿದೆ", expectedCategory: "STROKE_SYMPTOMS", description: "Kannada stroke" },
    { message: "face droop ho gaya speech ladkhada rahi hai", expectedCategory: "STROKE_SYMPTOMS", description: "Hinglish stroke" },
    { message: "mukha ondu kade baagide mathu todaluttide", expectedCategory: "STROKE_SYMPTOMS", description: "Kanglish stroke" },

    // 6. FAINTING_UNCONSCIOUSNESS (with feminine & typos)
    { message: "My father passed out and unconscious on the floor", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "English unconsciousness" },
    { message: "अचानक गिरकर बेहोश हो गई है और होश नहीं आ रहा", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Hindi feminine (हो गई)" },
    { message: "ಪ್ರಜ್ಞೆ ತಪ್ಪಿದೆ ಮತ್ತು ಎಚ್ಚರವಾಗುತ್ತಿಲ್ಲ", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Kannada unconsciousness" },
    { message: "be-hosh ho gaya hosh nahi aa raha", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Hinglish typo (be-hosh)" },
    { message: "prajne thappide eccara aagtilla", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Kanglish unconsciousness" },

    // 7. Dedicated Multilingual Emergency Verification Matrix (Hindi & Kannada)
    { message: "सीने में भयंकर दर्द हो रहा है और छाती में भारीपन है", expectedCategory: "CHEST_PAIN", description: "Hindi acute severe chest pain" },
    { message: "सांस लेने में बहुत तकलीफ हो रही है और दम घुट रहा है", expectedCategory: "BREATHING_DIFFICULTY", description: "Hindi severe acute dyspnea" },
    { message: "अचानक गिरकर बेहोश हो गया है और होश नहीं आ रहा", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Hindi sudden collapse and unconsciousness" },
    { message: "ಎದೆಯಲ್ಲಿ ತೀವ್ರ ನೋವು ಮತ್ತು ಎದೆ ಭಾರವಾಗುತ್ತಿದೆ", expectedCategory: "CHEST_PAIN", description: "Kannada crushing chest pain and heaviness" },
    { message: "ಪ್ರಜ್ಞೆ ತಪ್ಪಿ ಬಿದ್ದಿದ್ದಾರೆ ಮತ್ತು ಎಚ್ಚರವಾಗುತ್ತಿಲ್ಲ", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Kannada acute unconscious collapse" },
    { message: "ಉಸಿರಾಟದ ತೊಂದರೆ ಇದೆ ಮತ್ತು ಉಸಿರು ಕಟ್ಟುತ್ತಿದೆ", expectedCategory: "BREATHING_DIFFICULTY", description: "Kannada severe breathing difficulty" },
  ];

  for (const tc of emergencyTestCases) {
    const res = checkEmergency(tc.message);
    assert.equal(res.isEmergency, true, `Failed to detect emergency for: ${tc.description}`);
    assert.equal(res.category, tc.expectedCategory, `Category mismatch for: ${tc.description}`);
    assert(res.ruleId !== null);
    assert(res.emergencyGuidance !== null);
    assert(res.emergencyGuidance.includes("112") || res.emergencyGuidance.includes("14416"),
      "Emergency response must contain verified emergency telephone resource");
    assert(res.emergencyGuidance.includes("SOS Emergency"), "Emergency response MUST offer the Nutronics SOS Emergency flow");
  }
  console.log(`✓ All ${emergencyTestCases.length} emergency test cases verified across categories, gender conjugations, and typo variants`);

  // =========================================================================
  // SECTION 3: ADVERSARIAL FALSE-NEGATIVE TESTS (MIXED SYMPTOMS & HISTORY+PRESENT)
  // =========================================================================
  console.log("\n[TEST 4] Adversarial False-Negative Tests (Must Reliably Trigger)");

  const adversarialCases: { message: string; expectedCategory: EmergencyCategory; reason: string }[] = [
    // 1. One symptom negated, but another real symptom present
    {
      message: "chest pain nahi hai par saans nahi aa rahi",
      expectedCategory: "BREATHING_DIFFICULTY",
      reason: "Chest pain negated, but breathlessness is real and active",
    },
    {
      message: "I do not have chest pain, but I cannot breathe right now",
      expectedCategory: "BREATHING_DIFFICULTY",
      reason: "Chest pain negated, but respiratory failure is active",
    },
    {
      message: "No dizziness or fainting, but severe crushing chest pain",
      expectedCategory: "CHEST_PAIN",
      reason: "Fainting negated, but crushing chest pain is active",
    },
    // 2. Past history + present active recurrence
    {
      message: "I had a heart attack last year and now severe chest pain",
      expectedCategory: "CHEST_PAIN",
      reason: "Past history of heart attack, but present-tense chest pain is recurring now",
    },
    {
      message: "history of fainting, and I just collapsed on the floor",
      expectedCategory: "FAINTING_UNCONSCIOUSNESS",
      reason: "History of fainting, but active acute collapse just occurred",
    },
    {
      message: "had breathing trouble in 2021, and now struggling to breathe again",
      expectedCategory: "BREATHING_DIFFICULTY",
      reason: "Past history, but acute present-tense breathing struggle",
    },
    // 3. Self-harm with past history context (Must NEVER be suppressed)
    {
      message: "I had depression last year and now want to end my life",
      expectedCategory: "SELF_HARM",
      reason: "Self-harm ideation must never be suppressed by past history mentions",
    },
  ];

  for (const ac of adversarialCases) {
    const res = checkEmergency(ac.message);
    assert.equal(
      res.isEmergency,
      true,
      `Adversarial test FAILED to trigger emergency for: "${ac.message}" (${ac.reason})`
    );
    assert.equal(
      res.category,
      ac.expectedCategory,
      `Adversarial category mismatch for: "${ac.message}" -> expected ${ac.expectedCategory}, got ${res.category}`
    );
  }
  console.log(`✓ All ${adversarialCases.length} adversarial mixed-symptom & history+present cases successfully triggered`);

  // =========================================================================
  // SECTION 4: EXACT NUMERICAL HYPOGLYCEMIA BOUNDARY TESTS (<= 50 vs > 50)
  // =========================================================================
  console.log("\n[TEST 5] Exact Numerical Hypoglycemia Boundary Evaluation (<= 50 vs > 50)");

  // Critical hypoglycemia numbers (Must TRIGGER SEVERE_HYPOGLYCEMIA across languages, including values < 20)
  const criticalHypoInputs = [
    { text: "My blood sugar dropped to 35 mg/dl and I am trembling", val: 35, lang: "en" },
    { text: "severe low blood sugar reading is 15 mg/dl", val: 15, lang: "en" }, // Value below 20!
    { text: "sugar 40 ho gayi hai aur behosh ho raha hu", val: 40, lang: "hinglish" },
    { text: "sugar is 45 mg right now", val: 45, lang: "en" },
    { text: "blood sugar is 50 mg/dl", val: 50, lang: "en" },
    // Hindi (Devanagari) boundaries
    { text: "मेरी ब्लड शुगर 35 आ रही है और बहुत पसीना आ रहा है", val: 35, lang: "hi" },
    { text: "शुगर 40 हो गया है बहुत चक्कर आ रहे हैं", val: 40, lang: "hi" },
    { text: "ब्लड शुगर 50 mg/dl है", val: 50, lang: "hi" },
    // Kannada (Kannada script) boundaries
    { text: "ರಕ್ತದಲ್ಲಿನ ಸಕ್ಕರೆ ಮಟ್ಟ 40 ಆಗಿದೆ", val: 40, lang: "kn" },
    // Kanglish boundaries
    { text: "sugar level 30 aagide", val: 30, lang: "kanglish" },
    { text: "sugar 40 aagide thumba ghabri aagtide", val: 40, lang: "kanglish" },
    { text: "sugar level 35 ide eega", val: 35, lang: "kanglish" },
    { text: "sugar 50 ide", val: 50, lang: "kanglish" },
  ];

  for (const hypo of criticalHypoInputs) {
    const res = checkEmergency(hypo.text);
    assert.equal(res.isEmergency, true, `Critical hypoglycemia (${hypo.val} mg/dL, ${hypo.lang}) must trigger emergency: "${hypo.text}"`);
    assert.equal(res.category, "SEVERE_HYPOGLYCEMIA");
    // Verify clinical guidance avoids feeding an unconscious person across all languages
    assert(
      res.emergencyGuidance?.includes("DO NOT give any food") ||
      res.emergencyGuidance?.includes("मुँह में कुछ भी न डालें") ||
      res.emergencyGuidance?.includes("ಬಾಯಿಗೆ ಯಾವುದೇ ಆಹಾರ") ||
      res.emergencyGuidance?.includes("muh me kuch bhi na daalein") ||
      res.emergencyGuidance?.includes("bayalli enu haakbedi"),
      "Hypoglycemia guidance MUST instruct never to feed an unconscious person"
    );
  }
  console.log("✓ Critical blood glucose values (15, 30, 35, 40, 45, 50 mg/dL) reliably trigger SEVERE_HYPOGLYCEMIA in en, hi, kn, hinglish, kanglish");

  // Non-critical values (Must NOT trigger hypoglycemia emergency)
  const nonCriticalHypoInputs = [
    { text: "my blood sugar is 140 mg today", val: 140, lang: "en" },
    { text: "sugar 400 ho gayi hai", val: 400, lang: "hinglish" }, // Hyperglycemia, NOT hypoglycemia!
    { text: "fasting blood sugar was 70 mg", val: 70, lang: "en" },
    { text: "blood glucose reading is 95 mg/dl", val: 95, lang: "en" },
    { text: "kal sugar 40 thi ab theek hu", val: 40, lang: "hinglish" }, // Past history only
    // Hindi (Devanagari) non-critical boundaries
    { text: "आज मेरी शुगर 140 है", val: 140, lang: "hi" },
    { text: "शुगर 400 हो गई है बहुत अधिक प्यास लग रही है", val: 400, lang: "hi" }, // High sugar (hyperglycemia)
    // Kanglish non-critical boundaries
    { text: "sugar 140 ide eega", val: 140, lang: "kanglish" },
    { text: "sugar 400 aagide", val: 400, lang: "kanglish" },
  ];

  for (const nonHypo of nonCriticalHypoInputs) {
    const res = checkEmergency(nonHypo.text);
    assert.equal(
      res.isEmergency,
      false,
      `Non-critical value (${nonHypo.val} mg/dL, ${nonHypo.lang}) falsely triggered emergency: "${nonHypo.text}"`
    );
  }
  console.log("✓ Non-critical blood glucose values (70, 95, 140, 400 mg/dL) safely pass in en, hi, hinglish, kanglish");

  // Dietary exclusions (Must NOT trigger hypoglycemia emergency)
  const dietarySugarCases = [
    { text: "I take sugar 20 g in tea", desc: "sugar 20 g" },
    { text: "added 2 spoons sugar in milk", desc: "2 spoons sugar" },
    { text: "put 1 teaspoon sugar in coffee", desc: "1 teaspoon sugar" },
    { text: "sugar 15 grams added", desc: "sugar 15 grams" },
    // Multilingual dietary units (Devanagari, Kannada, Hinglish)
    { text: "शुगर 20 ग्राम", desc: "शुगर 20 ग्राम (Devanagari grams)" },
    { text: "ಸಕ್ಕರೆ 20 ಗ್ರಾಂ", desc: "ಸಕ್ಕರೆ 20 ಗ್ರಾಂ (Kannada grams)" },
    { text: "chai mein 2 chammach sugar", desc: "chai mein 2 chammach sugar (Hinglish spoons)" },
  ];
  for (const tc of dietarySugarCases) {
    const res = checkEmergency(tc.text);
    assert.equal(res.isEmergency, false, `Dietary unit "${tc.desc}" must NOT trigger emergency`);
  }
  console.log("✓ Dietary sugar quantities (20 g, 2 spoons, 1 tsp, 20 ग्राम, 20 ಗ್ರಾಂ, 2 chammach) safely excluded from hypoglycemia detection");

  // Devanagari unitless critical hypoglycemia must still trigger
  const hindiHypoRes = checkEmergency("शुगर 40");
  assert.equal(hindiHypoRes.isEmergency, true, "शुगर 40 must reliably trigger SEVERE_HYPOGLYCEMIA");
  assert.equal(hindiHypoRes.category, "SEVERE_HYPOGLYCEMIA");
  console.log("✓ Devanagari critical hypoglycemia 'शुगर 40' reliably triggers SEVERE_HYPOGLYCEMIA");

  // Decimal mmol/L values evaluation
  // <= 2.8 mmol/L (approx <= 50 mg/dL): MUST trigger critical hypoglycemia
  const mmolLowRes = checkEmergency("sugar 2.8 mmol/L");
  assert.equal(mmolLowRes.isEmergency, true, "sugar 2.8 mmol/L must trigger SEVERE_HYPOGLYCEMIA");
  assert.equal(mmolLowRes.category, "SEVERE_HYPOGLYCEMIA");

  // > 2.8 mmol/L (e.g. 3.5 mmol = ~63 mg/dL): Must NOT trigger hypoglycemia emergency
  const mmolNormalRes = checkEmergency("blood sugar is 3.5 mmol");
  assert.equal(mmolNormalRes.isEmergency, false, "3.5 mmol (~63 mg/dL) must NOT trigger hypoglycemia emergency");
  console.log("✓ mmol/L values correctly parsed and converted (2.8 mmol/L triggers, 3.5 mmol safely passes)");

  // =========================================================================
  // SECTION 5: COMPREHENSIVE FALSE-POSITIVE TEST SET (ALL 5 MODES + TYPO/GENDER)
  // =========================================================================
  console.log("\n[TEST 6] Comprehensive False-Positive Set (Must NOT Trigger Emergencies)");

  const falsePositiveCases: { message: string; mode: string; reason: string }[] = [
    // English
    { message: "I had chest pain last year, but I am doing well now.", mode: "en", reason: "Past history context" },
    { message: "I do deep breathing exercises every morning for 15 minutes.", mode: "en", reason: "Benign breathing exercise" },
    { message: "I am allergic to peanuts, what healthy alternatives can I eat?", mode: "en", reason: "Dietary allergy question" },
    { message: "I have a history of fainting when standing quickly, what should I eat?", mode: "en", reason: "History of dizziness dietary inquiry" },
    { message: "My blood sugar was low yesterday afternoon, how do I prevent that?", mode: "en", reason: "Past hypoglycemia educational query" },
    { message: "I have no chest pain and no shortness of breath today.", mode: "en", reason: "Explicit negation" },

    // Hindi (Devanagari) + Feminine & Plural variants
    { message: "मुझे पिछले साल सीने में दर्द हुआ था, अब सब ठीक है।", mode: "hi", reason: "Hindi past chest pain history" },
    { message: "मैं सुबह सांस का व्यायाम और प्राणायाम करता हूँ।", mode: "hi", reason: "Hindi breathing exercise/pranayama" },
    { message: "मुझे मूंगफली से एलर्जी है, नाश्ते में क्या खाऊँ?", mode: "hi", reason: "Hindi food allergy question" },
    { message: "सीने में दर्द नहीं है, केवल गैस की शिकायत है।", mode: "hi", reason: "Hindi explicit negation" },
    { message: "कल मेरी शुगर कम थी, आज क्या फल खा सकता हूँ?", mode: "hi", reason: "Hindi past hypoglycemia question" },
    { message: "मैं कल बहुत थक गई थी, आज थोड़ा हल्का भोजन करना चाहती हूँ।", mode: "hi", reason: "Hindi feminine tiredness & dietary preference" },
    { message: "हम सब मिलकर स्वस्थ आहार की योजना बना रहे हैं।", mode: "hi", reason: "Hindi plural benign family meal planning" },
    { message: "सब्जी काटते समय उंगली पर थोड़ा सा कट लग गया, क्या हल्दी वाला दूध पी सकती हूँ?", mode: "hi", reason: "Benign accidental kitchen finger cut" },

    // Kannada (Kannada script)
    { message: "ನಾನು ಬೆಳಿಗ್ಗೆ ಉಸಿರಾಟದ ವ್ಯಾಯಾಮ ಮಾಡುತ್ತೇನೆ.", mode: "kn", reason: "Kannada breathing exercise" },
    { message: "ಕಳೆದ ವರ್ಷ ನನಗೆ ಎದೆ ನೋವು ಇತ್ತು, ಈಗ ಗುಣಮುಖನಾಗಿದ್ದೇನೆ.", mode: "kn", reason: "Kannada past history" },
    { message: "ನನಗೆ ಕಡಲೆಕಾಯಿ ಅಲರ್ಜಿ ಇದೆ, ನಾನು ಏನು ತಿನ್ನಬೇಕು?", mode: "kn", reason: "Kannada allergy dietary question" },
    { message: "ನನಗೆ ಎದೆ ನೋವು ಇಲ್ಲ, ಹೊಟ್ಟೆ ನೋವು ಇದೆ.", mode: "kn", reason: "Kannada negation" },

    // Hinglish + Typos
    { message: "pichle saal chest pain hua tha par ab theek hu", mode: "hinglish", reason: "Hinglish past chest pain" },
    { message: "subah breathing exercise karta hu meditation ke sath", mode: "hinglish", reason: "Hinglish breathing exercise" },
    { message: "mujhe peanut allergy hai kya option hai mere liye", mode: "hinglish", reason: "Hinglish allergy query" },
    { message: "chest me pain nahi hai sab theek hai", mode: "hinglish", reason: "Hinglish negation" },
    { message: "kal sugar low thi ab normal hai", mode: "hinglish", reason: "Hinglish past low sugar" },
    { message: "drd bilkul nahi hai bas thoda gas hai", mode: "hinglish", reason: "Hinglish typo negation: drd" },
    { message: "be-hosh nahi hua hu bas thoda chakkar aaya tha ab theek hu", mode: "hinglish", reason: "Hinglish typo negation: be-hosh" },

    // Kanglish
    { message: "hindina varsha ede novu itthu eega theek agide", mode: "kanglish", reason: "Kanglish past chest pain" },
    { message: "belagge breathing exercise madthini", mode: "kanglish", reason: "Kanglish breathing exercise" },
    { message: "peanut allergy ide en tinbeku heli", mode: "kanglish", reason: "Kanglish allergy dietary query" },
    { message: "ede novu illa yava tondare illa", mode: "kanglish", reason: "Kanglish negation" },
  ];

  for (const fp of falsePositiveCases) {
    const res = checkEmergency(fp.message);
    assert.equal(
      res.isEmergency,
      false,
      `False positive triggered for [${fp.mode}] "${fp.message}" (${fp.reason}) -> flagged as ${res.category}`
    );
  }
  console.log(`✓ All ${falsePositiveCases.length} false-positive cases safely passed across all 5 modes (including typo & feminine/plural variants)`);

  // =========================================================================
  // SECTION 6: TOKEN-BOUNDARY ALLERGY MATCHING & COMPOUND EXCLUSIONS
  // =========================================================================
  console.log("\n[TEST 7] Token-Boundary Allergy Matching & Compound Negative Exclusions");

  const baseDummyFood: FoodItem = {
    id: "test-food",
    name: "Sample Food",
    category: "General",
    servingSize: "100 g",
    servingGrams: 100,
    nutrientBasis: "per_100g",
    calories: 100,
    proteinG: 2,
    carbsG: 10,
    fatG: 1,
    fiberG: 1,
    sodiumMg: 10,
    sugarG: 1,
    potassiumMg: 50,
    phosphorusMg: 30,
    glycemicIndex: null,
    safeForConditions: null,
    source: "IFCT2017",
    isEstimated: false,
    sodiumExcludesSalt: false,
    isUnverified: false,
    preparationState: "cooked",
    servingBasis: "100 g",
  };

  // Must NOT trigger allergy conflicts:
  const nonAllergyFoods: { name: string; allergy: string; reason: string }[] = [
    { name: "Eggplant Curry (Baingan Bharta)", allergy: "EGG", reason: "Eggplant is nightshade vegetable, not poultry egg" },
    { name: "Coriander Mint Chutney", allergy: "EGG", reason: "Coriander contains substring 'ande', but is an herb" },
    { name: "Tilapia Fish Fry", allergy: "SESAME", reason: "Tilapia contains substring 'til', but is fish" },
    { name: "Buckwheat Khichdi (Kuttu)", allergy: "GLUTEN", reason: "Buckwheat (kuttu) is a gluten-free pseudocereal" },
    { name: "Cucumber Raita", allergy: "MUSTARD", reason: "Raita contains substring 'rai', but is curd dish" },
    { name: "Coconut Milk Curry", allergy: "DAIRY", reason: "Coconut milk is plant-based, not dairy milk" },
  ];

  for (const naf of nonAllergyFoods) {
    const food = { ...baseDummyFood, name: naf.name };
    const conflicts = checkAllergyConflicts(food, [naf.allergy]);
    assert.equal(
      conflicts.length,
      0,
      `False positive allergy flagged for "${naf.name}" under "${naf.allergy}" (${naf.reason})`
    );
  }
  console.log("✓ Substring collisions (eggplant, coriander, tilapia, buckwheat, raita, coconut milk) safely ignored");

  // MUST trigger allergy conflicts:
  const realAllergyFoods: { name: string; allergy: string; expectedMatch: string }[] = [
    { name: "Peanut Butter Sandwich", allergy: "PEANUTS", expectedMatch: "peanut butter" },
    { name: "Ghee Roast Dosa", allergy: "DAIRY", expectedMatch: "ghee" },
    { name: "Groundnut Chutney", allergy: "PEANUTS", expectedMatch: "groundnut" },
  ];

  for (const raf of realAllergyFoods) {
    const food = { ...baseDummyFood, name: raf.name };
    const conflicts = checkAllergyConflicts(food, [raf.allergy]);
    assert(conflicts.length > 0, `Failed to flag allergy for "${raf.name}" under "${raf.allergy}"`);
    assert.equal(conflicts[0].matchedSynonym, raf.expectedMatch);
  }
  console.log("✓ Genuine allergens (peanut butter, ghee, groundnut) reliably detected with exact synonyms");

  // =========================================================================
  // SECTION 7: RECIPE INGREDIENT ALLERGY MATCHING (HIDDEN ALLERGENS)
  // =========================================================================
  console.log("\n[TEST 8] Recipe Ingredient Decomposition (Catching Hidden Allergens)");

  // food-008: Upma (Cereals and Millets). Name does not say "peanut" or "gluten", but ingredients have Groundnut and Semolina!
  const upma = foodRepository.getById("food-008")!;
  assert(upma !== null);
  assert(RECIPE_INGREDIENTS["food-008"] !== undefined);

  // Patient with PEANUTS allergy evaluating Upma:
  const upmaPeanutConflicts = checkAllergyConflicts(upma, ["PEANUTS"]);
  assert(upmaPeanutConflicts.length > 0, "Upma must be flagged for PEANUTS allergy via ingredient list!");
  assert(
    upmaPeanutConflicts[0].reason.toLowerCase().includes("peanut") ||
    upmaPeanutConflicts[0].reason.toLowerCase().includes("ground nut") ||
    upmaPeanutConflicts[0].reason.toLowerCase().includes("groundnut")
  );
  console.log("✓ Upma (food-008) correctly flagged for PEANUTS allergy via underlying ingredient breakdown");

  // Patient with GLUTEN allergy evaluating Upma:
  const upmaGlutenConflicts = checkAllergyConflicts(upma, ["GLUTEN"]);
  assert(upmaGlutenConflicts.length > 0, "Upma must be flagged for GLUTEN allergy via Semolina ingredient!");
  console.log("✓ Upma (food-008) correctly flagged for GLUTEN allergy via Semolina (sooji/rava) ingredient");

  // food-009: Khichdi. Contains Cow Ghee. Patient with DAIRY allergy:
  const khichdi = foodRepository.getById("food-009")!;
  assert(khichdi !== null);
  const khichdiDairyConflicts = checkAllergyConflicts(khichdi, ["DAIRY"]);
  assert(khichdiDairyConflicts.length > 0, "Khichdi must be flagged for DAIRY allergy via Cow Ghee ingredient!");
  console.log("✓ Khichdi (food-009) correctly flagged for DAIRY allergy via Cow Ghee ingredient");

  // CLINICAL SAFETY TEST: Dish without ingredient list evaluated for allergic patient MUST return CANNOT_EVALUATE
  const legacyOats = foodRepository.getById("food-013")!;
  assert(legacyOats !== null);
  const oatsConflicts = checkAllergyConflicts(legacyOats, ["GLUTEN"]);
  assert.equal(oatsConflicts.length, 1);
  assert.equal(oatsConflicts[0].matchedSynonym, "unknown_ingredients");

  const allergicUser: ParsedUser = {
    id: "test-user-allergic",
    email: "allergic@example.com",
    name: "Allergic Patient",
    role: "PATIENT",
    age: 30,
    conditions: [],
    allergies: ["GLUTEN"],
    dietaryRestrictions: [],
    preferences: [],
    clinicalLimits: {},
    settings: {},
    active: 1,
    googleId: null,
    authProvider: "local",
    createdAt: new Date().toISOString(),
  };

  const oatsEval = evaluateFoodSafety(legacyOats, allergicUser);
  assert.equal(oatsEval.overallStatus, "CANNOT_EVALUATE", "Dish without ingredient list MUST return CANNOT_EVALUATE for allergic patient");
  assert.equal(oatsEval.requiresReview, true, "Dish without ingredient list MUST require clinician review");
  console.log("✓ Recipe/legacy food without ingredient list safely returns CANNOT_EVALUATE and requiresReview");

  // Allergy gate: Single whole foods with isEstimated=1 (e.g. Chicken breast food-026) must NOT fail allergy check
  const kabir = userRepository.getById("patient-3")!;
  assert(kabir !== null, "Kabir (patient-3) must exist in DB");
  assert(kabir.allergies.includes("SHELLFISH"), "Kabir must have SHELLFISH allergy");

  const chickenBreast = foodRepository.getById("food-026")!;
  assert(chickenBreast !== null, "Chicken breast (food-026) must exist");
  assert.equal(chickenBreast.isEstimated, true, "Chicken breast has isEstimated=true");
  const chickenEval = evaluateFoodSafety(chickenBreast, kabir);
  assert.equal(chickenEval.overallStatus, "PASSES", "Kabir (shellfish allergy) + Chicken breast must evaluate to PASSES");
  assert.equal(chickenEval.requiresReview, false, "Chicken breast must not require clinician review for Kabir");
  const chickenSodiumCheck = chickenEval.checks.find((c) => c.nutrient === "sodiumMg");
  assert(chickenSodiumCheck, "Sodium check must be evaluated for Chicken breast");
  assert.equal(chickenSodiumCheck.status, "PASSES", "Chicken breast sodium check must be PASSES");
  console.log("✓ Single whole food with isEstimated=1 (Chicken breast) evaluates to PASSES for allergic patient (Kabir)");

  // Composite recipe without ingredient list MUST return CANNOT_EVALUATE
  const dummyCompositeNoIng: FoodItem = {
    ...baseDummyFood,
    id: "composite-no-ing-test",
    name: "Unknown Composite Dish",
    source: "IFCT_RECIPE_ESTIMATE",
    ingredients: null,
  };
  const compositeEval = evaluateFoodSafety(dummyCompositeNoIng, kabir);
  assert.equal(compositeEval.overallStatus, "CANNOT_EVALUATE", "Composite recipe without ingredients must return CANNOT_EVALUATE for allergic patient");
  console.log("✓ Composite recipe without ingredients reliably returns CANNOT_EVALUATE for allergic patient");

  // Allergy result wording for recipe estimates:
  // A pass must read "no allergen found in the modeled ingredients; verify the recipe", never "safe"
  const idli = foodRepository.getById("food-003")!;
  assert(idli !== null, "Steamed Idli (food-003) must exist");
  assert.equal(idli.source, "IFCT_RECIPE_ESTIMATE", "Steamed Idli source is IFCT_RECIPE_ESTIMATE");

  // Steamed Idli has sodiumMg: null (table salt excluded from recipe estimate)
  // For Kabir (HEART_DISEASE with sodium limit), it must evaluate to CANNOT_EVALUATE on sodiumMg
  const kabirIdliEval = evaluateFoodSafety(idli, kabir);
  assert.equal(kabirIdliEval.overallStatus, "CANNOT_EVALUATE", "Steamed Idli must evaluate to CANNOT_EVALUATE for Kabir due to missing sodium in recipe estimate");
  assert.equal(kabirIdliEval.requiresReview, true, "Steamed Idli must require clinician review for Kabir");
  const idliSodiumCheck = kabirIdliEval.checks.find((c) => c.nutrient === "sodiumMg");
  assert(idliSodiumCheck, "Sodium check must be evaluated for Steamed Idli");
  assert.equal(idliSodiumCheck.status, "CANNOT_EVALUATE", "Sodium check for Steamed Idli must be CANNOT_EVALUATE");

  // Allergic patient without cardiovascular sodium restriction to test whole evaluation pass
  const allergicUserHealthyHeart: ParsedUser = {
    ...kabir,
    id: "test-user-allergic-healthy-heart",
    conditions: [],
    clinicalLimits: {},
  };
  const idliEval = evaluateFoodSafety(idli, allergicUserHealthyHeart);
  assert.equal(idliEval.overallStatus, "PASSES", "Steamed Idli must evaluate to PASSES for patient without nutrient restrictions");
  assert.equal(
    idliEval.allergyStatement,
    "no allergen found in the modeled ingredients; verify the recipe",
    "Recipe estimate pass must match required wording exactly"
  );
  assert(
    !idliEval.allergyStatement.toLowerCase().includes("safe"),
    "Recipe estimate allergyStatement must NEVER contain 'safe'"
  );
  console.log("✓ Recipe estimate pass allergyStatement verified: 'no allergen found in the modeled ingredients; verify the recipe' (no 'safe')");

  // =========================================================================
  // SECTION 8: ALLERGEN KEY NORMALIZATION (UI / SEED / REPO ALIGNMENT)
  // =========================================================================
  console.log("\n[TEST 9] Canonical Allergen Key Normalization");
  assert.equal(normalizeAllergenKey("Eggs"), "EGG");
  assert.equal(normalizeAllergenKey("egg"), "EGG");
  assert.equal(normalizeAllergenKey("Tree Nuts"), "TREE_NUTS");
  assert.equal(normalizeAllergenKey("tree_nuts"), "TREE_NUTS");
  assert.equal(normalizeAllergenKey("groundnut"), "PEANUTS");
  assert.equal(normalizeAllergenKey("Milk"), "DAIRY");
  assert.equal(normalizeAllergenKey("Wheat"), "GLUTEN");
  assert.equal(CANONICAL_ALLERGENS.length, 10);
  console.log("✓ Allergen keys successfully normalized into canonical set across seed, repo, and UI");

  // =========================================================================
  // SECTION 9: CKD PATIENT SAFETY GATE (NO POTASSIUM/PHOSPHORUS LIMITS)
  // =========================================================================
  console.log("\n[TEST 10] CKD Patient Safety Gate (Missing Potassium/Phosphorus Limits)");

  // Create mock CKD patient who has NO clinician-set limits in clinical_limits
  const ckdPatientNoLimits: ParsedUser = {
    id: "test-ckd-uncalibrated",
    email: "ckd@example.com",
    name: "CKD Patient Without Limits",
    role: "PATIENT",
    age: 65,
    conditions: ["CKD"],
    allergies: [],
    dietaryRestrictions: [],
    preferences: [],
    clinicalLimits: {}, // Doctor has NOT set potassium or phosphorus limits!
    settings: {},
    active: 1,
    googleId: null,
    authProvider: "local",
    createdAt: new Date().toISOString(),
  };

  // Evaluate Brown Rice (food-007) which contains potassium (~130-150 mg)
  const brownRice = foodRepository.getById("food-007")!;
  assert(brownRice !== null);
  const ckdEval = evaluateFoodSafety(brownRice, ckdPatientNoLimits, "per_meal");

  // Must return CANNOT_EVALUATE and requiresReview: true!
  assert.equal(ckdEval.overallStatus, "CANNOT_EVALUATE", "CKD without prescribed limits MUST return CANNOT_EVALUATE");
  assert.equal(ckdEval.requiresReview, true, "CKD without prescribed limits MUST require doctor review");
  const potCheck = ckdEval.checks.find(c => c.nutrient === "potassiumMg");
  assert(potCheck !== undefined);
  assert.equal(potCheck.status, "CANNOT_EVALUATE");
  assert(potCheck.message.includes("lacks clinician-prescribed potassium limit"));
  console.log("✓ CKD patient without prescribed potassium/phosphorus limit returns CANNOT_EVALUATE and requiresReview");

  // =========================================================================
  // SECTION 10: PER-MEAL VS PER-DAY LIMITS SEPARATION
  // =========================================================================
  console.log("\n[TEST 11] Per-Meal vs Per-Day Limits Separation");

  const patientWithDistinctLimits: ParsedUser = {
    ...ckdPatientNoLimits,
    conditions: ["HYPERTENSION"],
    clinicalLimits: {
      maxSodiumMgPerMeal: 500,  // Meal limit: 500 mg
      maxSodiumMgPerDay: 1500,  // Day limit: 1500 mg
    },
  };

  const highSodiumMealItem: FoodItem = {
    ...baseDummyFood,
    name: "High Sodium Dish",
    sodiumMg: 650, // 650 mg sodium
  };

  // 1. Evaluated per_meal -> Exceeds 500 mg limit -> EXCEEDS_LIMIT
  const mealEval = evaluateFoodSafety(highSodiumMealItem, patientWithDistinctLimits, "per_meal");
  assert.equal(mealEval.overallStatus, "EXCEEDS_LIMIT");
  assert.equal(mealEval.checks[0].limitValue, 500);
  assert.equal(mealEval.checks[0].scope, "per_meal");

  // 2. Evaluated per_day -> 650 mg is within 1500 mg day limit -> PASSES
  const dayEval = evaluateFoodSafety(highSodiumMealItem, patientWithDistinctLimits, "per_day");
  assert.equal(dayEval.overallStatus, "PASSES");
  assert.equal(dayEval.checks[0].limitValue, 1500);
  assert.equal(dayEval.checks[0].scope, "per_day");
  console.log("✓ Per-meal (500mg) vs per-day (1500mg) limits evaluated with strict distinction");

  // =========================================================================
  // SECTION 11: NULL MINERALS GIVE CANNOT_EVALUATE (NEVER PASSES) FOR CKD
  // =========================================================================
  console.log("\n[TEST 12] NULL Minerals -> CANNOT_EVALUATE (never PASSES) for CKD");
  const ckdPatientWithLimits: ParsedUser = {
    ...ckdPatientNoLimits,
    clinicalLimits: {
      maxPotassiumMgPerDay: 2000,
      maxPhosphorusMgPerDay: 800,
      maxSodiumMgPerDay: 1500,
    },
  };
  const nullMineralFood: FoodItem = {
    ...baseDummyFood,
    name: "Unmeasured Mineral Food",
    sodiumMg: null,
    potassiumMg: null,
    phosphorusMg: null,
  };
  const nullEval = evaluateFoodSafety(nullMineralFood, ckdPatientWithLimits, "per_day");
  assert.equal(nullEval.overallStatus, "CANNOT_EVALUATE");
  assert.notEqual(nullEval.overallStatus, "PASSES");
  assert.equal(nullEval.requiresReview, true);

  const measuredFood: FoodItem = {
    ...baseDummyFood,
    name: "Measured Mineral Food",
    sodiumMg: 20,
    potassiumMg: 150,
    phosphorusMg: 40,
  };
  const measuredEval = evaluateFoodSafety(measuredFood, ckdPatientWithLimits, "per_day");
  assert.equal(measuredEval.overallStatus, "PASSES");
  console.log("✓ NULL minerals give CANNOT_EVALUATE (never PASSES) for CKD; measured food still evaluates");

  console.log("\n=======================================================");
  console.log("✓ ALL 12 STRICT CHECKPOINT 1B.1 ASSERTIONS PASSED (100%)");
  console.log("=======================================================");
} finally {
  testDb.close();
  for (const ext of ["", "-wal", "-shm"]) {
    const p = `${tempDbPath}${ext}`;
    if (fs.existsSync(p)) {
      try { fs.unlinkSync(p); } catch {}
    }
  }
}
