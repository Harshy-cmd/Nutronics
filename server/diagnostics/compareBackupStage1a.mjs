import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const rootDir = process.cwd();
const devDbPath = path.resolve(rootDir, "server/data/nutronics.sqlite");
const backupPath = path.resolve(rootDir, "server/data/backup_stage1a.sqlite");

console.log("=== STEP 0: COMPARISON WITH EARLIEST BACKUP (stage1a) ===");
console.log(`Dev DB:    ${devDbPath}`);
console.log(`Backup DB: ${backupPath}`);

const devDb = new DatabaseSync(devDbPath, { readOnly: true });
const backupDb = new DatabaseSync(backupPath, { readOnly: true });

try {
  const getTables = (db) =>
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all()
      .map((r) => r.name);

  const devTables = getTables(devDb);
  const backupTables = getTables(backupDb);

  const commonTables = devTables.filter((t) => backupTables.includes(t));
  const newTablesInDev = devTables.filter((t) => !backupTables.includes(t));

  console.log(`\nShared Tables (${commonTables.length}):`, commonTables.join(", "));
  console.log(`\nNew Tables in Dev (${newTablesInDev.length}):`, newTablesInDev.join(", "));

  console.log("\n--- Table-by-Table Row Count Comparison (Shared Tables) ---");
  const tableDiffs = [];

  for (const t of commonTables) {
    const devCount = devDb.prepare(`SELECT COUNT(*) as c FROM "${t}"`).get().c;
    const backupCount = backupDb.prepare(`SELECT COUNT(*) as c FROM "${t}"`).get().c;
    const diff = devCount - backupCount;

    console.log(
      `Table [${t}]: Backup = ${backupCount}, Dev = ${devCount} (Diff: ${diff >= 0 ? "+" : ""}${diff})`
    );

    if (diff !== 0) {
      tableDiffs.push({ table: t, backupCount, devCount, diff });
    }
  }

  console.log("\n--- Detailed Audit of Differences in Shared Tables ---");
  for (const d of tableDiffs) {
    console.log(`\n>>> Table: [${d.table}] (Backup: ${d.backupCount} -> Dev: ${d.devCount})`);
    if (d.table === "users") {
      const bUsers = backupDb.prepare("SELECT id, email, role, created_at FROM users ORDER BY id").all();
      const dUsers = devDb.prepare("SELECT id, email, role, created_at FROM users ORDER BY id").all();
      console.log("  Backup users:", bUsers.map((u) => `${u.id} (${u.email}, ${u.role})`));
      console.log("  Dev users:   ", dUsers.map((u) => `${u.id} (${u.email}, ${u.role})`));
      const newUsers = dUsers.filter((u) => !bUsers.some((bu) => bu.id === u.id));
      console.log("  Added in Dev: ", newUsers);
    } else if (d.table === "refresh_tokens") {
      console.log("  Explanation: Normal session activity (user logins/refreshes across testing sessions).");
    } else if (d.table === "chat") {
      const bChat = backupDb.prepare("SELECT id, user_id, question, status FROM chat ORDER BY id").all();
      const dChat = devDb.prepare("SELECT id, user_id, question, status FROM chat ORDER BY id").all();
      console.log(`  Backup chat count: ${bChat.length}, Dev chat count: ${dChat.length}`);
      const newChat = dChat.filter((c) => !bChat.some((bc) => bc.id === c.id));
      console.log("  New chat rows in Dev:", newChat);
    } else if (d.table === "meals") {
      console.log(`  Meals count: Backup = ${d.backupCount}, Dev = ${d.devCount}.`);
    } else if (d.table === "logs") {
      console.log(`  Logs count: Backup = ${d.backupCount}, Dev = ${d.devCount}.`);
    } else if (d.table === "devices") {
      console.log(`  Devices count: Backup = ${d.backupCount}, Dev = ${d.devCount}.`);
    } else {
      console.log(`  Table count changed by ${d.diff}.`);
    }
  }

  // Foods check
  const devFoods = devDb.prepare("SELECT COUNT(*) as c FROM foods").get().c;
  const backupFoods = backupDb.prepare("SELECT COUNT(*) as c FROM foods").get().c;
  console.log(`\nFoods check: Backup = ${backupFoods}, Dev = ${devFoods} (Expected unchanged at 702: ${devFoods === 702})`);
} finally {
  devDb.close();
  backupDb.close();
}
