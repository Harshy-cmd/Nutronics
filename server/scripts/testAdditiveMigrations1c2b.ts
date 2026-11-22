import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

console.log("=== RUNNING CHECKPOINT 1C-II-B ADDITIVE MIGRATION TEST ===");

const serverDir = path.resolve(import.meta.dirname, "..");
const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");
const backup1aPath = path.resolve(serverDir, "data/backup_stage1a.sqlite");

// Helper to inspect table columns
function getTableColumns(db: DatabaseSync, table: string) {
  return db.prepare(`PRAGMA table_info(${table})`).all() as {
    cid: number;
    name: string;
    type: string;
    notnull: number;
    dflt_value: any;
    pk: number;
  }[];
}

// Helper to inspect indexes
function getTableIndexes(db: DatabaseSync, table: string) {
  return db.prepare(`PRAGMA index_list(${table})`).all() as {
    seq: number;
    name: string;
    unique: number;
    origin: string;
    partial: number;
  }[];
}

function testMigrationOnDb(dbName: string, prepareSourceDb: (destPath: string) => void, runAdditiveMigrations: (db: DatabaseSync) => void) {
  console.log(`\n=======================================================`);
  console.log(`TESTING MIGRATION ON: ${dbName}`);
  console.log(`=======================================================`);

  const scratchPath = path.join(os.tmpdir(), `nutronics_test_migration_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.sqlite`);
  prepareSourceDb(scratchPath);

  const testDb = new DatabaseSync(scratchPath);

  console.log(`\n--- BEFORE MIGRATION: review_queue PRAGMA ---`);
  console.table(getTableColumns(testDb, "review_queue"));

  console.log(`\n--- BEFORE MIGRATION: messages PRAGMA ---`);
  console.table(getTableColumns(testDb, "messages"));

  // Run 1: Apply migrations
  runAdditiveMigrations(testDb);

  console.log(`\n--- AFTER MIGRATION RUN 1: review_queue PRAGMA ---`);
  const reviewQueueColsAfter1 = getTableColumns(testDb, "review_queue");
  console.table(reviewQueueColsAfter1);

  console.log(`\n--- AFTER MIGRATION RUN 1: messages PRAGMA ---`);
  const messagesColsAfter1 = getTableColumns(testDb, "messages");
  console.table(messagesColsAfter1);

  console.log(`\n--- AFTER MIGRATION RUN 1: review_queue INDEXES ---`);
  const reviewQueueIndexes = getTableIndexes(testDb, "review_queue");
  console.table(reviewQueueIndexes);

  // Assertions after run 1
  const rqColNames1 = reviewQueueColsAfter1.map((c) => c.name);
  assert(rqColNames1.includes("conversation_id"), "review_queue must contain conversation_id");
  assert(rqColNames1.includes("reason_code"), "review_queue must contain reason_code");
  assert(rqColNames1.includes("assigned_doctor_id"), "review_queue must contain assigned_doctor_id");

  const msgColNames1 = messagesColsAfter1.map((c) => c.name);
  assert(msgColNames1.includes("reply_kind"), "messages must contain reply_kind");

  const dedupIndex = reviewQueueIndexes.find((idx) => idx.name === "idx_review_queue_pending_dedup");
  assert(dedupIndex !== undefined, "Partial unique index idx_review_queue_pending_dedup must exist");
  assert.equal(dedupIndex.unique, 1, "idx_review_queue_pending_dedup must be UNIQUE");
  assert.equal(dedupIndex.partial, 1, "idx_review_queue_pending_dedup must be PARTIAL");

  const indexCols = (testDb.prepare("PRAGMA index_info(idx_review_queue_pending_dedup)").all() as { name: string }[]).map(c => c.name);
  assert(indexCols.includes("item_id"), "idx_review_queue_pending_dedup must include item_id");
  assert(indexCols.includes("reason_code"), "idx_review_queue_pending_dedup must include reason_code");
  assert(indexCols.includes("conversation_id"), "idx_review_queue_pending_dedup must include conversation_id");
  assert(indexCols.includes("user_id"), "idx_review_queue_pending_dedup must include user_id");

  // Run 2: Test Idempotency
  console.log(`\n--- RUNNING MIGRATION RUN 2 (IDEMPOTENCY CHECK) ---`);
  runAdditiveMigrations(testDb);

  const reviewQueueColsAfter2 = getTableColumns(testDb, "review_queue");
  const messagesColsAfter2 = getTableColumns(testDb, "messages");
  assert.equal(reviewQueueColsAfter2.length, reviewQueueColsAfter1.length, "Run 2 must not duplicate columns in review_queue");
  assert.equal(messagesColsAfter2.length, messagesColsAfter1.length, "Run 2 must not duplicate columns in messages");
  console.log(`✓ Migration is 100% idempotent on ${dbName}`);

  // Test Partial Index Deduplication Behavior
  console.log(`\n--- TESTING PARTIAL INDEX DEDUPLICATION ON: ${dbName} ---`);
  const existingUserId = (testDb.prepare("SELECT id FROM users LIMIT 1").get() as any)?.id;
  const testUserId = existingUserId || "test-user-mig";
  if (!existingUserId) {
    const userCols = (testDb.prepare("PRAGMA table_info(users)").all() as any[]).map(c => c.name);
    if (userCols.includes("password_hash")) {
      testDb.prepare("INSERT OR IGNORE INTO users(id, email, name, password_hash) VALUES ('test-user-mig', 'mig@example.com', 'Mig Test', 'hash')").run();
    } else if (userCols.includes("password")) {
      testDb.prepare("INSERT OR IGNORE INTO users(id, email, name, password) VALUES ('test-user-mig', 'mig@example.com', 'Mig Test', 'hash')").run();
    } else {
      testDb.prepare("INSERT OR IGNORE INTO users(id, email, name) VALUES ('test-user-mig', 'mig@example.com', 'Mig Test')").run();
    }
  }

  // Insert first pending item
  testDb.prepare(`
    INSERT INTO review_queue (user_id, conversation_id, item_type, item_id, reason_code, status)
    VALUES (?, 'conv-123', 'MESSAGE', 'msg-1', 'CLINICAL_THRESHOLD_EXCEEDED', 'PENDING');
  `).run(testUserId);

  // Insert identical pending item (same message msg-1 enqueued twice) -> should be ignored (changes === 0)
  const dedupInsert = testDb.prepare(`
    INSERT OR IGNORE INTO review_queue (user_id, conversation_id, item_type, item_id, reason_code, status)
    VALUES (?, 'conv-123', 'MESSAGE', 'msg-1', 'CLINICAL_THRESHOLD_EXCEEDED', 'PENDING');
  `).run(testUserId);
  assert.equal(dedupInsert.changes, 0, "The same message enqueued twice produces one row (deduplicated)");

  // Insert second flagged message (msg-2) with SAME reason in SAME conversation -> should produce second row (changes === 1)
  const secondMsgSameReason = testDb.prepare(`
    INSERT OR IGNORE INTO review_queue (user_id, conversation_id, item_type, item_id, reason_code, status)
    VALUES (?, 'conv-123', 'MESSAGE', 'msg-2', 'CLINICAL_THRESHOLD_EXCEEDED', 'PENDING');
  `).run(testUserId);
  assert.equal(secondMsgSameReason.changes, 1, "Two flagged messages in one conversation with same reason produce two rows");

  // Insert different reason_code in same conversation -> should succeed (changes === 1)
  const diffReasonInsert = testDb.prepare(`
    INSERT OR IGNORE INTO review_queue (user_id, conversation_id, item_type, item_id, reason_code, status)
    VALUES (?, 'conv-123', 'MESSAGE', 'msg-3', 'ALLERGEN_INTERCEPTION', 'PENDING');
  `).run(testUserId);
  assert.equal(diffReasonInsert.changes, 1, "Different reason_code in same conversation must be inserted");

  // Legacy rows with NULL conversation_id should coexist without collision
  testDb.prepare(`
    INSERT INTO review_queue (user_id, conversation_id, item_type, item_id, reason_code, status)
    VALUES (?, NULL, 'CHAT', '1', 'LEGACY', 'PENDING');
  `).run(testUserId);
  const legacy2 = testDb.prepare(`
    INSERT INTO review_queue (user_id, conversation_id, item_type, item_id, reason_code, status)
    VALUES (?, NULL, 'CHAT', '2', 'LEGACY', 'PENDING');
  `).run(testUserId);
  assert(legacy2.changes === 1, "Legacy rows with NULL conversation_id must coexist without collision");
  console.log(`✓ Partial unique index deduplication & SQLite NULL semantics verified on ${dbName}`);

  testDb.close();
  try { fs.unlinkSync(scratchPath); } catch {}
}

