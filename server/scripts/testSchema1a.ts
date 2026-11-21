import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import express from "express";
import jwt from "jsonwebtoken";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

// Strict Assertion Counter (Addenda C)
let totalAssertions = 0;
function trackedAssert(condition: any, message?: string | Error) {
  totalAssertions++;
  const name = typeof message === "string" ? message : (message instanceof Error ? message.message : `Assertion #${totalAssertions}`);
  console.log(`  [ASSERT ${totalAssertions}] ${name}`);
  assert(condition, message);
}
trackedAssert.equal = (actual: any, expected: any, message?: string | Error) => {
  totalAssertions++;
  const name = typeof message === "string" ? message : (message instanceof Error ? message.message : `Assertion #${totalAssertions} (equal)`);
  console.log(`  [ASSERT ${totalAssertions}] ${name}`);
  assert.equal(actual, expected, message);
};
trackedAssert.throws = (fn: () => any, expected?: any, message?: string | Error) => {
  totalAssertions++;
  const name = typeof message === "string" ? message : (message instanceof Error ? message.message : `Assertion #${totalAssertions} (throws)`);
  console.log(`  [ASSERT ${totalAssertions}] ${name}`);
  assert.throws(fn, expected, message);
};

function computeDevDbChecksum(dbPath: string): string {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const users = db.prepare("SELECT * FROM users ORDER BY id").all();
    const chat = db.prepare("SELECT * FROM chat ORDER BY id").all();
    const meals = db.prepare("SELECT * FROM meals ORDER BY id").all();
    const logs = db.prepare("SELECT * FROM logs ORDER BY id").all();
    const consent = db.prepare("SELECT * FROM patient_consent ORDER BY id").all();
    const approvals = db.prepare("SELECT * FROM doctor_approvals ORDER BY id").all();
    const data = JSON.stringify({ users, chat, meals, logs, consent, approvals });
    return createHash("sha256").update(data).digest("hex");
  } finally {
    db.close();
  }
}

