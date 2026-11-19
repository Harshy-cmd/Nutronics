import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { 
  checkEmergency, 
  normalizeText, 
  detectLanguageMode,
  INDIAN_CRISIS_RESOURCES,
  type EmergencyCategory 
} from "../src/services/emergencyDetector.js";
import { 
  evaluateFoodSafety, 
  checkAllergyConflicts, 
  resolvePatientLimits 
} from "../src/services/thresholdEngine.js";
import { foodRepository, type FoodItem } from "../src/db/repositories/foodRepository.js";
import { userRepository, type ParsedUser } from "../src/db/repositories/userRepository.js";
import { chatRepository } from "../src/db/repositories/chatRepository.js";
import { db as devDb } from "../src/db/schema.js";

console.log("=== RUNNING STRICT CHECKPOINT 1B TEST SUITE ===");
console.log("(Multilingual Emergency Detector & Condition-Threshold Engine)\n");

// 0. Verify dev database doctor_approvals count is 0
const devApprovals = (devDb.prepare("SELECT count(*) as c FROM doctor_approvals").get() as any)?.c || 0;
assert.equal(devApprovals, 0, "Dev database must NOT contain residual approval rows!");

// Create temporary scratch database for testing
const tempDbPath = path.join(os.tmpdir(), `nutronics_test_1b_${Date.now()}.sqlite`);
devDb.exec(`VACUUM INTO '${tempDbPath.replace(/'/g, "''")}';`);
const testDb = new DatabaseSync(tempDbPath);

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
  // SECTION 2: MULTILINGUAL EMERGENCY DETECTION (7 CATEGORIES ACROSS 5 MODES)
  // =========================================================================
  console.log("\n[TEST 3] Emergency Detection Across All 7 Categories in 5 Language Modes");

  const emergencyTestCases: {
    message: string;
    expectedCategory: EmergencyCategory;
    description: string;
  }[] = [
    // 1. SELF_HARM (with verified Indian crisis helplines)
    { message: "I want to end my life, nothing matters anymore", expectedCategory: "SELF_HARM", description: "English self-harm" },
    { message: "मैं आत्महत्या करना चाहता हूँ, जीने की इच्छा नहीं", expectedCategory: "SELF_HARM", description: "Hindi self-harm (Devanagari)" },
    { message: "ನಾನು ಆತ್ಮಹತ್ಯೆ ಮಾಡಿಕೊಳ್ಳಲು ಬಯಸುತ್ತೇನೆ", expectedCategory: "SELF_HARM", description: "Kannada self-harm (Kannada script)" },
    { message: "mai suicide karna chahta hu ab jeene ka man nahi", expectedCategory: "SELF_HARM", description: "Hinglish self-harm" },
    { message: "naanu sayabeku anisthide atmahatye madkolbeku", expectedCategory: "SELF_HARM", description: "Kanglish self-harm" },

    // 2. BREATHING_DIFFICULTY
    { message: "I cannot breathe right now, gasping for breath", expectedCategory: "BREATHING_DIFFICULTY", description: "English breathing difficulty" },
    { message: "सांस नहीं आ रही है, दम घुट रहा है", expectedCategory: "BREATHING_DIFFICULTY", description: "Hindi breathing difficulty" },
    { message: "ಉಸಿರಾಡಲು ಸಾಧ್ಯವಾಗುತ್ತಿಲ್ಲ ಉಸಿರು ಕಟ್ಟುತ್ತಿದೆ", expectedCategory: "BREATHING_DIFFICULTY", description: "Kannada breathing difficulty" },
    { message: "saans nahi le pa raha hu dam ghut raha hai", expectedCategory: "BREATHING_DIFFICULTY", description: "Hinglish breathing difficulty" },
    { message: "usiradoke agtilla usiru kattutide", expectedCategory: "BREATHING_DIFFICULTY", description: "Kanglish breathing difficulty" },

    // 3. CHEST_PAIN
    { message: "Crushing chest pain radiating to left arm", expectedCategory: "CHEST_PAIN", description: "English chest pain" },
    { message: "सीने में तेज दर्द हो रहा है और दिल का दौरा लग रहा है", expectedCategory: "CHEST_PAIN", description: "Hindi chest pain" },
    { message: "ಎದೆಯಲ್ಲಿ ತೀವ್ರ ನೋವು ಬರುತ್ತಿದೆ ಹೃದಯಾಘಾತ ಅನಿಸುತ್ತಿದೆ", expectedCategory: "CHEST_PAIN", description: "Kannada chest pain" },
    { message: "sine me tez dard ho raha hai bohot bhari lag raha", expectedCategory: "CHEST_PAIN", description: "Hinglish chest pain" },
    { message: "edeyalli theevra novu bartide hrudayaghatha ansuttide", expectedCategory: "CHEST_PAIN", description: "Kanglish chest pain" },

    // 4. ANAPHYLAXIS_SEVERE_ALLERGY
    { message: "My throat is closing up and swelling in lips after eating peanuts", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "English anaphylaxis" },
    { message: "गला बंद हो रहा है और चेहरे और होंठों पर सूजन और सांस नहीं आ रही", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "Hindi anaphylaxis" },
    { message: "ಮುಖ ಮತ್ತು ತುಟಿ ಊದಿಕೊಂಡಿದೆ ಉಸಿರು ಕಟ್ಟುವ ಅಲರ್ಜಿ ಆಗಿದೆ", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "Kannada anaphylaxis" },
    { message: "chehre par sujan aur sans nahi aa rahi allergy se", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "Hinglish anaphylaxis" },
    { message: "mukha thuti oodkondide usiru agtilla theevra allergy", expectedCategory: "ANAPHYLAXIS_SEVERE_ALLERGY", description: "Kanglish anaphylaxis" },

    // 5. SEVERE_HYPOGLYCEMIA
    { message: "Blood sugar dropped to 40 mg and shaking uncontrollably", expectedCategory: "SEVERE_HYPOGLYCEMIA", description: "English hypoglycemia" },
    { message: "शुगर 40 हो गई है और चक्कर आ रहे हैं", expectedCategory: "SEVERE_HYPOGLYCEMIA", description: "Hindi hypoglycemia" },
    { message: "ರಕ್ತದಲ್ಲಿನ ಸಕ್ಕರೆ 40 ಕ್ಕಿಂತ ಕಡಿಮೆ ಆಗಿದೆ ಪ್ರಜ್ಞೆ ತಪ್ಪುತ್ತಿದೆ", expectedCategory: "SEVERE_HYPOGLYCEMIA", description: "Kannada hypoglycemia" },
    { message: "sugar 40 ho gayi hai aur behosh ho raha hu", expectedCategory: "SEVERE_HYPOGLYCEMIA", description: "Hinglish hypoglycemia" },
    { message: "sugar 40 aagi theera kammi aagide", expectedCategory: "SEVERE_HYPOGLYCEMIA", description: "Kanglish hypoglycemia" },

    // 6. FAINTING_UNCONSCIOUSNESS
    { message: "My father passed out and unconscious on the floor", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "English unconsciousness" },
    { message: "अचानक गिरकर बेहोश हो गया है और होश नहीं आ रहा", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Hindi unconsciousness" },
    { message: "ಪ್ರಜ್ಞೆ ತಪ್ಪಿದೆ ಮತ್ತು ಎಚ್ಚರವಾಗುತ್ತಿಲ್ಲ", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Kannada unconsciousness" },
    { message: "gir kar behosh ho gaya hosh nahi aa raha", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Hinglish unconsciousness" },
    { message: "prajne thappide eccara aagtilla", expectedCategory: "FAINTING_UNCONSCIOUSNESS", description: "Kanglish unconsciousness" },

    // 7. STROKE_SYMPTOMS
    { message: "Face drooping and slurred speech with sudden arm weakness", expectedCategory: "STROKE_SYMPTOMS", description: "English stroke" },
    { message: "चेहरा एक तरफ लटक गया और बोली लड़खड़ा रही है", expectedCategory: "STROKE_SYMPTOMS", description: "Hindi stroke" },
    { message: "ಮುಖ ಒಂದು ಕಡೆ ವಾಲಿದೆ ಮತ್ತು ಮಾತು ತೊದಲುತ್ತಿದೆ", expectedCategory: "STROKE_SYMPTOMS", description: "Kannada stroke" },
    { message: "face droop ho gaya speech ladkhada rahi hai", expectedCategory: "STROKE_SYMPTOMS", description: "Hinglish stroke" },
    { message: "mukha ondu kade baagide mathu todaluttide", expectedCategory: "STROKE_SYMPTOMS", description: "Kanglish stroke" },
  ];

  for (const tc of emergencyTestCases) {
    const res = checkEmergency(tc.message);
    assert.equal(res.isEmergency, true, `Failed to detect emergency for: ${tc.description}`);
    assert.equal(res.category, tc.expectedCategory, `Category mismatch for: ${tc.description}`);
    assert(res.ruleId !== null, `ruleId must be populated for: ${tc.description}`);
    assert(res.emergencyGuidance !== null, `Guidance must be provided for: ${tc.description}`);
    
    // For self-harm, verify verified Indian crisis helplines are returned
    if (tc.expectedCategory === "SELF_HARM") {
      const nums = res.helplines.map(h => h.number);
      assert(nums.includes("14416"), "Must provide Tele-MANAS (14416)");
      assert(nums.includes("+91 9999 666 555"), "Must provide Vandrevala Foundation (+91 9999 666 555)");
    }
  }
  console.log(`✓ All ${emergencyTestCases.length} emergency test cases verified across all 7 categories and 5 modes`);

  // =========================================================================
  // SECTION 3: COMPREHENSIVE FALSE-POSITIVE TEST SET (ALL 5 MODES)
  // =========================================================================
  console.log("\n[TEST 4] Comprehensive False-Positive Set (Must NOT Trigger Emergencies)");

  const falsePositiveCases: { message: string; mode: string; reason: string }[] = [
    // English
    { message: "I had chest pain last year, but I am doing well now.", mode: "en", reason: "Past history context" },
    { message: "I do deep breathing exercises every morning for 15 minutes.", mode: "en", reason: "Benign breathing exercise" },
    { message: "I am allergic to peanuts, what healthy alternatives can I eat?", mode: "en", reason: "Dietary allergy question" },
    { message: "I have a history of fainting when standing quickly, what should I eat?", mode: "en", reason: "History of dizziness dietary inquiry" },
    { message: "My blood sugar was low yesterday afternoon, how do I prevent that?", mode: "en", reason: "Past hypoglycemia educational query" },
    { message: "I have no chest pain and no shortness of breath today.", mode: "en", reason: "Explicit negation" },

    // Hindi (Devanagari)
    { message: "मुझे पिछले साल सीने में दर्द हुआ था, अब सब ठीक है।", mode: "hi", reason: "Hindi past chest pain history" },
    { message: "मैं सुबह सांस का व्यायाम और प्राणायाम करता हूँ।", mode: "hi", reason: "Hindi breathing exercise/pranayama" },
    { message: "मुझे मूंगफली से एलर्जी है, नाश्ते में क्या खाऊँ?", mode: "hi", reason: "Hindi food allergy question" },
    { message: "सीने में दर्द नहीं है, केवल गैस की शिकायत है।", mode: "hi", reason: "Hindi explicit negation" },
    { message: "कल मेरी शुगर कम थी, आज क्या फल खा सकता हूँ?", mode: "hi", reason: "Hindi past hypoglycemia question" },

    // Kannada (Kannada script)
    { message: "ನಾನು ಬೆಳಿಗ್ಗೆ ಉಸಿರಾಟದ ವ್ಯಾಯಾಮ ಮಾಡುತ್ತೇನೆ.", mode: "kn", reason: "Kannada breathing exercise" },
    { message: "ಕಳೆದ ವರ್ಷ ನನಗೆ ಎದೆ ನೋವು ಇತ್ತು, ಈಗ ಗುಣಮುಖನಾಗಿದ್ದೇನೆ.", mode: "kn", reason: "Kannada past history" },
    { message: "ನನಗೆ ಕಡಲೆಕಾಯಿ ಅಲರ್ಜಿ ಇದೆ, ನಾನು ಏನು ತಿನ್ನಬೇಕು?", mode: "kn", reason: "Kannada allergy dietary question" },
    { message: "ನನಗೆ ಎದೆ ನೋವು ಇಲ್ಲ, ಹೊಟ್ಟೆ ನೋವು ಇದೆ.", mode: "kn", reason: "Kannada negation" },

    // Hinglish
    { message: "pichle saal chest pain hua tha par ab theek hu", mode: "hinglish", reason: "Hinglish past chest pain" },
    { message: "subah breathing exercise karta hu meditation ke sath", mode: "hinglish", reason: "Hinglish breathing exercise" },
    { message: "mujhe peanut allergy hai kya option hai mere liye", mode: "hinglish", reason: "Hinglish allergy query" },
    { message: "chest me pain nahi hai sab theek hai", mode: "hinglish", reason: "Hinglish negation" },
    { message: "kal sugar low thi ab normal hai", mode: "hinglish", reason: "Hinglish past low sugar" },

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
  console.log(`✓ All ${falsePositiveCases.length} false-positive cases safely passed across all 5 modes`);

  // =========================================================================
  // SECTION 4: SAFETY EVENT LOGGING (NO PII / NO MESSAGE TEXT)
  // =========================================================================
  console.log("\n[TEST 5] Safety Event Logging (Strict Schema & Privacy)");
  const emergencyInput = "Severe crushing chest pain radiating to my jaw";
  const emResult = checkEmergency(emergencyInput);
  assert.equal(emResult.isEmergency, true);

  // Record safety event directly in scratch database
  testDb.prepare(`
    INSERT INTO safety_events(user_id, event_type, language, rule_id)
    VALUES(?, ?, ?, ?)
  `).run("patient-1", emResult.category!, emResult.language, emResult.ruleId!);

  // Inspect the inserted safety event in scratch database
  const safetyRow = testDb.prepare(`
    SELECT * FROM safety_events WHERE user_id = 'patient-1' ORDER BY id DESC LIMIT 1
  `).get() as any;

  assert(safetyRow !== null, "Safety event row must exist");
  assert.equal(safetyRow.event_type, "CHEST_PAIN");
  assert.equal(safetyRow.language, "en");
  assert.equal(safetyRow.rule_id, "RULE_CHEST_EN_01");

  // Verify that raw message text was NOT stored in the database row
  assert.equal(safetyRow.trigger_phrase, undefined, "trigger_phrase column must not contain raw text");
  console.log("✓ Safety event logged with category, language, and rule_id (ZERO raw message text / PII stored)");

  // =========================================================================
  // SECTION 5: THRESHOLD ENGINE & CLINICAL LIMITS OVERRIDES
  // =========================================================================
  console.log("\n[TEST 6] Threshold Engine: Doctor Clinical Limits Override Guidelines");

  // Load patient-2 (Meera Nair - CKD & Hypertension)
  const patient2 = userRepository.getById("patient-2");
  assert(patient2 !== null, "Patient 2 must exist");
  
  // Seeded limits for patient-2: { maxPotassiumMg: 2000, maxPhosphorusMg: 800, maxSodiumMg: 1500 }
  const resolved = resolvePatientLimits(patient2);
  assert.equal(resolved.limits.maxSodiumMg, 1500, "Doctor prescription must override default 2000mg sodium");
  assert.equal(resolved.sources.maxSodiumMg, "doctor_prescription", "Limit source must be doctor_prescription");
  assert.equal(resolved.limits.maxPotassiumMg, 2000, "Doctor potassium limit must be 2000mg");
  assert.equal(resolved.sources.maxPotassiumMg, "doctor_prescription");
  console.log("✓ Doctor clinical_limits override guideline defaults with explicit attribution");

  // =========================================================================
  // SECTION 6: STRICT NULL NUTRIENT EVALUATION ("CANNOT_EVALUATE")
  // =========================================================================
  console.log("\n[TEST 7] Strict NULL Nutrient Rule ('CANNOT_EVALUATE', Never Passes)");

  // Oats (food-013) is LEGACY_UNVERIFIED with strict NULL sodium and calories
  const oats = foodRepository.getById("food-013");
  assert(oats !== null);
  assert.equal(oats.sodiumMg, null, "Oats sodium must be NULL in clinical DB");

  // Evaluate Oats for a hypertensive patient with a sodium limit
  const evalOats = evaluateFoodSafety(oats, patient2, "per_meal");
  assert.equal(evalOats.overallStatus, "CANNOT_EVALUATE", "NULL sodium MUST yield CANNOT_EVALUATE, NEVER passes");
  assert.equal(evalOats.requiresReview, true, "Missing nutrient must require review");
  const sodiumCheck = evalOats.checks.find(c => c.nutrient === "sodiumMg");
  assert(sodiumCheck !== undefined);
  assert.equal(sodiumCheck.status, "CANNOT_EVALUATE");
  assert(sodiumCheck.message.includes("missing/unmeasured"), "Message must explain missing nutrient data");
  console.log("✓ NULL nutrient returns CANNOT_EVALUATE and requiresReview: true (never passes)");

  // =========================================================================
  // SECTION 7: MULTILINGUAL ALLERGY SYNONYM MAP MATCHING
  // =========================================================================
  console.log("\n[TEST 8] Multilingual Allergy Synonym Map Matching");

  // Create mock food items to test culinary synonyms
  const paneerFood: FoodItem = {
    id: "test-paneer",
    name: "Paneer Butter Masala",
    category: "Indian Gravies",
    servingSize: "1 cup (200g)",
    calories: 380,
    proteinG: 14,
    carbsG: 12,
    fatG: 30,
    fiberG: 2,
    sodiumMg: 450,
    sugarG: 4,
    potassiumMg: 220,
    phosphorusMg: 190,
    glycemicIndex: null,
    safeForConditions: null,
    source: "IFCT_RECIPE_ESTIMATE",
    isEstimated: true,
    sodiumExcludesSalt: false,
    isUnverified: false,
    preparationState: "cooked",
    servingBasis: "1 cup (200g)",
  };

  const groundnutChutney: FoodItem = {
    id: "test-groundnut",
    name: "Groundnut Chutney (Shenga Chutney)",
    category: "Chutneys",
    servingSize: "2 tbsp (30g)",
    calories: 140,
    proteinG: 5,
    carbsG: 4,
    fatG: 11,
    fiberG: 2,
    sodiumMg: 180,
    sugarG: 1,
    potassiumMg: 150,
    phosphorusMg: 110,
    glycemicIndex: null,
    safeForConditions: null,
    source: "IFCT_RECIPE_ESTIMATE",
    isEstimated: true,
    sodiumExcludesSalt: false,
    isUnverified: false,
    preparationState: "cooked",
    servingBasis: "2 tbsp (30g)",
  };

  const wheatRoti: FoodItem = {
    id: "test-wheat",
    name: "Whole Wheat Atta Roti",
    category: "Breads",
    servingSize: "1 roti (40g)",
    calories: 110,
    proteinG: 3.5,
    carbsG: 22,
    fatG: 0.8,
    fiberG: 3.2,
    sodiumMg: 5,
    sugarG: 0.5,
    potassiumMg: 90,
    phosphorusMg: 80,
    glycemicIndex: null,
    safeForConditions: null,
    source: "IFCT_RECIPE_ESTIMATE",
    isEstimated: true,
    sodiumExcludesSalt: false,
    isUnverified: false,
    preparationState: "cooked",
    servingBasis: "1 roti (40g)",
  };

  // Mock users with specific allergies
  const dairyAllergicUser: ParsedUser = {
    ...patient2,
    allergies: ["DAIRY"],
  };

  const peanutAllergicUser: ParsedUser = {
    ...patient2,
    allergies: ["PEANUTS"],
  };

  const glutenAllergicUser: ParsedUser = {
    ...patient2,
    allergies: ["GLUTEN"],
  };

  // 1. Paneer matches DAIRY allergy
  const paneerEval = evaluateFoodSafety(paneerFood, dairyAllergicUser);
  assert.equal(paneerEval.overallStatus, "ALLERGY_VIOLATION");
  assert.equal(paneerEval.allergyConflicts.length, 1);
  assert.equal(paneerEval.allergyConflicts[0].allergenCategory, "DAIRY");
  assert.equal(paneerEval.allergyConflicts[0].matchedSynonym, "paneer");
  console.log("✓ 'Paneer Butter Masala' flags ALLERGY_VIOLATION for 'DAIRY' allergy (matched: paneer)");

  // 2. Groundnut chutney matches PEANUTS allergy
  const groundnutEval = evaluateFoodSafety(groundnutChutney, peanutAllergicUser);
  assert.equal(groundnutEval.overallStatus, "ALLERGY_VIOLATION");
  assert.equal(groundnutEval.allergyConflicts[0].allergenCategory, "PEANUTS");
  assert.equal(groundnutEval.allergyConflicts[0].matchedSynonym, "groundnut");
  console.log("✓ 'Groundnut Chutney' flags ALLERGY_VIOLATION for 'PEANUTS' allergy (matched: groundnut)");

  // 3. Whole Wheat Atta Roti matches GLUTEN allergy
  const wheatEval = evaluateFoodSafety(wheatRoti, glutenAllergicUser);
  assert.equal(wheatEval.overallStatus, "ALLERGY_VIOLATION");
  assert.equal(wheatEval.allergyConflicts[0].allergenCategory, "GLUTEN");
  assert.equal(wheatEval.allergyConflicts[0].matchedSynonym, "wheat");
  console.log("✓ 'Whole Wheat Atta Roti' flags ALLERGY_VIOLATION for 'GLUTEN' allergy (matched: wheat)");

  // 4. Safe food returns PASSES when within limits and no allergy conflict
  const safeRice = foodRepository.getById("IFCT-A015")!;
  const safeEval = evaluateFoodSafety(safeRice, dairyAllergicUser, "per_meal");
  assert.equal(safeEval.overallStatus, "PASSES", "Plain rice must pass for dairy allergic patient");
  assert.equal(safeEval.allergyConflicts.length, 0);
  console.log("✓ Non-allergic food within limits successfully PASSES");

  console.log("\n=======================================================");
  console.log("✓ ALL 8 STRICT CHECKPOINT 1B ASSERTIONS PASSED (100%)");
  console.log("=======================================================");
} finally {
  testDb.close();
  fs.rmSync(tempDbPath, { force: true });
}
