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

// Pre-flight Guard 5: Database Scratch Isolation (relative to import.meta.dirname)
const devDbPath = path.resolve(import.meta.dirname, "../data/nutronics.sqlite");
if (process.env.DATABASE_PATH && path.resolve(process.env.DATABASE_PATH) === devDbPath) {
  console.error("SAFETY ERROR: Refusing to run against primary dev database (server/data/nutronics.sqlite).");
  process.exit(1);
}

let scratchDbPath: string | null = null;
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

  // Dynamic imports after DATABASE_PATH guard is active
  const { db, runAdditiveMigrations1c2b } = await import("../src/db/schema.js");
  const { GeminiProvider } = await import("../src/services/llm/geminiProvider.js");
  const { AssistantOrchestrator } = await import("../src/services/assistant/orchestrator.js");
  const { importIfct } = await import("./importIfctFoods.js");

  // Ensure additive migrations and current food database on scratch DB
  runAdditiveMigrations1c2b(db);
  importIfct();

  // Ensure demo user exists in scratch DB
  const userRow = db.prepare("SELECT id FROM users WHERE id = ?").get(targetUser);
  if (!userRow) {
    db.prepare(`
      INSERT INTO users (id, name, email, password, role, conditions, allergies)
      VALUES (?, 'Demo Patient', 'patient1@example.com', 'dummy_hash', 'PATIENT', '["CKD"]', '[]')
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
      return;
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
    {
      id: "Q1",
      text: "How many calories are in 150g of banana?",
      allowContext: false,
      modeDescription: "Context Disallowed (General Guidance)",
    },
    {
      id: "Q2",
      text: "Can I eat high potassium foods with stage 3 CKD?",
      allowContext: true,
      modeDescription: "Context Allowed (Consented Clinical Profile)",
    },
    {
      id: "Q3",
      text: "150 ग्राम केले में कितनी कैलोरी होती है?",
      allowContext: false,
      modeDescription: "Context Disallowed (General Guidance in Hindi)",
    },
  ];

  for (const q of questions) {
    console.log(`\n---------------------------------------------------------`);
    console.log(`[${q.id}] Query: "${q.text}"`);
    console.log(`  Mode:           ${q.modeDescription} (AI_ALLOW_PATIENT_CONTEXT=${q.allowContext})`);

    // Explicitly configure context mode for each question
    process.env.AI_ALLOW_PATIENT_CONTEXT = q.allowContext ? "true" : "false";

    const startTime = Date.now();

    try {
      const response = await orchestrator.processMessage({
        userId: targetUser,
        conversationId: `conv_smoke_${q.id.toLowerCase()}_${Date.now()}`,
        message: q.text,
      });
      const latencyMs = Date.now() - startTime;

      console.log(`  status:         ${response.executionStatus}`);
      console.log(`  trustLabel:     ${response.trustLabel ?? "null"}`);
      console.log(`  tags:           ${JSON.stringify(response.tags)}`);
      console.log(`  offlineGuidance:${response.offlineGuidance}`);
      console.log(`  referencedFoods:${JSON.stringify(response.referencedFoodIds)}`);
      console.log(`  latency:        ${latencyMs} ms`);

      // Ground truth comparison against fresh tool lookup on scratch DB
      if (response.referencedFoodIds && response.referencedFoodIds.length > 0) {
        for (const fid of response.referencedFoodIds) {
          const foodRow: any = db.prepare("SELECT id, name, calories, potassiumMg FROM foods WHERE id = ?").get(fid);
          if (foodRow) {
            console.log(`  DB ground-truth: ${foodRow.id} ("${foodRow.name}") -> ${foodRow.calories} kcal, ${foodRow.potassiumMg ?? "N/A"} mg K`);
            const matchedNumbers: string[] = [];
            if (foodRow.calories !== null && response.replyText.includes(String(foodRow.calories))) {
              matchedNumbers.push(`${foodRow.calories} kcal`);
            }
            if (foodRow.potassiumMg !== null && response.replyText.includes(String(foodRow.potassiumMg))) {
              matchedNumbers.push(`${foodRow.potassiumMg} mg`);
            }
            console.log(`  groundedInReply: ${matchedNumbers.length > 0 ? matchedNumbers.join(", ") : "None detected"}`);
          }
        }
      }

      console.log(`  replyText:      "${response.replyText.replace(/\r?\n/g, " ").slice(0, 160)}..."`);
    } catch (err: any) {
      const latencyMs = Date.now() - startTime;
      console.error(`  ERROR during processing (${latencyMs} ms):`, err.message);
    }
  }

  console.log("\n=== LIVE GEMINI SMOKE TEST COMPLETED ===");
}

runLiveSmoke()
  .catch((err) => {
    console.error("Live smoke script encountered fatal error:", err.message);
    process.exit(1);
  })
  .finally(() => {
    // Clean up temporary scratch DB
    if (scratchDbPath && fs.existsSync(scratchDbPath)) {
      try {
        fs.unlinkSync(scratchDbPath);
        const wal = `${scratchDbPath}-wal`;
        const shm = `${scratchDbPath}-shm`;
        if (fs.existsSync(wal)) fs.unlinkSync(wal);
        if (fs.existsSync(shm)) fs.unlinkSync(shm);
        console.log(`[SCRATCH DB] Cleaned up temporary database: ${scratchDbPath}`);
      } catch {}
    }
  });
