/**
 * DIAGNOSTIC SCRIPT: Dev Database Checksum & Test Suite Verification
 *
 * Computes logical content checksums of critical tables in the dev database
 * using a strictly read-only SQLite connection (NO wal_checkpoint, NO write locks).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

console.log("=== DEV DATABASE CHECKSUM & FULL TEST SUITE VERIFICATION ===");

const serverDir = path.resolve(import.meta.dirname, "..");
const rootDir = path.resolve(serverDir, "..");
const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");

// Compute content checksums strictly via read-only connection
function computeReadonlyChecksums(label: string) {
  console.log(`\n[${label}] Inspecting dev DB via strictly read-only connection...`);
  const db = new DatabaseSync(devDbPath, { readOnly: true });

  // Scheme 1: full table names
  const s1: Record<string, any[]> = {
    users: db.prepare("SELECT * FROM users ORDER BY id").all(),
    chat: db.prepare("SELECT * FROM chat ORDER BY id").all(),
    meals: db.prepare("SELECT * FROM meals ORDER BY id").all(),
    logs: db.prepare("SELECT * FROM logs ORDER BY id").all(),
    patient_consent: db.prepare("SELECT * FROM patient_consent ORDER BY id").all(),
    doctor_approvals: db.prepare("SELECT * FROM doctor_approvals ORDER BY id").all(),
  };
  const hash1 = createHash("sha256").update(JSON.stringify(s1)).digest("hex");

  // Scheme 2: shorthand keys
  const s2 = {
    users: s1.users,
    chat: s1.chat,
    meals: s1.meals,
    logs: s1.logs,
    consent: s1.patient_consent,
    approvals: s1.doctor_approvals,
  };
  const hash2 = createHash("sha256").update(JSON.stringify(s2)).digest("hex");

  db.close();

  console.log(`[${label}] Content Dump SHA-256 (Scheme 1 - full table names): ${hash1}`);
  console.log(`[${label}] Content Dump SHA-256 (Scheme 2 - shorthand keys):     ${hash2}`);

  return { hash1, hash2 };
}

// Ensure no dev server is running
console.log("Verifying dev server is not running on port 4000...");
try {
  const checkPort = execSync("netstat -ano | findstr :4000", { encoding: "utf8" });
  if (checkPort.includes("LISTENING")) {
    console.warn("WARNING: Port 4000 appears to have a listening process.");
  }
} catch {
  console.log("No process listening on port 4000. Clean environment.");
}

// PRE CHECKSUMS
const pre = computeReadonlyChecksums("PRE-TESTS");

// 2. Run the full test suite one by one and capture exit codes
console.log("\n=======================================================");
console.log("RUNNING FULL TEST SUITE AGAINST ISOLATED SCRATCH DBS");
console.log("=======================================================");

const testSuites = [
  { name: "testSchema1a.ts", cmd: "npx tsx scripts/testSchema1a.ts" },
  { name: "testDbSetup.ts", cmd: "npx tsx scripts/testDbSetup.ts" },
  { name: "testConsent.ts", cmd: "npx tsx scripts/testConsent.ts" },
  { name: "testEmergencyAndThresholds.ts", cmd: "npx tsx scripts/testEmergencyAndThresholds.ts" },
  { name: "testHttpEndpoints.ts", cmd: "npx tsx scripts/testHttpEndpoints.ts" },
  { name: "testAuthEndpoints.ts", cmd: "npx tsx scripts/testAuthEndpoints.ts" },
];

const results: Array<{ name: string; exitCode: number; status: string }> = [];

for (const suite of testSuites) {
  console.log(`\nExecuting ${suite.name}...`);
  try {
    execSync(suite.cmd, { cwd: serverDir, stdio: "inherit" });
    results.push({ name: suite.name, exitCode: 0, status: "PASSED" });
  } catch (err: any) {
    console.error(`FAILED: ${suite.name} exited with code ${err.status}`);
    results.push({ name: suite.name, exitCode: err.status || 1, status: "FAILED" });
    process.exit(1);
  }
}

console.log("\n--- Full Test Suite Execution Summary ---");
console.table(results);

// POST CHECKSUMS
const post = computeReadonlyChecksums("POST-TESTS");

// Assertions on Checksums
console.log("\n=======================================================");
console.log("CHECKSUM INTEGRITY VERIFICATION");
console.log("=======================================================");
console.log(`Pre-test Content Hash (Scheme 1):  ${pre.hash1}`);
console.log(`Post-test Content Hash (Scheme 1): ${post.hash1}`);
assert.equal(post.hash1, pre.hash1, "CRITICAL: Dev DB ordered content dump changed during test suite!");

console.log(`Pre-test Content Hash (Scheme 2):  ${pre.hash2}`);
console.log(`Post-test Content Hash (Scheme 2): ${post.hash2}`);
assert.equal(post.hash2, pre.hash2, "CRITICAL: Dev DB ordered content dump changed during test suite!");

console.log("✓ Content dump checksums 100% IDENTICAL before and after test suite");

console.log("\n=======================================================");
console.log("✓ STEP 5 COMPLETED SUCCESSFULLY WITH ZERO POLLUTION");
console.log("=======================================================");
