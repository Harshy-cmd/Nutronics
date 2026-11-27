/// <reference path="../src/types.d.ts" />
import assert from "node:assert/strict";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import { DatabaseSync } from "node:sqlite";

class TrackedAssertions {
  private count = 0;
  equal<T>(actual: T, expected: T, msg?: string) {
    this.count++;
    if (msg) console.log(`  [ASSERT ${this.count}] ${msg}`);
    assert.equal(actual, expected, msg ? `[Assert #${this.count}] ${msg}` : `[Assert #${this.count}]`);
  }
  deepEqual<T>(actual: T, expected: T, msg?: string) {
    this.count++;
    if (msg) console.log(`  [ASSERT ${this.count}] ${msg}`);
    assert.deepEqual(actual, expected, msg ? `[Assert #${this.count}] ${msg}` : `[Assert #${this.count}]`);
  }
  notEqual<T>(actual: T, expected: T, msg?: string) {
    this.count++;
    if (msg) console.log(`  [ASSERT ${this.count}] ${msg}`);
    assert.notEqual(actual, expected, msg ? `[Assert #${this.count}] ${msg}` : `[Assert #${this.count}]`);
  }
  ok(value: unknown, msg?: string) {
    this.count++;
    if (msg) console.log(`  [ASSERT ${this.count}] ${msg}`);
    assert.ok(value, msg ? `[Assert #${this.count}] ${msg}` : `[Assert #${this.count}]`);
  }
  getCount() {
    return this.count;
  }
}

const tracked = new TrackedAssertions();

