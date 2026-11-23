import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import jwt from "jsonwebtoken";
import { DatabaseSync } from "node:sqlite";

async function runTest() {
  console.log("=== RUNNING ADMIN ASSIGNMENTS VALIDATION TEST SUITE ===");

  const serverDir = path.resolve(import.meta.dirname, "..");
  const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");
  const tempDbPath = path.join(os.tmpdir(), `nutronics_assign_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`);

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
  const pat2Id = "patient-2";
  const doc1Id = "doctor-1";
  const doc2Id = "doctor-2";
  const docInactiveId = "doctor-inactive-1";
  const adminId = "admin-1";

  // Ensure test users
  db.prepare("INSERT OR REPLACE INTO users(id, email, password, name, role, active, conditions) VALUES(?, 'doc2@example.com', 'hash', 'Dr. Two', 'DOCTOR', 1, '[]')").run(doc2Id);
  db.prepare("INSERT OR REPLACE INTO users(id, email, password, name, role, active, conditions) VALUES(?, 'doc_inact@example.com', 'hash', 'Dr. Inactive', 'DOCTOR', 0, '[]')").run(docInactiveId);

  const app = createApp();
  const server = await new Promise<import("net").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const tokenAdmin = jwt.sign({ id: adminId, v: 2 }, config.jwtSecret, { expiresIn: "15m" });

  try {
    // 1. Patient does not exist -> 400
    const res1 = await fetch(`${baseUrl}/api/admin/assignments/non-existent-pat`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [doc1Id] }),
    });
    assert.equal(res1.status, 400, "Non-existent patient returns 400");
    console.log("✓ Non-existent patient ID rejected with 400");

    // 2. User is not role PATIENT -> 400
    const res2 = await fetch(`${baseUrl}/api/admin/assignments/${doc1Id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [doc2Id] }),
    });
    assert.equal(res2.status, 400, "User without role PATIENT returns 400");
    console.log("✓ Target user without role PATIENT rejected with 400");

    // 3. doctorIds not an array -> 400
    const res3 = await fetch(`${baseUrl}/api/admin/assignments/${patId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: "not-an-array" }),
    });
    assert.equal(res3.status, 400, "Non-array doctorIds returns 400");
    console.log("✓ Non-array doctorIds payload rejected with 400");

    // 4. doctorId does not exist -> 400
    const res4 = await fetch(`${baseUrl}/api/admin/assignments/${patId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: ["ghost-doctor"] }),
    });
    assert.equal(res4.status, 400, "Non-existent doctorId returns 400");
    console.log("✓ Non-existent doctorId rejected with 400");

    // 5. doctorId is inactive -> 400
    const res5 = await fetch(`${baseUrl}/api/admin/assignments/${patId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [docInactiveId] }),
    });
    assert.equal(res5.status, 400, "Inactive doctorId returns 400");
    console.log("✓ Inactive doctorId rejected with 400");

    // 6. doctorId is actually a patient -> 400
    const res6 = await fetch(`${baseUrl}/api/admin/assignments/${patId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [pat2Id] }),
    });
    assert.equal(res6.status, 400, "Patient ID passed in doctorIds returns 400");
    console.log("✓ Patient ID passed as doctorId rejected with 400");

    // 7. Valid assignment -> 200 OK
    const res7 = await fetch(`${baseUrl}/api/admin/assignments/${patId}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [doc1Id, doc2Id] }),
    });
    assert.equal(res7.status, 200, "Valid assignment update returns 200 OK");
    const assignments = db.prepare("SELECT doctor_id FROM doctor_patient_assignments WHERE patient_id=? ORDER BY doctor_id").all(patId) as any[];
    assert.equal(assignments.length, 2, "Database contains exactly 2 assigned doctors");
    assert.equal(assignments[0].doctor_id, doc1Id);
    assert.equal(assignments[1].doctor_id, doc2Id);
    console.log("✓ Valid assignment succeeds and writes audited database records");
  } finally {
    server.close();
    db.close();
    try { fs.unlinkSync(tempDbPath); } catch {}
  }

  console.log("\n=======================================================");
  console.log("✓ ALL ADMIN ASSIGNMENTS TESTS PASSED (100%)");
  console.log("=======================================================");
}

runTest().catch((err) => {
  console.error("FATAL ERROR in testAdminAssignments:", err);
  process.exit(1);
});
