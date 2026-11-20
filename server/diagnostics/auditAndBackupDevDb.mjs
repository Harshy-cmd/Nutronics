import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

const rootDir = process.cwd();
const devDbPath = path.resolve(rootDir, "server/data/nutronics.sqlite");

console.log("=== STEP 1: READ-ONLY BACKUP AND DEV DB AUDIT ===");
console.log(`Source Dev DB: ${devDbPath}`);

if (!fs.existsSync(devDbPath)) {
  console.error("FATAL: Dev database does not exist!");
  process.exit(1);
}

// 1. Read-only backup via VACUUM INTO outside the repo
const backupPath = path.join(os.tmpdir(), `nutronics_dev_backup_${Date.now()}.sqlite`);
const devDbReadOnly = new DatabaseSync(devDbPath, { readOnly: true });

try {
  console.log(`Creating read-only backup via VACUUM INTO -> ${backupPath}...`);
  devDbReadOnly.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}';`);
  const stats = fs.statSync(backupPath);
  console.log(`Backup completed successfully.`);
  console.log(`Backup Path: ${backupPath}`);
  console.log(`Backup Size: ${stats.size} bytes (${(stats.size / 1024).toFixed(2)} KB)`);

  // 2. Audit all tables
  const tables = devDbReadOnly
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
    )
    .all()
    .map((r) => r.name);

  console.log("\n--- Row Counts for Every Table in Dev DB ---");
  const counts = {};
  for (const t of tables) {
    try {
      const row = devDbReadOnly.prepare(`SELECT COUNT(*) as c FROM "${t}"`).get();
      counts[t] = row.c;
      console.log(`  Table [${t}]: ${row.c} row(s)`);
    } catch (err) {
      console.log(`  Table [${t}]: ERROR reading count (${err.message})`);
    }
  }

  // 3. Inspect timestamps on/after 2026-11-20 04:28:00
  console.log("\n--- Checking for rows with timestamp on/after 2026-11-20 04:28:00 ---");
  const timeThreshold = "2026-11-20 04:28:00";
  let recentRowsFound = 0;

  for (const t of tables) {
    // Check columns of table
    const cols = devDbReadOnly.prepare(`PRAGMA table_info("${t}")`).all().map((c) => c.name);
    const timeCols = cols.filter((c) =>
      ["created_at", "date", "approved_at", "assigned_at", "expires_at", "revoked_at"].includes(c)
    );

    for (const c of timeCols) {
      try {
        const matching = devDbReadOnly
          .prepare(`SELECT * FROM "${t}" WHERE "${c}" >= ?`)
          .all(timeThreshold);
        if (matching.length > 0) {
          console.log(`  Table [${t}] column [${c}] >= '${timeThreshold}': ${matching.length} row(s)`);
          console.log(JSON.stringify(matching, null, 2));
          recentRowsFound += matching.length;
        }
      } catch (err) {
        console.error(`  Error querying table ${t} column ${c}:`, err.message);
      }
    }
  }
  if (recentRowsFound === 0) {
    console.log(`  None found across any tables on/after ${timeThreshold}.`);
  }

  // 4. Patient-1's name
  console.log("\n--- Patient-1 Profile ---");
  const patient1 = devDbReadOnly.prepare("SELECT id, name, email, role FROM users WHERE id = 'patient-1'").get();
  console.log("Patient-1 row:", patient1);

  // 5. Chat IDs
  console.log("\n--- Chat Rows & IDs ---");
  const chatRows = devDbReadOnly.prepare("SELECT id, user_id, question, status, created_at FROM chat ORDER BY id").all();
  console.log(`Total chat rows: ${chatRows.length}`);
  console.log(JSON.stringify(chatRows, null, 2));

  // 6. Expected Checks Validation
  console.log("\n--- Verification Against Expected Baseline ---");
  const expected = {
    users: 6,
    chat: 7,
    patient_consent: 3,
    doctor_patient_assignments: 3,
    doctor_approvals: 2,
    messages: 0,
    conversations: 0,
    review_queue: 0,
    safety_events: 0,
    ai_usage_logs: 0,
    foods: 702,
  };

  const differences = [];

  for (const [t, expCount] of Object.entries(expected)) {
    const actCount = counts[t] !== undefined ? counts[t] : (tables.includes(t) ? counts[t] : "TABLE_DOES_NOT_EXIST");
    if (actCount !== expCount) {
      differences.push(`Table [${t}]: expected ${expCount}, got ${actCount}`);
    } else {
      console.log(`  ✓ Table [${t}]: matches expected (${expCount})`);
    }
  }

  // Meals for user-4dd...
  const user4ddMeals = devDbReadOnly
    .prepare("SELECT COUNT(*) as c FROM meals WHERE user_id = 'user-4dd1346f-9cd0-4732-b63b-bf4cde30819c'")
    .get();
  console.log(`Meals for user-4dd...: ${user4ddMeals.c} (expected: 21)`);
  if (user4ddMeals.c !== 21) {
    differences.push(`Meals for user-4dd...: expected 21, got ${user4ddMeals.c}`);
  } else {
    console.log("  ✓ user-4dd... meals matches expected (21)");
  }

  // Check doctor_approvals details specifically
  const approvals = devDbReadOnly.prepare("SELECT * FROM doctor_approvals ORDER BY id").all();
  console.log(`\nDoctor approvals in DB (${approvals.length} rows):`, JSON.stringify(approvals, null, 2));
  if (approvals.length === 2) {
    const ids = approvals.map((a) => a.id).sort();
    if (ids[0] === 27 && ids[1] === 28) {
      console.log("  ✓ Doctor approvals ids match expected: [27, 28]");
    } else {
      differences.push(`Doctor approvals IDs: expected [27, 28], got ${JSON.stringify(ids)}`);
    }
  }

  if (differences.length > 0) {
    console.error("\n[DIFFERENCE DETECTED]");
    for (const d of differences) {
      console.error(`  ! ${d}`);
    }
    console.error("STOPPING as requested by instructions.");
    process.exit(2);
  } else {
    console.log("\n✓ All table counts and rows match expected baseline 100%.");
  }
} finally {
  devDbReadOnly.close();
}
