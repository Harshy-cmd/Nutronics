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

  console.log("✓ All safety_events migration checks passed cleanly!");
} finally {
  db.close();
  try {
    fs.unlinkSync(scratchDbPath);
  } catch {}
}
