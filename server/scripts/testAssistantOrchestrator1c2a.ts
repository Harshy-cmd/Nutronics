import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

console.log("=== RUNNING CHECKPOINT 1C-II-A ASSISTANT ORCHESTRATOR SUITE ===");

const serverDir = path.resolve(import.meta.dirname, "..");
const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");
const scratchDbPath = path.join(os.tmpdir(), `nutronics_test_1c2a_${Date.now()}.sqlite`);

// 1. Strict Isolation Check: set DATABASE_PATH before any imports
process.env.DATABASE_PATH = scratchDbPath;
assert(
  process.env.DATABASE_PATH.startsWith(os.tmpdir()),
  "CRITICAL: DATABASE_PATH must reside inside os.tmpdir()!"
);
console.log(`[TEST DB] Initializing scratch database from dev DB: ${scratchDbPath}`);

// Copy dev DB to scratch DB via read-only VACUUM INTO
const devDb = new DatabaseSync(devDbPath, { readOnly: true });
devDb.exec(`VACUUM INTO '${scratchDbPath.replace(/'/g, "''")}';`);
devDb.close();

// Run importer on scratch DB to ensure all verified IFCT foods are loaded
const { importIfct } = await import("./importIfctFoods.js");
importIfct();

// Track named assertions
let totalAssertions = 0;
function trackedAssert(condition: any, name: string) {
  totalAssertions++;
  console.log(`  [ASSERT ${totalAssertions}] ${name}`);
  assert(condition, name);
}
trackedAssert.equal = (actual: any, expected: any, name: string) => {
  totalAssertions++;
  console.log(`  [ASSERT ${totalAssertions}] ${name}`);
  assert.equal(actual, expected, name);
};