async function main() {
  // Set scratch path for schema import
  const tempScratch = path.join(os.tmpdir(), `nutronics_schema_init_${Date.now()}.sqlite`);
  process.env.DATABASE_PATH = tempScratch;
  const { runAdditiveMigrations1c2b } = await import("../src/db/schema.js");

  // DB 1: Fresh Database (created with baseline tables pre-migration)
  testMigrationOnDb(
    "Fresh Scratch DB",
    (destPath) => {
      const freshDb = new DatabaseSync(destPath);
      freshDb.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'PATIENT',
          active INTEGER NOT NULL DEFAULT 1
        );
        CREATE TABLE IF NOT EXISTS review_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          item_type TEXT NOT NULL,
          item_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          reason TEXT DEFAULT NULL,
          doctor_notes TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          resolved_at TEXT DEFAULT NULL,
          FOREIGN KEY(user_id) REFERENCES users(id)
        );
        CREATE TABLE IF NOT EXISTS messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          intent TEXT DEFAULT NULL,
          trust_label TEXT DEFAULT NULL,
          is_offline_guidance INTEGER NOT NULL DEFAULT 0,
          related_plan_id TEXT DEFAULT NULL,
          escalation_status TEXT NOT NULL DEFAULT 'NONE',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);
      freshDb.close();
    },
    runAdditiveMigrations1c2b
  );

  // DB 2: Pre-1a Backup Copy (backup_stage1a.sqlite)
  testMigrationOnDb(
    "Pre-1a Backup (backup_stage1a.sqlite)",
    (destPath) => {
      const srcDb = new DatabaseSync(backup1aPath, { readOnly: true });
      const sanitized = destPath.replace(/'/g, "''");
      srcDb.exec(`VACUUM INTO '${sanitized}'`);
      srcDb.close();
    },
    runAdditiveMigrations1c2b
  );

  // DB 3: Current Dev Database Copy (nutronics.sqlite)
  testMigrationOnDb(
    "Current Dev DB Copy (nutronics.sqlite)",
    (destPath) => {
      const srcDb = new DatabaseSync(devDbPath, { readOnly: true });
      const sanitized = destPath.replace(/'/g, "''");
      srcDb.exec(`VACUUM INTO '${sanitized}'`);
      srcDb.close();
    },
    runAdditiveMigrations1c2b
  );

  // DB 4: Scratch DB that already has the OLD index (without item_id) and existing rows
  testMigrationOnDb(
    "Scratch DB with Old Index & Existing Rows",
    (destPath) => {
      const oldIndexDb = new DatabaseSync(destPath);
      oldIndexDb.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          email TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          name TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'PATIENT',
          active INTEGER NOT NULL DEFAULT 1
        );
        INSERT INTO users(id, email, password_hash, name) VALUES ('user-pre-mig', 'pre@example.com', 'hash', 'Pre User');
        CREATE TABLE IF NOT EXISTS review_queue (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          item_type TEXT NOT NULL,
          item_id TEXT NOT NULL,
          user_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING',
          reason TEXT DEFAULT NULL,
          doctor_notes TEXT DEFAULT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          resolved_at TEXT DEFAULT NULL,
          conversation_id TEXT DEFAULT NULL,
          reason_code TEXT NOT NULL DEFAULT 'LEGACY',
          assigned_doctor_id TEXT DEFAULT NULL,
          FOREIGN KEY(user_id) REFERENCES users(id)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_review_queue_pending_dedup
        ON review_queue(user_id, conversation_id, reason_code)
        WHERE status = 'PENDING';

        INSERT INTO review_queue(user_id, conversation_id, item_type, item_id, reason_code, status)
        VALUES ('user-pre-mig', 'conv-pre', 'MESSAGE', 'msg-old-1', 'SPECIAL_POPULATION_FLAGGED', 'PENDING');
      `);
      oldIndexDb.close();
    },
    runAdditiveMigrations1c2b
  );

  try { fs.unlinkSync(tempScratch); } catch {}

  console.log("\n=======================================================");
  console.log("✓ ALL FOUR SCRATCH DATABASE MIGRATIONS PASSED (100%)");
  console.log("=======================================================");
}

main().catch((err) => {
  console.error("Migration test failed:", err);
  process.exit(1);
});
