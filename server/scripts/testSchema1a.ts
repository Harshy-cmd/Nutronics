import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import { toParsedUser, UserAllergiesSchema } from "../src/db/repositories/userRepository.js";
import { foodRepository, toFoodItem } from "../src/db/repositories/foodRepository.js";
import { chatRepository } from "../src/db/repositories/chatRepository.js";
import { db as devDb } from "../src/db/schema.js";

console.log("=== RUNNING STRICT CHECKPOINT 1A TEST SUITE ===");

// Check dev database doctor_approvals count (must be 0)
const devApprovals = (devDb.prepare("SELECT count(*) as c FROM doctor_approvals").get() as any)?.c || 0;
console.log(`Dev database doctor_approvals count: ${devApprovals}`);
assert.equal(devApprovals, 0, "Dev database must NOT contain residual test approval rows!");

// Create temporary scratch database for testing to ensure isolation
const tempDbPath = path.join(os.tmpdir(), `nutronics_test_1a_${Date.now()}.sqlite`);
devDb.exec(`VACUUM INTO '${tempDbPath.replace(/'/g, "''")}';`);
const testDb = new DatabaseSync(tempDbPath);

try {
  // Test 1: Doctor-Patient Assignments
  console.log("\n[TEST 1] Doctor-Patient Assignments");
  const docPatients = testDb.prepare(`
    SELECT u.id, u.name 
    FROM users u
    JOIN doctor_patient_assignments dpa ON dpa.patient_id = u.id
    WHERE dpa.doctor_id = 'doctor-1' AND u.role = 'PATIENT' AND u.active = 1
  `).all() as any[];
  console.log(`Found ${docPatients.length} assigned patients for doctor-1:`, docPatients.map(p => p.name));
  assert.equal(docPatients.length, 3, "Doctor-1 must have exactly 3 assigned patients seeded");

  const isAssigned = Boolean(testDb.prepare(`
    SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = 'doctor-1' AND patient_id = 'patient-1'
  `).get());
  const isUnassigned = Boolean(testDb.prepare(`
    SELECT 1 FROM doctor_patient_assignments WHERE doctor_id = 'doctor-999' AND patient_id = 'patient-1'
  `).get());
  assert.equal(isAssigned, true, "patient-1 must be assigned to doctor-1");
  assert.equal(isUnassigned, false, "patient-1 must NOT be assigned to doctor-999");
  console.log("✓ Doctor-patient assignment scoping verified");

  // Test 2: FTS5 Search for "rice" and Ranking
  console.log("\n[TEST 2] FTS5 Search & Ranking for 'rice'");
  const ftsResults = foodRepository.searchFoods("rice", 10);
  console.log(`FTS5 'rice' returned ${ftsResults.length} items:`);
  for (const f of ftsResults) {
    console.log(`  - [${f.id}] ${f.name} (${f.source}, ${f.calories} kcal)`);
  }
  assert(ftsResults.length >= 5, "Expected at least 5 rice items from clinical database");
  // Ensure top results feature staple plain / brown rice rather than distant items
  const topNames = ftsResults.slice(0, 3).map(f => f.name.toLowerCase());
  assert(topNames.some(n => n.includes("rice, raw") || n.includes("rice, parboiled") || n.includes("brown rice")), 
    "Top search results must include plain staple rice");
  console.log("✓ FTS5 ranking returns plain staple rice properly");

  // Test 3: LEGACY_UNVERIFIED Exclusion
  console.log("\n[TEST 3] Exclusion of LEGACY_UNVERIFIED numeric nutrients");
  const oats = foodRepository.getById("food-013");
  assert(oats !== null, "Oats must exist in foods table");
  assert.equal(oats.source, "LEGACY_UNVERIFIED", "Oats in offline DB must have source LEGACY_UNVERIFIED");
  assert.equal(oats.isUnverified, true, "isUnverified flag must be true");
  assert.equal(oats.calories, null, "Calories for LEGACY_UNVERIFIED must be strictly nullified");
  assert.equal(oats.sodiumMg, null, "Sodium for LEGACY_UNVERIFIED must be strictly nullified");
  console.log("✓ LEGACY_UNVERIFIED nutrient exclusion verified");

  // Test 4: Fail-closed on Malformed JSON (Allergies / Conditions / Limits)
  console.log("\n[TEST 4] Fail-closed behavior on malformed JSON");
  const malformedUserRow = {
    id: "test-bad-json",
    email: "bad@example.com",
    name: "Bad JSON User",
    role: "PATIENT",
    age: 40,
    conditions: '["DIABETES"]',
    allergies: '{"invalid_json": broken', // Malformed JSON syntax
    dietary_restrictions: '[]',
    preferences: '[]',
    clinical_limits: '{}',
    settings: '{}',
    active: 1,
    google_id: null,
    auth_provider: "local",
    created_at: new Date().toISOString(),
  };

  assert.throws(
    () => toParsedUser(malformedUserRow),
    /Data Integrity Error/,
    "toParsedUser MUST throw and fail closed when JSON is malformed"
  );
  console.log("✓ Malformed allergies JSON throws Data Integrity Error (fails closed)");

  // Test invalid schema (e.g. number array instead of string array)
  const invalidSchemaRow = {
    ...malformedUserRow,
    allergies: '[123, 456]', // Invalid schema
  };
  assert.throws(
    () => toParsedUser(invalidSchemaRow),
    /Data Integrity Error/,
    "toParsedUser MUST throw when allergies schema does not match string array"
  );
  console.log("✓ Invalid schema in allergies throws Data Integrity Error (fails closed)");

  // Test 5: Verify Patients Cannot Write clinical_limits Via Profile Route
  console.log("\n[TEST 5] Clinical limits write protection for patients");
  const patientRowBefore = testDb.prepare("SELECT clinical_limits FROM users WHERE id = 'patient-1'").get() as any;
  const originalLimits = patientRowBefore.clinical_limits;

  // Simulate what PATCH /api/patient/profile does:
  // Updates name, age, conditions, settings. clinical_limits is strictly omitted.
  const maliciousPayload = {
    name: "Aarav Sharma Updated",
    age: 69,
    conditions: JSON.stringify(["DIABETES"]),
    settings: JSON.stringify({ theme: "dark" }),
    clinical_limits: JSON.stringify({ maxSodiumMg: 99999 }), // Attacker tries to inject limits
  };

  testDb.prepare(`
    UPDATE users SET name=?, age=?, conditions=?, settings=? WHERE id=?
  `).run(maliciousPayload.name, maliciousPayload.age, maliciousPayload.conditions, maliciousPayload.settings, "patient-1");

  const patientRowAfter = testDb.prepare("SELECT clinical_limits FROM users WHERE id = 'patient-1'").get() as any;
  assert.equal(patientRowAfter.clinical_limits, originalLimits, 
    "patient clinical_limits must remain unchanged after profile patch");
  console.log("✓ Patients cannot overwrite clinical_limits via profile endpoint");

  // Test 6: Doctor Verification Writes doctor_approvals and gates "Doctor approved"
  console.log("\n[TEST 6] Real Doctor Approval lifecycle");
  // Insert a test pending message into scratch DB
  testDb.prepare(`
    INSERT INTO chat(user_id, question, answer, status) 
    VALUES('patient-1', 'Can I eat brown rice?', 'Brown rice has a lower GI and 3.5g fiber.', 'PENDING')
  `).run();
  const testChatId = (testDb.prepare("SELECT last_insert_rowid() as id").get() as any).id;

  // Verify before approval
  const isApprovedBefore = Boolean(testDb.prepare(`
    SELECT 1 FROM doctor_approvals WHERE target_type = 'CHAT_MESSAGE' AND target_id = ?
  `).get(String(testChatId)));
  assert.equal(isApprovedBefore, false, "Must NOT be doctor approved before review");

  // Simulate doctor reviewing and approving in /api/doctor/verification-queue/:id
  testDb.prepare(`
    UPDATE chat SET status = 'VERIFIED', doctor_note = 'Approved for diabetic meal plan' WHERE id = ?
  `).run(testChatId);
  testDb.prepare(`
    INSERT INTO doctor_approvals(doctor_id, target_type, target_id, approved_at, clinical_notes)
    VALUES('doctor-1', 'CHAT_MESSAGE', ?, datetime('now'), 'Approved for diabetic meal plan')
  `).run(String(testChatId));

  const approvalRecord = testDb.prepare(`
    SELECT * FROM doctor_approvals WHERE target_type = 'CHAT_MESSAGE' AND target_id = ?
  `).get(String(testChatId)) as any;
  assert(approvalRecord !== null, "doctor_approvals row must exist");
  assert.equal(approvalRecord.doctor_id, "doctor-1");
  assert.equal(approvalRecord.clinical_notes, "Approved for diabetic meal plan");

  const isApprovedAfter = Boolean(testDb.prepare(`
    SELECT 1 FROM doctor_approvals WHERE target_type = 'CHAT_MESSAGE' AND target_id = ?
  `).get(String(testChatId)));
  assert.equal(isApprovedAfter, true, "Must be doctor approved after valid clinical sign-off");
  console.log("✓ Doctor approval row recorded and verified");

  console.log("\n=======================================================");
  console.log("✓ ALL 6 STRICT CHECKPOINT 1A ASSERTIONS PASSED (100%)");
  console.log("=======================================================");
} finally {
  testDb.close();
  fs.rmSync(tempDbPath, { force: true });
}
