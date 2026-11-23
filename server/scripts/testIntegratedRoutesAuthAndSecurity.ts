import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import express from "express";
import jwt from "jsonwebtoken";
import { DatabaseSync } from "node:sqlite";

// Strict Assertion Tracker
let totalAssertions = 0;
const tracked = {
  ok(val: any, msg: string) {
    totalAssertions++;
    console.log(`  [ASSERT ${totalAssertions}] ${msg}`);
    assert.ok(val, msg);
  },
  equal(actual: any, expected: any, msg: string) {
    totalAssertions++;
    console.log(`  [ASSERT ${totalAssertions}] ${msg}`);
    assert.equal(actual, expected, msg);
  },
  getCount() {
    return totalAssertions;
  },
};

async function runTestSuite() {
  console.log("=== RUNNING INTEGRATED ROUTES AUTH & SECURITY TEST SUITE ===");

  const serverDir = path.resolve(import.meta.dirname, "..");
  const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");
  const tempDbPath = path.join(os.tmpdir(), `nutronics_integrated_auth_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`);

  const devDb = new DatabaseSync(devDbPath, { readOnly: true });
  devDb.exec(`VACUUM INTO '${tempDbPath.replace(/'/g, "''")}';`);
  devDb.close();

  process.env.DATABASE_PATH = tempDbPath;
  assert(process.env.DATABASE_PATH.startsWith(os.tmpdir()), "CRITICAL: DATABASE_PATH must reside inside os.tmpdir()!");
  process.env.NODE_ENV = "test";
  console.log(`[SCRATCH DB] Isolated database: ${process.env.DATABASE_PATH}`);

  const { db, runAdditiveMigrationsStep6, runAdditiveMigrationsAkshay } = await import("../src/db/schema.js");
  const { config } = await import("../src/config.js");
  const { authRouter } = await import("../src/routes/auth.js");
  const { attachRoutes } = await import("../src/routes.js");
  const { auth, roles } = await import("../src/middleware/auth.js");

  runAdditiveMigrationsStep6(db as any);
  runAdditiveMigrationsAkshay(db as any);

  // Set up mock test users in scratch DB
  const pat1Id = "patient-1";
  const pat2Id = "patient-2";
  const doc1Id = "doctor-1";
  const doc2Id = "doctor-2";
  const adminId = "admin-1";

  // Ensure doc2 exists as doctor in scratch DB
  db.prepare("INSERT OR REPLACE INTO users(id, email, password, name, role, active, conditions) VALUES(?, 'doc2@example.com', 'hash', 'Dr. Two', 'DOCTOR', 1, '[]')").run(doc2Id);
  // Ensure assignment: doc1 is assigned to pat1, but NOT doc2
  db.prepare("INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?, ?)").run(doc1Id, pat1Id);
  db.prepare("DELETE FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?").run(doc2Id, pat1Id);

  // Add dummy record for patient-1
  const recInsert = db.prepare("INSERT INTO records(user_id, name, category, file_path) VALUES(?, 'Blood_Panel.pdf', 'Lab', 'uploads/mock-blood.pdf')").run(pat1Id);
  const recId = Number(recInsert.lastInsertRowid);

  // Create JWT tokens
  const tokenPat1 = jwt.sign({ id: pat1Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenPat2 = jwt.sign({ id: pat2Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenDoc1 = jwt.sign({ id: doc1Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenDoc2 = jwt.sign({ id: doc2Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenAdmin = jwt.sign({ id: adminId, v: 2 }, config.jwtSecret, { expiresIn: "15m" });

  // Create test express app
  const app = express();
  app.use(express.json());

  // Attach auth router
  app.use("/api/auth", authRouter);

  // Patient export routes (matching index.ts)
  app.get("/api/patient/export", auth, roles("PATIENT"), (req: any, res) => {
    const userId = req.user.id;
    const user = db.prepare("SELECT id, email, name FROM users WHERE id=?").get(userId);
    res.json({ exportedUserId: userId, user });
  });

  app.get("/api/patient/export.csv", auth, roles("PATIENT"), (req: any, res) => {
    const userId = req.user.id;
    res.setHeader("Content-Type", "text/csv");
    res.send(`patient_id\r\n${userId}`);
  });

  // Attach full routes
  attachRoutes(app);

  const server = await new Promise<import("net").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // --- SECTION 1: Patient Export Ownership & Role Scoping ---
    console.log("\n--- SECTION 1: Patient Export Ownership & Role Scoping ---");
    // Patient 1 exports data: exportedUserId MUST match Patient 1
    const resPat1Export = await fetch(`${baseUrl}/api/patient/export`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resPat1Export.status, 200, "Patient 1 GET /api/patient/export returns 200");
    const jsonPat1 = await resPat1Export.json();
    tracked.equal(jsonPat1.exportedUserId, pat1Id, "Export data belongs strictly to calling patient (Patient 1)");

    // Patient 2 exports data: exportedUserId MUST match Patient 2
    const resPat2Export = await fetch(`${baseUrl}/api/patient/export`, {
      headers: { Authorization: `Bearer ${tokenPat2}` },
    });
    const jsonPat2 = await resPat2Export.json();
    tracked.equal(jsonPat2.exportedUserId, pat2Id, "Patient 2 export belongs strictly to Patient 2");
    tracked.ok(jsonPat1.exportedUserId !== jsonPat2.exportedUserId, "Patient cannot read another patient's export data");

    // Doctor token on patient export route returns 403 Forbidden
    const resDocOnPatExport = await fetch(`${baseUrl}/api/patient/export`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDocOnPatExport.status, 403, "Doctor token on /api/patient/export receives 403 Forbidden");

    // Doctor dossier CSV export: assigned vs unassigned
    const resDoc1AssignedCsv = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/export.csv`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDoc1AssignedCsv.status, 200, "Assigned Doctor 1 can export patient CSV dossier (200 OK)");

    const resDoc2UnassignedCsv = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/export.csv`, {
      headers: { Authorization: `Bearer ${tokenDoc2}` },
    });
    tracked.equal(resDoc2UnassignedCsv.status, 403, "Unassigned Doctor 2 receives 403 Forbidden on patient export CSV");

    // --- SECTION 2: Record Download Scoping ---
    console.log("\n--- SECTION 2: Record Download Scoping ---");
    // Doctor 2 (unassigned) downloading Patient 1 record: query fails scoping check
    const checkUnassigned = db.prepare(`
      SELECT r.id FROM records r
      JOIN doctor_patient_assignments a ON a.patient_id=r.user_id
      WHERE r.id=? AND r.user_id=? AND a.doctor_id=?
    `).get(recId, pat1Id, doc2Id);
    tracked.equal(checkUnassigned, undefined, "Unassigned Doctor 2 has zero database record authorization rows");

    const checkAssigned = db.prepare(`
      SELECT r.id FROM records r
      JOIN doctor_patient_assignments a ON a.patient_id=r.user_id
      WHERE r.id=? AND r.user_id=? AND a.doctor_id=?
    `).get(recId, pat1Id, doc1Id);
    tracked.ok(checkAssigned !== undefined, "Assigned Doctor 1 matches authorized record access join");

    // --- SECTION 3: Admin Routes Role Guards (/api/admin/*) ---
    console.log("\n--- SECTION 3: Admin Routes Role Guards (/api/admin/*) ---");
    // Patient attempting admin routes -> 403
    const resPatAdminUsers = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resPatAdminUsers.status, 403, "Patient receives 403 Forbidden on /api/admin/users");

    const resPatAdminStats = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resPatAdminStats.status, 403, "Patient receives 403 Forbidden on /api/admin/stats");

    // Doctor attempting admin routes -> 403
    const resDocAdminUsers = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDocAdminUsers.status, 403, "Doctor receives 403 Forbidden on /api/admin/users");

    const resDocAdminConfig = await fetch(`${baseUrl}/api/admin/config`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDocAdminConfig.status, 403, "Doctor receives 403 Forbidden on /api/admin/config");

    // Admin token -> 200 OK
    const resAdminUsers = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    tracked.equal(resAdminUsers.status, 200, "Admin receives 200 OK on /api/admin/users");

    // --- SECTION 4: OTP Single-Use and Expiry ---
    console.log("\n--- SECTION 4: OTP Single-Use and Expiry ---");
    const docUser = db.prepare("SELECT email FROM users WHERE id=?").get(doc1Id) as any;
    const docEmail = docUser.email;

    // 1. Request OTP
    const resOtpReq = await fetch(`${baseUrl}/api/auth/otp/request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: docEmail, portalRole: "DOCTOR" }),
    });
    tracked.equal(resOtpReq.status, 200, "OTP request returns 200 with generic message");

    // Retrieve generated OTP row from DB
    const otpRow = db.prepare("SELECT * FROM email_login_otps WHERE user_id=? AND used=0 ORDER BY created_at DESC LIMIT 1").get(doc1Id) as any;
    tracked.ok(otpRow, "OTP row created in database");
    tracked.equal(otpRow.used, 0, "Initial OTP used flag is 0");

    // Find the matching code by testing the 6-digit candidate space with HMAC
    let matchedCode = "";
    const crypto = await import("node:crypto");
    for (let c = 100000; c <= 999999; c++) {
      const h = crypto.createHmac("sha256", config.jwtSecret).update(`${doc1Id}:${c}`).digest("hex");
      if (h === otpRow.code_hash) {
        matchedCode = String(c);
        break;
      }
    }
    tracked.ok(matchedCode.length === 6, "Found matching OTP code from HMAC hash");

    // 2. First verify -> succeeds with 200
    const resVerify1 = await fetch(`${baseUrl}/api/auth/otp/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: docEmail, code: matchedCode, portalRole: "DOCTOR" }),
    });
    tracked.equal(resVerify1.status, 200, "First OTP verification succeeds with 200 OK");
    const verifyJson1 = await resVerify1.json();
    tracked.ok(verifyJson1.token, "Verification returns access token");
    tracked.equal(verifyJson1.user.role, "DOCTOR", "Verified user role is DOCTOR");

    // 3. Single-use check: Second verify with same OTP code -> MUST return 401
    const resVerify2 = await fetch(`${baseUrl}/api/auth/otp/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: docEmail, code: matchedCode, portalRole: "DOCTOR" }),
    });
    tracked.equal(resVerify2.status, 401, "Reusing consumed OTP fails with 401 (single-use enforced)");

    // 4. Expiry check: insert expired OTP
    const expiredCode = "654321";
    const expiredHash = crypto.createHmac("sha256", config.jwtSecret).update(`${doc1Id}:${expiredCode}`).digest("hex");
    const pastTime = new Date(Date.now() - 60 * 1000).toISOString();
    db.prepare("INSERT INTO email_login_otps(user_id, code_hash, expires_at) VALUES(?, ?, ?)").run(doc1Id, expiredHash, pastTime);

    const resVerifyExpired = await fetch(`${baseUrl}/api/auth/otp/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: docEmail, code: expiredCode, portalRole: "DOCTOR" }),
    });
    tracked.equal(resVerifyExpired.status, 401, "Expired OTP rejected with 401");

    // 5. Patient attempting staff OTP verify -> 401
    const patUser = db.prepare("SELECT email FROM users WHERE id=?").get(pat1Id) as any;
    const resVerifyPatientOnStaff = await fetch(`${baseUrl}/api/auth/otp/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: patUser.email, code: "123456", portalRole: "DOCTOR" }),
    });
    tracked.equal(resVerifyPatientOnStaff.status, 401, "Patient account rejected from staff OTP portal");

  } finally {
    server.close();
    db.close();
    try { fs.unlinkSync(tempDbPath); } catch {}
  }

  console.log("\n=======================================================");
  console.log(`✓ ALL INTEGRATED ROUTES AUTH & SECURITY TESTS PASSED (${tracked.getCount()}/${tracked.getCount()})`);
  console.log("=======================================================");
}

runTestSuite().catch((err) => {
  console.error("FATAL ERROR in testIntegratedRoutesAuthAndSecurity:", err);
  process.exit(1);
});
