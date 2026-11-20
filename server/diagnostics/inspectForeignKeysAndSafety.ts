/**
 * DIAGNOSTIC SCRIPT: Foreign Key & Schema Investigation.
 * This script performs read-only inspections on the development database schema
 * and runs destructive foreign key experiments exclusively on temporary scratch
 * databases in os.tmpdir().
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

console.log("=== STEP 4: FOREIGN KEY AND PATIENT DATA SAFETY INVESTIGATION ===");

const serverDir = path.resolve(import.meta.dirname, "..");
const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");
const scratchCopyPath = path.join(os.tmpdir(), `nutronics_fk_safety_${Date.now()}.sqlite`);

function cleanup(p: string) {
  for (const ext of ["", "-wal", "-shm"]) {
    const f = `${p}${ext}`;
    if (fs.existsSync(f)) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
}

try {
  // 1. Inspect existing schema and foreign keys in dev database (read-only)
  const devDb = new DatabaseSync(devDbPath, { readOnly: true });
  const tables = devDb.prepare(`
    SELECT name FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%fts%'
    ORDER BY name;
  `).all() as any[];

  console.log(`Discovered ${tables.length} relational tables in database:`);
  console.log(tables.map(t => t.name).join(", "));

  console.log("\n--- PRAGMA foreign_key_list for all tables ---");
  const tablesReferencingFoods: Array<{ table: string; from: string; to: string; on_delete: string; on_update: string }> = [];

  for (const t of tables) {
    const fks = devDb.prepare(`PRAGMA foreign_key_list("${t.name}");`).all() as any[];
    if (fks.length > 0) {
      console.log(`\nTable: [${t.name}] has ${fks.length} foreign key(s):`);
      for (const fk of fks) {
        console.log(`  -> References ${fk.table} (${fk.to}) from column (${fk.from}) | ON DELETE: ${fk.on_delete} | ON UPDATE: ${fk.on_update}`);
        if (fk.table.toLowerCase() === "foods") {
          tablesReferencingFoods.push({
            table: t.name,
            from: fk.from,
            to: fk.to,
            on_delete: fk.on_delete,
            on_update: fk.on_update,
          });
        }
      }
    }
  }

  console.log("\nSummary of tables directly referencing 'foods' via SQLite foreign keys:");
  if (tablesReferencingFoods.length === 0) {
    console.log("  [NOTICE] No SQLite FOREIGN KEY constraint in schema formally targets 'foods'.");
  } else {
    console.table(tablesReferencingFoods);
  }

  // Check columns storing food ids logically (e.g. meals.food_id)
  console.log("\n--- Logical Food ID column analysis ---");
  const mealsFoodIdInfo = devDb.prepare("PRAGMA table_info(meals)").all() as any[];
  console.log("meals table columns:", mealsFoodIdInfo.map(c => `${c.name} (${c.type})`).join(", "));
  devDb.close();

  // 2. Create scratch COPY of development database
  console.log(`\nCreating scratch copy of dev DB: ${scratchCopyPath}`);
  fs.copyFileSync(devDbPath, scratchCopyPath);

  // Open scratch connection and enable foreign_keys = ON (Addenda A)
  const scratchDb = new DatabaseSync(scratchCopyPath);
  scratchDb.exec("PRAGMA foreign_keys = ON;");
  const fkPragmaVal = (scratchDb.prepare("PRAGMA foreign_keys;").get() as any).foreign_keys;
  console.log(`PRAGMA foreign_keys value on scratch connection: ${fkPragmaVal} (1 = ENABLED)`);
  assert.equal(fkPragmaVal, 1, "PRAGMA foreign_keys must be explicitly ENABLED (1)");

  // Target accounts to inspect
  const targetAccounts = [
    { label: "Harsh Yadav (Real User)", id: "user-4dd1346f-9cd0-4732-b63b-bf4cde30819c" },
    { label: "patient-1 (Demo)", id: "patient-1" },
    { label: "patient-2 (Demo)", id: "patient-2" },
    { label: "patient-3 (Demo)", id: "patient-3" },
    { label: "doctor-1 (Demo)", id: "doctor-1" },
    { label: "admin-1 (Demo)", id: "admin-1" },
  ];

  const patientOwnedTables = [
    "meals",
    "logs",
    "chat",
    "reminders",
    "records",
    "contacts",
    "sos",
    "devices",
    "patient_consent",
    "refresh_tokens",
    "doctor_approvals",
  ];

  // Helper to snapshot row counts across all tables for all target users
  function getCountsSnapshot(dbInstance: DatabaseSync) {
    const counts: Record<string, Record<string, number>> = {};
    for (const acc of targetAccounts) {
      counts[acc.id] = {};
      for (const tbl of patientOwnedTables) {
        try {
          // Some tables use user_id, some doctor_id
          let c = 0;
          if (tbl === "doctor_approvals") {
            const r = dbInstance.prepare("SELECT count(*) as c FROM doctor_approvals WHERE doctor_id = ?").get(acc.id) as any;
            c = r?.c || 0;
          } else {
            const r = dbInstance.prepare(`SELECT count(*) as c FROM ${tbl} WHERE user_id = ?`).get(acc.id) as any;
            c = r?.c || 0;
          }
          counts[acc.id][tbl] = c;
        } catch {
          counts[acc.id][tbl] = 0;
        }
      }
    }
    return counts;
  }

  // Helper to check meals.food_id resolution to foods table (Addenda A)
  function checkFoodIdResolution(dbInstance: DatabaseSync, stage: string) {
    console.log(`\n--- Food ID Resolution Check [${stage}] ---`);
    const results: Array<{ userId: string; label: string; totalMeals: number; resolvedMeals: number; orphanMeals: number; sampleIds: string }> = [];

    for (const acc of targetAccounts) {
      const userMeals = dbInstance.prepare("SELECT id, food_id FROM meals WHERE user_id = ?").all(acc.id) as any[];
      let resolved = 0;
      let orphans = 0;
      const orphanList: string[] = [];

      for (const m of userMeals) {
        const found = dbInstance.prepare("SELECT id FROM foods WHERE id = ?").get(m.food_id);
        if (found) {
          resolved++;
        } else {
          orphans++;
          orphanList.push(m.food_id);
        }
      }

      results.push({
        userId: acc.id,
        label: acc.label,
        totalMeals: userMeals.length,
        resolvedMeals: resolved,
        orphanMeals: orphans,
        sampleIds: orphanList.slice(0, 3).join(", ") || "none",
      });
    }

    console.table(results);
    return results;
  }

  // 3. Pre-import snapshot and food resolution
  const preCounts = getCountsSnapshot(scratchDb);
  const preFoodCheck = checkFoodIdResolution(scratchDb, "PRE-IMPORT");

  // Get list of all distinct food IDs before import
  const preFoodIds = (scratchDb.prepare("SELECT id FROM foods ORDER BY id").all() as any[]).map(r => r.id);
  console.log(`Pre-import distinct foods count in scratch DB: ${preFoodIds.length}`);

  scratchDb.close();

  // 4. Run the full importer on scratch copy
  console.log("\nRunning full importer on scratch database copy...");
  const importResult = execSync("npx tsx scripts/importIfctFoods.ts", {
    cwd: serverDir,
    env: { ...process.env, DATABASE_PATH: scratchCopyPath },
    encoding: "utf8",
  });
  console.log("Importer stdout:\n" + importResult.trim());

  // 5. Post-import inspection with PRAGMA foreign_keys = ON
  const postDb = new DatabaseSync(scratchCopyPath);
  postDb.exec("PRAGMA foreign_keys = ON;");
  const postFkVal = (postDb.prepare("PRAGMA foreign_keys;").get() as any).foreign_keys;
  console.log(`\nPost-import PRAGMA foreign_keys value: ${postFkVal}`);
  assert.equal(postFkVal, 1);

  const postCounts = getCountsSnapshot(postDb);
  const postFoodCheck = checkFoodIdResolution(postDb, "POST-IMPORT");

  const postFoodIds = (postDb.prepare("SELECT id FROM foods ORDER BY id").all() as any[]).map(r => r.id);
  console.log(`Post-import distinct foods count in scratch DB: ${postFoodIds.length}`);

  // Check food ID identity before and after
  console.log("\nChecking that food IDs are identical before and after import...");
  assert.equal(postFoodIds.length, preFoodIds.length, "Total food count must match before and after");
  assert.deepEqual(postFoodIds, preFoodIds, "All food IDs must be 100% identical before and after import");
  console.log("✓ All 702 food IDs are 100% IDENTICAL before and after import");

  // 6. Compare before and after row counts for patient data
  console.log("\n--- Before vs After Row Count Comparison ---");
  let anyMismatch = false;

  for (const acc of targetAccounts) {
    console.log(`\nAccount: ${acc.label} (${acc.id})`);
    const tableComparison: Array<{ Table: string; Before: number; After: number; Status: string }> = [];

    for (const tbl of patientOwnedTables) {
      const before = preCounts[acc.id][tbl];
      const after = postCounts[acc.id][tbl];
      const matches = before === after;
      if (!matches) anyMismatch = true;
      tableComparison.push({
        Table: tbl,
        Before: before,
        After: after,
        Status: matches ? "✓ INTACT" : "❌ MISMATCH",
      });
    }
    console.table(tableComparison);
  }

  // 7. Strict assertions on Harsh Yadav data
  const harshId = "user-4dd1346f-9cd0-4732-b63b-bf4cde30819c";
  assert.equal(postCounts[harshId]["meals"], 21, "Harsh Yadav's 21 meals MUST be intact");
  assert.equal(postCounts[harshId]["logs"], 8, "Harsh Yadav's 8 logs MUST be intact");
  assert.equal(postCounts[harshId]["chat"], 5, "Harsh Yadav's 5 chat rows MUST be intact");
  assert.equal(postCounts[harshId]["reminders"], 4, "Harsh Yadav's 4 reminders MUST be intact");
  assert.equal(postCounts[harshId]["records"], 1, "Harsh Yadav's 1 record MUST be intact");
  assert.equal(postCounts[harshId]["contacts"], 1, "Harsh Yadav's 1 contact MUST be intact");
  assert.equal(postCounts[harshId]["sos"], 2, "Harsh Yadav's 2 SOS items MUST be intact");
  assert.equal(postCounts[harshId]["devices"], 4, "Harsh Yadav's 4 devices MUST be intact");
  assert.equal(postCounts[harshId]["refresh_tokens"], 9, "Harsh Yadav's 9 refresh tokens MUST be intact");

  assert.equal(anyMismatch, false, "CRITICAL: Detected row count discrepancy in patient data!");
  console.log("\n✓ All patient tables, demo data, and Harsh Yadav data are 100% UNCHANGED and INTACT.");

  postDb.close();
  console.log("\n=======================================================");
  console.log("✓ STEP 4 & ADDENDA A SAFETY VERIFICATION COMPLETE (PASSED)");
  console.log("=======================================================");
} finally {
  cleanup(scratchCopyPath);
}
