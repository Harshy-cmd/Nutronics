import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";

fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
export const db = new DatabaseSync(config.databasePath);
db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  age INTEGER,
  conditions TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  settings TEXT NOT NULL DEFAULT '{}',
  google_id TEXT DEFAULT NULL,
  auth_provider TEXT NOT NULL DEFAULT 'local',
  allergies TEXT NOT NULL DEFAULT '[]',
  dietary_restrictions TEXT NOT NULL DEFAULT '[]',
  preferences TEXT NOT NULL DEFAULT '[]',
  clinical_limits TEXT NOT NULL DEFAULT '{}',
  phone TEXT DEFAULT NULL,
  avatar_url TEXT DEFAULT NULL,
  profile_data TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS logs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, date TEXT NOT NULL, adherence REAL, weight REAL, water INTEGER, calories INTEGER, systolic INTEGER, diastolic INTEGER, glucose REAL, meals INTEGER, symptoms TEXT DEFAULT '', FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, label TEXT NOT NULL, kind TEXT NOT NULL, time TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, snoozed_until TEXT, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS meals (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, day INTEGER NOT NULL, slot TEXT NOT NULL, food_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'VERIFIED', doctor TEXT, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, doctor_note TEXT, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL, file_path TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS contacts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, relationship TEXT NOT NULL, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS sos (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS devices (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, name TEXT NOT NULL, paired INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS guidelines (condition TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, message TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS supabase_user_sync_state (
  user_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_supabase_user_sync_state_email ON supabase_user_sync_state(email);
CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS foods (id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, servingSize TEXT NOT NULL, calories REAL, proteinG REAL, carbsG REAL, fatG REAL, fiberG REAL, sodiumMg REAL, sugarG REAL NOT NULL DEFAULT 0, potassiumMg REAL DEFAULT NULL, phosphorusMg REAL DEFAULT NULL, glycemicIndex TEXT DEFAULT NULL, safeForConditions TEXT DEFAULT NULL, source TEXT NOT NULL, isEstimated INTEGER NOT NULL DEFAULT 0, ingredients TEXT DEFAULT NULL, preparationState TEXT DEFAULT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS medicines (id TEXT PRIMARY KEY, genericName TEXT NOT NULL, brandNames TEXT NOT NULL DEFAULT '[]', drugClass TEXT DEFAULT NULL, timingInstruction TEXT DEFAULT NULL, foodInteractionNote TEXT DEFAULT NULL, warningSigns TEXT DEFAULT NULL, indications TEXT DEFAULT NULL, warnings TEXT DEFAULT NULL, boxedWarning TEXT DEFAULT NULL, rxNormId TEXT DEFAULT NULL, source TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  revoked_at TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

-- AI Assistant & Clinical Governance tables
CREATE TABLE IF NOT EXISTS patient_consent (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  consented INTEGER NOT NULL DEFAULT 0,
  version TEXT NOT NULL,
  consented_at TEXT,
  revoked_at TEXT,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS doctor_patient_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id TEXT NOT NULL,
  patient_id TEXT NOT NULL,
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(doctor_id) REFERENCES users(id),
  FOREIGN KEY(patient_id) REFERENCES users(id),
  UNIQUE(doctor_id, patient_id)
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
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
  original_trust_label TEXT DEFAULT NULL,
  is_offline_guidance INTEGER NOT NULL DEFAULT 0,
  related_plan_id TEXT DEFAULT NULL,
  escalation_status TEXT NOT NULL DEFAULT 'NONE',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(conversation_id) REFERENCES conversations(id),
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS safety_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  language TEXT NOT NULL,
  rule_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS ai_usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  model TEXT NOT NULL,
  intent TEXT,
  tokens_in INTEGER DEFAULT 0,
  tokens_out INTEGER DEFAULT 0,
  latency_ms INTEGER DEFAULT 0,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS review_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_type TEXT NOT NULL, -- 'CHAT' | 'DIET_PLAN'
  item_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING', -- 'PENDING' | 'APPROVED' | 'REJECTED'
  reason TEXT DEFAULT NULL,
  doctor_notes TEXT DEFAULT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  resolved_at TEXT DEFAULT NULL,
  FOREIGN KEY(user_id) REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS doctor_approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_id TEXT DEFAULT NULL, -- NULL for legacy imports without a named clinician
  target_type TEXT NOT NULL, -- 'LEGACY_CHAT' | 'MESSAGE' | 'DIET_PLAN'
  target_id TEXT NOT NULL,
  approved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  clinical_notes TEXT DEFAULT NULL,
  FOREIGN KEY(doctor_id) REFERENCES users(id)
);
`);

// Safe migrations for existing tables
const userCols = (db.prepare("PRAGMA table_info(users)").all() as { name: string }[]).map(c => c.name);
if (!userCols.includes("google_id")) {
  db.exec("ALTER TABLE users ADD COLUMN google_id TEXT DEFAULT NULL;");
}
if (!userCols.includes("auth_provider")) {
  db.exec("ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local';");
}
if (!userCols.includes("allergies")) {
  db.exec("ALTER TABLE users ADD COLUMN allergies TEXT NOT NULL DEFAULT '[]';");
}
if (!userCols.includes("dietary_restrictions")) {
  db.exec("ALTER TABLE users ADD COLUMN dietary_restrictions TEXT NOT NULL DEFAULT '[]';");
}
if (!userCols.includes("preferences")) {
  db.exec("ALTER TABLE users ADD COLUMN preferences TEXT NOT NULL DEFAULT '[]';");
}
if (!userCols.includes("clinical_limits")) {
  db.exec("ALTER TABLE users ADD COLUMN clinical_limits TEXT NOT NULL DEFAULT '{}';");
}
if (!userCols.includes("phone")) db.exec("ALTER TABLE users ADD COLUMN phone TEXT DEFAULT NULL;");
if (!userCols.includes("avatar_url")) db.exec("ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT NULL;");
if (!userCols.includes("profile_data")) db.exec("ALTER TABLE users ADD COLUMN profile_data TEXT NOT NULL DEFAULT '{}';");

const refreshCols = (db.prepare("PRAGMA table_info(refresh_tokens)").all() as { name: string }[]).map(c => c.name);
if (!refreshCols.includes("revoked_at")) {
  db.exec("ALTER TABLE refresh_tokens ADD COLUMN revoked_at TEXT DEFAULT NULL;");
}

const foodCols = (db.prepare("PRAGMA table_info(foods)").all() as { name: string }[]).map(c => c.name);
if (!foodCols.includes("ingredients")) {
  db.exec("ALTER TABLE foods ADD COLUMN ingredients TEXT DEFAULT NULL;");
}

export const RECIPE_INGREDIENT_DEFINITIONS: Record<string, string[]> = {
  "food-001": ["Green gram, dal", "Sunflower oil", "Tomato, ripe, hybrid", "Onion, big"],
  "food-002": ["Wheat flour, atta"],
  "food-003": ["Rice, parboiled, milled", "Black gram, dal"],
  "food-004": ["Ragi", "Rice, parboiled, milled", "Sunflower oil"],
  "food-005": ["Red gram, dal", "Tomato, ripe, hybrid", "Onion, big", "Drumstick", "Sunflower oil"],
  "food-006": ["Paneer", "Milk, whole, Cow", "Sunflower oil"],
  "food-007": ["Rice, raw, brown"],
  "food-008": ["Wheat, semolina", "Sunflower oil", "Onion, big", "Ground nut"],
  "food-009": ["Rice, parboiled, milled", "Green gram, dal", "Ghee"],
  "food-010": ["Rice, flakes", "Ground nut", "Onion, big", "Sunflower oil"],
  "food-011": ["Milk, whole, Cow"],
  "food-014": ["Spinach", "Paneer", "Sunflower oil"],
  "food-015": ["Rajmah, red", "Tomato, ripe, hybrid", "Onion, big", "Sunflower oil"],
  "food-016": ["Bengal gram, whole", "Tomato, ripe, hybrid", "Onion, big", "Sunflower oil"],
};

// Populate ingredients column for recipes and direct-mapped foods if not already set
export function populateIngredientsIfMissing(targetDb = db): void {
  try {
    const unpopulated = (targetDb.prepare("SELECT count(*) as c FROM foods WHERE id = 'food-008' AND (ingredients IS NULL OR ingredients = 'null')").get() as any)?.c || 0;
    if (unpopulated > 0) {
      const updateStmt = targetDb.prepare("UPDATE foods SET ingredients = ? WHERE id = ?");
      for (const [id, ingList] of Object.entries(RECIPE_INGREDIENT_DEFINITIONS)) {
        updateStmt.run(JSON.stringify(ingList), id);
      }
      // Direct mappings (food-017 through food-034 excluding 028)
      const directFoods = targetDb.prepare("SELECT id, name FROM foods WHERE id LIKE 'food-%' AND id NOT IN ('food-013', 'food-028') AND CAST(SUBSTR(id, 6) AS INTEGER) BETWEEN 17 AND 34").all() as any[];
      for (const df of directFoods) {
        updateStmt.run(JSON.stringify([df.name]), df.id);
      }
      // Standard IFCT foods
      targetDb.exec("UPDATE foods SET ingredients = json_array(name) WHERE id LIKE 'IFCT-%';");
    }
  } catch {
    // Silent fallback if table is locked
  }
}
populateIngredientsIfMissing(db);

const safetyCols = (db.prepare("PRAGMA table_info(safety_events)").all() as { name: string }[]).map(c => c.name);
if (safetyCols.includes("trigger_phrase") || safetyCols.includes("trigger_text")) {
  try {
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
  } catch (migrationErr) {
    try {
      db.exec("ROLLBACK;");
    } catch {}
    throw migrationErr;
  }
}

// Ensure doctor_approvals allows NULL doctor_id and handles target_type migration
const approvalCols = (db.prepare("PRAGMA table_info(doctor_approvals)").all() as { name: string; notnull: number }[]);
const docIdCol = approvalCols.find(c => c.name === "doctor_id");
if (docIdCol && docIdCol.notnull === 1) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS doctor_approvals_v2 (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doctor_id TEXT DEFAULT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      approved_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      clinical_notes TEXT DEFAULT NULL,
      FOREIGN KEY(doctor_id) REFERENCES users(id)
    );
    INSERT INTO doctor_approvals_v2 SELECT id, doctor_id, target_type, target_id, approved_at, clinical_notes FROM doctor_approvals;
    DROP TABLE doctor_approvals;
    ALTER TABLE doctor_approvals_v2 RENAME TO doctor_approvals;
  `);
}

// Guarded one-time migration for legacy chat rows
const migrationDoneV3 = db.prepare("SELECT value FROM config WHERE key = 'migration_chat_verified_v3'").get();
if (!migrationDoneV3) {
  // Strictly target only unverified placeholder rows created by the v2 migration:
  // (which used target_type = 'CHAT_MESSAGE' and doctor_id = 'doctor-1' for legacy chat rows)
  db.exec(`
    UPDATE doctor_approvals 
    SET doctor_id = NULL, target_type = 'LEGACY_CHAT'
    WHERE target_type = 'CHAT_MESSAGE' 
      AND doctor_id = 'doctor-1'
      AND target_id IN (SELECT CAST(id AS TEXT) FROM chat);
  `);

  // If doctor_note exists and is non-empty, create doctor_approvals record without named clinician attribution
  const verifiedWithDoctor = db.prepare(`
    SELECT id, doctor_note, created_at 
    FROM chat 
    WHERE status = 'VERIFIED' AND doctor_note IS NOT NULL AND trim(doctor_note) != ''
  `).all() as any[];

  for (const row of verifiedWithDoctor) {
    const exists = db.prepare("SELECT 1 FROM doctor_approvals WHERE target_type = 'LEGACY_CHAT' AND target_id = ?").get(String(row.id));
    if (!exists) {
      db.prepare(`
        INSERT INTO doctor_approvals(doctor_id, target_type, target_id, approved_at, clinical_notes)
        VALUES(NULL, 'LEGACY_CHAT', ?, ?, ?)
      `).run(String(row.id), row.created_at || new Date().toISOString(), row.doctor_note);
    }
  }

  // Convert unverified legacy rows to OFFLINE_GUIDANCE (never false Doctor approved)
  db.exec(`
    UPDATE chat SET status = 'OFFLINE_GUIDANCE' 
    WHERE status = 'VERIFIED' AND (doctor_note IS NULL OR trim(doctor_note) = '');
  `);

  db.prepare("INSERT OR REPLACE INTO config(key, value) VALUES('migration_chat_verified_v3', 'done')").run();
}

// FTS5 Full-text search for foods table (Standalone table joined by id, stable across VACUUM).
// Some hosted Node SQLite builds omit FTS5; foodRepository has a LIKE fallback for those runtimes.
try {
  const ftsSql = (db.prepare("SELECT sql FROM sqlite_master WHERE name='foods_fts'").get() as any)?.sql || "";
  if (ftsSql.includes("content=")) {
    // Migrate legacy external-content FTS table to standalone table
    db.exec("DROP TABLE IF EXISTS foods_fts;");
  }

  db.exec(`
CREATE VIRTUAL TABLE IF NOT EXISTS foods_fts USING fts5(
  id UNINDEXED,
  name,
  category,
  servingSize
);

CREATE TRIGGER IF NOT EXISTS foods_ai AFTER INSERT ON foods BEGIN
  INSERT INTO foods_fts(id, name, category, servingSize) VALUES (new.id, new.name, new.category, new.servingSize);
END;

CREATE TRIGGER IF NOT EXISTS foods_ad AFTER DELETE ON foods BEGIN
  DELETE FROM foods_fts WHERE id = old.id;
END;

CREATE TRIGGER IF NOT EXISTS foods_au AFTER UPDATE ON foods BEGIN
  DELETE FROM foods_fts WHERE id = old.id;
  INSERT INTO foods_fts(id, name, category, servingSize) VALUES (new.id, new.name, new.category, new.servingSize);
END;
`);

  // Synchronize standalone FTS5 index if rows are present in foods but missing in foods_fts
  const ftsCount = (db.prepare("SELECT count(*) as c FROM foods_fts").get() as any)?.c || 0;
  const foodsCount = (db.prepare("SELECT count(*) as c FROM foods").get() as any)?.c || 0;
  if (ftsCount < foodsCount) {
    db.exec("DELETE FROM foods_fts; INSERT INTO foods_fts(id, name, category, servingSize) SELECT id, name, category, servingSize FROM foods;");
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  if (!/no such module:\s*fts5/i.test(message)) throw error;
  db.exec("DROP TRIGGER IF EXISTS foods_ai; DROP TRIGGER IF EXISTS foods_ad; DROP TRIGGER IF EXISTS foods_au;");
  console.warn("[db] SQLite FTS5 is unavailable; food search will use the LIKE fallback.");
}

db.exec(`
CREATE INDEX IF NOT EXISTS idx_users_role_active ON users(role, active);
CREATE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id);
CREATE INDEX IF NOT EXISTS idx_logs_user_date ON logs(user_id, date);
CREATE INDEX IF NOT EXISTS idx_logs_date ON logs(date);
CREATE INDEX IF NOT EXISTS idx_reminders_user_time ON reminders(user_id, time);
CREATE INDEX IF NOT EXISTS idx_meals_user_day_slot ON meals(user_id, day, slot);
CREATE INDEX IF NOT EXISTS idx_chat_user_id ON chat(user_id, id);
CREATE INDEX IF NOT EXISTS idx_chat_status ON chat(status);
CREATE INDEX IF NOT EXISTS idx_records_user_id ON records(user_id, id);
CREATE INDEX IF NOT EXISTS idx_contacts_user_id ON contacts(user_id);
CREATE INDEX IF NOT EXISTS idx_sos_user_created ON sos(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_sos_created_at ON sos(created_at);
CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id, id);
CREATE INDEX IF NOT EXISTS idx_foods_name ON foods(name);
CREATE INDEX IF NOT EXISTS idx_foods_category ON foods(category);
CREATE INDEX IF NOT EXISTS idx_medicines_generic_name ON medicines(genericName);
CREATE INDEX IF NOT EXISTS idx_reset_token_hash ON password_reset_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_reset_user_id ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_refresh_token_hash ON refresh_tokens(token_hash);
CREATE INDEX IF NOT EXISTS idx_refresh_user_id ON refresh_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_patient_consent_user ON patient_consent(user_id);
CREATE INDEX IF NOT EXISTS idx_doctor_patient_assigned ON doctor_patient_assignments(doctor_id, patient_id);
CREATE INDEX IF NOT EXISTS idx_conversations_user ON conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_review_queue_status ON review_queue(status, item_type);
CREATE INDEX IF NOT EXISTS idx_doctor_approvals_target ON doctor_approvals(target_type, target_id);
`);

// --------------------------------------------------------------------------
// Checkpoint 1c-ii-b Additive Migrations: review_queue & messages
// --------------------------------------------------------------------------
export function runAdditiveMigrations1c2b(targetDb: typeof db = db) {
  const tables = (targetDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(t => t.name);
  
  if (!tables.includes("review_queue")) {
    targetDb.exec(`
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
    `);
  }

  if (!tables.includes("messages")) {
    targetDb.exec(`
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        intent TEXT DEFAULT NULL,
        trust_label TEXT DEFAULT NULL,
  original_trust_label TEXT DEFAULT NULL,
        is_offline_guidance INTEGER NOT NULL DEFAULT 0,
        related_plan_id TEXT DEFAULT NULL,
        escalation_status TEXT NOT NULL DEFAULT 'NONE',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);
  }

  const reviewQueueCols = (targetDb.prepare("PRAGMA table_info(review_queue)").all() as { name: string }[]).map(c => c.name);
  if (!reviewQueueCols.includes("conversation_id")) {
    targetDb.exec("ALTER TABLE review_queue ADD COLUMN conversation_id TEXT DEFAULT NULL;");
  }
  if (!reviewQueueCols.includes("reason_code")) {
    targetDb.exec("ALTER TABLE review_queue ADD COLUMN reason_code TEXT NOT NULL DEFAULT 'LEGACY';");
  }
  if (!reviewQueueCols.includes("assigned_doctor_id")) {
    targetDb.exec("ALTER TABLE review_queue ADD COLUMN assigned_doctor_id TEXT DEFAULT NULL;");
  }

  const indexCols = (targetDb.prepare("PRAGMA index_info(idx_review_queue_pending_dedup)").all() as { name: string }[]).map(c => c.name);
  if (!indexCols.includes("item_id")) {
    targetDb.exec(`
      DROP INDEX IF EXISTS idx_review_queue_pending_dedup;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_review_queue_pending_dedup
      ON review_queue(user_id, conversation_id, item_id, reason_code)
      WHERE status = 'PENDING';
    `);
  }

  const messagesCols = (targetDb.prepare("PRAGMA table_info(messages)").all() as { name: string }[]).map(c => c.name);
  if (!messagesCols.includes("reply_kind")) {
    targetDb.exec("ALTER TABLE messages ADD COLUMN reply_kind TEXT DEFAULT NULL;");
  }
}

// --------------------------------------------------------------------------
// Step 6 Additive Migrations: review_events table & question_message_id
// --------------------------------------------------------------------------
export function runAdditiveMigrationsStep6(targetDb: typeof db = db) {
  const tables = (targetDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(t => t.name);

  if (!tables.includes("review_events")) {
    targetDb.exec(`
      CREATE TABLE IF NOT EXISTS review_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        queue_item_id INTEGER DEFAULT NULL,
        message_id INTEGER NOT NULL,
        patient_id TEXT NOT NULL,
        doctor_id TEXT NOT NULL,
        action TEXT NOT NULL, -- 'APPROVE' | 'REJECT' | 'REVOKE' | 'FOLLOW_UP'
        note TEXT DEFAULT NULL, -- max 1000 chars
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(patient_id) REFERENCES users(id),
        FOREIGN KEY(doctor_id) REFERENCES users(id)
      );

      CREATE INDEX IF NOT EXISTS idx_review_events_message ON review_events(message_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_review_events_queue_item ON review_events(queue_item_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_review_events_patient ON review_events(patient_id);
      CREATE INDEX IF NOT EXISTS idx_review_events_doctor ON review_events(doctor_id);

      CREATE TRIGGER IF NOT EXISTS prevent_review_events_update
      BEFORE UPDATE ON review_events
      BEGIN
        SELECT RAISE(FAIL, 'review_events is append-only and cannot be updated');
      END;

      CREATE TRIGGER IF NOT EXISTS prevent_review_events_delete
      BEFORE DELETE ON review_events
      BEGIN
        SELECT RAISE(FAIL, 'review_events is append-only and cannot be deleted');
      END;
    `);
  }

  const reviewQueueCols = (targetDb.prepare("PRAGMA table_info(review_queue)").all() as { name: string }[]).map(c => c.name);
  if (!reviewQueueCols.includes("question_message_id")) {
    targetDb.exec("ALTER TABLE review_queue ADD COLUMN question_message_id INTEGER DEFAULT NULL;");
  }

  const messageCols = (targetDb.prepare("PRAGMA table_info(messages)").all() as { name: string }[]).map(c => c.name);
  if (!messageCols.includes("original_trust_label")) {
    targetDb.exec("ALTER TABLE messages ADD COLUMN original_trust_label TEXT DEFAULT NULL;");
    targetDb.exec("UPDATE messages SET original_trust_label = trust_label WHERE original_trust_label IS NULL AND (trust_label IS NULL OR trust_label != 'Doctor approved');");
    targetDb.exec("UPDATE messages SET original_trust_label = 'UNKNOWN' WHERE original_trust_label IS NULL AND trust_label = 'Doctor approved';");
  }
}

runAdditiveMigrations1c2b(db);
runAdditiveMigrationsStep6(db);

export function runAdditiveMigrationsAkshay(targetDb: typeof db = db) {
  const tables = (targetDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map(t => t.name);

  if (!tables.includes("audit_logs")) {
    targetDb.exec(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        actor_id TEXT,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT,
        details TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
    `);
  }

  if (!tables.includes("deletion_requests")) {
    targetDb.exec(`
      CREATE TABLE IF NOT EXISTS deletion_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
        UNIQUE(user_id, status)
      );
    `);
  }

  if (!tables.includes("email_login_otps")) {
    targetDb.exec(`
      CREATE TABLE IF NOT EXISTS email_login_otps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        code_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        used INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);
  }
}

runAdditiveMigrationsAkshay(db);

export function runAdditiveMigrationsFollowUp(targetDb: typeof db = db) {
  // Idempotent migration: ensures review_queue and review_events support 'FOLLOW_UP' and 'FOLLOWED_UP'
  targetDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_review_queue_status ON review_queue(status);
  `);
}

runAdditiveMigrationsFollowUp(db);

export function runHealthRecordsMigrations(targetDb: typeof db = db) {
  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS health_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('lab_report', 'prescription', 'imaging', 'vaccine', 'insurance', 'other')),
      record_date TEXT NOT NULL,
      doctor_name TEXT NOT NULL DEFAULT '',
      tags TEXT NOT NULL DEFAULT '[]',
      notes TEXT NOT NULL DEFAULT '',
      file_path TEXT NOT NULL,
      preview_path TEXT DEFAULT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      page_count INTEGER NOT NULL DEFAULT 1,
      starred INTEGER NOT NULL DEFAULT 0,
      extracted_values TEXT DEFAULT NULL,
      legacy_record_id INTEGER DEFAULT NULL,
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS health_record_shares (
      id TEXT PRIMARY KEY,
      record_id INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      token_hash TEXT UNIQUE NOT NULL,
      recipient_label TEXT NOT NULL DEFAULT 'Doctor',
      expires_at TEXT NOT NULL,
      revoked_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(record_id) REFERENCES health_records(id) ON DELETE CASCADE,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS health_record_share_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      share_id TEXT NOT NULL,
      record_id INTEGER NOT NULL,
      accessed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      ip_address TEXT DEFAULT NULL,
      user_agent TEXT DEFAULT NULL,
      action TEXT NOT NULL DEFAULT 'view',
      FOREIGN KEY(share_id) REFERENCES health_record_shares(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_health_records_user_active ON health_records(user_id, deleted_at, record_date DESC);
    CREATE INDEX IF NOT EXISTS idx_health_records_user_cat ON health_records(user_id, category);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_health_records_legacy ON health_records(user_id, legacy_record_id) WHERE legacy_record_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_health_record_shares_record ON health_record_shares(record_id, revoked_at);
    CREATE INDEX IF NOT EXISTS idx_health_record_shares_token ON health_record_shares(token_hash);
    CREATE INDEX IF NOT EXISTS idx_health_record_share_logs_share ON health_record_share_logs(share_id, accessed_at DESC);
  `);
}

runHealthRecordsMigrations(db);

export function runProgressMigrations(targetDb: typeof db = db) {
  const logsCols = (
    targetDb.prepare("PRAGMA table_info(logs)").all() as Array<{ name: string }>
  ).map((c) => c.name);

  if (!logsCols.includes("symptom_chips")) {
    targetDb.exec("ALTER TABLE logs ADD COLUMN symptom_chips TEXT NOT NULL DEFAULT '[]';");
  }
  if (!logsCols.includes("notes")) {
    targetDb.exec("ALTER TABLE logs ADD COLUMN notes TEXT NOT NULL DEFAULT '';");
  }
  if (!logsCols.includes("created_at")) {
    targetDb.exec("ALTER TABLE logs ADD COLUMN created_at TEXT DEFAULT NULL;");
  }
  if (!logsCols.includes("updated_at")) {
    targetDb.exec("ALTER TABLE logs ADD COLUMN updated_at TEXT DEFAULT NULL;");
  }

  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS progress_goals (
      user_id TEXT PRIMARY KEY,
      weight_target_kg REAL DEFAULT 70,
      weight_min_kg REAL DEFAULT 60,
      weight_max_kg REAL DEFAULT 80,
      water_target_ml INTEGER DEFAULT 2000,
      calories_target INTEGER DEFAULT 1800,
      calories_min INTEGER DEFAULT 1500,
      calories_max INTEGER DEFAULT 2100,
      systolic_max INTEGER DEFAULT 130,
      diastolic_max INTEGER DEFAULT 85,
      glucose_min REAL DEFAULT 70,
      glucose_max REAL DEFAULT 130,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS progress_photos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      photo_date TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('front', 'side', 'back', 'meal', 'report')),
      note TEXT NOT NULL DEFAULT '',
      file_path TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_progress_photos_user_date ON progress_photos(user_id, photo_date DESC, id DESC);
  `);
}

runProgressMigrations(db);

export function runDietPlanMigrations(targetDb: typeof db = db) {
  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS diet_plans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE,
      source TEXT NOT NULL DEFAULT 'STARTER',
      status TEXT NOT NULL DEFAULT 'AWAITING_REVIEW',
      clinician_id TEXT DEFAULT NULL,
      clinician_name TEXT DEFAULT NULL,
      reviewed_at TEXT DEFAULT NULL,
      generation_summary TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY(clinician_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS meal_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      day INTEGER NOT NULL,
      slot TEXT NOT NULL,
      eaten_at TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(user_id, day, slot)
    );

    CREATE TABLE IF NOT EXISTS meal_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      day INTEGER NOT NULL,
      slot TEXT NOT NULL,
      food_id TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 1.0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING',
      doctor TEXT DEFAULT NULL,
      legacy_meal_id INTEGER DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS dish_images (
      food_id TEXT PRIMARY KEY,
      slug TEXT NOT NULL,
      image_path TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'image/webp',
      generated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE INDEX IF NOT EXISTS idx_meal_slots_user_day ON meal_slots(user_id, day, slot);
    CREATE INDEX IF NOT EXISTS idx_meal_items_user_day_slot ON meal_items(user_id, day, slot, sort_order, id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_meal_items_legacy ON meal_items(user_id, legacy_meal_id) WHERE legacy_meal_id IS NOT NULL;
  `);

  // One-time / idempotent lossless migration from legacy single-dish `meals` into `meal_items`.
  // Only populates rows for legacy meals not yet mirrored so edits/removals in `meal_items` stick.
  const migratedRow = targetDb
    .prepare("SELECT value FROM config WHERE key = 'migration_multi_dish_meals_v1'")
    .get() as { value?: string } | undefined;

  targetDb.exec(`
    INSERT OR IGNORE INTO meal_slots(user_id, day, slot, eaten_at)
    SELECT DISTINCT user_id, day, slot, NULL
    FROM meals;
  `);

  if (!migratedRow) {
    targetDb.exec(`
      INSERT INTO meal_items(user_id, day, slot, food_id, quantity, sort_order, status, doctor, legacy_meal_id)
      SELECT m.user_id, m.day, m.slot, m.food_id, 1.0, 0, m.status, m.doctor, m.id
      FROM meals m
      WHERE NOT EXISTS (
        SELECT 1 FROM meal_items mi WHERE mi.user_id = m.user_id AND mi.legacy_meal_id = m.id
      );

      INSERT OR IGNORE INTO diet_plans(id, user_id, source, status, clinician_id, clinician_name, reviewed_at)
      SELECT
        'plan-' || m.user_id,
        m.user_id,
        'STARTER',
        CASE
          WHEN EXISTS (
            SELECT 1 FROM doctor_approvals da
            WHERE da.target_type = 'DIET_PLAN' AND (da.target_id = m.user_id OR da.target_id = ('plan-' || m.user_id))
          ) THEN 'REVIEWED'
          ELSE 'AWAITING_REVIEW'
        END,
        (
          SELECT da.doctor_id FROM doctor_approvals da
          WHERE da.target_type = 'DIET_PLAN' AND (da.target_id = m.user_id OR da.target_id = ('plan-' || m.user_id))
          ORDER BY da.id DESC LIMIT 1
        ),
        (
          SELECT u.name FROM doctor_approvals da
          JOIN users u ON u.id = da.doctor_id
          WHERE da.target_type = 'DIET_PLAN' AND (da.target_id = m.user_id OR da.target_id = ('plan-' || m.user_id))
          ORDER BY da.id DESC LIMIT 1
        ),
        (
          SELECT da.approved_at FROM doctor_approvals da
          WHERE da.target_type = 'DIET_PLAN' AND (da.target_id = m.user_id OR da.target_id = ('plan-' || m.user_id))
          ORDER BY da.id DESC LIMIT 1
        )
      FROM (SELECT DISTINCT user_id FROM meals) m;

      INSERT OR REPLACE INTO config(key, value) VALUES('migration_multi_dish_meals_v1', 'done');
    `);
  }
}

runDietPlanMigrations(db);

export function runRemindersMigrations(targetDb: typeof db = db) {
  const reminderCols = (
    targetDb.prepare("PRAGMA table_info(reminders)").all() as Array<{ name: string }>
  ).map((c) => c.name);

  if (!reminderCols.includes("done_at")) {
    targetDb.exec("ALTER TABLE reminders ADD COLUMN done_at TEXT DEFAULT NULL;");
  }
  if (!reminderCols.includes("frequency")) {
    targetDb.exec("ALTER TABLE reminders ADD COLUMN frequency TEXT NOT NULL DEFAULT 'Daily';");
  }

  targetDb.exec(`
    CREATE TABLE IF NOT EXISTS reminder_daily_status (
      user_id TEXT NOT NULL,
      date TEXT NOT NULL,
      completed_count INTEGER NOT NULL DEFAULT 0,
      total_count INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, date),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);
}

runRemindersMigrations(db);

export const pool = {
  query: async () => ({ rows: [] }),
};

