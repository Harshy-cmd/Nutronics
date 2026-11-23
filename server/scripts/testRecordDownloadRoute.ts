import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import jwt from "jsonwebtoken";
import { DatabaseSync } from "node:sqlite";

async function runTest() {
  console.log("=== RUNNING RECORD DOWNLOAD ROUTE HTTP TEST SUITE ===");

  const serverDir = path.resolve(import.meta.dirname, "..");
  const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");
  const tempDbPath = path.join(os.tmpdir(), `nutronics_record_dl_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`);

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

  const pat1Id = "patient-1";
  const doc1Id = "doctor-1";
  const doc2Id = "doctor-2";

  // Ensure doc2 exists
  db.prepare("INSERT OR REPLACE INTO users(id, email, password, name, role, active, conditions) VALUES(?, 'doc2@example.com', 'hash', 'Dr. Two', 'DOCTOR', 1, '[]')").run(doc2Id);

  // Scoping: doc1 assigned to pat1, doc2 NOT assigned
  db.prepare("INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?, ?)").run(doc1Id, pat1Id);
  db.prepare("DELETE FROM doctor_patient_assignments WHERE doctor_id=? AND patient_id=?").run(doc2Id, pat1Id);

  // Create sample record file in uploadsPath
  fs.mkdirSync(config.uploadsPath, { recursive: true });
  const sampleFileName = `test_report_${Date.now()}.pdf`;
  const sampleFilePath = path.join(config.uploadsPath, sampleFileName);
  const sampleFileContent = Buffer.from("%PDF-1.4 Mock lab report for patient 1");
  fs.writeFileSync(sampleFilePath, sampleFileContent);

  // Normal record pointing to sample file
  const recInsert = db.prepare("INSERT INTO records(user_id, name, category, file_path) VALUES(?, 'Lab_Results.pdf', 'Lab', ?)").run(pat1Id, sampleFileName);
  const recId = Number(recInsert.lastInsertRowid);

  // Malicious record with path traversal in file_path
  const recTraversalInsert = db.prepare("INSERT INTO records(user_id, name, category, file_path) VALUES(?, 'Traversal.pdf', 'Lab', '../../etc/passwd')").run(pat1Id);
  const recTraversalId = Number(recTraversalInsert.lastInsertRowid);

  const app = createApp();
  const server = await new Promise<import("net").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const tokenPat1 = jwt.sign({ id: pat1Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenDoc1 = jwt.sign({ id: doc1Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenDoc2 = jwt.sign({ id: doc2Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });

  try {
    // 1. Assigned doctor downloads record -> 200 OK
    const resDoc1 = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/${recId}/download`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    assert.equal(resDoc1.status, 200, "Assigned doctor receives 200 OK");
    assert.equal(resDoc1.headers.get("content-type"), "application/pdf", "Content-Type is application/pdf");
    const downloadedBytes = Buffer.from(await resDoc1.arrayBuffer());
    assert.equal(downloadedBytes.toString(), sampleFileContent.toString(), "Downloaded bytes match uploaded file");
    console.log("✓ Assigned doctor 200 OK verified with correct Content-Type and bytes");

    // 2. Unassigned doctor downloads record -> 403 Forbidden
    const resDoc2 = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/${recId}/download`, {
      headers: { Authorization: `Bearer ${tokenDoc2}` },
    });
    assert.equal(resDoc2.status, 403, "Unassigned doctor receives 403 Forbidden");
    console.log("✓ Unassigned doctor rejected with 403 Forbidden");

    // 3. Patient token on doctor download route -> 403 Forbidden
    const resPat = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/${recId}/download`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    assert.equal(resPat.status, 403, "Patient token rejected with 403 Forbidden on doctor route");
    console.log("✓ Patient role rejected with 403 Forbidden");

    // 4. Path traversal in recordId parameter -> rejected with 400 or 404
    const resParamTraversal = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/..%2f1/download`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    assert.ok(resParamTraversal.status === 400 || resParamTraversal.status === 404, "Path traversal in recordId rejected");
    console.log("✓ Path traversal in recordId parameter rejected");

    // 5. Path traversal in stored file_path -> rejected with 400 Bad Request
    const resStoredTraversal = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/${recTraversalId}/download`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    assert.equal(resStoredTraversal.status, 400, "Path traversal in stored file_path rejected with 400");
    console.log("✓ Path traversal in stored file_path rejected with 400 Bad Request");
  } finally {
    server.close();
    db.close();
    try { fs.unlinkSync(sampleFilePath); } catch {}
    try { fs.unlinkSync(tempDbPath); } catch {}
  }

  console.log("\n=======================================================");
  console.log("✓ ALL RECORD DOWNLOAD ROUTE HTTP TESTS PASSED (100%)");
  console.log("=======================================================");
}

runTest().catch((err) => {
  console.error("FATAL ERROR in testRecordDownloadRoute:", err);
  process.exit(1);
});
