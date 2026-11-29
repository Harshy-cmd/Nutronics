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

function verifyFoodDataCorrections(dbInstance: DatabaseSync, dbLabel: string) {
  console.log(`Verifying food data corrections and source breakdowns on ${dbLabel}...`);
  const ifct0 = (dbInstance.prepare("SELECT count(*) as c FROM foods WHERE source = 'IFCT2017' AND isEstimated = 0").get() as any).c;
  const ifct1 = (dbInstance.prepare("SELECT count(*) as c FROM foods WHERE source = 'IFCT2017' AND isEstimated = 1").get() as any).c;
  const recipeEst = (dbInstance.prepare("SELECT count(*) as c FROM foods WHERE source = 'IFCT_RECIPE_ESTIMATE'").get() as any).c;
  const legacy = (dbInstance.prepare("SELECT count(*) as c FROM foods WHERE source = 'LEGACY_UNVERIFIED'").get() as any).c;
  console.log(`  Source breakdown: IFCT2017(0)=${ifct0}, IFCT2017(1)=${ifct1}, IFCT_RECIPE_ESTIMATE=${recipeEst}, LEGACY_UNVERIFIED=${legacy}`);
  assert.equal(ifct0, 557, `${dbLabel}: IFCT2017 isEstimated=0 count must be 557`);
  assert.equal(ifct1, 2, `${dbLabel}: IFCT2017 isEstimated=1 count must be 2 (Chicken Breast & Salmon)`);
  assert.equal(recipeEst, 14, `${dbLabel}: IFCT_RECIPE_ESTIMATE count must be 14 (excluding Sprouts)`);
  assert.equal(legacy, 129, `${dbLabel}: LEGACY_UNVERIFIED count must be 129 (including Sprouts)`);

  const spinach = dbInstance.prepare("SELECT * FROM foods WHERE id = 'food-029'").get() as any;
  assert(spinach, `${dbLabel}: Spinach (food-029) must exist`);
  assert.equal(spinach.servingSize, "100 g (~3 cups raw leaves)", `${dbLabel}: Spinach servingSize must be '100 g (~3 cups raw leaves)'`);
  assert.equal(spinach.calories, 24.4, `${dbLabel}: Spinach calories must be 24.4`);
  assert.equal(spinach.preparationState, "raw", `${dbLabel}: Spinach preparationState must be 'raw'`);

  const quinoa = dbInstance.prepare("SELECT * FROM foods WHERE id = 'food-034'").get() as any;
  assert(quinoa, `${dbLabel}: Quinoa (food-034) must exist`);
  assert.equal(quinoa.servingSize, "100 g raw dry", `${dbLabel}: Quinoa servingSize must be '100 g raw dry'`);
  assert.equal(quinoa.calories, 328.4, `${dbLabel}: Quinoa calories must be 328.4`);
  assert.equal(quinoa.isEstimated, 0, `${dbLabel}: Quinoa isEstimated must be 0`);
  assert.equal(quinoa.preparationState, "raw", `${dbLabel}: Quinoa preparationState must be 'raw'`);

  const sprouts = dbInstance.prepare("SELECT * FROM foods WHERE id = 'food-012'").get() as any;
  assert(sprouts, `${dbLabel}: Sprouts (food-012) must exist`);
  assert.equal(sprouts.source, "LEGACY_UNVERIFIED", `${dbLabel}: Sprouts source must be LEGACY_UNVERIFIED`);
  assert.equal(sprouts.calories, null, `${dbLabel}: Sprouts calories must be null`);
  assert.equal(sprouts.proteinG, null, `${dbLabel}: Sprouts proteinG must be null`);
  assert.equal(sprouts.isEstimated, 1, `${dbLabel}: Sprouts isEstimated must be 1`);
  assert.equal(sprouts.preparationState, "raw", `${dbLabel}: Sprouts preparationState must be 'raw'`);
}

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
  verifyFoodDataCorrections(freshDb, "Fresh DB");
  freshDb.close();
  console.log("✓ Part A Passed: db:setup against nonexistent DB succeeds cleanly");

  // [PART B] Run importer against a scratch copy of the dev DB
  console.log("\n[PART B] Running importer against scratch copy of development database...");
  console.log(`Snapshotting ${devDbPath} to ${tempScratchDbPath} via read-only VACUUM INTO...`);
  const readOnlyDev = new DatabaseSync(devDbPath, { readOnly: true });
  readOnlyDev.exec(`VACUUM INTO '${tempScratchDbPath.replace(/'/g, "''")}';`);
  readOnlyDev.close();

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
  verifyFoodDataCorrections(scratchDb, "Scratch Dev DB");
  console.log("✓ Part D Passed: Counts match (702/702) and FTS5 integrity-check passed without errors");

  // [PART E] Verify rice search ranking via foodRepository.searchFoods
  console.log("\n[PART E] Verifying rice search ranking via foodRepository.searchFoods (high limit: 50)...");
  process.env.DATABASE_PATH = tempScratchDbPath;
  assert(process.env.DATABASE_PATH.startsWith(os.tmpdir()), "CRITICAL: DATABASE_PATH must reside inside os.tmpdir()!");
  console.log(`[TEST DB] Running searchFoods against isolated scratch DB: ${process.env.DATABASE_PATH}`);
  const { foodRepository, ALLOWED_FOOD_SOURCES } = await import("../src/db/repositories/foodRepository.js");

  // Verify allowed-source list strictly contains ONLY IFCT2017 and IFCT_RECIPE_ESTIMATE
  console.log("  Verifying ALLOWED_FOOD_SOURCES contains only IFCT2017 and IFCT_RECIPE_ESTIMATE...");
  assert.deepEqual(
    [...ALLOWED_FOOD_SOURCES],
    ["IFCT2017", "IFCT_RECIPE_ESTIMATE"],
    "ALLOWED_FOOD_SOURCES must strictly contain only IFCT2017 and IFCT_RECIPE_ESTIMATE (zero USDA_FDC)"
  );
  console.log("  ✓ ALLOWED_FOOD_SOURCES verified: ['IFCT2017', 'IFCT_RECIPE_ESTIMATE']");

  const riceRows = foodRepository.searchFoods("rice", 50);
  console.log(`foodRepository.searchFoods('rice', 50) returned ${riceRows.length} items:`);
  riceRows.forEach((r, idx) => {
    console.log(`  ${idx + 1}. [${r.id}] ${r.name} (${r.source}, ${r.calories} kcal)`);
  });

  const expectedPrefixIds = [
    "IFCT-A015", // Rice, raw, milled
    "IFCT-A014", // Rice, parboiled, milled
    "IFCT-A013", // Rice, raw, brown
    "food-007",  // Brown Rice
    "IFCT-A011", // Rice, flakes
    "IFCT-A012", // Rice, puffed
    "IFCT-B023", // Ricebean
    "IFCT-T008", // Rice bran oil
  ];

  assert(riceRows.length >= expectedPrefixIds.length, `Expected at least ${expectedPrefixIds.length} rice search results, got ${riceRows.length}`);
  for (let i = 0; i < expectedPrefixIds.length; i++) {
    assert.equal(riceRows[i].id, expectedPrefixIds[i], `Rank ${i + 1} item ID must be ${expectedPrefixIds[i]}, got ${riceRows[i].id}`);
  }

  // Assert NO LEGACY_UNVERIFIED rows appear across ALL search results (up to limit 50)
  const legacyRows = riceRows.filter(r => r.source === "LEGACY_UNVERIFIED");
  assert.equal(legacyRows.length, 0, "foodRepository.searchFoods must strictly exclude LEGACY_UNVERIFIED foods across ALL results!");

  // Adversarial check: Insert a LEGACY_UNVERIFIED row named 'Rice test' and assert it never appears in searchFoods
  console.log("  Testing adversarial insertion: inserting 'Rice test' with source='LEGACY_UNVERIFIED' into scratch DB...");
  scratchDb.prepare(`
    INSERT INTO foods(id, name, category, servingSize, calories, source)
    VALUES('temp-legacy-rice-test', 'Rice test', 'Cereals', '100g', NULL, 'LEGACY_UNVERIFIED')
  `).run();

  const searchWithAdversarialLegacy = foodRepository.searchFoods("rice", 50);
  const foundAdversarial = searchWithAdversarialLegacy.some(r => r.id === "temp-legacy-rice-test" || r.name === "Rice test");
  assert.equal(foundAdversarial, false, "Inserted LEGACY_UNVERIFIED food 'Rice test' MUST NOT appear in searchFoods results!");
  const legacyAfterAdversarial = searchWithAdversarialLegacy.filter(r => r.source === "LEGACY_UNVERIFIED");
  assert.equal(legacyAfterAdversarial.length, 0, "Zero LEGACY_UNVERIFIED rows must appear even when 'Rice test' exists in DB");

  // Clean up adversarial test food from scratch DB
  scratchDb.prepare("DELETE FROM foods WHERE id = 'temp-legacy-rice-test'").run();
  console.log("  ✓ Adversarially inserted 'Rice test' (LEGACY_UNVERIFIED) verified completely excluded from search results");

  // Adversarial check: Insert a USDA_FDC row and assert it never appears in searchFoods
  console.log("  Testing USDA_FDC exclusion: inserting 'Rice USDA test' with source='USDA_FDC' into scratch DB...");
  scratchDb.prepare(`
    INSERT INTO foods(id, name, category, servingSize, calories, source)
    VALUES('temp-usda-rice-test', 'Rice USDA test', 'Cereals', '100g', 130, 'USDA_FDC')
  `).run();

  const searchWithAdversarialUsda = foodRepository.searchFoods("rice", 50);
  const foundUsda = searchWithAdversarialUsda.some(r => r.id === "temp-usda-rice-test" || r.source === "USDA_FDC");
  assert.equal(foundUsda, false, "Inserted food with source='USDA_FDC' MUST NOT appear in searchFoods results!");
  scratchDb.prepare("DELETE FROM foods WHERE id = 'temp-usda-rice-test'").run();
  console.log("  ✓ Adversarially inserted food (USDA_FDC) verified completely excluded from search results");

  // Verify foodRepository.getById for corrected foods
  const repoSpinach = foodRepository.getById("food-029")!;
  assert(repoSpinach, "foodRepository: Spinach must exist");
  assert.equal(repoSpinach.servingSize, "100 g (~3 cups raw leaves)");
  assert.equal(repoSpinach.servingGrams, 100);
  assert.equal(repoSpinach.nutrientBasis, "per_serving");
  assert.equal(repoSpinach.calories, 24.4);
  assert.equal(repoSpinach.preparationState, "raw");

  const repoQuinoa = foodRepository.getById("food-034")!;
  assert(repoQuinoa, "foodRepository: Quinoa must exist");
  assert.equal(repoQuinoa.servingSize, "100 g raw dry");
  assert.equal(repoQuinoa.servingGrams, 100);
  assert.equal(repoQuinoa.nutrientBasis, "per_serving");
  assert.equal(repoQuinoa.calories, 328.4);
  assert.equal(repoQuinoa.isEstimated, false);
  assert.equal(repoQuinoa.preparationState, "raw");

  const repoSprouts = foodRepository.getById("food-012")!;
  assert(repoSprouts, "foodRepository: Sprouts must exist");
  assert.equal(repoSprouts.source, "LEGACY_UNVERIFIED");
  assert.equal(repoSprouts.isUnverified, true);
  assert.equal(repoSprouts.calories, null);
  assert.equal(repoSprouts.preparationState, "raw");
  console.log("  ✓ foodRepository.getById verified for Spinach, Quinoa, and Sprouts");

  console.log("✓ Part E Passed: searchFoods returns exact expected 8 ordered prefix items with zero LEGACY_UNVERIFIED rows across all results");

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

  const riceAfter = foodRepository.searchFoods("rice", 50);
  assert(riceAfter.length >= 8, "Rice search must return at least 8 items after rerun");
  assert.equal(riceAfter[0].id, "IFCT-A015", "Ranking unchanged");
  assert.equal(riceAfter.filter(r => r.source === "LEGACY_UNVERIFIED").length, 0, "No legacy foods after rerun across all 50 results");
  scratchDbAfter.close();
  console.log("✓ Part H Passed: Importer re-run is strictly idempotent and creates zero duplicates");

  console.log("\n=======================================================");
  console.log("✓ ALL PARTS A-H OF DB SETUP & FTS TEST SUITE PASSED (100%)");
  console.log("=======================================================");
} finally {
  try {
    const { db } = await import("../src/db/schema.js");
    db.close();
  } catch {}

  for (const ext of ["", "-wal", "-shm"]) {
    const freshFile = `${tempFreshDbPath}${ext}`;
    if (fs.existsSync(freshFile)) {
      try { fs.unlinkSync(freshFile); } catch {}
    }
    const scratchFile = `${tempScratchDbPath}${ext}`;
    if (fs.existsSync(scratchFile)) {
      try { fs.unlinkSync(scratchFile); } catch {}
    }
  }
}
