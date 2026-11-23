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
