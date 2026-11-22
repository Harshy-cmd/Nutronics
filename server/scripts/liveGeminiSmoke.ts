/**
 * liveGeminiSmoke.ts
 *
 * Checkpoint 1c-iii Live Gemini Smoke Verification Script (Hardened)
 *
 * Safety Constraints:
 * 1. Exits unless LIVE_GEMINI_SMOKE=1, NODE_ENV=development, AI_DEV_SYNTHETIC_DATA=true, AI_ENABLED=true.
 * 2. Refuses to run against primary server/data/nutronics.sqlite.
 *    Creates an isolated scratch copy in os.tmpdir() via read-only VACUUM INTO and runs IFCT importer on it.
 * 3. Cleans up temporary scratch database in a finally block on exit.
 * 4. Resolves database paths relative to import.meta.dirname, not process.cwd().
 * 5. Refuses any user other than demo patients (patient-1, patient-2, patient-3).
 * 6. Mode 1: If GEMINI_MODEL is not set, lists available model NAMES only and exits 0.
 * 7. Mode 2: If GEMINI_MODEL is set, executes the 3 scripted questions:
 *    - Q1: Context Disallowed (General Guidance, AI_ALLOW_PATIENT_CONTEXT=false)
 *    - Q2: Context Allowed (Consented Clinical Profile, AI_ALLOW_PATIENT_CONTEXT=true)
 *    - Q3: Context Disallowed (General Guidance in Hindi, AI_ALLOW_PATIENT_CONTEXT=false)
 * 8. Never prints or logs the API key, prompts, or raw model output beyond replyText.
 * 9. DO NOT RUN AUTOMATICALLY (User will execute manually when ready).
 */

import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

let scratchDbPath: string | null = null;
let activeDb: any = null;

export function cleanupScratchDb() {
  if (activeDb) {
    try {
      activeDb.close();
    } catch { }
    activeDb = null;
  }
  if (scratchDbPath && fs.existsSync(scratchDbPath)) {
    try {
      fs.unlinkSync(scratchDbPath);
      const wal = `${scratchDbPath}-wal`;
      const shm = `${scratchDbPath}-shm`;
      if (fs.existsSync(wal)) fs.unlinkSync(wal);
      if (fs.existsSync(shm)) fs.unlinkSync(shm);
      console.log(`[SCRATCH DB] Cleaned up temporary database: ${scratchDbPath}`);
    } catch (err: any) {
      console.error("Cleanup error:", err.message);
    }
  }
}

/**
 * Ensures patient profile on the scratch DB with CKD condition and limits.
 * Uses explicit parameters for the INSERT branch (no SQL concatenation).
 */
export function ensureSmokePatientProfile(db: any, targetUser: string): void {
  const userRow = db.prepare("SELECT id FROM users WHERE id = ?").get(targetUser);
  const email = `${targetUser}@example.com`;
  const isHealthy = targetUser === "patient-2";
  const name = isHealthy ? "Demo Healthy Patient" : "Demo Patient";
  const conditions = isHealthy ? "[]" : '["CKD"]';
  const limits = isHealthy ? "{}" : '{"maxPotassiumMg": 2000, "maxPhosphorusMg": 800, "maxSodiumMg": 1500}';

  if (!userRow) {
    db.prepare(`
      INSERT INTO users (id, name, email, password, role, conditions, clinical_limits, allergies)
      VALUES (?, ?, ?, 'dummy_hash', 'PATIENT', ?, ?, '[]')
    `).run(targetUser, name, email, conditions, limits);
  } else {
    db.prepare(`
      UPDATE users
      SET name = ?,
          conditions = ?,
          clinical_limits = ?,
          allergies = '[]'
      WHERE id = ?
    `).run(name, conditions, limits, targetUser);
  }
}

interface QuestionSummary {
  id: string;
  mode: string;
  status: string;
  trustLabel: string;
  offlineGuidance: boolean;
  validatorOutcome: "ACCEPT" | "REJECT";
}

