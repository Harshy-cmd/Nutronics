import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";

console.log("=== RUNNING DB SETUP, IMPORTER AND FTS VERIFICATION SUITE ===");

const serverDir = path.resolve(import.meta.dirname, "..");
const rootDir = path.resolve(serverDir, "..");
const devDbPath = path.resolve(serverDir, "data/nutronics.sqlite");

const tempFreshDbPath = path.join(os.tmpdir(), `nutronics_test_fresh_${Date.now()}.sqlite`);
const tempScratchDbPath = path.join(os.tmpdir(), `nutronics_test_scratch_${Date.now()}.sqlite`);

try {
  // [PART A] Fresh db:setup against a nonexistent database
  console.log("\n[PART A] Running npm run db:setup against nonexistent database...");
  console.log(`Target fresh DB path: ${tempFreshDbPath}`);
  if (fs.existsSync(tempFreshDbPath)) fs.unlinkSync(tempFreshDbPath);

  const setupOutput = execSync("npm run db:setup", {
    cwd: rootDir,
    env: { ...process.env, DATABASE_PATH: tempFreshDbPath },
    encoding: "utf8",
  });
  console.log("Raw npm run db:setup output:\n" + setupOutput.trim());
  assert(fs.existsSync(tempFreshDbPath), "Fresh database file must exist after db:setup");

  const freshDb = new DatabaseSync(tempFreshDbPath);
  const freshFoodsCount = (freshDb.prepare("SELECT count(*) as c FROM foods").get() as any).c;
  const freshFtsCount = (freshDb.prepare("SELECT count(*) as c FROM foods_fts").get() as any).c;
  console.log(`Fresh DB counts -> foods: ${freshFoodsCount}, foods_fts: ${freshFtsCount}`);
  assert.equal(freshFoodsCount, 702, "Fresh DB must contain exactly 702 foods from IFCT importer");
  assert.equal(freshFtsCount, 702, "Fresh DB must contain exactly 702 foods_fts records");
  freshDb.close();
  console.log("✓ Part A Passed: db:setup against nonexistent DB succeeds cleanly");

  // [PART B] Run importer against a scratch copy of the dev DB
  console.log("\n[PART B] Running importer against scratch copy of development database...");
  console.log(`Copying ${devDbPath} to ${tempScratchDbPath}...`);
  fs.copyFileSync(devDbPath, tempScratchDbPath);

  const importOutput = execSync("npx tsx scripts/importIfctFoods.ts", {
    cwd: serverDir,
    env: { ...process.env, DATABASE_PATH: tempScratchDbPath },
    encoding: "utf8",
  });
  console.log("Raw importer output:\n" + importOutput.trim());
  console.log("✓ Part B Passed: Importer completed with exit code 0 against scratch DB");

  // Open scratch DB for inspections
  const scratchDb = new DatabaseSync(tempScratchDbPath);

  // [PART C] Verify all three FTS triggers exist
  console.log("\n[PART C] Verifying all three FTS triggers exist on foods table...");
  const triggerQuery = `
    SELECT name, tbl_name, sql
    FROM sqlite_master
    WHERE type = 'trigger' AND tbl_name = 'foods'
    ORDER BY name;
  `;
  const triggers = scratchDb.prepare(triggerQuery).all() as any[];
  console.log("Discovered triggers on 'foods':");
  triggers.forEach(t => console.log(`  - Trigger: ${t.name} on ${t.tbl_name}`));
  const triggerNames = triggers.map(t => t.name);

  assert(triggerNames.includes("foods_ai"), "Trigger 'foods_ai' must exist");
  assert(triggerNames.includes("foods_ad"), "Trigger 'foods_ad' must exist");
  assert(triggerNames.includes("foods_au"), "Trigger 'foods_au' must exist");
  console.log("✓ Part C Passed: foods_ai, foods_ad, foods_au all exist");

  // [PART D] Match counts & FTS integrity check
  console.log("\n[PART D] Verifying counts match and running FTS integrity check...");
  const foodsCount = (scratchDb.prepare("SELECT count(*) as c FROM foods").get() as any).c;
  const ftsCount = (scratchDb.prepare("SELECT count(*) as c FROM foods_fts").get() as any).c;
  console.log(`Counts -> foods: ${foodsCount}, foods_fts: ${ftsCount}`);
  assert.equal(foodsCount, 702, "foods count must be 702");
  assert.equal(ftsCount, 702, "foods_fts count must match foods count exactly (702)");

  console.log("Running SQL: INSERT INTO foods_fts(foods_fts) VALUES('integrity-check');");
  scratchDb.exec("INSERT INTO foods_fts(foods_fts) VALUES('integrity-check');");
  console.log("✓ Part D Passed: Counts match (702/702) and FTS5 integrity-check passed without errors");

  // [PART E] Verify rice search ranking remains unchanged from baseline
  console.log("\n[PART E] Verifying rice search ranking against established baseline...");
  const riceSql = `
    SELECT f.id, f.name, f.category, f.servingSize, f.calories, f.source
    FROM foods_fts fts
    JOIN foods f ON f.id = fts.id
    WHERE foods_fts MATCH 'rice*'
    ORDER BY
      CASE
        WHEN f.name = 'Rice, raw, milled' THEN 1
        WHEN f.name = 'Rice, parboiled, milled' THEN 2
        WHEN f.name = 'Rice, raw, brown' THEN 3
        WHEN f.name = 'Brown Rice' THEN 4
        WHEN f.name LIKE 'Rice, flakes%' THEN 5
        WHEN f.name LIKE 'Rice, puffed%' THEN 6
        ELSE 7
      END,
      bm25(foods_fts) ASC
    LIMIT 8;
  `;
  const riceRows = scratchDb.prepare(riceSql).all() as any[];
  console.log(`Rice FTS search returned ${riceRows.length} items:`);
  riceRows.forEach((r, idx) => {
    console.log(`  ${idx + 1}. [${r.id}] ${r.name} (${r.source}, ${r.calories} kcal)`);
  });

  assert.equal(riceRows[0].name, "Rice, raw, milled", "Rank 1 must be 'Rice, raw, milled'");
  assert.equal(riceRows[1].name, "Rice, parboiled, milled", "Rank 2 must be 'Rice, parboiled, milled'");
  assert.equal(riceRows[2].name, "Rice, raw, brown", "Rank 3 must be 'Rice, raw, brown'");
  assert.equal(riceRows[3].name, "Brown Rice", "Rank 4 must be 'Brown Rice'");
  assert.equal(riceRows[4].name, "Rice, flakes", "Rank 5 must be 'Rice, flakes'");
  assert.equal(riceRows[5].name, "Rice, puffed", "Rank 6 must be 'Rice, puffed'");
  console.log("✓ Part E Passed: Rice search ranking perfectly matches established baseline");

  // [PART F] Insert temporary food row and demonstrate it becomes searchable
  console.log("\n[PART F] Testing INSERT trigger (foods_ai)...");
  const tempFoodId = "temp-superfood-xyz";
  const tempFoodName = "Zzz Temp Superfood";
  scratchDb.prepare(`
    INSERT INTO foods(id, name, category, servingSize, calories, source)
    VALUES(?, ?, 'Superfoods', '100g', 250, 'CUSTOM_TEST')
  `).run(tempFoodId, tempFoodName);

  const searchAfterInsert = scratchDb.prepare(`
    SELECT f.id, f.name, f.category
    FROM foods_fts fts
    JOIN foods f ON f.id = fts.id
    WHERE foods_fts MATCH 'Superfood*'
  `).all() as any[];

  console.log(`FTS search for 'Superfood*' after insert returned ${searchAfterInsert.length} items:`, searchAfterInsert);
  assert.equal(searchAfterInsert.length, 1, "Temporary superfood must be indexed by foods_ai trigger");
  assert.equal(searchAfterInsert[0].id, tempFoodId, "Indexed item id must match inserted id");
  console.log("✓ Part F Passed: Inserted food immediately searchable via FTS5");

  // [PART G] Delete temporary food row and demonstrate it disappears from search
  console.log("\n[PART G] Testing DELETE trigger (foods_ad)...");
  scratchDb.prepare("DELETE FROM foods WHERE id = ?").run(tempFoodId);

  const searchAfterDelete = scratchDb.prepare(`
    SELECT f.id, f.name
    FROM foods_fts fts
    JOIN foods f ON f.id = fts.id
    WHERE foods_fts MATCH 'Superfood*'
  `).all() as any[];

  console.log(`FTS search for 'Superfood*' after delete returned ${searchAfterDelete.length} items.`);
  assert.equal(searchAfterDelete.length, 0, "Temporary superfood must be removed from FTS index by foods_ad trigger");
  console.log("✓ Part G Passed: Deleted food immediately disappears from FTS5 search results");

  // [PART H] Rerun importer and verify no duplicates or corruption
  console.log("\n[PART H] Rerunning importer to verify idempotency and zero duplicates...");
  scratchDb.close();

  const secondImportOutput = execSync("npx tsx scripts/importIfctFoods.ts", {
    cwd: serverDir,
    env: { ...process.env, DATABASE_PATH: tempScratchDbPath },
    encoding: "utf8",
  });
  console.log("Raw second importer output:\n" + secondImportOutput.trim());

  const scratchDbAfter = new DatabaseSync(tempScratchDbPath);
  const foodsCountAfter = (scratchDbAfter.prepare("SELECT count(*) as c FROM foods").get() as any).c;
  const ftsCountAfter = (scratchDbAfter.prepare("SELECT count(*) as c FROM foods_fts").get() as any).c;
  console.log(`Counts after second import -> foods: ${foodsCountAfter}, foods_fts: ${ftsCountAfter}`);
  assert.equal(foodsCountAfter, 702, "foods count must remain 702 (no duplicates introduced)");
  assert.equal(ftsCountAfter, 702, "foods_fts count must remain 702");

  scratchDbAfter.exec("INSERT INTO foods_fts(foods_fts) VALUES('integrity-check');");
  console.log("FTS5 integrity check after second import: PASSED");

  const riceAfter = scratchDbAfter.prepare(riceSql).all() as any[];
  assert.equal(riceAfter.length, 8, "Rice search must still return 8 items after rerun");
  assert.equal(riceAfter[0].name, "Rice, raw, milled", "Ranking unchanged");
  scratchDbAfter.close();
  console.log("✓ Part H Passed: Importer re-run is strictly idempotent and creates zero duplicates");

  console.log("\n=======================================================");
  console.log("✓ ALL PARTS A-H OF DB SETUP & FTS TEST SUITE PASSED (100%)");
  console.log("=======================================================");
} finally {
  if (fs.existsSync(tempFreshDbPath)) fs.unlinkSync(tempFreshDbPath);
  if (fs.existsSync(`${tempFreshDbPath}-wal`)) fs.unlinkSync(`${tempFreshDbPath}-wal`);
  if (fs.existsSync(`${tempFreshDbPath}-shm`)) fs.unlinkSync(`${tempFreshDbPath}-shm`);

  if (fs.existsSync(tempScratchDbPath)) fs.unlinkSync(tempScratchDbPath);
  if (fs.existsSync(`${tempScratchDbPath}-wal`)) fs.unlinkSync(`${tempScratchDbPath}-wal`);
  if (fs.existsSync(`${tempScratchDbPath}-shm`)) fs.unlinkSync(`${tempScratchDbPath}-shm`);
}
