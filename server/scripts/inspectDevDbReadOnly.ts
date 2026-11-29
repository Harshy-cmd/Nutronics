import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const devDbPath = path.resolve("server/data/nutronics.sqlite");
const backupPath = path.resolve("server/data/backup_stage1a.sqlite");

const db = new DatabaseSync(devDbPath, { readOnly: true });
const backupDb = new DatabaseSync(backupPath, { readOnly: true });

const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
  .all() as { name: string }[];

console.log("=== TABLE ROW COUNTS IN server/data/nutronics.sqlite (READ-ONLY) ===");
for (const t of tables) {
  try {
    const devCount = (db.prepare(`SELECT COUNT(*) n FROM ${t.name}`).get() as any).n;
    let backupCount = "N/A (table not in backup)";
    try {
      backupCount = (backupDb.prepare(`SELECT COUNT(*) n FROM ${t.name}`).get() as any).n;
    } catch {}
    console.log(`${t.name.padEnd(30)}: dev = ${devCount.toString().padEnd(6)} | backup = ${backupCount}`);
  } catch (err: any) {
    console.log(`${t.name.padEnd(30)}: ERROR (${err.message})`);
  }
}

console.log("\n=== sqlite_sequence (dev DB) ===");
console.table(db.prepare("SELECT * FROM sqlite_sequence").all());

console.log("\n=== sqlite_sequence (backup_stage1a) ===");
console.table(backupDb.prepare("SELECT * FROM sqlite_sequence").all());

db.close();
backupDb.close();
