/**
 * liveGeminiSmoke.ts
 *
 * Checkpoint 1c-iii Live Gemini Smoke Verification Script
 *
 * Safety Constraints:
 * 1. Exits unless LIVE_GEMINI_SMOKE=1, NODE_ENV=development, AI_DEV_SYNTHETIC_DATA=true, AI_ENABLED=true.
 * 2. Refuses to run against server/data/nutronics.sqlite.
 *    If DATABASE_PATH is not already set in os.tmpdir(), creates a scratch copy via read-only VACUUM INTO.
 * 3. Refuses any user other than demo patients (patient-1, patient-2, patient-3).
 * 4. Mode 1: If GEMINI_MODEL is not set, lists available model NAMES only and exits 0.
 * 5. Mode 2: If GEMINI_MODEL is set, executes the 3 scripted questions.
 * 6. Never prints or logs the API key, prompts, or raw model output beyond replyText.
 * 7. DO NOT RUN AUTOMATICALLY (User will execute manually when ready).
 */

import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

// Pre-flight Guard 1: LIVE_GEMINI_SMOKE
if (process.env.LIVE_GEMINI_SMOKE !== "1") {
  console.error("SAFETY ERROR: LIVE_GEMINI_SMOKE=1 must be set in environment to run this script.");
  process.exit(1);
}

// Pre-flight Guard 2: NODE_ENV
if (process.env.NODE_ENV !== "development") {
  console.error("SAFETY ERROR: NODE_ENV must be 'development' to run this smoke script.");
  process.exit(1);
}

// Pre-flight Guard 3: AI_DEV_SYNTHETIC_DATA
if (process.env.AI_DEV_SYNTHETIC_DATA !== "true") {
  console.error("SAFETY ERROR: AI_DEV_SYNTHETIC_DATA=true must be set in environment.");
  process.exit(1);
}

// Pre-flight Guard 4: AI_ENABLED
if (process.env.AI_ENABLED !== "true") {
  console.error("SAFETY ERROR: AI_ENABLED=true must be set in environment.");
  process.exit(1);
}

// Pre-flight Guard 5: Database Scratch Isolation
const devDbPath = path.resolve("server/data/nutronics.sqlite");
if (process.env.DATABASE_PATH && path.resolve(process.env.DATABASE_PATH) === devDbPath) {
  console.error("SAFETY ERROR: Refusing to run against primary dev database (server/data/nutronics.sqlite).");
  process.exit(1);
}

if (
  !process.env.DATABASE_PATH ||
  !path.resolve(process.env.DATABASE_PATH).startsWith(path.resolve(os.tmpdir()) + path.sep)
) {
  const scratchPath = path.join(
    os.tmpdir(),
    `nutronics_live_smoke_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.sqlite`
  );
  console.log(`[SCRATCH DB] Creating isolated scratch database via read-only VACUUM INTO: ${scratchPath}`);
  const devDb = new DatabaseSync(devDbPath, { readOnly: true });
  devDb.exec(`VACUUM INTO '${scratchPath.replace(/'/g, "''")}'`);
  devDb.close();
  process.env.DATABASE_PATH = scratchPath;
}

// Verify scratch guard
import { assertScratchDbOnly } from "./scratchGuard.js";
assertScratchDbOnly();

// Pre-flight Guard 6: Demo user restriction
const ALLOWED_DEMO_USERS = new Set(["patient-1", "patient-2", "patient-3"]);
const targetUser = process.env.SMOKE_USER || "patient-1";
if (!ALLOWED_DEMO_USERS.has(targetUser)) {
  console.error(`SAFETY ERROR: User "${targetUser}" is not an allowed demo patient (allowed: patient-1, patient-2, patient-3).`);
  process.exit(1);
}

