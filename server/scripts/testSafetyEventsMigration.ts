import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

console.log("=== TEST SAFETY EVENTS TABLE MIGRATION (TRANSACTION WRAPPED) ===");

const scratchDbPath = path.join(os.tmpdir(), `test_safety_events_migration_${Date.now()}.sqlite`);
console.log(`[SCRATCH DB] Path: ${scratchDbPath}`);

const db = new DatabaseSync(scratchDbPath);

try {
  db.exec("PRAGMA foreign_keys = ON;");

  // 1. Create users table
  db.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'PATIENT'
    );
    INSERT INTO users (id, email, name, role) VALUES ('user-1', 'test@example.com', 'Test User', 'PATIENT');
  `);

  // 2. Create legacy safety_events table with trigger_text
  db.exec(`
    CREATE TABLE safety_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      language TEXT NOT NULL,
      rule_id TEXT,
      trigger_text TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id)
    );
    INSERT INTO safety_events (user_id, event_type, language, rule_id, trigger_text)
    VALUES ('user-1', 'SEVERE_HYPOGLYCEMIA', 'en', 'HYPO_01', 'blood sugar 40');
    INSERT INTO safety_events (user_id, event_type, language, rule_id, trigger_text)
    VALUES ('user-1', 'CHEST_PAIN', 'en', NULL, 'crushing chest pain');
  `);

  const initialCols = (db.prepare("PRAGMA table_info(safety_events)").all() as { name: string }[]).map(c => c.name);
  assert(initialCols.includes("trigger_text"), "Legacy table must have trigger_text");
  console.log(`✓ Legacy table verified with columns: ${initialCols.join(", ")}`);

  // 3. Execute migration wrapped in transaction
  const safetyCols = (db.prepare("PRAGMA table_info(safety_events)").all() as { name: string }[]).map(c => c.name);
  if (safetyCols.includes("trigger_phrase") || safetyCols.includes("trigger_text")) {
    db.exec(`
      BEGIN TRANSACTION;
      CREATE TABLE IF NOT EXISTS safety_events_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        language TEXT NOT NULL,
        rule_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id)
      );
      INSERT INTO safety_events_v2 SELECT id, user_id, event_type, language, COALESCE(rule_id, 'UNKNOWN'), created_at FROM safety_events;
      DROP TABLE safety_events;
      ALTER TABLE safety_events_v2 RENAME TO safety_events;
      COMMIT;
    `);
  }

  // 4. Verify post-migration schema and data
  const migratedCols = (db.prepare("PRAGMA table_info(safety_events)").all() as { name: string }[]).map(c => c.name);
  assert(!migratedCols.includes("trigger_text"), "trigger_text must NOT exist in migrated table");
  assert(!migratedCols.includes("trigger_phrase"), "trigger_phrase must NOT exist in migrated table");
  assert.deepEqual(migratedCols, ["id", "user_id", "event_type", "language", "rule_id", "created_at"]);
  console.log(`✓ Migrated table columns verified: ${migratedCols.join(", ")}`);

  const rows = db.prepare("SELECT * FROM safety_events ORDER BY id ASC").all() as any[];
  assert.equal(rows.length, 2, "Row count must be preserved");
  assert.equal(rows[0].rule_id, "HYPO_01", "Existing rule_id must be preserved");
  assert.equal(rows[1].rule_id, "UNKNOWN", "NULL rule_id must be safely defaulted to UNKNOWN");
  console.log("✓ Data integrity and COALESCE behavior verified successfully");

  // 5. Failure-Injection Test: Proving legacy table survives an aborted migration with ROLLBACK
  console.log("\n[TEST 2] Failure-Injection Test: Verifying ROLLBACK preserves legacy table on error");
  const failDbPath = path.join(os.tmpdir(), `test_migration_failure_${Date.now()}.sqlite`);
  const failDb = new DatabaseSync(failDbPath);
  try {
    failDb.exec("PRAGMA foreign_keys = ON;");
    failDb.exec(`
      CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'PATIENT');
      INSERT INTO users (id, email, name, role) VALUES ('user-fail', 'fail@example.com', 'Fail User', 'PATIENT');
      CREATE TABLE safety_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        language TEXT NOT NULL,
        rule_id TEXT,
        trigger_text TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id)
      );
      INSERT INTO safety_events (user_id, event_type, language, rule_id, trigger_text)
      VALUES ('user-fail', 'CHEST_PAIN', 'en', 'CP_01', 'active crushing chest pain');
      INSERT INTO safety_events (user_id, event_type, language, rule_id, trigger_text)
      VALUES ('user-fail', 'SELF_HARM', 'en', 'SH_01', 'severe distress message');
    `);

    // Injected failure: deliberate SQL error during table recreation
    let caughtError: any = null;
    try {
      failDb.exec(`
        BEGIN TRANSACTION;
        CREATE TABLE IF NOT EXISTS safety_events_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL,
          event_type TEXT NOT NULL,
          language TEXT NOT NULL,
          rule_id TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY(user_id) REFERENCES users(id)
        );
        INSERT INTO safety_events_v2 SELECT id, user_id, event_type, language, COALESCE(rule_id, 'UNKNOWN'), created_at FROM safety_events;
        -- Deliberate failure injection:
        INSERT INTO non_existent_table_for_failure_injection SELECT * FROM safety_events;
        DROP TABLE safety_events;
        ALTER TABLE safety_events_v2 RENAME TO safety_events;
        COMMIT;
      `);
    } catch (err) {
      caughtError = err;
      try {
        failDb.exec("ROLLBACK;");
      } catch {}
    }

    assert(caughtError !== null, "Deliberate failure injection must throw an error");
    console.log("✓ Injected error caught as expected:", caughtError.message);

    // Verify original table survived completely
    const survivingCols = (failDb.prepare("PRAGMA table_info(safety_events)").all() as { name: string }[]).map(c => c.name);
    assert(survivingCols.includes("trigger_text"), "Original trigger_text column must survive failed migration");
    assert.deepEqual(survivingCols, ["id", "user_id", "event_type", "language", "rule_id", "trigger_text", "created_at"]);
    console.log("✓ Surviving table columns intact:", survivingCols.join(", "));

    const survivingRows = failDb.prepare("SELECT * FROM safety_events ORDER BY id ASC").all() as any[];
    assert.equal(survivingRows.length, 2, "Original 2 rows must survive failed migration intact");
    assert.equal(survivingRows[0].trigger_text, "active crushing chest pain", "Original trigger_text data preserved");
    assert.equal(survivingRows[1].trigger_text, "severe distress message", "Original trigger_text data preserved");
    console.log("✓ Surviving row data 100% intact after ROLLBACK");

    // Verify v2 temporary table is rolled back / cleaned
    const tables = (failDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(t => t.name);
    assert(!tables.includes("safety_events_v2"), "safety_events_v2 must NOT exist in schema after rollback");
    console.log("✓ No orphan temporary table left behind after ROLLBACK");
  } finally {
    failDb.close();
    try { fs.unlinkSync(failDbPath); } catch {}
  }

  console.log("\n=======================================================");
  console.log("✓ ALL SAFETY_EVENTS MIGRATION & ROLLBACK TESTS PASSED (100%)");
  console.log("=======================================================");
} finally {
  db.close();
  try {
    fs.unlinkSync(scratchDbPath);
  } catch {}
}
