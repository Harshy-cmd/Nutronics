import { spawnSync } from "node:child_process";
import path from "node:path";

interface SuiteEntry {
  name: string;
  command: string;
}

interface SuiteResult {
  name: string;
  exitCode: number;
  last6Lines: string[];
  errorMessage?: string;
}

const rootDir = path.resolve(import.meta.dirname, "../..");

const SUITES: SuiteEntry[] = [
  { name: "server:lint", command: "npm --prefix server run lint" },
  { name: "client:lint", command: "npm --prefix client run lint" },
  { name: "client:test", command: "npm --prefix client test -- --run" },
  { name: "doctorAccess.test.ts", command: "npx tsx --test server/tests/doctorAccess.test.ts" },
  { name: "testSchema1a.ts", command: "npx tsx server/scripts/testSchema1a.ts" },
  { name: "testDbSetup.ts", command: "npx tsx server/scripts/testDbSetup.ts" },
  { name: "testEnvConfig.ts", command: "npx tsx server/scripts/testEnvConfig.ts" },
  { name: "smokeTestFailClosed.ts", command: "npx tsx server/scripts/smokeTestFailClosed.ts" },
  { name: "testSafetyEventsMigration.ts", command: "npx tsx server/scripts/testSafetyEventsMigration.ts" },
  { name: "testPreparationStateMigrationFallback.ts", command: "npx tsx server/scripts/testPreparationStateMigrationFallback.ts" },
  { name: "testAdditiveMigrations1c2b.ts", command: "npx tsx server/scripts/testAdditiveMigrations1c2b.ts" },
  { name: "testEmergencyAndThresholds.ts", command: "npx tsx server/scripts/testEmergencyAndThresholds.ts" },
  { name: "testNutritionToolsAndValidator1c.ts", command: "npx tsx server/scripts/testNutritionToolsAndValidator1c.ts" },
  { name: "testAssistantOrchestrator1c2a.ts", command: "npx tsx server/scripts/testAssistantOrchestrator1c2a.ts" },
  { name: "testAssistantRoute1c2b.ts", command: "npx tsx server/scripts/testAssistantRoute1c2b.ts" },
  { name: "testGeminiProvider1c3.ts", command: "npx tsx server/scripts/testGeminiProvider1c3.ts" },
  { name: "testDoctorReviewStep6.ts", command: "npx tsx server/scripts/testDoctorReviewStep6.ts" },
  { name: "testConsent.ts", command: "npx tsx server/scripts/testConsent.ts" },
  { name: "testConsentEndToEnd.ts", command: "npx tsx server/scripts/testConsentEndToEnd.ts" },
  { name: "testAuthEndpoints.ts", command: "npx tsx server/scripts/testAuthEndpoints.ts" },
  { name: "testHttpEndpoints.ts", command: "npx tsx server/scripts/testHttpEndpoints.ts" },
  { name: "testAdminAssignments.ts", command: "npx tsx server/scripts/testAdminAssignments.ts" },
  { name: "testCsvFormulaInjection.ts", command: "npx tsx server/scripts/testCsvFormulaInjection.ts" },
  { name: "testRecordDownloadRoute.ts", command: "npx tsx server/scripts/testRecordDownloadRoute.ts" },
  { name: "testFirebaseTokenVerification.ts", command: "npx tsx server/scripts/testFirebaseTokenVerification.ts" },
  { name: "testIntegratedRoutesAuthAndSecurity.ts", command: "npx tsx server/scripts/testIntegratedRoutesAuthAndSecurity.ts" },
];

function extractLast6Lines(combinedOutput: string): string[] {
  const lines = combinedOutput
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ""))
    .filter((line) => line.length > 0);
  return lines.slice(-6);
}

function main() {
  const results = new Map<string, SuiteResult>();

  console.log(`Running ${SUITES.length} verification suites sequentially (fail-closed exit recording)...\n`);

  for (const suite of SUITES) {
    const proc = spawnSync(`${suite.command} 2>&1`, {
      cwd: rootDir,
      shell: true,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      env: {
        ...process.env,
        NO_COLOR: "1",
        FORCE_COLOR: "0",
      },
    });

    const exitCode = typeof proc.status === "number" ? proc.status : 1;
    const combined = [proc.stdout || "", proc.stderr || "", proc.error ? String(proc.error.message) : ""]
      .filter(Boolean)
      .join("\n");
    const last6Lines = extractLast6Lines(combined);

    const record: SuiteResult = {
      name: suite.name,
      exitCode,
      last6Lines,
      errorMessage: proc.error ? proc.error.message : undefined,
    };
    results.set(suite.name, record);

    console.log(`=== ${suite.name} | exit ${exitCode} | last ${last6Lines.length} lines ===`);
    for (const line of last6Lines) {
      console.log(`  ${line}`);
    }
    if (record.errorMessage) {
      console.log(`  [SPAWN ERROR] ${record.errorMessage}`);
    }
    console.log("");
  }

  console.log("=== FINAL SUITE EXIT CODE SUMMARY ===");
  const padName = Math.max(...Array.from(results.keys(), (k) => k.length), 12);
  console.log(`${"Suite".padEnd(padName)} | Exit | Status`);
  console.log(`${"-".repeat(padName)}-+-${"-".repeat(4)}-+-------`);

  let failedCount = 0;
  for (const [name, res] of results.entries()) {
    const ok = res.exitCode === 0;
    if (!ok) failedCount++;
    console.log(`${name.padEnd(padName)} | ${String(res.exitCode).padStart(4)} | ${ok ? "PASS" : "FAIL"}`);
  }

  console.log(`\nTotal: ${results.size} suites, ${results.size - failedCount} passed, ${failedCount} failed.`);
  if (failedCount > 0) {
    process.exit(1);
  }
}

main();