async function runLiveSmoke() {
  console.log("=== CHECKPOINT 1C-III GEMINI SMOKE VERIFICATION ===");
  console.log(`Target User:   ${targetUser}`);
  console.log(`Scratch DB:    ${process.env.DATABASE_PATH}`);

  // Dynamic imports after DATABASE_PATH guard
  const { db, runAdditiveMigrations1c2b } = await import("../src/db/schema.js");
  const { GeminiProvider } = await import("../src/services/llm/geminiProvider.js");
  const { AssistantOrchestrator } = await import("../src/services/assistant/orchestrator.js");
  const { validateNutrientNumbers } = await import("../src/services/nutrition/numberValidator.js");

  // Ensure migrations in scratch DB
  runAdditiveMigrations1c2b(db);

  // Ensure demo user exists in scratch DB
  const userRow = db.prepare("SELECT id FROM users WHERE id = ?").get(targetUser);
  if (!userRow) {
    db.prepare(`
      INSERT INTO users (id, name, email, password, role, conditions, allergies)
      VALUES (?, 'Demo Patient', 'patient1@example.com', 'dummy_hash', 'PATIENT', '[]', '[]')
    `).run(targetUser);
  }

  // Ensure consent row exists in scratch DB
  const consentRow = db.prepare("SELECT id FROM patient_consent WHERE user_id = ?").get(targetUser);
  if (!consentRow) {
    db.prepare(`
      INSERT INTO patient_consent (user_id, version, consented, consented_at, revoked_at)
      VALUES (?, '1.0', 1, datetime('now'), NULL)
    `).run(targetUser);
  }

  // MODE 1: Model Listing Mode (when GEMINI_MODEL is unset)
  if (!process.env.GEMINI_MODEL || process.env.GEMINI_MODEL.trim() === "") {
    console.log("\n--- MODE 1: Available Gemini Models (Names Only) ---");
    console.log("GEMINI_MODEL is not set. Listing available model names from Gemini API:\n");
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
      console.log("\nTo run the 3 scripted questions, set GEMINI_MODEL (e.g. gemini-2.5-flash) and rerun.");
      process.exit(0);
    } catch (err: any) {
      console.error("Failed to list models:", err.message);
      process.exit(1);
    }
  }

  // MODE 2: Question Execution Mode (when GEMINI_MODEL is set)
  console.log(`\n--- MODE 2: Executing 3 Scripted Questions using model "${process.env.GEMINI_MODEL}" ---`);
  const provider = new GeminiProvider();
  const orchestrator = new AssistantOrchestrator(provider, {
    maxToolIterations: 1,
    maxProviderCalls: 3,
  });

  const questions = [
    { id: "Q1", text: "How many calories are in 150g of banana?" },
    { id: "Q2", text: "Can I eat high potassium foods with stage 3 CKD?" },
    { id: "Q3", text: "150 ग्राम केले में कितनी कैलोरी होती है?" },
  ];

  for (const q of questions) {
    console.log(`\n[${q.id}] Query: "${q.text}"`);
    const startTime = Date.now();

    try {
      const response = await orchestrator.processMessage({
        userId: targetUser,
        conversationId: `conv_smoke_${q.id.toLowerCase()}_${Date.now()}`,
        message: q.text,
      });
      const latencyMs = Date.now() - startTime;

      // Run number validation check
      const numberValidation = validateNutrientNumbers(response.replyText, { toolGroundTruths: [] });

      console.log(`  status:           ${response.executionStatus}`);
      console.log(`  trustLabel:       ${response.trustLabel ?? "null"}`);
      console.log(`  tags:             ${JSON.stringify(response.tags)}`);
      console.log(`  offlineGuidance:  ${response.offlineGuidance}`);
      console.log(`  referencedFoodIds:${JSON.stringify(response.referencedFoodIds)}`);
      console.log(`  numberValidator:  ${numberValidation.valid ? "PASS" : "FAIL"}`);
      console.log(`  latency:          ${latencyMs} ms`);
      console.log(`  replyText:        "${response.replyText.replace(/\r?\n/g, " ").slice(0, 150)}..."`);
    } catch (err: any) {
      const latencyMs = Date.now() - startTime;
      console.error(`  ERROR during processing (${latencyMs} ms):`, err.message);
    }
  }

  console.log("\n=== LIVE GEMINI SMOKE TEST COMPLETED ===");
}

runLiveSmoke().catch((err) => {
  console.error("Live smoke script encountered fatal error:", err.message);
  process.exit(1);
});
