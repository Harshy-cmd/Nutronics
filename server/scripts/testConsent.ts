import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

console.log("=== RUNNING CONSENT LIFECYCLE & IDEMPOTENCY TEST SUITE ===");

const serverDir = path.resolve(import.meta.dirname, "..");
const tempDbPath = path.join(os.tmpdir(), `nutronics_test_consent_${Date.now()}.sqlite`);
const tempDbPathUnset = path.join(os.tmpdir(), `nutronics_test_consent_unset_${Date.now()}.sqlite`);

function cleanupDb(dbPath: string) {
  for (const ext of ["", "-wal", "-shm"]) {
    const p = `${dbPath}${ext}`;
    if (fs.existsSync(p)) {
      try {
        fs.unlinkSync(p);
      } catch {}
    }
  }
}

try {
  // =========================================================================
  // TEST A: Seed with SEED_DEMO_CONSENT="true", test idempotency, revocation,
  // version bump, and repository hasValidConsent method.
  // =========================================================================
  console.log(`\nInitializing scratch test database: ${tempDbPath}`);
  cleanupDb(tempDbPath);

  // Run initial seed with SEED_DEMO_CONSENT="true"
  console.log("Running seed with SEED_DEMO_CONSENT='true'...");
  execSync("npx tsx src/db/seed.ts", {
    cwd: serverDir,
    env: { ...process.env, DATABASE_PATH: tempDbPath, SEED_DEMO_CONSENT: "true" },
    encoding: "utf8",
  });

  let db = new DatabaseSync(tempDbPath);

  // Requirement 3: Running seed process twice does not create duplicate consent records
  console.log("\n[CHECK 1] Idempotent Seeding & Duplicate Prevention");
  const firstSeedCount = (db.prepare("SELECT count(*) as c FROM patient_consent").get() as any).c;
  console.log(`Initial patient_consent count after first seed: ${firstSeedCount}`);
  assert.equal(firstSeedCount, 3, "First seed with SEED_DEMO_CONSENT=true must create exactly 3 records");

  db.close();

  // Run seed a second time against the same database
  console.log("Running second seed against same DB (testing idempotency)...");
  execSync("npx tsx src/db/seed.ts", {
    cwd: serverDir,
    env: { ...process.env, DATABASE_PATH: tempDbPath, SEED_DEMO_CONSENT: "true" },
    encoding: "utf8",
  });

  db = new DatabaseSync(tempDbPath);
  const secondSeedCount = (db.prepare("SELECT count(*) as c FROM patient_consent").get() as any).c;
  console.log(`patient_consent count after second seed: ${secondSeedCount}`);
  assert.equal(secondSeedCount, 3, "Second seed MUST NOT create duplicate consent rows (must remain 3)");
  console.log("✓ Requirement 3 Passed: Running seed process twice does not create duplicate records");

  // Requirement 5: hasValidConsent returns correct result for valid, revoked, missing, and outdated consent
  console.log("\n[CHECK 2] hasValidConsent repository behavior");
  // Set DATABASE_PATH before dynamically importing userRepository
  process.env.DATABASE_PATH = tempDbPath;
  assert(process.env.DATABASE_PATH.startsWith(os.tmpdir()), "CRITICAL: DATABASE_PATH must reside inside os.tmpdir()!");
  console.log(`[TEST DB] Running test suite against isolated scratch database: ${process.env.DATABASE_PATH}`);
  const { userRepository, CURRENT_CONSENT_VERSION } = await import("../src/db/repositories/userRepository.js");

  // Valid consent check
  console.log("Testing valid consent for patient-1...");
  const validCheck = userRepository.hasValidConsent("patient-1");
  console.log(`hasValidConsent('patient-1'): ${validCheck}`);
  assert.equal(validCheck, true, "patient-1 must have valid consent");

  // Missing consent check (user does not exist in patient_consent)
  console.log("Testing missing consent for non-existent-patient...");
  const missingCheck = userRepository.hasValidConsent("non-existent-patient");
  console.log(`hasValidConsent('non-existent-patient'): ${missingCheck}`);
  assert.equal(missingCheck, false, "Non-existent patient must return false for hasValidConsent");

  // Requirement 1: Revoked consent remains revoked after re-seeding
  console.log("\n[CHECK 3] Consent Revocation & Preservation Across Re-seeding");
  console.log("Revoking consent for patient-1...");
  userRepository.setConsent("patient-1", false, CURRENT_CONSENT_VERSION);

  const consentRecordAfterRevoke = userRepository.getConsent("patient-1")!;
  console.log("patient-1 consent record after revoke:", consentRecordAfterRevoke);
  assert.equal(consentRecordAfterRevoke.consented, false, "consented flag must be false");
  assert(consentRecordAfterRevoke.revokedAt !== null, "revokedAt must be populated");
  assert.equal(consentRecordAfterRevoke.isValid, false, "isValid must be false");
  assert.equal(userRepository.hasValidConsent("patient-1"), false, "hasValidConsent must return false after revocation");

  // Re-run seed process after revocation (must NOT re-grant consent to patient-1)
  console.log("Re-seeding database after patient-1 revocation...");
  execSync("npx tsx src/db/seed.ts", {
    cwd: serverDir,
    env: { ...process.env, DATABASE_PATH: tempDbPath, SEED_DEMO_CONSENT: "true" },
    encoding: "utf8",
  });

  const consentRecordAfterReSeed = userRepository.getConsent("patient-1")!;
  console.log("patient-1 consent record after re-seed:", consentRecordAfterReSeed);
  assert.equal(consentRecordAfterReSeed.consented, false, "patient-1 consent must REMAIN false after re-seed");
  assert(consentRecordAfterReSeed.revokedAt !== null, "patient-1 revokedAt must REMAIN preserved");
  assert.equal(consentRecordAfterReSeed.isValid, false, "patient-1 isValid must REMAIN false");
  assert.equal(userRepository.hasValidConsent("patient-1"), false, "hasValidConsent must remain false");
  console.log("✓ Requirement 1 Passed: Revoked consent remains strictly revoked after re-seeding");

  // Requirement 2: A consent version bump invalidates previously granted consent
  console.log("\n[CHECK 4] Consent Version Bump Invalidation");
  db = new DatabaseSync(tempDbPath);
  // Simulate an older consent version '0.9' granted to patient-2
  db.prepare(`
    UPDATE patient_consent
    SET version = '0.9', consented = 1, revoked_at = NULL
    WHERE user_id = 'patient-2'
  `).run();
  db.close();

  const outdatedRecord = userRepository.getConsent("patient-2")!;
  console.log("patient-2 consent record with outdated version 0.9:", outdatedRecord);
  assert.equal(outdatedRecord.version, "0.9", "Version must be 0.9");
  assert.equal(outdatedRecord.isValid, false, "Outdated consent version must NOT be valid (isValid=false)");
  assert.equal(userRepository.hasValidConsent("patient-2"), false, "hasValidConsent must return false for outdated consent version");
  console.log("✓ Requirement 2 Passed: Outdated consent version correctly invalidated");

  // =========================================================================
  // TEST B: When SEED_DEMO_CONSENT is unset, demo patients have NO valid consent.
  // =========================================================================
  console.log(`\n[CHECK 5] Unset SEED_DEMO_CONSENT (Requirement 4)`);
  console.log(`Initializing separate scratch DB: ${tempDbPathUnset}`);
  cleanupDb(tempDbPathUnset);

  // Execute seed with SEED_DEMO_CONSENT explicitly deleted from environment
  const cleanEnv = { ...process.env, DATABASE_PATH: tempDbPathUnset };
  delete cleanEnv.SEED_DEMO_CONSENT;

  execSync("npx tsx src/db/seed.ts", {
    cwd: serverDir,
    env: cleanEnv,
    encoding: "utf8",
  });

  const unsetDb = new DatabaseSync(tempDbPathUnset);
  const unsetCount = (unsetDb.prepare("SELECT count(*) as c FROM patient_consent").get() as any).c;
  console.log(`patient_consent row count when SEED_DEMO_CONSENT is unset: ${unsetCount}`);
  assert.equal(unsetCount, 0, "No consent rows must be created when SEED_DEMO_CONSENT is unset");

  // Verify hasValidConsent returns false for all demo patients in unset DB
  for (const pid of ["patient-1", "patient-2", "patient-3"]) {
    const row = unsetDb.prepare("SELECT * FROM patient_consent WHERE user_id = ?").get(pid);
    assert.equal(row, undefined, `No consent row should exist for ${pid}`);
  }
  unsetDb.close();
  console.log("✓ Requirement 4 Passed: When SEED_DEMO_CONSENT is unset, demo patients have 0 consent rows and no valid consent");

  console.log("\n=======================================================");
  console.log("✓ ALL 5 CONSENT LIFECYCLE REQUIREMENTS VERIFIED (100%)");
  console.log("=======================================================");
} finally {
  cleanupDb(tempDbPath);
  cleanupDb(tempDbPathUnset);
}
