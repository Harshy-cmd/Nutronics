import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";

console.log("=== PREPARATION_STATE MIGRATION & FALLBACK VERIFICATION ===");

const serverDir = path.resolve(import.meta.dirname, "..");
const preMigrationDbPath = fs.existsSync(path.resolve(serverDir, "data/backup_stage1a.sqlite"))
  ? path.resolve(serverDir, "data/backup_stage1a.sqlite")
  : path.resolve(serverDir, "data/nutronics.sqlite");
const scratchPath = path.join(os.tmpdir(), `nutronics_prep_migration_${Date.now()}.sqlite`);

try {
  // 1. Snapshot pre-migration DB via read-only VACUUM INTO
  console.log(`Snapshotting pre-migration DB to scratch path: ${scratchPath}`);
  const devDb = new DatabaseSync(preMigrationDbPath, { readOnly: true });
  devDb.exec(`VACUUM INTO '${scratchPath.replace(/'/g, "''")}';`);
  devDb.close();

  // 2. Open scratch DB and verify table_info(foods) predates preparationState column
  const scratchDb = new DatabaseSync(scratchPath);
  let cols = (scratchDb.prepare("PRAGMA table_info(foods)").all() as { name: string }[]).map(c => c.name);
  console.log("Columns on pre-migration DB foods table before migration:", cols);
  assert(!cols.includes("preparationState"), "Pre-migration DB foods table must predate preparationState column");

  // 3. Test foodRepository against scratch DB BEFORE migration (column missing)
  process.env.DATABASE_PATH = scratchPath;
  const { foodRepository } = await import("../src/db/repositories/foodRepository.js");

  const dalBefore = foodRepository.getById("IFCT-B001") || foodRepository.searchFoods("Bengal gram, dal", 5)[0];
  assert(dalBefore, "Bengal gram dal must exist in pre-migration DB");
  console.log(`Dal before migration: [${dalBefore.id}] ${dalBefore.name} -> preparationState: ${dalBefore.preparationState}`);
  assert.equal(dalBefore.preparationState, "raw", "Dal must evaluate to 'raw' via heuristic fallback before migration");

  const curryLeavesBefore = foodRepository.getById("IFCT-G010")!;
  assert(curryLeavesBefore, "Curry leaves must exist in pre-migration DB");
  console.log(`Curry leaves before migration: [${curryLeavesBefore.id}] ${curryLeavesBefore.name} -> preparationState: ${curryLeavesBefore.preparationState}`);
  assert.equal(curryLeavesBefore.preparationState, "raw", "Curry leaves must evaluate to 'raw' via heuristic fallback before migration");

  // 4. Run schema migration on scratch DB
  console.log("\nExecuting schema migration: ALTER TABLE foods ADD COLUMN preparationState TEXT DEFAULT NULL;");
  scratchDb.exec("ALTER TABLE foods ADD COLUMN preparationState TEXT DEFAULT NULL;");
  cols = (scratchDb.prepare("PRAGMA table_info(foods)").all() as { name: string }[]).map(c => c.name);
  assert(cols.includes("preparationState"), "preparationState column must exist after ALTER TABLE migration");
  console.log("✓ Column preparationState verified present in table_info(foods)");

  // 5. Test foodRepository AFTER migration but BEFORE re-import (rows have preparationState = NULL)
  console.log("\nVerifying foodRepository fallback when preparationState column exists but values are NULL (pre-re-import):");
  const dalNullCol = foodRepository.searchFoods("Bengal gram, dal", 5)[0];
  console.log(`Dal with NULL column: [${dalNullCol.id}] ${dalNullCol.name} -> preparationState: ${dalNullCol.preparationState}`);
  assert.equal(dalNullCol.preparationState, "raw", "Dal must still evaluate to 'raw' when column value is NULL");

  const curryLeavesNullCol = foodRepository.getById("IFCT-G010")!;
  console.log(`Curry leaves with NULL column: [${curryLeavesNullCol.id}] ${curryLeavesNullCol.name} -> preparationState: ${curryLeavesNullCol.preparationState}`);
  assert.equal(curryLeavesNullCol.preparationState, "raw", "Curry leaves must still evaluate to 'raw' when column value is NULL");

  // 6. Run importer on scratch DB to populate explicit preparationState, corrected Spinach, Quinoa, and exclude Sprouts
  console.log("\nRunning importIfct() on scratch DB to populate explicit preparationState...");
  scratchDb.close();
  const { importIfct } = await import("./importIfctFoods.js");
  importIfct();

  // 7. Verify Spinach and Quinoa post-import
  console.log("\nVerifying Spinach (food-029) and Quinoa (food-034) post-import:");
  const spinach = foodRepository.getById("food-029")!;
  assert(spinach, "Spinach (food-029) must exist");
  console.log("Spinach (food-029):", {
    name: spinach.name,
    servingSize: spinach.servingSize,
    servingGrams: spinach.servingGrams,
    nutrientBasis: spinach.nutrientBasis,
    calories: spinach.calories,
    preparationState: spinach.preparationState,
  });
  assert(spinach.servingSize.includes("~3 cups raw leaves"), "Spinach servingSize must include '~3 cups raw leaves'");
  assert.equal(spinach.servingGrams, 100, "Spinach servingGrams must be 100");
  assert.equal(spinach.nutrientBasis, "per_serving", "Spinach nutrientBasis must be 'per_serving'");
  assert.equal(spinach.calories, 24.4, "Spinach calories must be 24.4");
  assert.equal(spinach.preparationState, "raw", "Spinach preparationState must be 'raw'");

  const quinoa = foodRepository.getById("food-034")!;
  assert(quinoa, "Quinoa (food-034) must exist");
  console.log("Quinoa (food-034):", {
    name: quinoa.name,
    servingSize: quinoa.servingSize,
    servingGrams: quinoa.servingGrams,
    nutrientBasis: quinoa.nutrientBasis,
    calories: quinoa.calories,
    isEstimated: quinoa.isEstimated,
    preparationState: quinoa.preparationState,
  });
  assert(quinoa.servingSize.includes("raw dry"), "Quinoa servingSize must include 'raw dry'");
  assert.equal(quinoa.servingGrams, 100, "Quinoa servingGrams must be 100");
  assert.equal(quinoa.nutrientBasis, "per_serving", "Quinoa nutrientBasis must be 'per_serving'");
  assert.equal(quinoa.calories, 328.4, "Quinoa calories must be 328.4");
  assert.equal(quinoa.isEstimated, false, "Quinoa isEstimated must be false");
  assert.equal(quinoa.preparationState, "raw", "Quinoa preparationState must be 'raw'");

  console.log("\n=======================================================");
  console.log("✓ PREPARATION_STATE MIGRATION & FALLBACK VERIFIED 100%");
  console.log("=======================================================");
} finally {
  for (const ext of ["", "-wal", "-shm"]) {
    const f = `${scratchPath}${ext}`;
    if (fs.existsSync(f)) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
}