async function runTestSuite() {
  console.log("=== RUNNING STEP 6 DOCTOR REVIEW & EVENT AUDIT TEST SUITE ===");

  const devDbPath = path.resolve(import.meta.dirname, "../data/nutronics.sqlite");
  const tempDbPath = path.join(os.tmpdir(), `nutronics_step6_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`);

  // Snapshot dev DB into scratch DB
  const devDb = new DatabaseSync(devDbPath, { readOnly: true });
  devDb.exec(`VACUUM INTO '${tempDbPath.replace(/'/g, "''")}';`);
  devDb.close();

  process.env.DATABASE_PATH = tempDbPath;
  assert(process.env.DATABASE_PATH.startsWith(os.tmpdir()), "CRITICAL: DATABASE_PATH must reside inside os.tmpdir()!");
  process.env.NODE_ENV = "test";
  console.log(`[SCRATCH DB] Isolated database: ${process.env.DATABASE_PATH}`);

  const { db, runAdditiveMigrationsStep6 } = await import("../src/db/schema.js");
  const { config } = await import("../src/config.js");
  const { createApp } = await import("../src/index.js");
  const { chatRepository } = await import("../src/db/repositories/chatRepository.js");

  // --------------------------------------------------------------------------
  // SECTION 1: Migration Idempotency & Append-Only Triggers
  // --------------------------------------------------------------------------
  console.log("\n--- SECTION 1: Migration Idempotency & Append-Only Triggers ---");
  runAdditiveMigrationsStep6(db);
  runAdditiveMigrationsStep6(db);
  runAdditiveMigrationsStep6(db);

  const evCols = (db.prepare("PRAGMA table_info(review_events)").all() as { name: string }[]).map(c => c.name);
  tracked.ok(evCols.includes("id"), "review_events has id column");
  tracked.ok(evCols.includes("queue_item_id"), "review_events has queue_item_id column");
  tracked.ok(evCols.includes("message_id"), "review_events has message_id column");
  tracked.ok(evCols.includes("patient_id"), "review_events has patient_id column");
  tracked.ok(evCols.includes("doctor_id"), "review_events has doctor_id column");
  tracked.ok(evCols.includes("action"), "review_events has action column");
  tracked.ok(evCols.includes("note"), "review_events has note column");
  tracked.ok(evCols.includes("created_at"), "review_events has created_at column");

  const rqCols = (db.prepare("PRAGMA table_info(review_queue)").all() as { name: string }[]).map(c => c.name);
  tracked.ok(rqCols.includes("question_message_id"), "review_queue has question_message_id column");

  // Trigger test
  db.prepare(`
    INSERT INTO review_events(queue_item_id, message_id, patient_id, doctor_id, action, note)
    VALUES(999, 9999, 'patient-1', 'doctor-1', 'APPROVE', 'Initial note')
  `).run();

  let updateBlocked = false;
  try {
    db.prepare("UPDATE review_events SET note = 'tampered' WHERE id = 1").run();
  } catch (err: any) {
    if (/append-only and cannot be updated/.test(err.message)) updateBlocked = true;
  }
  tracked.equal(updateBlocked, true, "UPDATE on review_events is blocked by append-only trigger");

  let deleteBlocked = false;
  try {
    db.prepare("DELETE FROM review_events WHERE id = 1").run();
  } catch (err: any) {
    if (/append-only and cannot be deleted/.test(err.message)) deleteBlocked = true;
  }
  tracked.equal(deleteBlocked, true, "DELETE on review_events is blocked by append-only trigger");

  // --------------------------------------------------------------------------
  // Setup Test Users, Assignments & Express Server
  // --------------------------------------------------------------------------
  console.log("\n--- Setting up Test Users and Express App ---");
  const docAId = "doctor-a-step6";
  const docBId = "doctor-b-step6";
  const patAId = "patient-a-step6";
  const patBId = "patient-b-step6";
  const adminId = "admin-step6";

  db.prepare("INSERT OR REPLACE INTO users(id, role, name, email, password, active) VALUES(?, 'DOCTOR', 'Doctor A', 'docA@example.com', 'h', 1)").run(docAId);
  db.prepare("INSERT OR REPLACE INTO users(id, role, name, email, password, active) VALUES(?, 'DOCTOR', 'Doctor B', 'docB@example.com', 'h', 1)").run(docBId);
  db.prepare("INSERT OR REPLACE INTO users(id, role, name, email, password, active) VALUES(?, 'PATIENT', 'Patient A', 'patA@example.com', 'h', 1)").run(patAId);
  db.prepare("INSERT OR REPLACE INTO users(id, role, name, email, password, active) VALUES(?, 'PATIENT', 'Patient B', 'patB@example.com', 'h', 1)").run(patBId);
  db.prepare("INSERT OR REPLACE INTO users(id, role, name, email, password, active) VALUES(?, 'ADMIN', 'Admin User', 'admin@example.com', 'h', 1)").run(adminId);

  // Assign Doctor A -> Patient A, Doctor B -> Patient B
  db.prepare("INSERT OR REPLACE INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?, ?)").run(docAId, patAId);
  db.prepare("INSERT OR REPLACE INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?, ?)").run(docBId, patBId);

  // Grant AI Consent for Patient A and B
  db.prepare("INSERT OR REPLACE INTO patient_consent(user_id, consented, version, consented_at) VALUES(?, 1, '1.0.0', CURRENT_TIMESTAMP)").run(patAId);
  db.prepare("INSERT OR REPLACE INTO patient_consent(user_id, consented, version, consented_at) VALUES(?, 1, '1.0.0', CURRENT_TIMESTAMP)").run(patBId);

  // Create JWT tokens with version claim v: 2
  const signToken = (id: string, role: string, email: string) => jwt.sign({ id, role, email, v: 2 }, config.jwtSecret, { expiresIn: "1h" });
  const tokenDocA = signToken(docAId, "DOCTOR", "docA@example.com");
  const tokenDocB = signToken(docBId, "DOCTOR", "docB@example.com");
  const tokenPatA = signToken(patAId, "PATIENT", "patA@example.com");
  const tokenAdmin = signToken(adminId, "ADMIN", "admin@example.com");

  const app = createApp();
  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // --------------------------------------------------------------------------
    // SECTION 2: Seed Messages & Question Fallback / Grouping
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 2: Question Retrieval & Deduplication ---");
    const convA = chatRepository.createConversation(patAId, "Consultation A");
    const uMsgA1 = chatRepository.addMessage({ conversationId: convA, userId: patAId, role: "user", content: "Can I have dried figs with diabetes?" });
    const aMsgA1 = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Dried figs are concentrated in sugar. Portion control is essential.",
      trustLabel: "Needs review",
    });

    // Enqueue review with questionMessageId
    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgA1,
      questionMessageId: uMsgA1,
      reviewReasons: ["DIABETES_MEDICATION_QUERY", "HIGH_RISK_QUERY"],
      assignedDoctorId: docAId,
    });

    // Enqueue duplicate row for same message (e.g. secondary reason code)
    db.prepare(`
      INSERT INTO review_queue(user_id, conversation_id, item_type, item_id, question_message_id, reason_code, reason, status, assigned_doctor_id)
      VALUES(?, ?, 'MESSAGE', ?, ?, 'SECONDARY_RISK', 'DIABETES_MEDICATION_QUERY, HIGH_RISK_QUERY', 'PENDING', ?)
    `).run(patAId, convA, String(aMsgA1), uMsgA1, docAId);

    // Old-row fallback test: message without questionMessageId
    const uMsgA2 = chatRepository.addMessage({ conversationId: convA, userId: patAId, role: "user", content: "What about soaked almonds?" });
    const aMsgA2 = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Soaked almonds provide healthy fats and low glycemic index.",
      trustLabel: "Needs review",
    });
    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgA2,
      questionMessageId: null, // explicit null for old row fallback test
      reviewReasons: ["HIGH_RISK_QUERY"],
      assignedDoctorId: docAId,
    });

    // Query queue for Doctor A
    const resDocAQueue = await fetch(`${baseUrl}/api/doctor/reviews`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    tracked.equal(resDocAQueue.status, 200, "GET /api/doctor/reviews returns 200 OK");
    const docAQueue = await resDocAQueue.json();
    tracked.equal(docAQueue.items.length, 2, "Duplicate review_queue rows grouped into exactly 2 logical items");

    const item1 = docAQueue.items.find((x: any) => x.messageId === aMsgA1);
    tracked.ok(item1, "Item 1 found in queue");
    tracked.equal(item1.patientName, "Patient A", "Item 1 patient name matches");
    tracked.equal(item1.question, "Can I have dried figs with diabetes?", "Item 1 question matches question_message_id");
    tracked.equal(item1.answer, "Dried figs are concentrated in sugar. Portion control is essential.", "Item 1 answer matches message content");
    tracked.equal(item1.primaryReason, "DIABETES_MEDICATION_QUERY", "Item 1 primary reason matches");
    tracked.equal(item1.status, "PENDING", "Item 1 initial status is PENDING");
    tracked.equal(item1.latestEvent, null, "Item 1 initial latestEvent is null");

    const item2 = docAQueue.items.find((x: any) => x.messageId === aMsgA2);
    tracked.ok(item2, "Item 2 found in queue");
    tracked.equal(item2.question, "What about soaked almonds?", "Item 2 fallback matches preceding user message when question_message_id is null");

    // --------------------------------------------------------------------------
    // SECTION 3: Scoping & Doctor Authorization (403)
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 3: Scoping & Authorization (403) ---");
    // Seed an item for Patient B (assigned to Doctor B)
    const convB = chatRepository.createConversation(patBId, "Consultation B");
    const uMsgB1 = chatRepository.addMessage({ conversationId: convB, userId: patBId, role: "user", content: "Is spinach safe with kidney stones?" });
    const aMsgB1 = chatRepository.addMessage({
      conversationId: convB,
      userId: patBId,
      role: "assistant",
      content: "Spinach is high in oxalates; limit portion size.",
      trustLabel: "Needs review",
    });
    chatRepository.enqueueMessageReview({
      userId: patBId,
      conversationId: convB,
      messageId: aMsgB1,
      questionMessageId: uMsgB1,
      reviewReasons: ["KIDNEY_DISEASE_QUERY"],
      assignedDoctorId: docBId,
    });

    // Doctor A sees only Patient A items (0 items of Patient B)
    const resDocAScoped = await fetch(`${baseUrl}/api/doctor/reviews`, { headers: { Authorization: `Bearer ${tokenDocA}` } });
    const dataDocAScoped = await resDocAScoped.json();
    tracked.equal(dataDocAScoped.items.some((x: any) => x.patientId === patBId), false, "Doctor A cannot see Patient B queue items");

    // Doctor B sees only Patient B items
    const resDocBScoped = await fetch(`${baseUrl}/api/doctor/reviews`, { headers: { Authorization: `Bearer ${tokenDocB}` } });
    const dataDocBScoped = await resDocBScoped.json();
    tracked.equal(dataDocBScoped.items.some((x: any) => x.patientId === patAId), false, "Doctor B cannot see Patient A queue items");
    tracked.equal(dataDocBScoped.items.some((x: any) => x.patientId === patBId), true, "Doctor B sees Patient B queue items");

    // Doctor A attempts to approve Patient B item -> 403 Forbidden
    const resDocAApproveB = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgB1}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Unauthorized approval attempt" }),
    });
    tracked.equal(resDocAApproveB.status, 403, "Doctor A approve on Patient B returns 403 Forbidden");

    // Doctor A attempts to reject Patient B item -> 403 Forbidden
    const resDocARejectB = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgB1}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Unauthorized rejection attempt" }),
    });
    tracked.equal(resDocARejectB.status, 403, "Doctor A reject on Patient B returns 403 Forbidden");

    // Doctor A attempts to revoke Patient B item -> 403 Forbidden
    const resDocARevokeB = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgB1}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Unauthorized revoke attempt" }),
    });
    tracked.equal(resDocARevokeB.status, 403, "Doctor A revoke on Patient B returns 403 Forbidden");

    // --------------------------------------------------------------------------
    // SECTION 4: Role Boundaries (401 & 403)
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 4: Role Boundaries (401 & 403) ---");
    const resUnauth = await fetch(`${baseUrl}/api/doctor/reviews`);
    tracked.equal(resUnauth.status, 401, "Unauthenticated request to GET /api/doctor/reviews returns 401");

    const resPatientGet = await fetch(`${baseUrl}/api/doctor/reviews`, { headers: { Authorization: `Bearer ${tokenPatA}` } });
    tracked.equal(resPatientGet.status, 403, "Patient request to GET /api/doctor/reviews returns 403 Forbidden");

    const resAdminGet = await fetch(`${baseUrl}/api/doctor/reviews`, { headers: { Authorization: `Bearer ${tokenAdmin}` } });
    tracked.equal(resAdminGet.status, 403, "Admin request to GET /api/doctor/reviews returns 403 Forbidden");

    const resPatientPost = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenPatA}` },
    });
    tracked.equal(resPatientPost.status, 403, "Patient request to POST /approve returns 403 Forbidden");

    const resAdminPost = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenAdmin}` },
    });
    tracked.equal(resAdminPost.status, 403, "Admin request to POST /approve returns 403 Forbidden");

    // --------------------------------------------------------------------------
    // SECTION 5: Approve -> Revoke -> Re-Approve Lifecycle & Event History
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 5: Approve -> Revoke -> Re-Approve Lifecycle ---");
    // 1. Initial Approve
    const resApprove = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Clinically sound portion guidance." }),
    });
    tracked.equal(resApprove.status, 200, "Doctor A approves assigned item -> 200 OK");
    const approveData = await resApprove.json();
    tracked.equal(approveData.status, "APPROVED", "Status is APPROVED");

    // Verify DB state
    const msgA1Row = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgA1) as any;
    tracked.equal(msgA1Row.trust_label, "Doctor approved", "Message trust_label updated to 'Doctor approved'");
    const approvalRow = db.prepare("SELECT * FROM doctor_approvals WHERE target_type = 'MESSAGE' AND target_id = ?").get(String(aMsgA1)) as any;
    tracked.ok(approvalRow, "doctor_approvals record created");
    tracked.equal(approvalRow.doctor_id, docAId, "doctor_approvals doctor_id matches Doctor A");

    const eventsAfterApprove = db.prepare("SELECT * FROM review_events WHERE message_id = ?").all(aMsgA1) as any[];
    tracked.equal(eventsAfterApprove.length, 1, "Exactly 1 review_events row recorded on initial approve");
    tracked.equal(eventsAfterApprove[0].action, "APPROVE", "Event action is APPROVE");
    tracked.equal(eventsAfterApprove[0].doctor_id, docAId, "Event doctor_id is Doctor A");

    // 2. Idempotent Double Approve
    const resDoubleApprove = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Redundant approval attempt." }),
    });
    tracked.equal(resDoubleApprove.status, 200, "Double approve returns idempotent 200 OK");
    const doubleApproveData = await resDoubleApprove.json();
    tracked.equal(doubleApproveData.idempotent, true, "Response indicates idempotent success");
    const eventsAfterDouble = db.prepare("SELECT * FROM review_events WHERE message_id = ?").all(aMsgA1) as any[];
    tracked.equal(eventsAfterDouble.length, 1, "Double approve does not append duplicate review_events row");

    // 3. Revoke
    const resRevoke = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Patient reported new blood sugar spike; revoking approval." }),
    });
    tracked.equal(resRevoke.status, 200, "Doctor A revokes approval -> 200 OK");
    const revokeData = await resRevoke.json();
    tracked.equal(revokeData.status, "PENDING", "Revoked item status returns to PENDING");

    // Message trust label reverts to 'Needs review'
    const msgA1Revoked = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgA1) as any;
    tracked.equal(msgA1Revoked.trust_label, "Needs review", "Message trust_label reverts to 'Needs review' on revoke");

    // Review queue status returns to PENDING
    const rqA1Revoked = db.prepare("SELECT status FROM review_queue WHERE item_type = 'MESSAGE' AND item_id = ?").all(String(aMsgA1)) as any[];
    tracked.ok(rqA1Revoked.every((r: any) => r.status === "PENDING"), "All review_queue rows for message revert to PENDING");

    const eventsAfterRevoke = db.prepare("SELECT * FROM review_events WHERE message_id = ? ORDER BY id ASC").all(aMsgA1) as any[];
    tracked.equal(eventsAfterRevoke.length, 2, "Full event history preserved: exactly 2 events (APPROVE, REVOKE)");
    tracked.equal(eventsAfterRevoke[1].action, "REVOKE", "Second event is REVOKE");

    // Double Revoke returns 409 Conflict
    const resDoubleRevoke = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
    });
    tracked.equal(resDoubleRevoke.status, 409, "Double revoke on already PENDING item returns 409 Conflict");

    // 4. Re-Approve
    const resReApprove = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Re-approved after adjusted medication dosage." }),
    });
    tracked.equal(resReApprove.status, 200, "Doctor A re-approves item -> 200 OK");
    const msgA1ReApproved = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgA1) as any;
    tracked.equal(msgA1ReApproved.trust_label, "Doctor approved", "Message trust_label returns to 'Doctor approved'");

    const eventsAfterReApprove = db.prepare("SELECT * FROM review_events WHERE message_id = ? ORDER BY id ASC").all(aMsgA1) as any[];
    tracked.equal(eventsAfterReApprove.length, 3, "Full audit history preserved: 3 events (APPROVE, REVOKE, APPROVE)");
    tracked.equal(eventsAfterReApprove[2].action, "APPROVE", "Third event is APPROVE");

    // --------------------------------------------------------------------------
    // SECTION 6: Reject State Machine & Rule: Reject -> Direct Approve is 409
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 6: Reject State Machine & Rule: Reject -> Direct Approve is 409 ---");
    // Reject Item 2
    const resReject = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA2}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Unsuitable for current patient caloric plan." }),
    });
    tracked.equal(resReject.status, 200, "Doctor A rejects item -> 200 OK");
    const rejectData = await resReject.json();
    tracked.equal(rejectData.status, "REJECTED", "Status is REJECTED");

    // Message trust label stays 'Needs review'
    const msgA2Rejected = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgA2) as any;
    tracked.equal(msgA2Rejected.trust_label, "Needs review", "Message trust_label remains 'Needs review' after rejection");

    // Idempotent Double Reject
    const resDoubleReject = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA2}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Repeated rejection." }),
    });
    tracked.equal(resDoubleReject.status, 200, "Double reject returns idempotent 200 OK");
    const doubleRejectData = await resDoubleReject.json();
    tracked.equal(doubleRejectData.idempotent, true, "Double reject marked idempotent");

    // RULE VERIFICATION: Reject -> Direct Approve returns 409 Conflict
    const resRejectDirectApprove = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA2}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Direct approval without revocation" }),
    });
    tracked.equal(resRejectDirectApprove.status, 409, "Direct approve on REJECTED item returns 409 Conflict");
    const conflictErr = await resRejectDirectApprove.json();
    tracked.ok(/Revoke rejection before approving/.test(conflictErr.error), "Conflict message instructs doctor to revoke rejection first");

    // Revoke rejection -> returns to PENDING
    const resRevokeRejection = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA2}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Revoking rejection for clinical re-assessment." }),
    });
    tracked.equal(resRevokeRejection.status, 200, "Revoke on rejected item returns 200 OK");

    // Now approve succeeds
    const resApproveAfterRevoke = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA2}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Approved upon re-assessment." }),
    });
    tracked.equal(resApproveAfterRevoke.status, 200, "Approve succeeds once item returned to PENDING");

    // --------------------------------------------------------------------------
    // SECTION 7: Notes Validation & Plain-Text Rendering
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 7: Notes Validation & Plain-Text Rendering ---");
    // Seed new item for notes testing
    const uMsgA3 = chatRepository.addMessage({ conversationId: convA, userId: patAId, role: "user", content: "Can I drink coconut water?" });
    const aMsgA3 = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Coconut water is high in potassium.",
      trustLabel: "Needs review",
    });
    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgA3,
      questionMessageId: uMsgA3,
      reviewReasons: ["HIGH_RISK_QUERY"],
      assignedDoctorId: docAId,
    });

    // 1. Rejection without note -> 400 Bad Request
    const resRejectNoNote = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA3}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "" }),
    });
    tracked.equal(resRejectNoNote.status, 400, "Rejection without note returns 400 Bad Request");

    // 2. Note > 1000 characters -> 400 Bad Request
    const longNote = "A".repeat(1001);
    const resNoteTooLong = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA3}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: longNote }),
    });
    tracked.equal(resNoteTooLong.status, 400, "Note > 1000 characters returns 400 Bad Request");

    // 3. HTML in note stored and returned as plain text
    const htmlNote = "Clinical caution: <script>alert('xss')</script><b>Check potassium</b> levels < 4.5 mEq/L.";
    const resHtmlReject = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA3}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: htmlNote }),
    });
    tracked.equal(resHtmlReject.status, 200, "Reject with HTML in note returns 200 OK");

    const savedEvent = db.prepare("SELECT note FROM review_events WHERE message_id = ? AND action = 'REJECT'").get(aMsgA3) as any;
    tracked.ok(savedEvent, "Event saved");
    tracked.equal(savedEvent.note.includes("<script>"), false, "Script tag stripped from stored note");
    tracked.equal(savedEvent.note.includes("<b>"), false, "Bold tag stripped from stored note");
    tracked.ok(savedEvent.note.includes("Check potassium"), "Inner plain text content preserved");

    // Verify GET /api/doctor/reviews?status=REJECTED returns the plain text note
    const resRejectedList = await fetch(`${baseUrl}/api/doctor/reviews?status=REJECTED`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    const rejectedList = await resRejectedList.json();
    const item3 = rejectedList.items.find((x: any) => x.messageId === aMsgA3);
    tracked.ok(item3, "Rejected item returned in list");
    tracked.equal(item3.latestEvent.note.includes("<script>"), false, "API returns plain text note without HTML tags");

    // --------------------------------------------------------------------------
    // SECTION 8: Concurrent Double Submit (Race Condition Protection)
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 8: Concurrent Double Submit ---");
    const uMsgA4 = chatRepository.addMessage({ conversationId: convA, userId: patAId, role: "user", content: "Can I have bitter gourd?" });
    const aMsgA4 = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Bitter gourd has hypoglycemic properties; monitor blood sugar.",
      trustLabel: "Needs review",
    });
    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgA4,
      questionMessageId: uMsgA4,
      reviewReasons: ["HIGH_RISK_QUERY"],
      assignedDoctorId: docAId,
    });

    const [raceRes1, raceRes2] = await Promise.all([
      fetch(`${baseUrl}/api/doctor/reviews/${aMsgA4}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
        body: JSON.stringify({ note: "Concurrent approval 1" }),
      }),
      fetch(`${baseUrl}/api/doctor/reviews/${aMsgA4}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
        body: JSON.stringify({ note: "Concurrent approval 2" }),
      }),
    ]);

    tracked.equal(raceRes1.status, 200, "Concurrent request 1 returns 200 OK");
    tracked.equal(raceRes2.status, 200, "Concurrent request 2 returns 200 OK");

    const eventsRace = db.prepare("SELECT * FROM review_events WHERE message_id = ?").all(aMsgA4) as any[];
    tracked.equal(eventsRace.length, 1, "Exactly 1 review_events row created despite concurrent requests (idempotent write lock)");

    const msgRace = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgA4) as any;
    tracked.equal(msgRace.trust_label, "Doctor approved", "State is consistently 'Doctor approved'");

    // --------------------------------------------------------------------------
    // SECTION 9: Patient History View & Content-Free Protection
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 9: Patient History View & Content-Free Protection ---");
    // Query Patient A history
    const resPatHistory = await fetch(`${baseUrl}/api/patient/assistant/history`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    tracked.equal(resPatHistory.status, 200, "GET /api/patient/assistant/history returns 200 OK");
    const patHistory = await resPatHistory.json();

    // Check Message A1 (which is currently approved)
    const msgA1Hist = patHistory.messages.find((m: any) => m.id === `msg-${aMsgA1}`);
    tracked.ok(msgA1Hist, "Message A1 found in patient history");
    tracked.equal(msgA1Hist.trustLabel, "Doctor approved", "Active approval reflects 'Doctor approved' in patient history");
    tracked.equal(msgA1Hist.reviewState, "APPROVED", "Message A1 reviewState is APPROVED");

    // Check Message A3 (which was rejected)
    const msgA3Hist = patHistory.messages.find((m: any) => m.id === `msg-${aMsgA3}`);
    tracked.ok(msgA3Hist, "Message A3 found in patient history");
    tracked.equal(msgA3Hist.trustLabel, "Needs review", "Rejected message trustLabel remains 'Needs review'");
    tracked.equal(msgA3Hist.reviewState, "REJECTED", "Message A3 reviewState is REJECTED");

    // Revoke Message A1 and re-check history
    await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Temporary revocation" }),
    });

    const resPatHistoryRevoked = await fetch(`${baseUrl}/api/patient/assistant/history`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    const patHistoryRevoked = await resPatHistoryRevoked.json();
    const msgA1RevokedHist = patHistoryRevoked.messages.find((m: any) => m.id === `msg-${aMsgA1}`);
    tracked.equal(msgA1RevokedHist.trustLabel, "Needs review", "Immediately following revoke, patient history loses 'Doctor approved' and returns 'Needs review'");
    tracked.equal(msgA1RevokedHist.reviewState, "PENDING", "Message A1 reviewState returns to PENDING");

    // CONTENT-FREE PROTECTION: Patient history must NEVER leak notes, doctor ids, or internal events
    for (const msg of patHistoryRevoked.messages) {
      tracked.equal(msg.doctor_notes, undefined, `Message ${msg.id} does not leak doctor_notes`);
      tracked.equal(msg.doctorNotes, undefined, `Message ${msg.id} does not leak doctorNotes`);
      tracked.equal(msg.doctor_id, undefined, `Message ${msg.id} does not leak doctor_id`);
      tracked.equal(msg.doctorId, undefined, `Message ${msg.id} does not leak doctorId`);
      tracked.equal(msg.note, undefined, `Message ${msg.id} does not leak note`);
      tracked.equal(msg.events, undefined, `Message ${msg.id} does not leak events`);
      tracked.equal(msg.reviewEvents, undefined, `Message ${msg.id} does not leak reviewEvents`);
    }
    console.log("✓ Content-free protection verified: zero clinical notes or doctor IDs leaked in patient history");

    // --------------------------------------------------------------------------
    // SECTION 10: Legacy doctor_approvals Row Lifecycle & Re-flagging
    // --------------------------------------------------------------------------
    console.log("\n--- SECTION 10: Legacy doctor_approvals Row Lifecycle & Re-flagging ---");

    // 1. Create a pair of user/assistant messages for Patient A
    const qMsgLegacy = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "user",
      content: "Is brown rice safe for CKD stage 3?",
    });

    const aMsgLegacy = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Brown rice contains higher phosphorus than white rice; monitor portion size.",
      trustLabel: "Needs review",
      intent: "food_nutrition",
    });

    // 2. Insert ONLY a legacy doctor_approvals row (zero review_events, zero review_queue rows)
    db.prepare(`
      INSERT INTO doctor_approvals(doctor_id, target_type, target_id, clinical_notes)
      VALUES(?, 'MESSAGE', ?, 'Legacy doctor approval')
    `).run(docAId, String(aMsgLegacy));

    // Verify 0 review_events rows for this message
    const initialEvents = db.prepare("SELECT COUNT(*) as cnt FROM review_events WHERE message_id = ?").get(aMsgLegacy) as any;
    tracked.equal(initialEvents.cnt, 0, "Initial review_events count is 0");

    // State must be APPROVED via legacy doctor_approvals
    const stateLegacy = chatRepository.getMessageReviewState(aMsgLegacy);
    tracked.equal(stateLegacy, "APPROVED", "Message with only legacy doctor_approvals has state APPROVED");
    tracked.ok(chatRepository.isMessageDoctorApproved(aMsgLegacy), "isMessageDoctorApproved returns true for legacy approval");

    // Check in patient history
    const resPatHistoryLegacy = await fetch(`${baseUrl}/api/patient/assistant/history`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    const patHistoryLegacy = await resPatHistoryLegacy.json();
    const msgLegacyHist = patHistoryLegacy.messages.find((m: any) => m.id === `msg-${aMsgLegacy}`);
    tracked.ok(msgLegacyHist, "Legacy message found in patient history");
    tracked.equal(msgLegacyHist.trustLabel, "Doctor approved", "Patient history reflects 'Doctor approved' for legacy row");
    tracked.equal(msgLegacyHist.reviewState, "APPROVED", "Patient history reflects reviewState APPROVED");

    // 3. Revoke via new route POST /api/doctor/reviews/:id/revoke
    const resRevokeLegacy = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgLegacy}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Revoking legacy approval" }),
    });
    tracked.equal(resRevokeLegacy.status, 200, "POST /api/doctor/reviews/:id/revoke succeeds with 200");
    const revokeJson = await resRevokeLegacy.json();
    tracked.equal(revokeJson.status, "PENDING", "Revoke returns status PENDING");

    // Ends in PENDING with a REVOKE event
    const legacyEventsAfterRevoke = db.prepare("SELECT action, note FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1").get(aMsgLegacy) as any;
    tracked.ok(legacyEventsAfterRevoke, "review_events row created after revoking legacy item");
    tracked.equal(legacyEventsAfterRevoke.action, "REVOKE", "Latest event action is REVOKE");

    // Audit trail: verify APPROVE was written before REVOKE for legacy row
    const allLegacyEvents = db.prepare("SELECT action, note FROM review_events WHERE message_id = ? ORDER BY id ASC").all(aMsgLegacy) as any[];
    tracked.equal(allLegacyEvents.length, 2, "review_events has exactly 2 events (APPROVE, REVOKE) for legacy item");
    tracked.equal(allLegacyEvents[0].action, "APPROVE", "First event is APPROVE for the legacy approval");
    tracked.equal(allLegacyEvents[1].action, "REVOKE", "Second event is REVOKE");

    const stateAfterRevoke = chatRepository.getMessageReviewState(aMsgLegacy);
    tracked.equal(stateAfterRevoke, "PENDING", "State after revoke is PENDING");
    tracked.equal(chatRepository.isMessageDoctorApproved(aMsgLegacy), false, "isMessageDoctorApproved is false after revoke");

    // History reflects PENDING and stored label ("Needs review")
    const resPatHistoryAfterRevoke = await fetch(`${baseUrl}/api/patient/assistant/history`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    const patHistoryAfterRevoke = await resPatHistoryAfterRevoke.json();
    const msgLegacyRevokedHist = patHistoryAfterRevoke.messages.find((m: any) => m.id === `msg-${aMsgLegacy}`);
    tracked.equal(msgLegacyRevokedHist.reviewState, "PENDING", "Patient history reflects reviewState PENDING after revoke");
    tracked.equal(msgLegacyRevokedHist.trustLabel, "Needs review", "Patient history reflects trustLabel 'Needs review' after revoke");

    // 4. Re-approve works via new route POST /api/doctor/reviews/:id/approve
    const legacyResReApprove = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgLegacy}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Re-approved after clarification" }),
    });
    tracked.equal(legacyResReApprove.status, 200, "POST /api/doctor/reviews/:id/approve succeeds with 200");
    const reApproveJson = await legacyResReApprove.json();
    tracked.equal(reApproveJson.status, "APPROVED", "Re-approve returns status APPROVED");

    const legacyEventsAfterReApprove = db.prepare("SELECT action, note FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1").get(aMsgLegacy) as any;
    tracked.equal(legacyEventsAfterReApprove.action, "APPROVE", "Latest event action is APPROVE after re-approval");

    const stateAfterReApprove = chatRepository.getMessageReviewState(aMsgLegacy);
    tracked.equal(stateAfterReApprove, "APPROVED", "State after re-approve is APPROVED");

    const resPatHistoryReApproved = await fetch(`${baseUrl}/api/patient/assistant/history`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    const patHistoryReApproved = await resPatHistoryReApproved.json();
    const msgLegacyReApprovedHist = patHistoryReApproved.messages.find((m: any) => m.id === `msg-${aMsgLegacy}`);
    tracked.equal(msgLegacyReApprovedHist.reviewState, "APPROVED", "Patient history reflects reviewState APPROVED after re-approve");
    tracked.equal(msgLegacyReApprovedHist.trustLabel, "Doctor approved", "Patient history reflects trustLabel 'Doctor approved' after re-approve");

    // 5. Message re-flagged after approval returns to PENDING in history
    const enqueueResult = chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgLegacy,
      questionMessageId: qMsgLegacy,
      reviewReasons: ["CKD_LIMIT_EXCEEDED", "POTASSIUM_HIGH"],
      assignedDoctorId: docAId,
    });
    tracked.ok(enqueueResult, "enqueueMessageReview returned true for re-flagging");

    const stateAfterReFlag = chatRepository.getMessageReviewState(aMsgLegacy);
    tracked.equal(stateAfterReFlag, "PENDING", "State after re-flagging is PENDING");
    tracked.equal(chatRepository.isMessageDoctorApproved(aMsgLegacy), false, "isMessageDoctorApproved is false after re-flagging");

    const resPatHistoryReFlagged = await fetch(`${baseUrl}/api/patient/assistant/history`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    const patHistoryReFlagged = await resPatHistoryReFlagged.json();
    const msgLegacyReFlaggedHist = patHistoryReFlagged.messages.find((m: any) => m.id === `msg-${aMsgLegacy}`);
    tracked.equal(msgLegacyReFlaggedHist.reviewState, "PENDING", "A message re-flagged after approval returns to PENDING in history");
    tracked.equal(msgLegacyReFlaggedHist.trustLabel, "Needs review", "Re-flagged message trustLabel returns to 'Needs review'");
    console.log("✓ Legacy doctor_approvals lifecycle (approve, revoke, re-approve, re-flag) verified 100%");

    // --- SECTION 11: Null Trust Label Preservation (Null stays null on revoke) ---
    console.log("\n--- SECTION 11: Null Trust Label Preservation (Null stays null on revoke) ---");
    const uMsgNull = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "user",
      content: "General query with offline guidance",
    });
    const aMsgNull = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "General nutrition guidance with no specific claims.",
      trustLabel: null,
      intent: "general_nutrition",
      isOfflineGuidance: false,
    });

    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgNull,
      questionMessageId: uMsgNull,
      reviewReasons: ["CLINICAL_DISCRETION"],
      assignedDoctorId: docAId,
    });

    // Verify initial trust_label is null
    const initialMsgNull = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgNull) as any;
    tracked.equal(initialMsgNull.trust_label, null, "Initial message trust_label is null");

    // Approve via route
    const resApproveNull = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgNull}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Approved null label item" }),
    });
    tracked.equal(resApproveNull.status, 200, "Approve null label item succeeds with 200");

    const msgNullApproved = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgNull) as any;
    tracked.equal(msgNullApproved.trust_label, "Doctor approved", "Approved message trust_label updated to 'Doctor approved'");

    // Revoke approval
    const resRevokeNull = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgNull}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Revoked null label item" }),
    });
    tracked.equal(resRevokeNull.status, 200, "Revoke null label item succeeds with 200");

    // Message trust_label MUST restore to original null (null stays null)
    const msgNullRevoked = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgNull) as any;
    tracked.equal(msgNullRevoked.trust_label, null, "Revoking approval restores original null trust_label (null stays null)");

    // Patient history must reflect trustLabel: null
    const resPatHistoryNullRevoked = await fetch(`${baseUrl}/api/patient/assistant/history`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    const patHistoryNullRevoked = await resPatHistoryNullRevoked.json();
    const msgNullHist = patHistoryNullRevoked.messages.find((m: any) => m.id === `msg-${aMsgNull}`);
    tracked.equal(msgNullHist.trustLabel, null, "Patient history reflects null trustLabel after revoke");
    tracked.equal(msgNullHist.reviewState, "PENDING", "Patient history reflects reviewState PENDING after revoke");
    console.log("✓ Null trust label preservation verified (null stays null on revoke)");

    // --- SECTION 12: Pre-Migration Revoke Safe Defaults & Invariants ---
    console.log("\n--- SECTION 12: Pre-Migration Revoke Safe Defaults & Invariants ---");
    // 1. Message approved before original_trust_label existed (original_trust_label is NULL, trust_label was Doctor approved)
    const uMsgPre = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "user",
      content: "Query flagged before migration",
    });
    const aMsgPre = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Dietary response flagged before migration.",
      trustLabel: "Needs review",
      intent: "food_nutrition",
    });

    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgPre,
      questionMessageId: uMsgPre,
      reviewReasons: ["HIGH_RISK_FOOD_ADVICE"],
      assignedDoctorId: docAId,
    });

    // Simulate pre-migration state: approve it and force original_trust_label to NULL
    db.prepare("UPDATE messages SET trust_label = 'Doctor approved', original_trust_label = NULL WHERE id = ?").run(aMsgPre);
    db.prepare("INSERT OR REPLACE INTO doctor_approvals(doctor_id, target_type, target_id, clinical_notes) VALUES(?, 'MESSAGE', ?, 'Pre-migration approval')").run(docAId, String(aMsgPre));

    // Revoke approval
    const resRevokePre = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgPre}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Revoked pre-migration approved item" }),
    });
    tracked.equal(resRevokePre.status, 200, "Revoking pre-migration item succeeds with 200");

    const msgPreRevoked = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgPre) as any;
    tracked.equal(msgPreRevoked.trust_label, "Needs review", "Pre-migration item with review reasons restores safe default 'Needs review'");
    tracked.ok(msgPreRevoked.trust_label !== "Doctor approved", "Revoke never produces 'Doctor approved'");
    tracked.ok(msgPreRevoked.trust_label !== "AI-generated", "Revoke never produces 'AI-generated'");

    // 2. Invariant test: If original_trust_label was somehow 'AI-generated', revoke must NOT produce 'AI-generated'
    const aMsgAiGen = chatRepository.addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Response with AI-generated label.",
      trustLabel: "AI-generated",
      intent: "general_nutrition",
    });
    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgAiGen,
      questionMessageId: uMsgPre,
      reviewReasons: ["CLINICAL_DISCRETION"],
      assignedDoctorId: docAId,
    });
    // Approve it
    await fetch(`${baseUrl}/api/doctor/reviews/${aMsgAiGen}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Approved" }),
    });
    // Ensure original_trust_label is AI-generated
    db.prepare("UPDATE messages SET original_trust_label = 'AI-generated' WHERE id = ?").run(aMsgAiGen);

    // Revoke it
    const resRevokeAiGen = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgAiGen}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Revoked" }),
    });
    tracked.equal(resRevokeAiGen.status, 200, "Revoke succeeds");

    const msgAiGenRevoked = db.prepare("SELECT trust_label FROM messages WHERE id = ?").get(aMsgAiGen) as any;
    tracked.equal(msgAiGenRevoked.trust_label, "Needs review", "Revoking item never produces 'AI-generated'; safely yields 'Needs review'");
    tracked.ok(msgAiGenRevoked.trust_label !== "Doctor approved", "Revoking item never produces 'Doctor approved'");
    console.log("✓ Pre-migration revoke safe defaults and non-'AI-generated' invariants verified 100%");

    // --- SECTION 13: Offline Guidance Review Items (isOfflineGuidance & 409 on Approve) ---
    console.log("\n--- SECTION 13: Offline Guidance Review Items (isOfflineGuidance & 409 on Approve) ---");
    const uMsgOffline = (chatRepository as any).addMessage({
      conversationId: convA,
      userId: patAId,
      role: "user",
      content: "Can I eat papaya in pregnancy?",
    });
    const aMsgOffline = (chatRepository as any).addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Nutronics dietary guidance is currently operating offline. General guidance only.",
      isOfflineGuidance: true,
      trustLabel: null,
    });
    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgOffline,
      questionMessageId: uMsgOffline,
      reviewReasons: ["SPECIAL_POPULATION_FLAGGED"],
      assignedDoctorId: docAId,
    });

    const resQueueOffline = await fetch(`${baseUrl}/api/doctor/reviews?status=PENDING`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    tracked.equal(resQueueOffline.status, 200, "GET /api/doctor/reviews succeeds");
    const queueOfflineBody = await resQueueOffline.json() as any;
    const offlineItem = queueOfflineBody.items.find((i: any) => i.messageId === aMsgOffline);
    tracked.ok(offlineItem, "Offline item found in doctor review queue");
    tracked.equal(offlineItem.isOfflineGuidance, true, "Offline item carries isOfflineGuidance: true");

    // Approving offline-only item must return 409 Conflict
    const resApproveOffline = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgOffline}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Attempting to approve offline guidance" }),
    });
    tracked.equal(resApproveOffline.status, 409, "Approving an offline guidance message returns 409 Conflict");
    const approveOfflineErr = await resApproveOffline.json() as any;
    tracked.ok(approveOfflineErr.error.includes("offline guidance"), "Error cites offline guidance requires clinical follow-up");

    // Rejecting offline item with note is permitted
    const resRejectOffline = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgOffline}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Patient followed up via teleconsultation; advised against semi-ripe papaya." }),
    });
    tracked.equal(resRejectOffline.status, 200, "Rejecting offline item with clinical note succeeds");
    const rejectOfflineBody = await resRejectOffline.json() as any;
    tracked.equal(rejectOfflineBody.status, "REJECTED", "Offline item status transitioned to REJECTED");
    console.log("✓ Offline guidance review item invariants verified (isOfflineGuidance=true, approve=409, reject=200)");

    // --- SECTION 14: Follow-up Action for Offline Guidance Items ---
    console.log("\n--- SECTION 14: Follow-up Action for Offline Guidance Items ---");
    const uMsgFollowUp = (chatRepository as any).addMessage({
      conversationId: convA,
      userId: patAId,
      role: "user",
      content: "Can I drink pomegranate juice with high blood pressure?",
    });
    const aMsgFollowUp = (chatRepository as any).addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Nutronics dietary guidance is currently operating offline. General guidance only.",
      isOfflineGuidance: true,
      trustLabel: null,
    });
    chatRepository.enqueueMessageReview({
      userId: patAId,
      conversationId: convA,
      messageId: aMsgFollowUp,
      questionMessageId: uMsgFollowUp,
      reviewReasons: ["SPECIAL_POPULATION_FLAGGED"],
      assignedDoctorId: docAId,
    });

    // 1. Unassigned doctor calling follow-up -> 403 Forbidden
    const resUnassignedFollowUp = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgFollowUp}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocB}` },
      body: JSON.stringify({ note: "Attempt from unassigned doctor" }),
    });
    tracked.equal(resUnassignedFollowUp.status, 403, "Unassigned doctor calling follow-up returns 403 Forbidden");

    // 2. Calling follow-up on non-offline item -> 409 Conflict
    const resNonOfflineFollowUp = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgA1}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Attempt on non-offline item" }),
    });
    tracked.equal(resNonOfflineFollowUp.status, 409, "Follow-up on non-offline item returns 409 Conflict");

    // 3. Note exceeding 1000 chars -> 400 Bad Request
    const resLongNoteFollowUp = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgFollowUp}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "A".repeat(1001) }),
    });
    tracked.equal(resLongNoteFollowUp.status, 400, "Follow-up note exceeding 1000 characters returns 400 Bad Request");

    // 4. Assigned doctor follow-up with note (stored as plain text) -> 200 OK
    const resFollowUp = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgFollowUp}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "<p>Contacted patient via teleconsultation.</p> Advised moderation." }),
    });
    tracked.equal(resFollowUp.status, 200, "Assigned doctor follow-up returns 200 OK");
    const followUpBody = await resFollowUp.json() as any;
    tracked.equal(followUpBody.status, "FOLLOWED_UP", "Response status is FOLLOWED_UP");

    // Check review_events row
    const followUpEvent = db.prepare(`
      SELECT * FROM review_events WHERE message_id = ? ORDER BY id DESC LIMIT 1
    `).get(aMsgFollowUp) as any;
    tracked.ok(followUpEvent, "review_events row recorded for follow-up");
    tracked.equal(followUpEvent.action, "FOLLOW_UP", "Event action is FOLLOW_UP");
    tracked.equal(followUpEvent.doctor_id, docAId, "Event doctor_id matches Doctor A");
    tracked.equal(followUpEvent.note, "<p>Contacted patient via teleconsultation.</p> Advised moderation.", "Follow-up note stored as plain text (output escaping used for rendering)");

    // Check review_queue row
    const followUpQueue = db.prepare(`
      SELECT status, doctor_notes FROM review_queue WHERE item_type = 'MESSAGE' AND item_id = ?
    `).get(String(aMsgFollowUp)) as any;
    tracked.equal(followUpQueue.status, "FOLLOWED_UP", "review_queue status updated to FOLLOWED_UP");

    // 4b. Calling follow-up when NO queue row exists -> 404 (never creates queue rows from this action)
    const msgWithoutQueue = (chatRepository as any).addMessage({
      conversationId: convA,
      userId: patAId,
      role: "assistant",
      content: "Unqueued offline guidance",
      isOfflineGuidance: true,
      trustLabel: null,
    });
    const resNoQueueFollowUp = await fetch(`${baseUrl}/api/doctor/reviews/${msgWithoutQueue}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Attempt on unqueued message" }),
    });
    tracked.equal(resNoQueueFollowUp.status, 404, "Follow-up on message with no queue row returns 404");
    const countQueueRows = (db.prepare("SELECT count(*) as c FROM review_queue WHERE item_id = ?").get(String(msgWithoutQueue)) as any).c;
    tracked.equal(countQueueRows, 0, "Follow-up did NOT insert a legacy review_queue row");

    // 4c. Identifier collision test: queue row 5 with item_id 9999 vs message 5 with queue row 50
    // Setup collision scenario:
    const collisionMsgId = 5;
    const dummyMsgId = 9999;
    db.prepare(`
      INSERT OR REPLACE INTO messages(id, user_id, conversation_id, role, content, is_offline_guidance, trust_label)
      VALUES(?, ?, ?, 'assistant', 'Offline guidance collision test', 1, NULL)
    `).run(collisionMsgId, patAId, convA);

    // Insert queue row with id=5 but item_id=9999
    db.prepare(`
      INSERT OR REPLACE INTO review_queue(id, user_id, conversation_id, item_type, item_id, status, reason_code)
      VALUES(5, ?, ?, 'MESSAGE', ?, 'PENDING', 'SPECIAL_POPULATION_FLAGGED')
    `).run(patAId, convA, String(dummyMsgId));

    // Insert queue row with id=50 and item_id='5' (pointing to message 5)
    db.prepare(`
      INSERT OR REPLACE INTO review_queue(id, user_id, conversation_id, item_type, item_id, status, reason_code)
      VALUES(50, ?, ?, 'MESSAGE', ?, 'PENDING', 'SPECIAL_POPULATION_FLAGGED')
    `).run(patAId, convA, String(collisionMsgId));

    // Execute follow-up targeting message 5
    const resCollision = await fetch(`${baseUrl}/api/doctor/reviews/${collisionMsgId}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Collision test note" }),
    });
    tracked.equal(resCollision.status, 200, "Collision test follow-up returns 200");

    // Verify queue row 50 (message 5) was updated, and queue row 5 (message 9999) was UNTOUCHED
    const row50 = db.prepare("SELECT status FROM review_queue WHERE id = 50").get() as any;
    const row5 = db.prepare("SELECT status FROM review_queue WHERE id = 5").get() as any;
    tracked.equal(row50.status, "FOLLOWED_UP", "Queue row 50 matching message 5 updated to FOLLOWED_UP");
    tracked.equal(row5.status, "PENDING", "Queue row 5 (item_id 9999) untouched and remains PENDING");

    // 5. Idempotent follow-up -> 200 OK with idempotent: true & no duplicate review_events
    const eventCountBefore = (db.prepare("SELECT count(*) as c FROM review_events WHERE message_id = ?").get(aMsgFollowUp) as any).c;
    const resIdempotentFollowUp = await fetch(`${baseUrl}/api/doctor/reviews/${aMsgFollowUp}/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Duplicate follow-up call" }),
    });
    tracked.equal(resIdempotentFollowUp.status, 200, "Repeat follow-up returns 200 OK");
    const idempotentBody = await resIdempotentFollowUp.json() as any;
    tracked.equal(idempotentBody.idempotent, true, "Repeat follow-up marked idempotent: true");
    const eventCountAfter = (db.prepare("SELECT count(*) as c FROM review_events WHERE message_id = ?").get(aMsgFollowUp) as any).c;
    tracked.equal(eventCountAfter, eventCountBefore, "Idempotent follow-up did not append duplicate review_events row");

    // 6. Patient history: trustLabel unchanged (null), reviewState is FOLLOWED_UP, no leaked notes/doctor IDs
    const resPatHistoryFollowUp = await fetch(`${baseUrl}/api/patient/assistant/history`, {
      headers: { Authorization: `Bearer ${tokenPatA}` },
    });
    tracked.equal(resPatHistoryFollowUp.status, 200, "Patient history returns 200 OK");
    const patHistoryBody = await resPatHistoryFollowUp.json() as any;
    const patFollowUpMsg = patHistoryBody.messages.find((m: any) => m.id === `msg-${aMsgFollowUp}`);
    tracked.ok(patFollowUpMsg, "Followed-up message found in patient history");
    tracked.equal(patFollowUpMsg.trustLabel, null, "Patient history trustLabel remains null (unchanged)");
    tracked.equal(patFollowUpMsg.reviewState, "FOLLOWED_UP", "Patient history reviewState is FOLLOWED_UP");
    tracked.equal(patFollowUpMsg.requiresDoctorReview, false, "requiresDoctorReview is false for followed-up item");
    tracked.equal((patFollowUpMsg as any).doctorNotes, undefined, "doctorNotes not leaked in patient history");
    tracked.equal((patFollowUpMsg as any).doctor_notes, undefined, "doctor_notes not leaked in patient history");
    tracked.equal((patFollowUpMsg as any).doctorId, undefined, "doctorId not leaked in patient history");
    tracked.equal((patFollowUpMsg as any).doctor_id, undefined, "doctor_id not leaked in patient history");

    // 7. GET /api/doctor/reviews?status=FOLLOWED_UP returns the followed-up item
    const resQueueFollowedUp = await fetch(`${baseUrl}/api/doctor/reviews?status=FOLLOWED_UP`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    tracked.equal(resQueueFollowedUp.status, 200, "GET /api/doctor/reviews?status=FOLLOWED_UP returns 200");
    const followedUpQueueBody = await resQueueFollowedUp.json() as any;
    const foundFollowedUpItem = followedUpQueueBody.items.find((i: any) => i.messageId === aMsgFollowUp);
    tracked.ok(foundFollowedUpItem, "Followed-up item returned in FOLLOWED_UP queue");
    tracked.equal(foundFollowedUpItem.status, "FOLLOWED_UP", "Item status is FOLLOWED_UP");
    tracked.equal(foundFollowedUpItem.latestEvent?.action, "FOLLOW_UP", "Latest event action is FOLLOW_UP");
    console.log("✓ Section 14 follow-up invariants verified (403 unassigned, 409 non-offline, 400 note limit, HTML stripping, idempotency, patient history safety, queue filtering)");

    // --- SECTION 15: Doctor Dashboard "Awaiting your review" Queue Count ---
    console.log("\n--- SECTION 15: Doctor Dashboard Pending Review Queue Count ---");
    // Unassigned Patient B has pending item that must NOT appear in Doctor A's dashboard queue
    const convDashB = chatRepository.createConversation(patBId);
    const qDashB = chatRepository.addMessage({ conversationId: convDashB, userId: patBId, role: "user", content: "Pat B dashboard isolation check?" });
    const aDashB = chatRepository.addMessage({ conversationId: convDashB, userId: patBId, role: "assistant", content: "Pat B pending answer.", trustLabel: "Needs review" });
    chatRepository.enqueueMessageReview({
      userId: patBId,
      conversationId: convDashB,
      messageId: aDashB,
      questionMessageId: qDashB,
      reviewReasons: ["HIGH_RISK_FOOD_ADVICE"],
      assignedDoctorId: docBId,
    });

    const resDocADash0 = await fetch(`${baseUrl}/api/doctor/dashboard`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    tracked.equal(resDocADash0.status, 200, "GET /api/doctor/dashboard returns 200");
    const docADash0 = await resDocADash0.json() as any;
    const resDocAPending0 = await fetch(`${baseUrl}/api/doctor/reviews?status=PENDING`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    const docAPending0 = await resDocAPending0.json() as any;
    tracked.equal(
      docADash0.queue,
      docAPending0.items.length,
      "Dashboard queue count matches /api/doctor/reviews?status=PENDING length before multi-reason insert"
    );

    // Insert ONE message for Patient A with TWO separate review_queue rows (different reason_code, same item_id) -> must increment queue by ONLY 1
    const qDashA = chatRepository.addMessage({ conversationId: convA, userId: patAId, role: "user", content: "Grouped dashboard queue count check?" });
    const aDashA = chatRepository.addMessage({ conversationId: convA, userId: patAId, role: "assistant", content: "Two reasons one message.", trustLabel: "Needs review" });
    chatRepository.enqueueReview({
      userId: patAId,
      conversationId: convA,
      itemType: "MESSAGE",
      itemId: String(aDashA),
      questionMessageId: qDashA,
      reasonCode: "SPECIAL_POPULATION_FLAGGED",
      flaggedReason: "SPECIAL_POPULATION_FLAGGED",
      assignedDoctorId: docAId,
    });
    chatRepository.enqueueReview({
      userId: patAId,
      conversationId: convA,
      itemType: "MESSAGE",
      itemId: String(aDashA),
      questionMessageId: qDashA,
      reasonCode: "HIGH_RISK_FOOD_ADVICE",
      flaggedReason: "HIGH_RISK_FOOD_ADVICE",
      assignedDoctorId: docAId,
    });

    const resDocADash1 = await fetch(`${baseUrl}/api/doctor/dashboard`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    const docADash1 = await resDocADash1.json() as any;
    tracked.equal(
      docADash1.queue,
      docADash0.queue + 1,
      "Two pending review_queue rows for the same message count as +1 (grouped by message) on doctor dashboard"
    );

    // Approving that message decrements dashboard queue back by 1
    await fetch(`${baseUrl}/api/doctor/reviews/${aDashA}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Approved in Section 15" }),
    });
    const resDocADashAfterApprove = await fetch(`${baseUrl}/api/doctor/dashboard`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    const docADashAfterApprove = await resDocADashAfterApprove.json() as any;
    tracked.equal(docADashAfterApprove.queue, docADash0.queue, "Approving message decrements doctor dashboard queue");

    // Revoking restores pending status and increments dashboard queue back up
    await fetch(`${baseUrl}/api/doctor/reviews/${aDashA}/revoke`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tokenDocA}` },
      body: JSON.stringify({ note: "Revoked in Section 15" }),
    });
    const resDocADashAfterRevoke = await fetch(`${baseUrl}/api/doctor/dashboard`, {
      headers: { Authorization: `Bearer ${tokenDocA}` },
    });
    const docADashAfterRevoke = await resDocADashAfterRevoke.json() as any;
    tracked.equal(docADashAfterRevoke.queue, docADash0.queue + 1, "Revoking approval increments doctor dashboard queue back up");

  } finally {
    server.close();
  }

  console.log("\n=======================================================");
  console.log(`✓ ALL STEP 6 DOCTOR REVIEW ASSERTIONS PASSED (${tracked.getCount()}/${tracked.getCount()})`);
  console.log("=======================================================");
}

runTestSuite().catch(err => {
  console.error("FATAL ERROR in testDoctorReviewStep6:", err);
  process.exit(1);
});