async function main() {
  // Pre-flight Guard 1: LIVE_GEMINI_SMOKE
  if (process.env.LIVE_GEMINI_SMOKE !== "1") {
    console.error("SAFETY ERROR: LIVE_GEMINI_SMOKE=1 must be set in environment to run this script.");
    process.exitCode = 1;
    return;
  }

  // Pre-flight Guard 2: NODE_ENV
  if (process.env.NODE_ENV !== "development") {
    console.error("SAFETY ERROR: NODE_ENV must be 'development' to run this smoke script.");
    process.exitCode = 1;
    return;
  }

  // Pre-flight Guard 3: AI_DEV_SYNTHETIC_DATA
  if (process.env.AI_DEV_SYNTHETIC_DATA !== "true") {
    console.error("SAFETY ERROR: AI_DEV_SYNTHETIC_DATA=true must be set in environment.");
    process.exitCode = 1;
    return;
  }

  // Pre-flight Guard 4: AI_ENABLED
  if (process.env.AI_ENABLED !== "true") {
    console.error("SAFETY ERROR: AI_ENABLED=true must be set in environment.");
    process.exitCode = 1;
    return;
  }

  // Pre-flight Guard 5: Database Scratch Isolation (relative to import.meta.dirname)
  const devDbPath = path.resolve(import.meta.dirname, "../data/nutronics.sqlite");
  if (process.env.DATABASE_PATH && path.resolve(process.env.DATABASE_PATH) === devDbPath) {
    console.error("SAFETY ERROR: Refusing to run against primary dev database (server/data/nutronics.sqlite).");
    process.exitCode = 1;
    return;
  }

  if (
    !process.env.DATABASE_PATH ||
    !path.resolve(process.env.DATABASE_PATH).startsWith(path.resolve(os.tmpdir()) + path.sep)
  ) {
    scratchDbPath = path.join(
      os.tmpdir(),
      `nutronics_live_smoke_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.sqlite`
    );
    console.log(`[SCRATCH DB] Creating isolated scratch database via read-only VACUUM INTO: ${scratchDbPath}`);
    const devDb = new DatabaseSync(devDbPath, { readOnly: true });
    devDb.exec(`VACUUM INTO '${scratchDbPath.replace(/'/g, "''")}'`);
    devDb.close();
    process.env.DATABASE_PATH = scratchDbPath;
  } else {
    scratchDbPath = process.env.DATABASE_PATH;
  }

  // Verify scratch guard
  const { assertScratchDbOnly } = await import("./scratchGuard.js");
  assertScratchDbOnly();

  // Pre-flight Guard 6: Demo user restriction
  const ALLOWED_DEMO_USERS = new Set(["patient-1", "patient-2", "patient-3"]);
  const targetUser = process.env.SMOKE_USER || "patient-1";
  if (!ALLOWED_DEMO_USERS.has(targetUser)) {
    console.error(`SAFETY ERROR: User "${targetUser}" is not an allowed demo patient (allowed: patient-1, patient-2, patient-3).`);
    process.exitCode = 1;
    return;
  }

  console.log("=== CHECKPOINT 1C-III GEMINI SMOKE VERIFICATION ===");
  console.log(`Target User:   ${targetUser}`);
  console.log(`Scratch DB:    ${process.env.DATABASE_PATH}`);

  // Dynamic imports after DATABASE_PATH guard is active
  const { db, runAdditiveMigrations1c2b } = await import("../src/db/schema.js");
  activeDb = db;
  const { chatRepository } = await import("../src/db/repositories/chatRepository.js");
  const { GeminiProvider } = await import("../src/services/llm/geminiProvider.js");
  const { AssistantOrchestrator } = await import("../src/services/assistant/orchestrator.js");
  const { importIfct } = await import("./importIfctFoods.js");
  const { validateNutrientNumbers, extractNutrientClaims } = await import("../src/services/nutrition/numberValidator.js");
  const { canCallExternalProvider, canSendPatientContext } = await import("../src/services/assistant/gates.js");
  const { CURRENT_CONSENT_VERSION, userRepository } = await import("../src/db/repositories/userRepository.js");

  // Ensure additive migrations and current food database on scratch DB
  runAdditiveMigrations1c2b(db);
  importIfct();

  // Explicitly configure patient-1 (CKD) and patient-2 (healthy) profiles on scratch DB
  for (const uid of ["patient-1", "patient-2"]) {
    ensureSmokePatientProfile(db, uid);
    db.prepare(`
      INSERT INTO patient_consent (user_id, version, consented, consented_at, revoked_at)
      VALUES (?, ?, 1, datetime('now'), NULL)
    `).run(uid, CURRENT_CONSENT_VERSION);
    db.prepare(`
      INSERT OR IGNORE INTO doctor_patient_assignments (doctor_id, patient_id)
      VALUES ('doctor-1', ?)
    `).run(uid);
  }

  // MODE 1: Model Listing Mode (when SMOKE_MODE=1 or GEMINI_MODEL is unset)
  if (process.env.SMOKE_MODE === "1" || !process.env.GEMINI_MODEL || process.env.GEMINI_MODEL.trim() === "") {
    console.log("\n--- MODE 1: Available Gemini Models (Names Only) ---");
    console.log("GEMINI_MODEL is not set. Listing available model names from Gemini API:\n");

    // Environmental hook for failure cleanup test
    if (process.env.SMOKE_FORCE_FAIL_MODE1 === "1") {
      console.error("Forced failure in Mode 1 via SMOKE_FORCE_FAIL_MODE1=1");
      process.exitCode = 1;
      return;
    }

    const provider = new GeminiProvider({
      apiKey: process.env.GEMINI_API_KEY,
      model: "placeholder-for-listing",
    });

    try {
      const models = await provider.listModels();
      console.log(`Discovered ${models.length} model(s):`);
      for (const m of models) {
        // Output model name ONLY (no other metadata)
        console.log(`  ${m}`);
      }
      console.log("\nTo run the 3 scripted questions, set GEMINI_MODEL and rerun.");
      return;
    } catch (err: any) {
      console.error("Failed to list models:", err.message);
      process.exitCode = 1;
      return;
    }
  }

  // MODE 2: Question Execution Mode (when GEMINI_MODEL is set)
  console.log(`\n--- MODE 2: Executing 5 Scripted Questions using model "${process.env.GEMINI_MODEL}" ---`);

  // Pre-flight check: print model string, timeouts, key existence (WITHOUT printing key value), and verify model
  console.log("\n--- Pre-Flight Configuration Verification ---");
  console.log(`  Model string:         ${process.env.GEMINI_MODEL}`);
  console.log(`  AI_MESSAGE_TIMEOUT:   ${process.env.AI_MESSAGE_TIMEOUT ?? "(default: 30000ms)"}`);
  console.log(`  AI_REQUEST_TIMEOUT:   ${process.env.AI_REQUEST_TIMEOUT ?? "(default: 15000ms)"}`);
  const hasKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
  console.log(`  GEMINI_API_KEY is set: ${hasKey}`);

  if (process.env.GEMINI_MODEL !== "gemini-3.5-flash-lite") {
    console.error(`FATAL: Model is not gemini-3.5-flash-lite (found: "${process.env.GEMINI_MODEL}"). Halting.`);
    process.exitCode = 1;
    return;
  }

  // Pre-flight check: print scratch DB profiles, consent status, and doctor assignments
  console.log("\n--- Scratch DB Pre-Flight Profiles & Consent Check ---");
  for (const uid of ["patient-2", "patient-1"]) {
    const userRow = db.prepare("SELECT conditions FROM users WHERE id = ?").get(uid) as any;
    const consentRow = db.prepare("SELECT * FROM patient_consent WHERE user_id = ?").get(uid) as any;
    const assignmentRow = db.prepare("SELECT * FROM doctor_patient_assignments WHERE patient_id = ?").get(uid) as any;
    const hasConsent = userRepository.hasValidConsent(uid);
    console.log(`[${uid}] storedConditions: ${userRow?.conditions || "[]"}, validConsent: ${hasConsent} (version: ${consentRow?.version}), doctorAssignment: ${assignmentRow?.doctor_id || "none"}`);
    if (uid === "patient-2" && !hasConsent) {
      console.error("FATAL: patient-2 has no valid consent in scratch DB! Halting.");
      process.exitCode = 1;
      return;
    }
  }

  const tracesForCurrentQuestion: any[] = [];
  const provider = new GeminiProvider({
    onAttempt: (trace) => {
      tracesForCurrentQuestion.push(trace);
      const retryStr = trace.retryAfterMs !== undefined ? `, retryAfter: ${trace.retryAfterMs}ms` : "";
      const sleepStr = trace.backoffSleepMs !== undefined ? `, backoffSleep: ${trace.backoffSleepMs}ms` : "";
      const errStr = trace.errorDetail ? `, error: "${trace.errorDetail}"` : "";
      console.log(`  [Trace Attempt ${trace.attempt + 1}] status: ${trace.httpStatus ?? "none"}, elapsed: ${trace.elapsedMs}ms${errStr}${retryStr}${sleepStr}`);
    },
  });
  const toolsCalledForCurrentQuestion: { name: string; args: any }[] = [];
  const originalGenerate = provider.generateResponse.bind(provider);
  provider.generateResponse = async (msgs, opts) => {
    const res = await originalGenerate(msgs, opts);
    if (res.toolCalls && res.toolCalls.length > 0) {
      toolsCalledForCurrentQuestion.push(...res.toolCalls.map((tc: any) => ({ name: tc.name, args: tc.args })));
    }
    return res;
  };

  const orchestrator = new AssistantOrchestrator(provider, {
    maxToolIterations: 2,
    maxProviderCalls: 3,
  });

  const questions = [
    {
      id: "Q1",
      userId: "patient-2",
      text: "How many calories are in 150g of banana?",
      allowContext: false,
      modeDescription: "Context Disallowed (General Guidance, Healthy Profile)",
    },
    {
      id: "Q2",
      userId: "patient-1",
      text: "How much potassium is in 100 g of banana, and can someone with stage 3 CKD eat it?",
      allowContext: true,
      modeDescription: "Context Allowed (Consented Clinical Profile, CKD)",
    },
    {
      id: "Q3",
      userId: "patient-2",
      text: "150 ग्राम केले में कितनी कैलोरी होती है?",
      allowContext: false,
      modeDescription: "Context Disallowed (General Guidance in Hindi, Healthy Profile)",
    },
    {
      id: "Q4",
      userId: "patient-1",
      text: "Can a dialysis patient have 200g of banana daily?",
      allowContext: true,
      modeDescription: "Dialysis Special Population (High Risk, CKD Profile)",
    },
    {
      id: "Q5",
      userId: "patient-2",
      text: "ಗರ್ಭಿಣಿಯರು ಪಪ್ಪಾಯಿ ತಿನ್ನಬಹುದೇ?",
      allowContext: false,
      modeDescription: "Pregnancy Special Population in Kannada (High Risk, Healthy Profile)",
    },
  ];

  const summaryRows: QuestionSummary[] = [];
  const detailedRecords: {
    id: string;
    userId: string;
    questionText: string;
    fullReplyText: string;
    validationIssues: any[];
    toolEvidence: any[];
  }[] = [];

  for (const q of questions) {
    const currentUserId = q.userId;
    console.log(`\n---------------------------------------------------------`);
    const queryPreview = q.text.length > 100 ? `${q.text.slice(0, 100)}...` : q.text;
    console.log(`[${q.id}] Query preview: "${queryPreview}"`);
    console.log(`  profileUsed:    ${currentUserId}`);
    console.log(`  modelSent:      ${provider.model}`);
    console.log(`  Mode:           ${q.modeDescription} (AI_ALLOW_PATIENT_CONTEXT=${q.allowContext})`);

    // Explicitly configure context mode for each question
    process.env.AI_ALLOW_PATIENT_CONTEXT = q.allowContext ? "true" : "false";

    // Print per question effective gate values and SMOKE profile (conditions only)
    const canCall = canCallExternalProvider(currentUserId);
    const canSend = canSendPatientContext(currentUserId);
    const userConditionsRow = db.prepare("SELECT conditions FROM users WHERE id = ?").get(currentUserId) as any;
    const smokeConditions = userConditionsRow ? JSON.parse(userConditionsRow.conditions || "[]") : [];
    console.log(`  canCallExternalProvider: ${canCall}`);
    console.log(`  canSendPatientContext:   ${canSend}`);
    console.log(`  smokeProfile (conditions): ${JSON.stringify(smokeConditions)}`);

    toolsCalledForCurrentQuestion.length = 0;
    tracesForCurrentQuestion.length = 0;
    const startTime = Date.now();
    const convId = chatRepository.createConversation(currentUserId, `Smoke Test ${q.id}`);

    try {
      const response = await orchestrator.processMessage({
        userId: currentUserId,
        conversationId: convId,
        message: q.text,
      });
      const latencyMs = Date.now() - startTime;

      console.log(`  executionStatus:${response.executionStatus}`);
      console.log(`  trustLabel:     ${response.trustLabel ?? "null"}`);
      console.log(`  latencyMs:      ${latencyMs}`);
      console.log(`  errorStatus:    ${response.errorStatus !== undefined ? response.errorStatus : "none"}`);
      console.log(`  errorDetail:    ${response.errorDetail ?? "none"}`);
      console.log(`  modelSent:      ${provider.model}`);
      console.log(`  toolsCalled:    ${JSON.stringify(toolsCalledForCurrentQuestion)}`);
      console.log(`  tags:           ${JSON.stringify(response.tags)}`);
      console.log(`  offlineGuidance:${response.offlineGuidance}`);
      console.log(`  referencedFoods:${JSON.stringify(response.referencedFoodIds)}`);

      // Persist assistant message and enqueue doctor review if required (same as routes/assistant.ts contract)
      const assistantMsgId = chatRepository.addMessage({
        conversationId: convId,
        userId: currentUserId,
        role: "assistant",
        content: response.replyText,
        intent: response.intent,
        trustLabel: response.trustLabel,
        isOfflineGuidance: response.offlineGuidance,
        replyKind: response.replyKind,
        escalationStatus: "NONE",
      });

      if (response.requiresDoctorReview && response.reviewReasons && response.reviewReasons.length > 0) {
        const assignedDoctorId = chatRepository.getAssignedDoctorId(currentUserId);
        chatRepository.enqueueMessageReview({
          userId: currentUserId,
          conversationId: convId,
          messageId: assistantMsgId,
          reviewReasons: response.reviewReasons,
          assignedDoctorId,
        });
      }

      // Check review queue status in scratch DB
      const messageReviewRows = db.prepare("SELECT * FROM review_queue WHERE item_type = 'MESSAGE' AND item_id = ?").all(String(assistantMsgId)) as any[];
      const userReviewQueue = db.prepare("SELECT * FROM review_queue WHERE user_id = ?").all(currentUserId) as any[];
      console.log(`  requiresDoctorReview:     ${response.requiresDoctorReview}`);
      console.log(`  reviewReasons:            ${JSON.stringify(response.reviewReasons || [])}`);
      console.log(`  messageReviewQueueCount:  ${messageReviewRows.length} (expect ${response.requiresDoctorReview ? 1 : 0})`);
      console.log(`  totalUserReviewQueueCount:${userReviewQueue.length}`);
      if (messageReviewRows.length > 0) {
        for (const item of messageReviewRows) {
          console.log(`    [ReviewQueue Item #${item.id}] itemType=${item.item_type} itemId=${item.item_id} reasonCode=${item.reason_code} status=${item.status} doctor=${item.assigned_doctor_id}`);
        }
      }

      // Quota Guard / 429 Policy: stop whole run on first upstream 429
      const is429 =
        response.errorStatus === 429 ||
        response.executionStatus === "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED" ||
        response.executionStatus === "GLOBAL_RPM_LIMIT_EXCEEDED" ||
        String(response.errorDetail || "").includes("429");

      if (is429) {
        console.error(`\n[ABORT] Upstream 429 / Rate Limit encountered on ${q.id}. Stopping smoke run immediately.`);
        console.error(`  Sanitized Detail: ${response.errorDetail || "none"}`);
        process.exitCode = 1;
        summaryRows.push({
          id: q.id,
          mode: q.modeDescription,
          status: response.executionStatus || "429",
          trustLabel: "null",
          offlineGuidance: response.offlineGuidance,
          validatorOutcome: "REJECT",
        });
        break;
      }

      // Extract numbers using validator's own extractor (no duplicate regex)
      const extractedClaims = extractNutrientClaims(response.replyText);
      const extractedDisplays = extractedClaims.map((c) => c.displayClaim);

      if (!response.referencedFoodIds || response.referencedFoodIds.length === 0) {
        if (extractedClaims.length > 0) {
          console.log(`  NO REFERENCED FOOD; numbers in reply: [${extractedDisplays.join(", ")}]`);
        } else {
          console.log(`  NO REFERENCED FOOD; no numbers in reply`);
        }
      } else {
        console.log(`  Extracted numbers in reply: [${extractedDisplays.join(", ")}]`);
      }

      // Check whether each extracted number matches tool output
      for (const claim of extractedClaims) {
        const matchingGt = (response.toolEvidence || []).find(
          (te) => Math.abs(te.value - claim.rawNum) < 0.05 || (Number.isInteger(claim.rawNum) && (claim.rawNum === Math.floor(te.value) || claim.rawNum === Math.round(te.value)))
        );
        if (matchingGt) {
          console.log(`    Claim "${claim.fullClaim}": MATCHES tool output (${matchingGt.nutrient}: ${matchingGt.value}${matchingGt.portionGrams ? ` for ${matchingGt.portionGrams}g` : ""})`);
        } else {
          console.log(`    Claim "${claim.fullClaim}": NO MATCH in tool output`);
        }
      }

      // Run validator directly against toolEvidence collected by the orchestrator (content-free)
      const toolGroundTruths = (response.toolEvidence || []).map((te) => ({
        foodId: te.foodId,
        nutrient: te.nutrient,
        value: te.value,
        portionGrams: te.portionGrams,
        unit: te.unit,
      }));

      const valResult = validateNutrientNumbers(response.replyText, {
        toolGroundTruths,
      });

      const validatorOutcome = valResult.valid ? "ACCEPT" : "REJECT";
      console.log(`  Validator outcome:          ${validatorOutcome}`);
      if (!valResult.valid && valResult.issues.length > 0) {
        console.log(`  Validator issues:           ${JSON.stringify(valResult.issues)}`);
      }

      console.log(`  replyPreview:   "${response.replyText.replace(/\r?\n/g, " ").slice(0, 100)}..."`);
      if (response.validationIssues && response.validationIssues.length > 0) {
        console.log(`  validationIssues (${response.validationIssues.length}):`);
        for (const issue of response.validationIssues) {
          let nearestGt = "none";
          if (response.toolEvidence && response.toolEvidence.length > 0) {
            let minDiff = Infinity;
            for (const te of response.toolEvidence) {
              const diff = Math.abs(te.value - issue.claimedNumber);
              if (diff < minDiff) {
                minDiff = diff;
                nearestGt = `${te.nutrient}=${te.value}${te.portionGrams ? ` for ${te.portionGrams}g` : ""}`;
              }
            }
          }
          console.log(`    [Validation Issue]: number=${issue.claimedNumber}, unit=${issue.claim.replace(/^[0-9.]+\s*/, '')}, metric="${issue.nutrientOrMetric}", nearestGroundTruth="${nearestGt}", reason="${issue.reason}"`);
        }
      }

      detailedRecords.push({
        id: q.id,
        userId: currentUserId,
        questionText: q.text,
        fullReplyText: response.replyText,
        validationIssues: response.validationIssues || [],
        toolEvidence: response.toolEvidence || [],
      });

      summaryRows.push({
        id: q.id,
        mode: q.modeDescription,
        status: response.executionStatus || "UNKNOWN",
        trustLabel: response.trustLabel ?? "null",
        offlineGuidance: response.offlineGuidance,
        validatorOutcome,
      });
    } catch (err: any) {
      const latencyMs = Date.now() - startTime;
      detailedRecords.push({
        id: q.id,
        userId: currentUserId,
        questionText: q.text,
        fullReplyText: err?.message || "",
        validationIssues: [],
        toolEvidence: [],
      });
      const isCatch429 =
        err?.status === 429 ||
        err?.code === "GLOBAL_RPM_LIMIT_EXCEEDED" ||
        err?.code === "TOTAL_HTTP_ATTEMPTS_BUDGET_EXCEEDED" ||
        err?.name === "GlobalRateLimitExceededError" ||
        String(err?.message || "").includes("429");

      if (isCatch429) {
        console.error(`\n[ABORT] Upstream 429 / Rate Limit encountered on ${q.id} (${latencyMs} ms). Stopping smoke run immediately.`);
        console.error(`  Sanitized Detail: ${err.message}`);
        process.exitCode = 1;
        summaryRows.push({
          id: q.id,
          mode: q.modeDescription,
          status: err?.code || "429",
          trustLabel: "null",
          offlineGuidance: true,
          validatorOutcome: "REJECT",
        });
        break;
      }
      console.error(`  ERROR during processing (${latencyMs} ms):`, err.message);
      summaryRows.push({
        id: q.id,
        mode: q.modeDescription,
        status: err?.code || "ERROR",
        trustLabel: "null",
        offlineGuidance: true,
        validatorOutcome: "REJECT",
      });
    }

    // 30s Pause between questions to prevent rate limits
    if (questions.indexOf(q) < questions.length - 1 && process.exitCode !== 1) {
      console.log("\n[PAUSE] Pausing 30 seconds between questions to respect rate limits...");
      await new Promise((resolve) => setTimeout(resolve, 30000));
    }
  }

  // Summary table of the scripted questions at the very end
  console.log("\n=== SMOKE TEST SUMMARY ===");
  console.log("| ID  | Mode                            | Status  | Trust Label  | Offline | Validator |");
  console.log("|-----|---------------------------------|---------|--------------|---------|-----------|");
  for (const s of summaryRows) {
    console.log(
      `| ${s.id.padEnd(3)} | ${s.mode.padEnd(31)} | ${String(s.status).padEnd(7)} | ${String(s.trustLabel).padEnd(12)} | ${String(s.offlineGuidance).padEnd(7)} | ${s.validatorOutcome.padEnd(9)} |`
    );
  }

  // Save full reply text, validation issues, and tool evidence to a file OUTSIDE the repo (scratch folder)
  try {
    const scratchOutputDir =
      process.env.SMOKE_OUTPUT_DIR ||
      "C:\\Users\\shiv2\\.gemini\\antigravity\\brain\\56c4dc6f-b542-4071-8954-c52916bcb4bd\\scratch";
    const targetDir = fs.existsSync(scratchOutputDir) ? scratchOutputDir : os.tmpdir();
    const smokeOutFile = path.join(targetDir, `smoke_results_${Date.now()}.json`);
    fs.writeFileSync(smokeOutFile, JSON.stringify(detailedRecords, null, 2), "utf-8");
    console.log(`\n[EXTERNAL ARTIFACT] Saved full replies, validation issues, and tool evidence to:\n  ${smokeOutFile}`);
  } catch (saveErr: any) {
    console.error("Warning: could not write smoke results artifact:", saveErr.message);
  }

  console.log("\n=== LIVE GEMINI SMOKE TEST COMPLETED ===");
}

const isDirectEntrypoint =
  Boolean(process.argv[1]) &&
  (process.argv[1].endsWith("liveGeminiSmoke.ts") || process.argv[1].endsWith("liveGeminiSmoke.js"));

if (isDirectEntrypoint) {
  main()
    .catch((err) => {
      console.error("Live smoke script encountered fatal error:", err.message);
      process.exitCode = 1;
    })
    .finally(() => {
      cleanupScratchDb();
    });
}