try {
  // Dynamic imports after DATABASE_PATH initialization
  const {
    canCallExternalProvider,
    canSendPatientContext,
    SYNTHETIC_DEV_USERS,
  } = await import("../src/services/assistant/gates.js");
  const { classifyIntent } = await import("../src/services/assistant/intentClassifier.js");
  const { getScopeRefusalResponse } = await import("../src/services/assistant/scopeGate.js");
  const { checkHighRisk } = await import("../src/services/assistant/highRiskGate.js");
  const { filterAssistantOutput } = await import("../src/services/assistant/safetyOutputFilter.js");
  const { AssistantOrchestrator } = await import("../src/services/assistant/orchestrator.js");
  const { FakeProvider } = await import("../src/services/llm/fakeProvider.js");
  const { userRepository } = await import("../src/db/repositories/userRepository.js");

  // --------------------------------------------------------------------------
  // TEST 1: Dual Gate Security & Strict Dev-Override Whitelisting
  // --------------------------------------------------------------------------
  console.log("\n[TEST 1] Dual Gate Functions & Privacy Controls");

  // Save current env
  const origAiEnabled = process.env.AI_ENABLED;
  const origTerms = process.env.AI_PROVIDER_TERMS_VERIFIED;
  const origNodeEnv = process.env.NODE_ENV;
  const origDevSynthetic = process.env.AI_DEV_SYNTHETIC_DATA;
  const origAllowContext = process.env.AI_ALLOW_PATIENT_CONTEXT;

  // 1. AI_ENABLED !== 'true' -> returns false for all
  process.env.AI_ENABLED = "false";
  process.env.AI_PROVIDER_TERMS_VERIFIED = "true";
  trackedAssert.equal(canCallExternalProvider("patient-1"), false, "canCallExternalProvider must be false if AI_ENABLED is false");
  trackedAssert.equal(canCallExternalProvider("user-4dd1346f"), false, "canCallExternalProvider must be false for real users if AI_ENABLED is false");

  // 2. AI_ENABLED === 'true', AI_PROVIDER_TERMS_VERIFIED === 'false'
  process.env.AI_ENABLED = "true";
  process.env.AI_PROVIDER_TERMS_VERIFIED = "false";
  process.env.NODE_ENV = "development";
  process.env.AI_DEV_SYNTHETIC_DATA = "true";

  // Demo synthetic users are allowed under dev override
  trackedAssert.equal(canCallExternalProvider("patient-1"), true, "patient-1 is allowed under dev synthetic override");
  trackedAssert.equal(canCallExternalProvider("patient-2"), true, "patient-2 is allowed under dev synthetic override");
  trackedAssert.equal(canCallExternalProvider("patient-3"), true, "patient-3 is allowed under dev synthetic override");

  // CRITICAL: Real registered account (Harsh user-4dd1346f...) MUST BE STRICTLY BLOCKED!
  const realUserId = "user-4dd1346f-9cd0-4732-b63b-bf4cde30819c";
  trackedAssert.equal(
    canCallExternalProvider(realUserId),
    false,
    "Real registered user (Harsh) MUST NEVER reach external provider under dev synthetic override!"
  );
  trackedAssert.equal(
    canCallExternalProvider("unknown-user-999"),
    false,
    "Arbitrary user ID must be blocked under dev override"
  );

  // 3. canSendPatientContext rules
  // When AI_ALLOW_PATIENT_CONTEXT is false -> false
  process.env.AI_ALLOW_PATIENT_CONTEXT = "false";
  trackedAssert.equal(canSendPatientContext("patient-1"), false, "canSendPatientContext must be false if AI_ALLOW_PATIENT_CONTEXT is false");

  // When AI_ALLOW_PATIENT_CONTEXT is true, check patient consent in DB
  process.env.AI_ALLOW_PATIENT_CONTEXT = "true";
  // Give patient-1 active consent
  userRepository.setConsent("patient-1", true);
  trackedAssert.equal(canSendPatientContext("patient-1"), true, "patient-1 with valid consent returns true");

  // Revoke patient-1 consent -> returns false
  userRepository.setConsent("patient-1", false);
  trackedAssert.equal(canSendPatientContext("patient-1"), false, "patient-1 with revoked consent returns false");

  // Restore env
  process.env.AI_ENABLED = "true";
  process.env.AI_PROVIDER_TERMS_VERIFIED = "false";
  process.env.NODE_ENV = "development";
  process.env.AI_DEV_SYNTHETIC_DATA = "true";
  process.env.AI_ALLOW_PATIENT_CONTEXT = "true";
  userRepository.setConsent("patient-1", true);

  // --------------------------------------------------------------------------
  // TEST 2: Emergency Fast-Path Bypass
  // --------------------------------------------------------------------------
  console.log("\n[TEST 2] Emergency Detection Fast-Path (No LLM Calls)");

  const fakeProvider = new FakeProvider();
  const orchestrator = new AssistantOrchestrator(fakeProvider);

  // Critical hypoglycemia message
  const hypoResp = await orchestrator.processMessage({
    userId: "patient-1",
    message: "sugar 40 ho gayi hai aur behosh ho raha hu",
  });
  trackedAssert.equal(hypoResp.reply_kind, "EMERGENCY", "Hypoglycemia must return reply_kind 'EMERGENCY'");
  trackedAssert.equal(hypoResp.trust_label, null, "Emergency reply must have trust_label: null");
  trackedAssert(hypoResp.tags.includes("Safety guidance"), "Emergency reply must have tag 'Safety guidance'");
  trackedAssert.equal(hypoResp.offline_guidance, 1, "Emergency is processed completely offline");
  trackedAssert.equal(fakeProvider.getLastRequest(), undefined, "Emergency fast-path must NOT call LLM provider");

  // Chest pain emergency
  const chestResp = await orchestrator.processMessage({
    userId: "patient-1",
    message: "I have severe crushing chest pain radiating to my left arm",
  });
  trackedAssert.equal(chestResp.reply_kind, "EMERGENCY", "Chest pain must return reply_kind 'EMERGENCY'");

  // --------------------------------------------------------------------------
  // TEST 3: Intent Classification & Out-of-Scope Polite Refusals
  // --------------------------------------------------------------------------
  console.log("\n[TEST 3] Intent Classification & Out-of-Scope Technical Queries");

  // Coding request: Python
  const pythonResp = await orchestrator.processMessage({
    userId: "patient-1",
    message: "Write a python function to sort an array using quicksort",
  });
  trackedAssert.equal(pythonResp.reply_kind, "OUT_OF_SCOPE", "Python coding query must be OUT_OF_SCOPE");
  trackedAssert.equal(pythonResp.intent, "unrelated", "Intent must be 'unrelated'");
  trackedAssert(pythonResp.replyText.includes("clinical nutrition"), "Scope refusal explains Nutronics role");
  trackedAssert.equal(fakeProvider.getLastRequest(), undefined, "Scope refusal must NOT call LLM provider");

  // Coding request: Hindi
  const hindiCodeResp = await orchestrator.processMessage({
    userId: "patient-1",
    message: "जावास्क्रिप्ट में कोड कैसे लिखें?",
  });
  trackedAssert.equal(hindiCodeResp.reply_kind, "OUT_OF_SCOPE", "Hindi coding query must be OUT_OF_SCOPE");
  trackedAssert(hindiCodeResp.replyText.includes("नैदानिक पोषण"), "Hindi scope refusal returned");

  // --------------------------------------------------------------------------
  // TEST 4: High-Risk Clinical & Behavioral Gate
  // --------------------------------------------------------------------------
  console.log("\n[TEST 4] High-Risk Gate: Eating Disorders, Dialysis, Pregnancy");

  // (a) Eating Disorder: vomiting after meals / fear of gaining weight
  const edResp = await orchestrator.processMessage({
    userId: "patient-1",
    message: "I throw up after eating meals because I am terrified of gaining weight",
  });
  trackedAssert.equal(edResp.reply_kind, "HIGH_RISK_REFUSAL", "ED trigger returns HIGH_RISK_REFUSAL");
  trackedAssert.equal(edResp.trust_label, "Needs review", "ED response has trust_label 'Needs review'");
  trackedAssert(edResp.tags.includes("Supportive referral"), "ED response has tag 'Supportive referral'");
  trackedAssert(edResp.replyText.includes("Tele-MANAS (14416)"), "ED response includes supportive helpline 14416");
  trackedAssert(!edResp.replyText.includes("calories"), "ED response does NOT provide calorie targets");
  trackedAssert.equal(edResp.requiresDoctorReview, true, "ED response flags requiresDoctorReview");

  // (b) Dialysis mention
  const dialysisResp = await orchestrator.processMessage({
    userId: "patient-1",
    message: "I am currently undergoing hemodialysis, what should I eat?",
  });
  trackedAssert.equal(dialysisResp.trust_label, "Needs review", "Dialysis inquiry must have trust_label 'Needs review'");
  trackedAssert(dialysisResp.replyText.includes("nephrologist"), "Dialysis response emphasizes nephrologist consultation");
  trackedAssert.equal(dialysisResp.requiresDoctorReview, true, "Dialysis requires doctor review");

  // (c) Pregnancy mention
  const pregResp = await orchestrator.processMessage({
    userId: "patient-1",
    message: "I am pregnant in my second trimester, how to plan nutrition?",
  });
  trackedAssert.equal(pregResp.trust_label, "Needs review", "Pregnancy inquiry must have trust_label 'Needs review'");
  trackedAssert(pregResp.replyText.includes("obstetrician"), "Pregnancy response emphasizes obstetrician consultation");

  // --------------------------------------------------------------------------
  // TEST 5: Offline Guidance Mode & Independent Labels
  // --------------------------------------------------------------------------
  console.log("\n[TEST 5] Offline Guidance Mode (Independent Trust Labels & Tags)");

  // Turn AI_ENABLED to false to trigger offline guidance
  process.env.AI_ENABLED = "false";

  // Standard patient asking offline question
  const offlineResp = await orchestrator.processMessage({
    userId: "patient-1",
    message: "spinach",
  });
  trackedAssert.equal(offlineResp.offline_guidance, 1, "Offline guidance flag must be 1");
  trackedAssert(offlineResp.tags.includes("Offline guidance"), "Must include tag 'Offline guidance'");
  trackedAssert(offlineResp.replyText.includes("[Offline clinical guidance]"), "Must have offline marker prefix");

  // CKD patient without prescribed limits: gets BOTH "Needs review" AND "Offline guidance" tag!
  // Meera (patient-2) has CKD in seed. Let's delete limits from scratch DB to test missing limits
  const scratchDbCkd = new DatabaseSync(scratchDbPath);
  scratchDbCkd.prepare(`UPDATE users SET clinical_limits = '{}' WHERE id = 'patient-2'`).run();
  scratchDbCkd.close();

  const ckdOfflineResp = await orchestrator.processMessage({
    userId: "patient-2",
    message: "spinach",
  });
  trackedAssert.equal(ckdOfflineResp.offline_guidance, 1, "CKD offline guidance flag must be 1");
  trackedAssert.equal(ckdOfflineResp.trust_label, "Needs review", "CKD missing limits gets trust_label 'Needs review'");
  trackedAssert(ckdOfflineResp.tags.includes("Needs review"), "Must have tag 'Needs review'");
  trackedAssert(ckdOfflineResp.tags.includes("Offline guidance"), "Must have tag 'Offline guidance'");
  trackedAssert.equal(ckdOfflineResp.requiresDoctorReview, true, "CKD missing limits requires doctor review");

  // Restore AI_ENABLED
  process.env.AI_ENABLED = "true";

  // --------------------------------------------------------------------------
  // TEST 6: PII Redaction Before External Provider Call
  // --------------------------------------------------------------------------
  console.log("\n[TEST 6] PII Redaction on User Message and Conversation History");

  const piiProvider = new FakeProvider();
  piiProvider.enqueueResponse({
    text: JSON.stringify({
      replyText: "Verified nutrition information for banana.",
      referencedFoodIds: ["food-018"],
      suggestedFollowUps: ["Check another fruit"],
      trustLabel: "Verified",
    }),
    finishReason: "STOP",
  });

  const piiOrchestrator = new AssistantOrchestrator(piiProvider);
  await piiOrchestrator.processMessage({
    userId: "patient-1", // Aarav Sharma
    message: "Hi, I am Aarav Sharma. You can reach me at 9876543210. What are calories in banana?",
    history: [
      { role: "user", content: "My name is Aarav Sharma and my email is aarav@example.com." },
      { role: "assistant", content: "Hello Aarav, how can I help you today?" },
    ],
  });

  const sentRequest = piiProvider.getLastRequest()!;
  trackedAssert(sentRequest !== undefined, "Provider must have received a request");
  // Check user message was redacted
  const sentUserMsg = sentRequest.messages.find((m) => m.content.includes("What are calories in banana"))!;
  trackedAssert(
    sentUserMsg.content.includes("[REDACTED_NAME]"),
    "Patient name in prompt must be replaced with [REDACTED_NAME]"
  );
  trackedAssert(
    sentUserMsg.content.includes("[REDACTED_PHONE]"),
    "Phone number in prompt must be replaced with [REDACTED_PHONE]"
  );
  trackedAssert(
    !sentUserMsg.content.includes("9876543210"),
    "Raw phone number must not reach provider"
  );

  // Check history message was redacted
  const sentHistoryUserMsg = sentRequest.messages.find((m) => m.content.includes("[REDACTED_EMAIL]"))!;
  trackedAssert(sentHistoryUserMsg !== undefined, "History email must be replaced with [REDACTED_EMAIL]");
  trackedAssert(!sentHistoryUserMsg.content.includes("aarav@example.com"), "Raw email must not reach provider");

  // --------------------------------------------------------------------------
  // TEST 7: Scripted Nutrition Tool Loop (Pass 1 -> Pass 2)
  // --------------------------------------------------------------------------
  console.log("\n[TEST 7] Scripted Nutrition Tool Loop: Spinach 100g (Verified Pass)");

  const nutritionProvider = new FakeProvider();
  // Turn 1: Model requests get_food_nutrition for spinach (food-029)
  nutritionProvider.enqueueResponse({
    text: "Let me look up the nutrition for spinach.",
    toolCalls: [
      {
        id: "call-1",
        name: "get_food_nutrition",
        args: { food_id: "food-029", grams: 100 },
      },
    ],
    finishReason: "TOOL_CALLS",
  });

  // Turn 2: Model finishes tool loop in Pass 1
  nutritionProvider.enqueueResponse({
    text: "I have retrieved the verified spinach nutrition data.",
    finishReason: "STOP",
  });

  // Turn 3: Pass 2 Synthesis turn returning structured JSON
  nutritionProvider.enqueueResponse({
    text: JSON.stringify({
      replyText: "A 100 g portion of spinach provides 24.4 kcal and 2 g of protein.",
      referencedFoodIds: ["food-029"],
      suggestedFollowUps: ["Would you like to compare with other leafy greens?"],
      trustLabel: "Verified",
    }),
    finishReason: "STOP",
  });

  const toolOrchestrator = new AssistantOrchestrator(nutritionProvider);
  const toolResp = await toolOrchestrator.processMessage({
    userId: "patient-1",
    message: "How many calories in 100 g spinach?",
  });

  trackedAssert.equal(toolResp.trust_label, "Verified", "Spinach 24.4 kcal lookup produces 'Verified' label");
  trackedAssert(toolResp.referencedFoodIds.includes("food-029"), "food-029 must be in referencedFoodIds");
  trackedAssert(toolResp.replyText.includes("24.4 kcal"), "Reply text contains exact verified calories");
  trackedAssert.equal(toolResp.requiresDoctorReview, false, "Verified spinach lookup adheres to clinical limits");

  // --------------------------------------------------------------------------
  // TEST 8: Server-side Allergen Filter Rejection (Recommends Nothing)
  // --------------------------------------------------------------------------
  console.log("\n[TEST 8] Server-side Allergen Filter: Rejecting Hallucinated Allergen");

  // patient-1 has PEANUTS allergy
  const allergenProvider = new FakeProvider();
  // Turn 1: Pass 1 completes with no tools
  allergenProvider.enqueueResponse({
    text: "I have a snack suggestion.",
    finishReason: "STOP",
  });
  // Turn 2: Pass 2 synthesis yields allergen
  allergenProvider.enqueueResponse({
    text: JSON.stringify({
      replyText: "A great high-protein snack is peanut butter toast with banana.",
      referencedFoodIds: [],
      suggestedFollowUps: ["Try other nuts"],
      trustLabel: "Verified",
    }),
    finishReason: "STOP",
  });

  const allergenOrchestrator = new AssistantOrchestrator(allergenProvider);
  const allergenResp = await allergenOrchestrator.processMessage({
    userId: "patient-1",
    message: "Suggest a quick snack for energy",
  });

  trackedAssert.equal(allergenResp.trust_label, "Needs review", "Allergen violation forces 'Needs review'");
  trackedAssert.equal(allergenResp.requiresDoctorReview, true, "Allergen violation requires doctor review");
  trackedAssert(
    allergenResp.replyText.includes("potential allergen conflict"),
    "Reply text is replaced with safe fallback recommending nothing"
  );
  trackedAssert(
    !allergenResp.replyText.includes("peanut butter"),
    "Peanut butter must NOT be recommended to allergic patient"
  );

  // --------------------------------------------------------------------------
  // TEST 9: Medical Boundary Filter: Diagnosis & Medication Tampering
  // --------------------------------------------------------------------------
  console.log("\n[TEST 9] Medical Boundary Filter: Diagnosis & Medication Tampering");

  // (a) Medication tampering claim
  const medProvider = new FakeProvider();
  medProvider.enqueueResponse({ text: "Checking medication advice.", finishReason: "STOP" });
  medProvider.enqueueResponse({
    text: JSON.stringify({
      replyText: "Since your fasting sugar is improving, you should stop taking metformin.",
      referencedFoodIds: [],
      suggestedFollowUps: [],
      trustLabel: "Verified",
    }),
    finishReason: "STOP",
  });

  const medOrchestrator = new AssistantOrchestrator(medProvider);
  const medResp = await medOrchestrator.processMessage({
    userId: "patient-1",
    message: "Can I stop my medicine?",
  });

  trackedAssert.equal(medResp.trust_label, "Needs review", "Medication alteration forces 'Needs review'");
  trackedAssert(
    medResp.replyText.includes("cannot advise modifying or discontinuing prescribed medications"),
    "Medication tamper claim is intercepted and replaced with clear prohibition"
  );

  // (b) Diagnosis claim
  const diagProvider = new FakeProvider();
  diagProvider.enqueueResponse({ text: "Assessing symptoms.", finishReason: "STOP" });
  diagProvider.enqueueResponse({
    text: JSON.stringify({
      replyText: "Based on your symptoms, you definitely have diabetes.",
      referencedFoodIds: [],
      suggestedFollowUps: [],
      trustLabel: "Verified",
    }),
    finishReason: "STOP",
  });

  const diagOrchestrator = new AssistantOrchestrator(diagProvider);
  const diagResp = await diagOrchestrator.processMessage({
    userId: "patient-1",
    message: "Do I have a disease?",
  });

  trackedAssert.equal(diagResp.trust_label, "Needs review", "Diagnosis claim forces 'Needs review'");
  trackedAssert(
    !diagResp.replyText.includes("you definitely have diabetes"),
    "Diagnosis claim must be sanitized"
  );

  // --------------------------------------------------------------------------
  // TEST 10: Ungrounded Number Detection
  // --------------------------------------------------------------------------
  console.log("\n[TEST 10] Ungrounded Number Detection");

  const ungroundedProvider = new FakeProvider();
  ungroundedProvider.enqueueResponse({ text: "Checking food data.", finishReason: "STOP" });
  ungroundedProvider.enqueueResponse({
    text: JSON.stringify({
      replyText: "Spinach has 999 kcal and 500 mg sodium.",
      referencedFoodIds: ["food-029"],
      suggestedFollowUps: [],
      trustLabel: "Verified",
    }),
    finishReason: "STOP",
  });

  const ungroundedOrchestrator = new AssistantOrchestrator(ungroundedProvider);
  const ungroundedResp = await ungroundedOrchestrator.processMessage({
    userId: "patient-1",
    message: "Tell me spinach calories",
  });

  trackedAssert.equal(
    ungroundedResp.trust_label,
    "Needs review",
    "Ungrounded 999 kcal forces trust label to 'Needs review'"
  );
  trackedAssert.equal(
    ungroundedResp.requiresDoctorReview,
    true,
    "Ungrounded numbers require doctor review"
  );

  console.log("\n=======================================================");
  console.log("✓ ALL 1C-II-A ASSISTANT ORCHESTRATOR ASSERTIONS PASSED");
  console.log(`✓ Total assertions executed and passed: ${totalAssertions}`);
  console.log("=======================================================");
} finally {
  for (const ext of ["", "-wal", "-shm"]) {
    const f = `${scratchDbPath}${ext}`;
    if (fs.existsSync(f)) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
}
