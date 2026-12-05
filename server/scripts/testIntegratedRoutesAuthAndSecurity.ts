import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import express from "express";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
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
  rejects(fn: () => Promise<any>, expectedErr: RegExp | string, msg: string) {
    totalAssertions++;
    console.log(`  [ASSERT ${totalAssertions}] ${msg}`);
    return assert.rejects(fn, (err: any) => {
      if (typeof expectedErr === "string") {
        return err.message && err.message.includes(expectedErr);
      }
      return expectedErr.test(err.message);
    }, msg);
  },
  getCount() {
    return totalAssertions;
  },
};

// Helper: build a signed JWT using Node crypto RSA
function createSignedJwt(header: object, claims: object, privateKeyPem: string): string {
  const encHeader = Buffer.from(JSON.stringify(header)).toString("base64url");
  const encClaims = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const toSign = `${encHeader}.${encClaims}`;
  const sign = crypto.createSign("RSA-SHA256");
  sign.update(toSign);
  const signature = sign.sign(privateKeyPem, "base64url");
  return `${toSign}.${signature}`;
}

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
  // Keep scratch test hermetic against local uploadsPath and offline OTP even when .env configures Supabase/SMTP
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  (config as any).smtpHost = "";
  (config as any).smtpUser = "";
  (config as any).smtpPass = "";
  const { authRouter } = await import("../src/routes/auth.js");
  const { attachRoutes } = await import("../src/routes.js");
  const { auth, roles } = await import("../src/middleware/auth.js");
  const { escapeCsvCell } = await import("../src/utils/csv.js");
  const { verifyFirebaseIdToken, setFirebaseSigningKeysForTesting } = await import("../src/services/firebaseToken.js");
  const { createApp } = await import("../src/index.js");

  runAdditiveMigrationsStep6(db as any);
  runAdditiveMigrationsAkshay(db as any);

  // Set up mock test users in scratch DB
  const pat1Id = "patient-1";
  const pat2Id = "patient-2";
  const doc1Id = "doctor-1";
  const doc2Id = "doctor-2";
  const docInactiveId = "doctor-inactive-1";
  const adminId = "admin-1";

  // Ensure doc2 and inactive doctor exist in scratch DB
  db.prepare("INSERT OR REPLACE INTO users(id, email, password, name, role, active, conditions) VALUES(?, 'doc2@example.com', 'hash', 'Dr. Two', 'DOCTOR', 1, '[]')").run(doc2Id);
  db.prepare("INSERT OR REPLACE INTO users(id, email, password, name, role, active, conditions) VALUES(?, 'doc_inact@example.com', 'hash', 'Dr. Inactive', 'DOCTOR', 0, '[]')").run(docInactiveId);

  // Ensure assignment: doc1 is assigned to pat1, but NOT doc2
  db.prepare("INSERT OR IGNORE INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?, ?)").run(doc1Id, pat1Id);
  db.prepare("DELETE FROM doctor_patient_assignments WHERE doctor_id = ? AND patient_id = ?").run(doc2Id, pat1Id);

  // Create sample record file in uploadsPath
  fs.mkdirSync(config.uploadsPath, { recursive: true });
  const sampleFileName = `test_record_${Date.now()}.pdf`;
  const sampleFilePath = path.join(config.uploadsPath, sampleFileName);
  const sampleFileContent = Buffer.from("%PDF-1.4 Mock clinical report file content for testing");
  fs.writeFileSync(sampleFilePath, sampleFileContent);

  // Add dummy record for patient-1 pointing to sample file
  const recInsert = db.prepare("INSERT INTO records(user_id, name, category, file_path) VALUES(?, 'Blood_Panel.pdf', 'Lab', ?)").run(pat1Id, sampleFileName);
  const recId = Number(recInsert.lastInsertRowid);

  // Add dummy record with path traversal file_path for traversal test
  const recTraversalInsert = db.prepare("INSERT INTO records(user_id, name, category, file_path) VALUES(?, 'Traversal.pdf', 'Lab', '../../etc/passwd')").run(pat1Id);
  const recTraversalId = Number(recTraversalInsert.lastInsertRowid);

  // Create JWT tokens
  const tokenPat1 = jwt.sign({ id: pat1Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenPat2 = jwt.sign({ id: pat2Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenDoc1 = jwt.sign({ id: doc1Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenDoc2 = jwt.sign({ id: doc2Id, v: 2 }, config.jwtSecret, { expiresIn: "15m" });
  const tokenAdmin = jwt.sign({ id: adminId, v: 2 }, config.jwtSecret, { expiresIn: "15m" });

  // Use full createApp() instance for comprehensive HTTP testing
  const app = createApp();

  const server = await new Promise<import("net").Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // --- SECTION 1: Patient Export Ownership & Role Scoping ---
    console.log("\n--- SECTION 1: Patient Export Ownership & Role Scoping ---");
    const resPat1Export = await fetch(`${baseUrl}/api/patient/export`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resPat1Export.status, 200, "Patient 1 GET /api/patient/export returns 200");
    const jsonPat1 = await resPat1Export.json();
    tracked.equal(jsonPat1.user.id, pat1Id, "Export data belongs strictly to calling patient (Patient 1)");

    const resPat2Export = await fetch(`${baseUrl}/api/patient/export`, {
      headers: { Authorization: `Bearer ${tokenPat2}` },
    });
    const jsonPat2 = await resPat2Export.json();
    tracked.equal(jsonPat2.user.id, pat2Id, "Patient 2 export belongs strictly to Patient 2");
    tracked.ok(jsonPat1.user.id !== jsonPat2.user.id, "Patient cannot read another patient's export data");

    const resDocOnPatExport = await fetch(`${baseUrl}/api/patient/export`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDocOnPatExport.status, 403, "Doctor token on /api/patient/export receives 403 Forbidden");

    const resDoc1AssignedCsv = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/export.csv`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDoc1AssignedCsv.status, 200, "Assigned Doctor 1 can export patient CSV dossier (200 OK)");

    const resDoc2UnassignedCsv = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/export.csv`, {
      headers: { Authorization: `Bearer ${tokenDoc2}` },
    });
    tracked.equal(resDoc2UnassignedCsv.status, 403, "Unassigned Doctor 2 receives 403 Forbidden on patient export CSV");

    // --- SECTION 2: CSV Formula Injection Prevention (CWE-1236) ---
    console.log("\n--- SECTION 2: CSV Formula Injection Prevention (CWE-1236) ---");
    // Unit tests for escapeCsvCell
    tracked.equal(escapeCsvCell("=SUM(A1:A10)"), `"'=SUM(A1:A10)"`, "Prefixes '=' with single quote after escaping");
    tracked.equal(escapeCsvCell("+12345"), `"'+12345"`, "Prefixes '+' with single quote after escaping");
    tracked.equal(escapeCsvCell("-500"), `"'-500"`, "Prefixes '-' with single quote after escaping");
    tracked.equal(escapeCsvCell("@SUM(B1:B10)"), `"'@SUM(B1:B10)"`, "Prefixes '@' with single quote after escaping");
    tracked.equal(escapeCsvCell("\tcalc"), `"'\tcalc"`, "Prefixes tab with single quote after escaping");
    tracked.equal(escapeCsvCell("\rcalc"), `"'\rcalc"`, "Prefixes CR with single quote after escaping");
    tracked.equal(escapeCsvCell(`=cmd|' /C calc'!A0`), `"'=cmd|' /C calc'!A0"`, "Neutralizes DDE / command execution formula prefix");
    tracked.equal(escapeCsvCell(`Normal text`), `"Normal text"`, "Leaves normal text intact inside quotes");
    tracked.equal(escapeCsvCell(`Text with "quotes"`), `"Text with ""quotes"""`, "Doubles quotes per RFC 4180");
    tracked.equal(escapeCsvCell(null), `""`, "Null value produces empty quoted cell");
    tracked.equal(escapeCsvCell(undefined), `""`, "Undefined value produces empty quoted cell");

    // End-to-end HTTP CSV export with formula injection payload in data
    db.prepare("INSERT INTO logs(user_id, date, weight, symptoms) VALUES(?, '2026-11-23', 70, ?)").run(pat1Id, "=cmd|' /C calc'!A0");
    const patCsvRes = await fetch(`${baseUrl}/api/patient/export.csv`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(patCsvRes.status, 200, "Patient export.csv succeeds with 200 OK");
    const patCsvText = await patCsvRes.text();
    tracked.ok(patCsvText.startsWith("section,record_json"), "Patient export.csv contains proper CSV header");
    tracked.ok(patCsvText.includes(`"logs"`), "Patient export.csv includes logs section");

    const docCsvRes = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/export.csv`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(docCsvRes.status, 200, "Doctor patient export.csv succeeds with 200 OK");
    const docCsvText = await docCsvRes.text();
    tracked.ok(docCsvText.startsWith("section,record_json"), "Doctor export.csv contains proper CSV header");
    tracked.ok(docCsvText.includes(`"log"`), "Doctor export.csv includes log section");

    // --- SECTION 3: Admin Assignments Validation (PUT /api/admin/assignments/:patientId) ---
    console.log("\n--- SECTION 3: Admin Assignments Validation (PUT /api/admin/assignments/:patientId) ---");
    // 1. Patient does not exist -> 400
    const resAssignNonExistent = await fetch(`${baseUrl}/api/admin/assignments/non-existent-pat`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [doc1Id] }),
    });
    tracked.equal(resAssignNonExistent.status, 400, "Assigning to non-existent patient ID returns 400");

    // 2. Target user is NOT a patient (e.g. passing doctor-1 as patientId) -> 400
    const resAssignDocAsPat = await fetch(`${baseUrl}/api/admin/assignments/${doc1Id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [doc2Id] }),
    });
    tracked.equal(resAssignDocAsPat.status, 400, "Assigning to user without role PATIENT returns 400");

    // 3. doctorIds not an array -> 400
    const resAssignNotArray = await fetch(`${baseUrl}/api/admin/assignments/${pat1Id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: "not-an-array" }),
    });
    tracked.equal(resAssignNotArray.status, 400, "Non-array doctorIds payload returns 400");

    // 4. doctorId does not exist -> 400
    const resAssignInvalidDoc = await fetch(`${baseUrl}/api/admin/assignments/${pat1Id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: ["non-existent-doc"] }),
    });
    tracked.equal(resAssignInvalidDoc.status, 400, "Non-existent doctorId returns 400");

    // 5. doctorId exists but is inactive -> 400
    const resAssignInactiveDoc = await fetch(`${baseUrl}/api/admin/assignments/${pat1Id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [docInactiveId] }),
    });
    tracked.equal(resAssignInactiveDoc.status, 400, "Inactive doctorId returns 400");

    // 6. doctorId is actually a patient -> 400
    const resAssignPatAsDoc = await fetch(`${baseUrl}/api/admin/assignments/${pat1Id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [pat2Id] }),
    });
    tracked.equal(resAssignPatAsDoc.status, 400, "Patient ID passed in doctorIds returns 400");

    // 7. Valid assignment -> 200 OK and DB updated
    const resAssignValid = await fetch(`${baseUrl}/api/admin/assignments/${pat1Id}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ doctorIds: [doc1Id, doc2Id] }),
    });
    tracked.equal(resAssignValid.status, 200, "Valid assignment update returns 200 OK");
    const activeAssignments = db.prepare("SELECT doctor_id FROM doctor_patient_assignments WHERE patient_id=? ORDER BY doctor_id").all(pat1Id) as any[];
    tracked.equal(activeAssignments.length, 2, "Database contains exactly 2 assigned doctors");
    tracked.equal(activeAssignments[0].doctor_id, doc1Id, "Doctor 1 assigned");
    tracked.equal(activeAssignments[1].doctor_id, doc2Id, "Doctor 2 assigned");

    // Revert doc2 assignment so subsequent scoping checks remain clean
    db.prepare("DELETE FROM doctor_patient_assignments WHERE doctor_id=? AND patient_id=?").run(doc2Id, pat1Id);

    // --- SECTION 4: HTTP Record Download Route (/api/doctor/patients/:patientId/records/:recordId/download) ---
    console.log("\n--- SECTION 4: HTTP Record Download Route ---");
    // 1. Assigned Doctor downloads record -> 200 OK
    const resDoc1Download = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/${recId}/download`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDoc1Download.status, 200, "Assigned Doctor 1 receives 200 OK on record download");
    tracked.equal(resDoc1Download.headers.get("content-type"), "application/pdf", "Content-Type header is application/pdf");
    const downloadedBuf = Buffer.from(await resDoc1Download.arrayBuffer());
    tracked.equal(downloadedBuf.toString(), sampleFileContent.toString(), "Downloaded bytes match uploaded record file");

    // 2. Unassigned Doctor downloads record -> 403 Forbidden
    const resDoc2Download = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/${recId}/download`, {
      headers: { Authorization: `Bearer ${tokenDoc2}` },
    });
    tracked.equal(resDoc2Download.status, 403, "Unassigned Doctor 2 receives 403 Forbidden on record download");

    // 3. Patient token attempts download via doctor route -> 403 Forbidden
    const resPatDownload = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/${recId}/download`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resPatDownload.status, 403, "Patient token receives 403 Forbidden on doctor record download route");

    // 4. Path traversal in recordId parameter -> 400 Bad Request
    const resTraversalRecordId = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/..%2f1/download`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.ok(resTraversalRecordId.status === 400 || resTraversalRecordId.status === 404, "Path traversal in recordId parameter is rejected (400/404)");

    // 5. Path traversal in stored file_path -> 400 Bad Request
    const resTraversalFilePath = await fetch(`${baseUrl}/api/doctor/patients/${pat1Id}/records/${recTraversalId}/download`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resTraversalFilePath.status, 400, "Path traversal in stored file_path is rejected with 400 Bad Request");

    // --- SECTION 5: Admin Routes Role Guards (/api/admin/*) ---
    console.log("\n--- SECTION 5: Admin Routes Role Guards (/api/admin/*) ---");
    const resPatAdminUsers = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resPatAdminUsers.status, 403, "Patient receives 403 Forbidden on /api/admin/users");

    const resPatAdminStats = await fetch(`${baseUrl}/api/admin/stats`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resPatAdminStats.status, 403, "Patient receives 403 Forbidden on /api/admin/stats");

    const resDocAdminUsers = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDocAdminUsers.status, 403, "Doctor receives 403 Forbidden on /api/admin/users");

    const resDocAdminConfig = await fetch(`${baseUrl}/api/admin/config`, {
      headers: { Authorization: `Bearer ${tokenDoc1}` },
    });
    tracked.equal(resDocAdminConfig.status, 403, "Doctor receives 403 Forbidden on /api/admin/config");

    const resAdminUsers = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${tokenAdmin}` },
    });
    tracked.equal(resAdminUsers.status, 200, "Admin receives 200 OK on /api/admin/users");

    // --- SECTION 6: OTP Single-Use and Expiry ---
    console.log("\n--- SECTION 6: OTP Single-Use and Expiry ---");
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

    // --- SECTION 7: Offline Google/Firebase Token Verification ---
    console.log("\n--- SECTION 7: Offline Google/Firebase Token Verification ---");
    const testProjectId = "nutronics-test-project";
    const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    const testKid = "test-firebase-kid-1";
    const jwkPublic = publicKey.export({ format: "jwk" }) as any;
    jwkPublic.kid = testKid;
    jwkPublic.alg = "RS256";
    jwkPublic.use = "sig";
    jwkPublic.kty = "RSA";

    // Set cached signing keys offline
    setFirebaseSigningKeysForTesting([jwkPublic], 3600);

    const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }) as string;
    const nowSec = Math.floor(Date.now() / 1000);

    const validHeader = { alg: "RS256", kid: testKid };
    const baseValidClaims = {
      iss: `https://securetoken.google.com/${testProjectId}`,
      aud: testProjectId,
      sub: "firebase-user-sub-12345",
      email: "firebase.verified@example.com",
      email_verified: true,
      auth_time: nowSec - 10,
      iat: nowSec - 10,
      exp: nowSec + 3600,
    };

    // 1. Valid Token: succeeds and returns decoded claims
    const validToken = createSignedJwt(validHeader, baseValidClaims, privateKeyPem);
    const verifiedClaims = await verifyFirebaseIdToken(validToken, testProjectId);
    tracked.equal(verifiedClaims.sub, baseValidClaims.sub, "Valid Firebase token returns verified claims");
    tracked.equal(verifiedClaims.email, baseValidClaims.email, "Valid Firebase token email matches");

    // 2. Wrong Issuer: throws 'Invalid Firebase token issuer'
    const wrongIssToken = createSignedJwt(validHeader, { ...baseValidClaims, iss: "https://evil.issuer.com" }, privateKeyPem);
    await tracked.rejects(
      () => verifyFirebaseIdToken(wrongIssToken, testProjectId),
      /Invalid Firebase token issuer/,
      "Wrong issuer throws 'Invalid Firebase token issuer'"
    );

    // 3. Wrong Audience: throws 'Firebase token belongs to a different project'
    const wrongAudToken = createSignedJwt(validHeader, { ...baseValidClaims, aud: "wrong-project-id" }, privateKeyPem);
    await tracked.rejects(
      () => verifyFirebaseIdToken(wrongAudToken, testProjectId),
      /Firebase token belongs to a different project/,
      "Wrong audience throws 'Firebase token belongs to a different project'"
    );

    // 4. Expired Token: throws 'Firebase token has expired or is not yet valid'
    const expiredFirebaseToken = createSignedJwt(validHeader, { ...baseValidClaims, exp: nowSec - 100 }, privateKeyPem);
    await tracked.rejects(
      () => verifyFirebaseIdToken(expiredFirebaseToken, testProjectId),
      /Firebase token has expired or is not yet valid/,
      "Expired token throws 'Firebase token has expired or is not yet valid'"
    );

    // 5. email_verified false: throws 'Firebase account email is not verified'
    const unverifiedEmailToken = createSignedJwt(validHeader, { ...baseValidClaims, email_verified: false }, privateKeyPem);
    await tracked.rejects(
      () => verifyFirebaseIdToken(unverifiedEmailToken, testProjectId),
      /Firebase account email is not verified/,
      "email_verified=false throws 'Firebase account email is not verified'"
    );

    // 6. Unsigned / Malformed Token: throws 'Malformed Firebase token' or signature error
    await tracked.rejects(
      () => verifyFirebaseIdToken("not.a.valid.jwt", testProjectId),
      /Malformed Firebase token|Unsupported Firebase token signature/,
      "Malformed token throws 'Malformed Firebase token'"
    );

    // 7. Invalid signature (tampered payload)
    const tamperedToken = `${validToken.split(".")[0]}.${Buffer.from(JSON.stringify({ ...baseValidClaims, sub: "hacked" })).toString("base64url")}.${validToken.split(".")[2]}`;
    await tracked.rejects(
      () => verifyFirebaseIdToken(tamperedToken, testProjectId),
      /Invalid Firebase token signature/,
      "Tampered payload throws 'Invalid Firebase token signature'"
    );

    // 8. HTTP route /api/auth/google with Firebase token validation
    (config as any).firebaseProjectId = testProjectId;
    const resGoogleInvalid = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential: tamperedToken }),
    });
    tracked.equal(resGoogleInvalid.status, 401, "HTTP /api/auth/google with invalid Firebase signature returns 401");
    const jsonGoogleInvalid = await resGoogleInvalid.json();
    tracked.equal(jsonGoogleInvalid.error, "Invalid Firebase authentication token", "Returns 'Invalid Firebase authentication token'");

    // 9. HTTP route with unverified email Firebase token -> 401
    const resGoogleUnverified = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ credential: unverifiedEmailToken }),
    });
    tracked.equal(resGoogleUnverified.status, 401, "HTTP /api/auth/google with unverified email returns 401");

    // --- SECTION 8: Staff Google/Firebase Login Hardening & Admin Linking ---
    console.log("\n--- SECTION 8: Staff Google/Firebase Login Hardening & Admin Linking ---");
    const makeStaffFirebaseToken = (email: string, sub: string) =>
      createSignedJwt(
        validHeader,
        {
          ...baseValidClaims,
          email,
          sub,
          email_verified: true,
        },
        privateKeyPem
      );

    // Ensure unlinked local doctor exists with google_id IS NULL
    const unlinkedDocEmail = "unlinked.doc@example.com";
    const unlinkedDocId = "doc-unlinked-1";
    db.prepare(
      "INSERT OR REPLACE INTO users(id, email, password, name, role, active, conditions, google_id, auth_provider) VALUES(?, ?, 'hash', 'Dr. Unlinked', 'DOCTOR', 1, '[]', NULL, 'local')"
    ).run(unlinkedDocId, unlinkedDocEmail);

    // 1. Verified email alone on unlinked staff account MUST return 403
    const resUnlinkedStaffGoogle = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(unlinkedDocEmail, "sub-doc-linked-1"),
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resUnlinkedStaffGoogle.status, 403, "Unlinked staff account (google_id NULL) rejected with 403 on Google login");

    // 2. Non-admin attempting to link google_id via PATCH /api/admin/users/:id -> 403
    const resDocLinkAttempt = await fetch(`${baseUrl}/api/admin/users/${unlinkedDocId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${tokenDoc1}`, "Content-Type": "application/json" },
      body: JSON.stringify({ googleId: "sub-doc-linked-1" }),
    });
    tracked.equal(resDocLinkAttempt.status, 403, "Doctor token cannot link googleId via PATCH /api/admin/users/:id (403)");

    const resPatLinkAttempt = await fetch(`${baseUrl}/api/admin/users/${unlinkedDocId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${tokenPat1}`, "Content-Type": "application/json" },
      body: JSON.stringify({ googleId: "sub-doc-linked-1" }),
    });
    tracked.equal(resPatLinkAttempt.status, 403, "Patient token cannot link googleId via PATCH /api/admin/users/:id (403)");

    // 3. Authenticated ADMIN links google_id -> 200 and allows matching sub
    const resAdminLinkDoc = await fetch(`${baseUrl}/api/admin/users/${unlinkedDocId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ googleId: "sub-doc-linked-1" }),
    });
    tracked.equal(resAdminLinkDoc.status, 200, "Admin linking googleId to staff account succeeds with 200");
    const linkedDocRow = db.prepare("SELECT google_id FROM users WHERE id=?").get(unlinkedDocId) as any;
    tracked.equal(linkedDocRow.google_id, "sub-doc-linked-1", "Staff user row stores linked google_id");

    // 4. Linked staff with matching sub -> 200 session
    const resLinkedDocOk = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(unlinkedDocEmail, "sub-doc-linked-1"),
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resLinkedDocOk.status, 200, "Linked staff account with matching sub logs in with 200");
    const linkedDocJson = await resLinkedDocOk.json();
    tracked.ok(Boolean(linkedDocJson.token), "Linked staff Google login issues access token");
    tracked.equal(linkedDocJson.user.id, unlinkedDocId, "Session belongs to linked staff user");

    // 5. Linked staff with mismatched sub -> 403
    const resLinkedDocWrongSub = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(unlinkedDocEmail, "sub-attacker-999"),
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resLinkedDocWrongSub.status, 403, "Linked staff account with different sub rejected with 403");

    // 6. Wrong portalRole with valid linked DOCTOR -> 403
    const resLinkedDocWrongPortal = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(unlinkedDocEmail, "sub-doc-linked-1"),
        portalRole: "ADMIN",
      }),
    });
    tracked.equal(resLinkedDocWrongPortal.status, 403, "Linked doctor attempting ADMIN portal rejected with 403");

    // 7. Patient login path (omitted portalRole) still blocks staff -> 403
    const resStaffOnPatientGoogle = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(unlinkedDocEmail, "sub-doc-linked-1"),
      }),
    });
    tracked.equal(resStaffOnPatientGoogle.status, 403, "Staff Google login without portalRole still blocked (403)");

    // 8. Linked inactive staff -> 401
    const resDeactivateDoc = await fetch(`${baseUrl}/api/admin/users/${unlinkedDocId}`, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({ active: false }),
    });
    tracked.equal(resDeactivateDoc.status, 200, "Admin can deactivate linked staff account");
    const resInactiveLinkedDoc = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(unlinkedDocEmail, "sub-doc-linked-1"),
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resInactiveLinkedDoc.status, 401, "Linked inactive staff account returns 401");

    // 9. Admin provisioning new ADMIN with googleId + duplicate rejection
    const provisionedAdminEmail = "provisioned.admin@example.com";
    const resProvisionWithSub = await fetch(`${baseUrl}/api/admin/users`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: provisionedAdminEmail,
        name: "Admin Linked",
        role: "ADMIN",
        googleId: "sub-admin-provisioned-1",
      }),
    });
    tracked.equal(resProvisionWithSub.status, 201, "Admin can provision staff with initial googleId (201)");
    const resDuplicateSub = await fetch(`${baseUrl}/api/admin/users`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "another.admin@example.com",
        name: "Admin Dup",
        role: "ADMIN",
        googleId: "sub-admin-provisioned-1",
      }),
    });
    tracked.equal(resDuplicateSub.status, 409, "Duplicate googleId rejected with 409 Conflict");
    const resProvisionedAdminLogin = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(provisionedAdminEmail, "sub-admin-provisioned-1"),
        portalRole: "ADMIN",
      }),
    });
    tracked.equal(resProvisionedAdminLogin.status, 200, "Provisioned ADMIN with matching googleId logs in (200)");

    // 10. Staff provisioned with auth_provider='firebase' and google_id NULL binds on first verified Google/Firebase sign-in
    const unlinkedFirebaseDocEmail = "firebase.unlinked.doc@example.com";
    const resProvisionFirebaseDoc = await fetch(`${baseUrl}/api/admin/users`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenAdmin}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        email: unlinkedFirebaseDocEmail,
        name: "Dr. Firebase Unlinked",
        role: "DOCTOR",
      }),
    });
    tracked.equal(resProvisionFirebaseDoc.status, 201, "Admin provisions firebase staff without googleId (201)");
    const resFirebaseFirstLogin = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(unlinkedFirebaseDocEmail, "sub-firebase-first-1"),
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resFirebaseFirstLogin.status, 200, "Unlinked firebase staff binds google_id on first sign-in (200)");
    const boundFirebaseRow = db.prepare("SELECT google_id FROM users WHERE email=?").get(unlinkedFirebaseDocEmail) as any;
    tracked.equal(boundFirebaseRow.google_id, "sub-firebase-first-1", "First sign-in persists google_id for firebase staff");
    const resFirebaseWrongSub = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(unlinkedFirebaseDocEmail, "sub-firebase-attacker"),
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resFirebaseWrongSub.status, 403, "Bound firebase staff rejects mismatched sub (403)");

    // 11. Inactive unlinked firebase staff returns 401 and does not bind google_id
    const inactiveFirebaseDocEmail = "firebase.inactive.doc@example.com";
    db.prepare(
      "INSERT OR REPLACE INTO users(id, email, password, name, role, active, conditions, google_id, auth_provider) VALUES('doc-fb-inact', ?, 'hash', 'Dr. Inactive FB', 'DOCTOR', 0, '[]', NULL, 'firebase')"
    ).run(inactiveFirebaseDocEmail);
    const resInactiveFirebaseLogin = await fetch(`${baseUrl}/api/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        credential: makeStaffFirebaseToken(inactiveFirebaseDocEmail, "sub-inactive-fb-1"),
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resInactiveFirebaseLogin.status, 401, "Inactive unlinked firebase staff returns 401");
    const inactiveFirebaseRow = db.prepare("SELECT google_id FROM users WHERE email=?").get(inactiveFirebaseDocEmail) as any;
    tracked.equal(inactiveFirebaseRow.google_id, null, "Inactive unlinked firebase staff does not bind google_id");

    // 12. Staff password login: unknown email returns 401 (no email enumeration), valid wrong-role returns 403
    const resUnknownDocPortal = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "nonexistent.staff@example.com",
        password: "SomePassword123!",
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resUnknownDocPortal.status, 401, "Unknown email on staff portal returns 401 instead of 403 enumeration");

    const resWrongPortalValidCreds = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "aarav.demo@nutronics.org",
        password: process.env.SEED_DEMO_PASSWORD || "Nutronics#2026",
        portalRole: "DOCTOR",
      }),
    });
    tracked.equal(resWrongPortalValidCreds.status, 403, "Valid credentials for wrong portal role return 403");

    // 13. SOS alert notifies ONLY assigned active doctors, never unassigned doctors
    db.prepare("DELETE FROM notifications WHERE user_id IN (?, ?)").run(doc1Id, doc2Id);
    const resSos = await fetch(`${baseUrl}/api/patient/sos`, {
      method: "POST",
      headers: { Authorization: `Bearer ${tokenPat1}`, "Content-Type": "application/json" },
      body: "{}",
    });
    tracked.equal(resSos.status, 200, "Patient SOS succeeds with 200");
    tracked.equal(resSos.headers.get("x-content-type-options"), "nosniff", "Security header X-Content-Type-Options=nosniff set");
    tracked.equal(resSos.headers.get("x-frame-options"), "DENY", "Security header X-Frame-Options=DENY set");
    tracked.equal(resSos.headers.get("x-powered-by"), null, "X-Powered-By header disabled");
    const doc1SosNotifs = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND message LIKE 'SOS alert%'").get(doc1Id) as any;
    const doc2SosNotifs = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id=? AND message LIKE 'SOS alert%'").get(doc2Id) as any;
    tracked.equal(doc1SosNotifs.n, 1, "Assigned active doctor receives SOS notification");
    tracked.equal(doc2SosNotifs.n, 0, "Unassigned doctor does NOT receive SOS notification");

    // --- SECTION 9: Staff OTP Dev-Only Logging ---
    console.log("\n--- SECTION 9: Staff OTP Dev-Only Logging ---");
    const origNodeEnv = process.env.NODE_ENV;
    const origSmtpHost = config.smtpHost;
    const origConsoleLog = console.log;
    let capturedLogs: string[] = [];
    const interceptLogs = (...args: any[]) => {
      capturedLogs.push(args.map((a) => String(a)).join(" "));
    };

    try {
      (config as any).smtpHost = "";

      // In test env: NO OTP code printed
      capturedLogs = [];
      process.env.NODE_ENV = "test";
      console.log = interceptLogs;
      const resOtpTestEnv = await fetch(`${baseUrl}/api/auth/otp/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: docEmail, portalRole: "DOCTOR" }),
      });
      console.log = origConsoleLog;
      const testEnvLogs = capturedLogs.join("\n");
      tracked.equal(resOtpTestEnv.status, 200, "OTP request in test env returns 200");
      tracked.ok(!testEnvLogs.includes("[DEV] Staff sign-in OTP") && !/\b\d{6}\b/.test(testEnvLogs), "Test environment never prints OTP code to logs");

      // In production env: NO OTP code printed
      capturedLogs = [];
      process.env.NODE_ENV = "production";
      console.log = interceptLogs;
      const resOtpProdEnv = await fetch(`${baseUrl}/api/auth/otp/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: docEmail, portalRole: "DOCTOR" }),
      });
      console.log = origConsoleLog;
      const prodEnvLogs = capturedLogs.join("\n");
      tracked.equal(resOtpProdEnv.status, 200, "OTP request in production env returns 200");
      tracked.ok(!prodEnvLogs.includes("[DEV] Staff sign-in OTP") && !/\b\d{6}\b/.test(prodEnvLogs), "Production environment never prints OTP code to logs");

      // In development env: logs [DEV] OTP code
      capturedLogs = [];
      process.env.NODE_ENV = "development";
      console.log = interceptLogs;
      const resOtpDevEnv = await fetch(`${baseUrl}/api/auth/otp/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: docEmail, portalRole: "DOCTOR" }),
      });
      console.log = origConsoleLog;
      const devEnvLogs = capturedLogs.join("\n");
      tracked.equal(resOtpDevEnv.status, 200, "OTP request in development env returns 200");
      tracked.ok(devEnvLogs.includes(`[DEV] Staff sign-in OTP for ${docEmail}:`) && /\b\d{6}\b/.test(devEnvLogs), "Development environment prints [DEV] OTP code when SMTP is unconfigured");
    } finally {
      console.log = origConsoleLog;
      process.env.NODE_ENV = origNodeEnv;
      (config as any).smtpHost = origSmtpHost;
    }

    // --- SECTION 10: Patient Data Export Coverage, Isolation & Redaction ---
    console.log("\n--- SECTION 10: Patient Data Export Coverage, Isolation & Redaction ---");
    // Seed legacy chat doctor_note, consent history, assistant conversations/messages, and review_events
    db.prepare(
      "INSERT INTO chat(user_id, question, answer, status, doctor_note) VALUES(?, 'Legacy export question p1?', 'Legacy export answer p1', 'VERIFIED', 'SECRET_LEGACY_NOTE_DO_NOT_EXPORT')"
    ).run(pat1Id);
    db.prepare(
      "INSERT INTO chat(user_id, question, answer, status, doctor_note) VALUES(?, 'Other patient legacy question p2?', 'Other patient answer p2', 'PENDING', 'P2_LEGACY_SECRET_NOTE')"
    ).run(pat2Id);

    db.prepare(
      "INSERT INTO patient_consent(user_id, consented, version) VALUES(?, 1, 'v1-export-test')"
    ).run(pat1Id);
    db.prepare(
      "INSERT INTO patient_consent(user_id, consented, version) VALUES(?, 1, 'v1-pat2-only')"
    ).run(pat2Id);

    const p1ConvId = "conv-export-p1";
    const p2ConvId = "conv-export-p2";
    db.prepare("INSERT OR REPLACE INTO conversations(id, user_id, title) VALUES(?, ?, 'Export Check P1')").run(p1ConvId, pat1Id);
    db.prepare("INSERT OR REPLACE INTO conversations(id, user_id, title) VALUES(?, ?, 'Export Check P2')").run(p2ConvId, pat2Id);

    const p1UserMsg = Number(
      db.prepare("INSERT INTO messages(conversation_id, user_id, role, content) VALUES(?, ?, 'user', 'Can pat1 eat oats?')").run(p1ConvId, pat1Id).lastInsertRowid
    );
    const p1ApprovedMsgId = Number(
      db.prepare(
        "INSERT INTO messages(conversation_id, user_id, role, content, intent, trust_label, original_trust_label, is_offline_guidance, reply_kind, escalation_status) VALUES(?, ?, 'assistant', 'Yes, plain oats fit CKD.', 'diet_question', 'Doctor approved', 'AI-generated', 0, 'GROUNDED_ANSWER', 'NONE')"
      ).run(p1ConvId, pat1Id).lastInsertRowid
    );
    const p1QueueApprovedId = Number(
      db.prepare(
        "INSERT INTO review_queue(user_id, conversation_id, item_type, item_id, question_message_id, status, doctor_notes, assigned_doctor_id) VALUES(?, ?, 'MESSAGE', ?, ?, 'APPROVED', 'SECRET_QUEUE_NOTE_APPROVED', ?)"
      ).run(pat1Id, p1ConvId, String(p1ApprovedMsgId), p1UserMsg, doc1Id).lastInsertRowid
    );
    db.prepare(
      "INSERT INTO review_events(queue_item_id, message_id, patient_id, doctor_id, action, note) VALUES(?, ?, ?, ?, 'APPROVE', 'SECRET_EVENT_NOTE_APPROVED')"
    ).run(p1QueueApprovedId, p1ApprovedMsgId, pat1Id, doc1Id);

    const p1UserMsg2 = Number(
      db.prepare("INSERT INTO messages(conversation_id, user_id, role, content) VALUES(?, ?, 'user', 'High potassium question pat1?')").run(p1ConvId, pat1Id).lastInsertRowid
    );
    const p1RejectedMsgId = Number(
      db.prepare(
        "INSERT INTO messages(conversation_id, user_id, role, content, intent, trust_label, original_trust_label, is_offline_guidance, reply_kind, escalation_status) VALUES(?, ?, 'assistant', 'Avoid high potassium.', 'diet_question', 'Needs review', 'Needs review', 0, 'GROUNDED_ANSWER', 'NONE')"
      ).run(p1ConvId, pat1Id).lastInsertRowid
    );
    const p1QueueRejectedId = Number(
      db.prepare(
        "INSERT INTO review_queue(user_id, conversation_id, item_type, item_id, question_message_id, status, doctor_notes, assigned_doctor_id) VALUES(?, ?, 'MESSAGE', ?, ?, 'REJECTED', 'SECRET_QUEUE_NOTE_REJECTED', ?)"
      ).run(pat1Id, p1ConvId, String(p1RejectedMsgId), p1UserMsg2, doc1Id).lastInsertRowid
    );
    db.prepare(
      "INSERT INTO review_events(queue_item_id, message_id, patient_id, doctor_id, action, note) VALUES(?, ?, ?, ?, 'REJECT', 'SECRET_EVENT_NOTE_REJECTED')"
    ).run(p1QueueRejectedId, p1RejectedMsgId, pat1Id, doc1Id);

    db.prepare("INSERT INTO messages(conversation_id, user_id, role, content) VALUES(?, ?, 'user', 'SECRET_P2_OTHER_PATIENT_MESSAGE')").run(p2ConvId, pat2Id);

    const resExportJson = await fetch(`${baseUrl}/api/patient/export`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resExportJson.status, 200, "Patient 1 full export JSON returns 200");
    const exportPayload = await resExportJson.json();
    const exportSerialized = JSON.stringify(exportPayload);

    tracked.ok(Array.isArray(exportPayload.assistantConversations) && exportPayload.assistantConversations.some((c: any) => c.id === p1ConvId), "JSON export includes patient's assistant conversations");
    tracked.ok(Array.isArray(exportPayload.assistantMessages) && exportPayload.assistantMessages.some((m: any) => m.id === p1ApprovedMsgId && m.review_state === "APPROVED"), "JSON export includes patient's assistant messages with APPROVED review_state");
    tracked.ok(exportPayload.assistantMessages.some((m: any) => m.id === p1RejectedMsgId && m.review_state === "REJECTED"), "JSON export includes REJECTED review_state without clinician note");
    tracked.ok(Array.isArray(exportPayload.consentHistory) && exportPayload.consentHistory.some((c: any) => c.version === "v1-export-test"), "JSON export includes patient consentHistory");
    tracked.ok(!exportSerialized.includes(p2ConvId) && !exportSerialized.includes("SECRET_P2_OTHER_PATIENT_MESSAGE") && !exportSerialized.includes("v1-pat2-only"), "JSON export strictly excludes other patients' data");
    for (const forbidden of [
      "doctor_note",
      "doctor_notes",
      "doctor_id",
      "assigned_doctor_id",
      "original_trust_label",
      "SECRET_LEGACY_NOTE_DO_NOT_EXPORT",
      "SECRET_QUEUE_NOTE_APPROVED",
      "SECRET_EVENT_NOTE_APPROVED",
      "SECRET_QUEUE_NOTE_REJECTED",
      "SECRET_EVENT_NOTE_REJECTED",
    ]) {
      tracked.ok(!exportSerialized.includes(forbidden), `JSON export redacts forbidden field/secret: ${forbidden}`);
    }
    tracked.ok(!exportSerialized.includes(doc1Id), "JSON export never exposes doctor IDs");

    const resExportCsv = await fetch(`${baseUrl}/api/patient/export.csv`, {
      headers: { Authorization: `Bearer ${tokenPat1}` },
    });
    tracked.equal(resExportCsv.status, 200, "Patient 1 full export CSV returns 200");
    const exportCsvText = await resExportCsv.text();
    tracked.ok(exportCsvText.includes(`"assistant_conversations"`) && exportCsvText.includes(p1ConvId), "CSV export includes assistant_conversations for Patient 1");
    tracked.ok(exportCsvText.includes(`"assistant_messages"`) && exportCsvText.includes(`"APPROVED"`) && exportCsvText.includes(`"REJECTED"`), "CSV export includes assistant_messages with review_state");
    tracked.ok(exportCsvText.includes(`"consent_history"`) && exportCsvText.includes("v1-export-test"), "CSV export includes consent_history for Patient 1");
    tracked.ok(!exportCsvText.includes(p2ConvId) && !exportCsvText.includes("SECRET_P2_OTHER_PATIENT_MESSAGE") && !exportCsvText.includes("v1-pat2-only"), "CSV export excludes other patients' data");
    for (const forbidden of [
      "doctor_note",
      "doctor_notes",
      "doctor_id",
      "assigned_doctor_id",
      "original_trust_label",
      "SECRET_LEGACY_NOTE_DO_NOT_EXPORT",
      "SECRET_QUEUE_NOTE_APPROVED",
      "SECRET_EVENT_NOTE_APPROVED",
      "SECRET_QUEUE_NOTE_REJECTED",
      "SECRET_EVENT_NOTE_REJECTED",
      doc1Id,
    ]) {
      tracked.ok(!exportCsvText.includes(forbidden), `CSV export redacts forbidden field/secret: ${forbidden}`);
    }

    // --- SECTION 11: Table-Driven Auth & Role Enforcement Across All Non-Public Routes ---
    console.log("\n--- SECTION 11: Table-Driven Auth & Role Matrix ---");
    type ProtectedRouteCase = {
      method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
      path: string;
      allowedRole: "ANY" | "PATIENT" | "DOCTOR" | "ADMIN";
    };
    const protectedRoutes: ProtectedRouteCase[] = [
      { method: "GET", path: "/api/auth/me", allowedRole: "ANY" },
      // Patient routes
      { method: "GET", path: "/api/patient/dashboard", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/diet", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/diet/swap", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/reminders", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/reminders", allowedRole: "PATIENT" },
      { method: "PATCH", path: "/api/patient/reminders/1", allowedRole: "PATIENT" },
      { method: "DELETE", path: "/api/patient/reminders/1", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/progress", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/progress", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/assistant/ask", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/assistant/history", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/consent", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/consent", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/records", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/records", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/records/1/download", allowedRole: "PATIENT" },
      { method: "DELETE", path: "/api/patient/records/1", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/profile", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/export", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/export.csv", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/deletion-request", allowedRole: "PATIENT" },
      { method: "PATCH", path: "/api/patient/profile", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/contacts", allowedRole: "PATIENT" },
      { method: "DELETE", path: "/api/patient/contacts/1", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/devices", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/devices", allowedRole: "PATIENT" },
      { method: "PATCH", path: "/api/patient/devices/1", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/devices/1/sync", allowedRole: "PATIENT" },
      { method: "GET", path: "/api/patient/notifications", allowedRole: "PATIENT" },
      { method: "PATCH", path: "/api/patient/notifications/1", allowedRole: "PATIENT" },
      { method: "POST", path: "/api/patient/sos", allowedRole: "PATIENT" },
      // Doctor routes
      { method: "GET", path: "/api/doctor/dashboard", allowedRole: "DOCTOR" },
      { method: "GET", path: `/api/doctor/patients/${pat1Id}`, allowedRole: "DOCTOR" },
      { method: "GET", path: `/api/doctor/patients/${pat1Id}/export.csv`, allowedRole: "DOCTOR" },
      { method: "GET", path: `/api/doctor/patients/${pat1Id}/records/${recId}/download`, allowedRole: "DOCTOR" },
      { method: "GET", path: "/api/doctor/verification-queue", allowedRole: "DOCTOR" },
      { method: "PATCH", path: "/api/doctor/verification-queue/1", allowedRole: "DOCTOR" },
      { method: "GET", path: "/api/doctor/reviews", allowedRole: "DOCTOR" },
      { method: "POST", path: "/api/doctor/reviews/1/approve", allowedRole: "DOCTOR" },
      { method: "POST", path: "/api/doctor/reviews/1/reject", allowedRole: "DOCTOR" },
      { method: "POST", path: "/api/doctor/reviews/1/revoke", allowedRole: "DOCTOR" },
      { method: "POST", path: "/api/doctor/reviews/1/follow-up", allowedRole: "DOCTOR" },
      { method: "GET", path: "/api/doctor/guidelines", allowedRole: "DOCTOR" },
      { method: "PUT", path: "/api/doctor/guidelines/diabetes", allowedRole: "DOCTOR" },
      // Admin routes
      { method: "GET", path: "/api/admin/stats", allowedRole: "ADMIN" },
      { method: "GET", path: "/api/admin/users", allowedRole: "ADMIN" },
      { method: "POST", path: "/api/admin/users", allowedRole: "ADMIN" },
      { method: "PATCH", path: `/api/admin/users/${pat1Id}`, allowedRole: "ADMIN" },
      { method: "PUT", path: `/api/admin/assignments/${pat1Id}`, allowedRole: "ADMIN" },
      { method: "GET", path: "/api/admin/config", allowedRole: "ADMIN" },
      { method: "PUT", path: "/api/admin/config", allowedRole: "ADMIN" },
      { method: "POST", path: "/api/admin/lookup", allowedRole: "ADMIN" },
    ];

    const roleTokens: Record<"PATIENT" | "DOCTOR" | "ADMIN", string> = {
      PATIENT: tokenPat1,
      DOCTOR: tokenDoc1,
      ADMIN: tokenAdmin,
    };

    for (const route of protectedRoutes) {
      const hasBody = route.method === "POST" || route.method === "PUT" || route.method === "PATCH";
      const unauthRes = await fetch(`${baseUrl}${route.path}`, {
        method: route.method,
        headers: hasBody ? { "Content-Type": "application/json" } : undefined,
        body: hasBody ? "{}" : undefined,
      });
      tracked.equal(unauthRes.status, 401, `${route.method} ${route.path} rejects missing token with 401`);

      if (route.allowedRole === "ANY") {
        const anyRoleRes = await fetch(`${baseUrl}${route.path}`, {
          method: route.method,
          headers: { Authorization: `Bearer ${tokenPat1}` },
        });
        tracked.equal(anyRoleRes.status, 200, `${route.method} ${route.path} allows authenticated token (200)`);
      } else {
        for (const wrongRole of (["PATIENT", "DOCTOR", "ADMIN"] as const).filter((r) => r !== route.allowedRole)) {
          const forbiddenRes = await fetch(`${baseUrl}${route.path}`, {
            method: route.method,
            headers: {
              Authorization: `Bearer ${roleTokens[wrongRole]}`,
              ...(hasBody ? { "Content-Type": "application/json" } : {}),
            },
            body: hasBody ? "{}" : undefined,
          });
          tracked.equal(forbiddenRes.status, 403, `${route.method} ${route.path} rejects ${wrongRole} with 403`);
        }
      }
    }

  } finally {
    server.close();
    db.close();
    try { fs.unlinkSync(sampleFilePath); } catch {}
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