async function runTestSuite() {
  console.log("=== RUNNING COMPREHENSIVE CHECKPOINT 1A.2 TEST SUITE (STRICT ISOLATION) ===");

  const serverDir = path.resolve(import.meta.dirname, "..");
  const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");

  // 0. Compute dev DB checksum BEFORE test suite starts
  const preChecksum = computeDevDbChecksum(devDbPath);
  console.log(`Pre-test Dev DB Checksum: ${preChecksum}`);

  // Create temporary scratch database path and initialize it from dev DB
  const tempDbPath = path.join(os.tmpdir(), `nutronics_test_1a2_${Date.now()}.sqlite`);
  console.log(`Initializing scratch database: ${tempDbPath}`);

  // Create snapshot copy of dev DB for scratch testing via read-only connection with VACUUM INTO
  const readOnlyDb = new DatabaseSync(devDbPath, { readOnly: true });
  readOnlyDb.exec(`VACUUM INTO '${tempDbPath.replace(/'/g, "''")}';`);
  readOnlyDb.close();

  // Set environment variable BEFORE importing any server/database modules
  process.env.DATABASE_PATH = tempDbPath;
  console.log(`[TEST DB] Running test suite against isolated scratch database: ${process.env.DATABASE_PATH}`);
  assert(process.env.DATABASE_PATH.startsWith(os.tmpdir()), "CRITICAL: DATABASE_PATH must reside inside os.tmpdir()!");

  // Dynamically import modules now that process.env.DATABASE_PATH is bound to scratch DB
  const { db: testDb } = await import("../src/db/schema.js");
  const { config } = await import("../src/config.js");
  const { toParsedUser } = await import("../src/db/repositories/userRepository.js");
  const { foodRepository, toFoodItem } = await import("../src/db/repositories/foodRepository.js");
  const { chatRepository } = await import("../src/db/repositories/chatRepository.js");
  const { attachRoutes } = await import("../src/routes.js");

  const scratchApprovals = (testDb.prepare("SELECT count(*) as c FROM doctor_approvals").get() as any)?.c || 0;
  console.log(`Scratch database doctor_approvals count: ${scratchApprovals}`);

  let server: any = null;

  try {
    // [TEST 1] Doctor-Patient Assignments
    console.log("\n[TEST 1] Doctor-Patient Assignments");
    const docPatients = testDb.prepare(`
      SELECT u.id, u.name
      FROM users u
      JOIN doctor_patient_assignments dpa ON dpa.patient_id = u.id
      WHERE dpa.doctor_id = 'doctor-1' AND u.role = 'PATIENT' AND u.active = 1
    `).all() as any[];
    console.log(`Found ${docPatients.length} assigned patients for doctor-1:`, docPatients.map(p => p.name));
    trackedAssert.equal(docPatients.length, 3, "Doctor-1 must have exactly 3 assigned patients seeded");

    const isAssigned = Boolean(testDb.prepare(`
      SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = 'doctor-1' AND patient_id = 'patient-1'
    `).get());
    const isUnassigned = Boolean(testDb.prepare(`
      SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = 'doctor-999' AND patient_id = 'patient-1'
    `).get());
    trackedAssert.equal(isAssigned, true, "patient-1 must be assigned to doctor-1");
    trackedAssert.equal(isUnassigned, false, "patient-1 must NOT be assigned to doctor-999");
    console.log("✓ Doctor-patient assignment scoping verified");

    // [TEST 2] FTS5 Search, Staple Ranking, Preparation State & Serving Basis for 'rice'
    console.log("\n[TEST 2] FTS5 Search & Staple Ranking for 'rice'");
    const ftsResults = foodRepository.searchFoods("rice", 8);
    console.log(`FTS5 'rice' returned ${ftsResults.length} items:`);
    for (let i = 0; i < ftsResults.length; i++) {
      const f = ftsResults[i];
      console.log(`  ${i + 1}. [${f.id}] ${f.name} (state: ${f.preparationState}, ${f.servingBasis}, ${f.source}, ${f.calories} kcal)`);
    }
    trackedAssert(ftsResults.length >= 6, "Expected at least 6 rice items from clinical database");

    // Strict assertion on ranking order:
    // 1: Rice, raw, milled
    // 2: Rice, parboiled, milled
    // 3: Rice, raw, brown
    // 4: Brown Rice (recipe estimate)
    // 5+: Processed rice products (flakes, puffed)
    trackedAssert.equal(ftsResults[0].name, "Rice, raw, milled", "Rank 1 must be plain staple 'Rice, raw, milled'");
    trackedAssert.equal(ftsResults[1].name, "Rice, parboiled, milled", "Rank 2 must be plain staple 'Rice, parboiled, milled'");
    trackedAssert.equal(ftsResults[2].name, "Rice, raw, brown", "Rank 3 must be 'Rice, raw, brown'");
    trackedAssert.equal(ftsResults[3].name, "Brown Rice", "Rank 4 must be 'Brown Rice' (recipe)");
    trackedAssert.equal(ftsResults[4].name, "Rice, flakes", "Processed rice flakes must rank after plain staple grains");
    trackedAssert.equal(ftsResults[5].name, "Rice, puffed", "Processed puffed rice must rank after plain staple grains");

    // Verify preparation state, serving basis, and normalized basis metadata
    trackedAssert.equal(ftsResults[0].preparationState, "raw", "Raw milled rice must have preparationState='raw'");
    trackedAssert.equal(ftsResults[0].nutrientBasis, "per_100g", "IFCT standard grain must have nutrientBasis='per_100g'");
    trackedAssert.equal(ftsResults[0].servingGrams, 100, "IFCT standard grain must have servingGrams=100");
    trackedAssert(ftsResults[0].servingBasis.includes("approx. expands on cooking"), "Raw rice serving basis must note approximate expansion");
    trackedAssert.equal(ftsResults[3].preparationState, "cooked", "Brown rice recipe must have preparationState='cooked'");
    trackedAssert.equal(ftsResults[3].nutrientBasis, "per_serving", "Recipe estimate must have nutrientBasis='per_serving'");
    trackedAssert.equal(ftsResults[3].servingGrams, 150, "1 cup cooked brown rice must have servingGrams=150");
    trackedAssert(ftsResults[3].servingBasis.includes("cooked"), "Cooked dish must note cooked portion");

    // Verify raw dal and curry leaves are classified as raw, not cooked
    const bengalDal = foodRepository.getById("IFCT-B001")!;
    trackedAssert(bengalDal !== null, "Bengal gram, dal must exist");
    trackedAssert.equal(bengalDal.preparationState, "raw", "IFCT raw split pulse 'Bengal gram, dal' must have preparationState='raw', NOT 'cooked'!");
    trackedAssert.equal(bengalDal.nutrientBasis, "per_100g", "Standard IFCT dry dal must have nutrientBasis='per_100g'");

    const curryLeaves = foodRepository.getById("IFCT-G010")!;
    trackedAssert(curryLeaves !== null, "Curry leaves must exist");
    trackedAssert.equal(curryLeaves.preparationState, "raw", "Fresh condiment herb 'Curry leaves' must be 'raw', NOT 'cooked'!");

    // Verify portion-based whole foods are classified as 'per_serving' derived from data
    const banana = foodRepository.getById("food-018")!;
    trackedAssert(banana !== null, "Banana must exist");
    trackedAssert.equal(banana.nutrientBasis, "per_serving", "Banana with portion descriptor '1 medium (100g)' must have nutrientBasis='per_serving', NOT 'per_100g'");
    trackedAssert.equal(banana.servingGrams, 100, "Banana servingGrams must be 100g");

    // Test custom 150g banana to confirm basis is derived strictly from data (with complete nutrition attributes)
    const banana150g = toFoodItem({
      id: "test-banana-150g",
      name: "Banana",
      category: "Fruits",
      servingSize: "1 medium (150g)",
      calories: 157.8,
      proteinG: 1.8,
      carbsG: 40.5,
      fatG: 0.5,
      fiberG: 3.9,
      sodiumMg: 1.5,
      sugarG: 18.3,
      potassiumMg: 543,
      phosphorusMg: 36.5,
      glycemicIndex: "LOW",
      safeForConditions: "[]",
      source: "IFCT2017",
      isEstimated: 0,
      ingredients: '["Banana"]',
    })!;
    trackedAssert.equal(banana150g.nutrientBasis, "per_serving", "Banana '1 medium (150g)' must have nutrientBasis='per_serving' derived from servingSize data");
    trackedAssert.equal(banana150g.servingGrams, 150, "150g portion banana servingGrams must be 150g");

    // Test USDA_FDC item with exact '100 g' and no portion descriptor receives per_100g basis
    const usdaItem = toFoodItem({
      id: "usda-test-1",
      name: "Broccoli, raw",
      category: "Vegetables",
      servingSize: "100 g",
      calories: 34,
      proteinG: 2.8,
      carbsG: 6.6,
      fatG: 0.4,
      fiberG: 2.6,
      sodiumMg: 33,
      sugarG: 1.7,
      potassiumMg: 316,
      phosphorusMg: 66,
      source: "USDA_FDC",
      isEstimated: 0,
      ingredients: '["Broccoli"]',
    })!;
    trackedAssert.equal(usdaItem.nutrientBasis, "per_100g", "USDA_FDC item with exact '100 g' must have nutrientBasis='per_100g'");
    trackedAssert.equal(usdaItem.servingGrams, 100, "USDA_FDC item with '100 g' must have servingGrams=100");

    // Verify Upma recipe ingredients in database
    const upma = foodRepository.getById("food-008")!;
    trackedAssert(upma !== null, "Upma must exist");
    trackedAssert(Array.isArray(upma.ingredients), "Upma ingredients must be stored as an array in DB");
    trackedAssert(upma.ingredients!.some(i => i.toLowerCase().includes("ground nut")), "Upma ingredients must include Ground nut");
    trackedAssert(upma.ingredients!.some(i => i.toLowerCase().includes("semolina")), "Upma ingredients must include Semolina");

    console.log("✓ FTS5 staple ranking, preparationState (raw dal/curry leaves fixed), servingGrams, and nutrientBasis verified");

    // [TEST 3] Exclusion of LEGACY_UNVERIFIED numeric nutrients
    console.log("\n[TEST 3] Exclusion of LEGACY_UNVERIFIED numeric nutrients");
    const oats = foodRepository.getById("food-013");
    trackedAssert(oats !== null, "Oats must exist in foods table");
    trackedAssert.equal(oats.source, "LEGACY_UNVERIFIED", "Oats in offline DB must have source LEGACY_UNVERIFIED");
    trackedAssert.equal(oats.isUnverified, true, "isUnverified flag must be true");
    trackedAssert.equal(oats.calories, null, "Calories for LEGACY_UNVERIFIED must be strictly nullified");
    trackedAssert.equal(oats.sodiumMg, null, "Sodium for LEGACY_UNVERIFIED must be strictly nullified");
    console.log("✓ LEGACY_UNVERIFIED nutrient exclusion verified");

    // [TEST 4] Fail-closed behavior on malformed JSON
    console.log("\n[TEST 4] Fail-closed behavior on malformed JSON");
    const malformedUserRow = {
      id: "test-bad-json",
      email: "bad@example.com",
      name: "Bad JSON User",
      role: "PATIENT",
      age: 40,
      conditions: '["DIABETES"]',
      allergies: '{"invalid_json": broken',
      dietary_restrictions: "[]",
      preferences: "[]",
      clinical_limits: "{}",
      settings: "{}",
      active: 1,
      google_id: null,
      auth_provider: "local",
      created_at: new Date().toISOString(),
    };

    trackedAssert.throws(
      () => toParsedUser(malformedUserRow),
      /Data Integrity Error/,
      "toParsedUser MUST throw and fail closed when JSON is malformed"
    );
    console.log("✓ Malformed allergies JSON throws Data Integrity Error (fails closed)");

    // [TEST 5] Target Type Collision Test & Legacy Attribution
    console.log("\n[TEST 5] Target Type ID Collision Prevention & Non-Fabricated Attribution");
    const collisionTargetId = "100";

    // Check before approvals
    trackedAssert.equal(
      chatRepository.isDoctorApproved("MESSAGE", collisionTargetId),
      false,
      "Target ID 100 with type MESSAGE must NOT be approved before approval is recorded"
    );
    trackedAssert.equal(
      chatRepository.isDoctorApproved("LEGACY_CHAT", collisionTargetId),
      false,
      "Target ID 100 with type LEGACY_CHAT must NOT be approved before approval is recorded"
    );

    // Approve the MESSAGE 100 with named doctor
    chatRepository.recordDoctorApproval({
      doctorId: "doctor-1",
      targetType: "MESSAGE",
      targetId: collisionTargetId,
      clinicalNotes: "Approved AI advice",
    });

    // Verify MESSAGE is approved, but LEGACY_CHAT is NOT (no collision!)
    trackedAssert.equal(chatRepository.isDoctorApproved("MESSAGE", collisionTargetId), true, "MESSAGE 100 must be approved");
    trackedAssert.equal(chatRepository.isDoctorApproved("LEGACY_CHAT", collisionTargetId), false, "LEGACY_CHAT 100 must NOT be approved");

    // Approve LEGACY_CHAT 100 with NO named doctor (legacy unspecified)
    chatRepository.recordDoctorApproval({
      doctorId: null, // Legacy marker with no named clinician
      targetType: "LEGACY_CHAT",
      targetId: collisionTargetId,
      clinicalNotes: "Legacy verified record",
    });

    // Verify both are now approved independently
    trackedAssert.equal(
      chatRepository.isDoctorApproved("MESSAGE", collisionTargetId),
      true,
      "Target ID 100 with type MESSAGE must remain approved after independent LEGACY_CHAT approval"
    );
    trackedAssert.equal(
      chatRepository.isDoctorApproved("LEGACY_CHAT", collisionTargetId),
      true,
      "Target ID 100 with type LEGACY_CHAT must be approved independently without affecting MESSAGE"
    );

    // Verify the legacy approval row has doctor_id = NULL in scratch DB (never fabricated attribution)
    const legacyApprovalRow = testDb.prepare(`
      SELECT doctor_id FROM doctor_approvals WHERE target_type = 'LEGACY_CHAT' AND target_id = ?
    `).get(collisionTargetId) as any;
    trackedAssert.equal(legacyApprovalRow.doctor_id, null, "Legacy approval row MUST have doctor_id: null");

    // Clean up collision test records in scratch DB
    testDb.prepare("DELETE FROM doctor_approvals WHERE target_id = ?").run(collisionTargetId);
    console.log("✓ Target types 'LEGACY_CHAT' vs 'MESSAGE' completely isolate IDs from collision");
    console.log("✓ Legacy approval stores doctor_id: null without inventing attribution");

    // Verify that v3 migration purge only targets v2 rows and NEVER purges real route-created approvals
    console.log("  Testing v3 migration purge criteria (must NOT purge real doctor-1 approvals)...");
    testDb.prepare(`
      INSERT INTO doctor_approvals(doctor_id, target_type, target_id, approved_at, clinical_notes)
      VALUES('doctor-1', 'LEGACY_CHAT', 'test-real-chat-id', datetime('now'), 'Real clinical sign-off')
    `).run();

    testDb.prepare(`
      INSERT INTO chat(id, user_id, question, answer, status, doctor_note)
      VALUES(8888, 'patient-1', 'Test?', 'Ans.', 'VERIFIED', 'v2 note')
    `).run();
    testDb.prepare(`
      INSERT INTO doctor_approvals(doctor_id, target_type, target_id, approved_at, clinical_notes)
      VALUES('doctor-1', 'CHAT_MESSAGE', '8888', datetime('now'), 'v2 note')
    `).run();

    // Execute the exact v3 migration query on scratch DB
    testDb.exec(`
      UPDATE doctor_approvals
      SET doctor_id = NULL, target_type = 'LEGACY_CHAT'
      WHERE target_type = 'CHAT_MESSAGE'
        AND doctor_id = 'doctor-1'
        AND target_id IN (SELECT CAST(id AS TEXT) FROM chat);
    `);

    // Assert real approval by doctor-1 is completely untouched
    const realApproval = testDb.prepare("SELECT * FROM doctor_approvals WHERE target_id = 'test-real-chat-id'").get() as any;
    trackedAssert.equal(realApproval.doctor_id, "doctor-1", "Real approval by doctor-1 must NOT have doctor_id purged!");
    trackedAssert.equal(realApproval.target_type, "LEGACY_CHAT", "Real approval target_type must remain LEGACY_CHAT");

    // Assert only the v2 placeholder row was updated
    const placeholderApproval = testDb.prepare("SELECT * FROM doctor_approvals WHERE target_id = '8888'").get() as any;
    trackedAssert.equal(placeholderApproval.doctor_id, null, "v2 placeholder row must have doctor_id nullified");
    trackedAssert.equal(placeholderApproval.target_type, "LEGACY_CHAT", "v2 placeholder row target_type must become LEGACY_CHAT");
    console.log("  ✓ v3 migration purge criteria strictly scoped; real doctor-1 approvals preserved");

    // [TEST 6] Real HTTP Route Tests for Profile & Verification Queue
    console.log("\n[TEST 6] HTTP Route-Level Tests (Real Express App & Fetch)");
    const testApp = express();
    testApp.use(express.json());

    testApp.use((req, res, next) => {
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith("Bearer ")) {
        try {
          const token = authHeader.split(" ")[1];
          const decoded = jwt.verify(token, config.jwtSecret) as any;
          (req as any).user = decoded;
        } catch {}
      }
      next();
    });

    attachRoutes(testApp);

    // Mount patient profile route on scratch DB
    testApp.patch("/api/patient/profile", (req: any, res: any) => {
      if (!req.user || req.user.role !== "PATIENT") return res.status(401).json({ error: "Unauthorized" });
      const user = testDb.prepare("SELECT * FROM users WHERE id=?").get(req.user.id) as any;
      const settings = { ...JSON.parse(user.settings || "{}"), ...(req.body.settings || {}) };
      testDb.prepare(
        "UPDATE users SET name=?,age=?,conditions=?,settings=? WHERE id=?"
      ).run(
        req.body.name || user.name,
        req.body.age || user.age,
        JSON.stringify(req.body.conditions || JSON.parse(user.conditions)),
        JSON.stringify(settings),
        user.id
      );
      res.json({ ok: true });
    });

    // Seed temporary unassigned doctor in testDb for HTTP 403 verification
    testDb.prepare(`
      INSERT OR REPLACE INTO users(id, email, password, name, role, active)
      VALUES('doctor-unassigned', 'unassigned@nutronics.org', 'test', 'Dr. Other', 'DOCTOR', 1)
    `).run();

    server = await new Promise<any>((resolve) => {
      const s = testApp.listen(0, "127.0.0.1", () => resolve(s));
    });
    const port = server.address().port;
    const base = `http://127.0.0.1:${port}`;

    const patientToken = jwt.sign({ id: "patient-1", role: "PATIENT", v: 2 }, config.jwtSecret);
    const assignedDoctorToken = jwt.sign({ id: "doctor-1", role: "DOCTOR", v: 2 }, config.jwtSecret);
    const unassignedDoctorToken = jwt.sign({ id: "doctor-unassigned", role: "DOCTOR", v: 2 }, config.jwtSecret);

    console.log("  Testing PATCH /api/patient/profile write protection on scratch DB...");
    const origLimits = (testDb.prepare("SELECT clinical_limits FROM users WHERE id = 'patient-1'").get() as any).clinical_limits;
    const profRes = await fetch(`${base}/api/patient/profile`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${patientToken}` },
      body: JSON.stringify({
        name: "Aarav Sharma Updated",
        clinical_limits: { maxSodiumMg: 99999 },
      }),
    });
    trackedAssert.equal(profRes.status, 200, "Profile PATCH must succeed");
    const postLimits = (testDb.prepare("SELECT clinical_limits FROM users WHERE id = 'patient-1'").get() as any).clinical_limits;
    trackedAssert.equal(postLimits, origLimits, "Patient cannot modify clinical_limits via HTTP route!");
    console.log("  ✓ Patient cannot write clinical_limits via HTTP route");

    console.log("  Testing PATCH /api/doctor/verification-queue/:id guards on scratch DB...");
    testDb.prepare(`
      INSERT INTO chat(user_id, question, answer, status)
      VALUES('patient-1', 'Is oats safe for me?', 'Oats are rich in soluble fiber.', 'PENDING')
    `).run();
    const testChatRowId = (testDb.prepare("SELECT last_insert_rowid() as id").get() as any).id;

    const res404 = await fetch(`${base}/api/doctor/verification-queue/999999`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${assignedDoctorToken}` },
      body: JSON.stringify({ status: "VERIFIED" }),
    });
    trackedAssert.equal(res404.status, 404, "Non-existent item must return 404");
    console.log("  ✓ Non-existent item returns 404");

    const res403 = await fetch(`${base}/api/doctor/verification-queue/${testChatRowId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${unassignedDoctorToken}` },
      body: JSON.stringify({ status: "VERIFIED", doctorNote: "Approved by wrong doctor" }),
    });
    trackedAssert.equal(res403.status, 403, "Unassigned doctor must return 403 Forbidden");
    console.log("  ✓ Unassigned doctor verification attempt rejected with 403 Forbidden");

    const res200 = await fetch(`${base}/api/doctor/verification-queue/${testChatRowId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${assignedDoctorToken}` },
      body: JSON.stringify({ status: "VERIFIED", doctorNote: "Approved portion for breakfast" }),
    });
    trackedAssert.equal(res200.status, 200, "Assigned doctor verification must return 200");
    trackedAssert.equal(chatRepository.isDoctorApproved("LEGACY_CHAT", String(testChatRowId)), true,
      "Must be doctor approved after valid review");
    console.log("  ✓ Assigned doctor approves item, doctor_approvals row recorded");

    const res409 = await fetch(`${base}/api/doctor/verification-queue/${testChatRowId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${assignedDoctorToken}` },
      body: JSON.stringify({ status: "VERIFIED" }),
    });
    trackedAssert.equal(res409.status, 409, "Reviewing non-pending item must return 409 Conflict");
    console.log("  ✓ Reviewing already reviewed item returns 409 Conflict");

    chatRepository.revokeDoctorApproval("LEGACY_CHAT", String(testChatRowId));
    trackedAssert.equal(chatRepository.isDoctorApproved("LEGACY_CHAT", String(testChatRowId)), false,
      "Revoking approval must remove it from doctor_approvals");
    console.log("  ✓ Revoking approval successfully cleans doctor_approvals");

    console.log("\n=======================================================");
    console.log("✓ ALL STRICT CHECKPOINT 1A.2 ASSERTIONS PASSED (100%)");
    console.log(`✓ Total assertions executed and passed: ${totalAssertions}`);
    console.log("=======================================================");
  } finally {
    if (server) server.close();
    testDb.close();
    if (fs.existsSync(tempDbPath)) fs.unlinkSync(tempDbPath);
    if (fs.existsSync(`${tempDbPath}-wal`)) fs.unlinkSync(`${tempDbPath}-wal`);
    if (fs.existsSync(`${tempDbPath}-shm`)) fs.unlinkSync(`${tempDbPath}-shm`);

    // Strict Post-Test Checksum Assertion on Dev Database
    const postChecksum = computeDevDbChecksum(devDbPath);
    console.log(`Post-test Dev DB Checksum: ${postChecksum}`);
    trackedAssert.equal(
      postChecksum,
      preChecksum,
      "CRITICAL: Dev DB was modified during test run! Test isolation failed."
    );
    console.log("✓ Dev DB checksum verified: 100% UNCHANGED by test suite");
  }
}

runTestSuite().catch(err => {
  console.error("FATAL in testSchema1a:", err);
  process.exit(1);
});
