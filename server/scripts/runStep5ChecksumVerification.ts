import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

console.log("=== STEP 5: DEV DATABASE CHECKSUM & FULL TEST SUITE VERIFICATION ===");

const serverDir = path.resolve(import.meta.dirname, "..");
const rootDir = path.resolve(serverDir, "..");
const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");

// 1. Checkpoint WAL and compute both file and content checksums (Addenda B)
function checkpointAndComputeChecksums(label: string) {
  console.log(`\n[${label}] Running PRAGMA wal_checkpoint(TRUNCATE)...`);
  const db = new DatabaseSync(devDbPath);
  const cpResult = db.prepare("PRAGMA wal_checkpoint(TRUNCATE);").get() as any;
  console.log(`Checkpoint result: busy=${cpResult.busy}, log=${cpResult.log}, checkpointed=${cpResult.checkpointed}`);

  // Ordered content dump of users, chat, meals, logs, patient_consent, doctor_approvals
  const tables = ["users", "chat", "meals", "logs", "patient_consent", "doctor_approvals"];
  const dump: Record<string, any[]> = {};
  for (const t of tables) {
    dump[t] = db.prepare(`SELECT * FROM ${t} ORDER BY id`).all();
  }
  db.close();

  const contentJson = JSON.stringify(dump);
  const contentHash = createHash("sha256").update(contentJson).digest("hex");

  // Binary file checksum
  const fileBytes = fs.readFileSync(devDbPath);
  const fileHash = createHash("sha256").update(fileBytes).digest("hex");

  console.log(`[${label}] Content Dump SHA-256: ${contentHash}`);
  console.log(`[${label}] Binary File  SHA-256: ${fileHash}`);

  return { contentHash, fileHash, cpResult };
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
const pre = checkpointAndComputeChecksums("PRE-TESTS");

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
const post = checkpointAndComputeChecksums("POST-TESTS");

// Assertions on Checksums
console.log("\n=======================================================");
console.log("CHECKSUM INTEGRITY VERIFICATION");
console.log("=======================================================");
console.log(`Pre-test Content Hash:  ${pre.contentHash}`);
console.log(`Post-test Content Hash: ${post.contentHash}`);
assert.equal(post.contentHash, pre.contentHash, "CRITICAL: Dev DB ordered content dump changed during test suite!");
console.log("✓ Content dump checksum 100% IDENTICAL before and after test suite");

console.log(`Pre-test Binary File Hash:  ${pre.fileHash}`);
console.log(`Post-test Binary File Hash: ${post.fileHash}`);
assert.equal(post.fileHash, pre.fileHash, "CRITICAL: Dev DB binary file changed during test suite!");
console.log("✓ Binary file checksum 100% IDENTICAL before and after test suite");

console.log("\n=======================================================");
console.log("✓ STEP 5 COMPLETED SUCCESSFULLY WITH ZERO POLLUTION");
console.log("=======================================================");
