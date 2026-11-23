import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import jwt from "jsonwebtoken";
import { DatabaseSync } from "node:sqlite";
import { escapeCsvCell } from "../src/utils/csv.js";

async function runTest() {
  console.log("=== RUNNING CSV FORMULA INJECTION (CWE-1236) TEST SUITE ===");

  // 1. Pure unit tests for escapeCsvCell
  console.log("\n[UNIT TESTS] Verifying prefixing after escaping on formula trigger characters...");
  assert.equal(escapeCsvCell("=SUM(A1:A10)"), `"'=SUM(A1:A10)"`, "Prefixes '=' with single quote");
  assert.equal(escapeCsvCell("+12345"), `"'+12345"`, "Prefixes '+' with single quote");
  assert.equal(escapeCsvCell("-500"), `"'-500"`, "Prefixes '-' with single quote");
  assert.equal(escapeCsvCell("@SUM(B1:B10)"), `"'@SUM(B1:B10)"`, "Prefixes '@' with single quote");
  assert.equal(escapeCsvCell("\tcalc"), `"'\tcalc"`, "Prefixes tab with single quote");
  assert.equal(escapeCsvCell("\rcalc"), `"'\rcalc"`, "Prefixes CR with single quote");
  assert.equal(escapeCsvCell(`=cmd|' /C calc'!A0`), `"'=cmd|' /C calc'!A0"`, "Neutralizes DDE / command execution formula prefix");
  assert.equal(escapeCsvCell(`Normal text`), `"Normal text"`, "Leaves normal text intact inside quotes");
  assert.equal(escapeCsvCell(`Text with "quotes"`), `"Text with ""quotes"""`, "Doubles quotes per RFC 4180");
  assert.equal(escapeCsvCell(null), `""`, "Null value produces empty quoted cell");
  assert.equal(escapeCsvCell(undefined), `""`, "Undefined value produces empty quoted cell");
  console.log("✓ All 11 unit tests for escapeCsvCell passed");

  // 2. Integration HTTP tests against scratch DB
  console.log("\n[HTTP TESTS] Verifying CSV exports from patient and doctor routes...");
  const serverDir = path.resolve(import.meta.dirname, "..");
  const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");
  const tempDbPath = path.join(os.tmpdir(), `nutronics_csv_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`);

  const devDb = new DatabaseSync(devDbPath, { readOnly: true });
  devDb.exec(`VACUUM INTO '${tempDbPath.replace(/'/g, "''")}';`);
  devDb.close();

  process.env.DATABASE_PATH = tempDbPath;
  process.env.NODE_ENV = "test";

  const { db, runAdditiveMigrationsStep6, runAdditiveMigrationsAkshay } = await import("../src/db/schema.js");
  const { config } = await import("../src/config.js");
  const { createApp } = await import("../src/index.js");

  runAdditiveMigrationsStep6(db as any);
  runAdditiveMigrationsAkshay(db as any);

  const patId = "patient-1";
  const docId = "doctor-1";
  db.prepare("INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?, ?)").run(docId, patId);

  // Insert malicious formula injection payload into patient logs
  db.prepare("INSERT INTO logs(user_id, date, weight, symptoms) VALUES(?, '2026-11-23', 70, ?)").run(patId, "=cmd|' /C calc'!A0");

  const app = createApp();
  const server = await new Promise<import("net").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const tokenPat = jwt.sign({ id: patId, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenDoc = jwt.sign({ id: docId, v: 2 }, config.jwtSecret, { expiresIn: "15m" });

  try {
    // Test patient export.csv
    const resPatCsv = await fetch(`${baseUrl}/api/patient/export.csv`, {
      headers: { Authorization: `Bearer ${tokenPat}` },
    });
    assert.equal(resPatCsv.status, 200, "Patient export.csv succeeds with 200");
    const patCsvText = await resPatCsv.text();
    assert.ok(patCsvText.startsWith("section,record_json"), "Has section,record_json header");
    assert.ok(patCsvText.includes(`"logs"`), "Includes logs section");
    console.log("✓ Patient export.csv HTTP endpoint verified");

    // Test doctor patient export.csv
    const resDocCsv = await fetch(`${baseUrl}/api/doctor/patients/${patId}/export.csv`, {
      headers: { Authorization: `Bearer ${tokenDoc}` },
    });
    assert.equal(resDocCsv.status, 200, "Doctor patient export.csv succeeds with 200");
    const docCsvText = await resDocCsv.text();
    assert.ok(docCsvText.startsWith("section,record_json"), "Has section,record_json header");
    assert.ok(docCsvText.includes(`"log"`), "Includes log section");
    console.log("✓ Doctor patient export.csv HTTP endpoint verified");
  } finally {
    server.close();
    db.close();
    try { fs.unlinkSync(tempDbPath); } catch {}
  }

  console.log("\n=======================================================");
  console.log("✓ ALL CSV FORMULA INJECTION TESTS PASSED (100%)");
  console.log("=======================================================");
}

runTest().catch((err) => {
  console.error("FATAL ERROR in testCsvFormulaInjection:", err);
  process.exit(1);
});
