/**
 * Migration: Set sodiumMg, potassiumMg, phosphorusMg to NULL for approved "likely missing" rows.
 * DO NOT RUN automatically — requires explicit review & confirmation of APPROVED_LIKELY_MISSING_IDS.
 */

import { db } from "../src/db/schema.js";

// All 14 zero-mineral rows (IFCT-T001..IFCT-T014) are pure Edible Oils and Fats ("plausibly genuine zero").
// Leave APPROVED_LIKELY_MISSING_IDS empty unless the reviewer marks any specific IDs as "likely missing".
export const APPROVED_LIKELY_MISSING_IDS: string[] = [];

export function runNullLikelyMissingMineralsMigration(ids: string[] = APPROVED_LIKELY_MISSING_IDS): number {
  if (ids.length === 0) {
    console.log("No approved IDs specified; 0 rows updated.");
    return 0;
  }
  const stmt = db.prepare(
    "UPDATE foods SET sodiumMg = NULL, potassiumMg = NULL, phosphorusMg = NULL WHERE id = ?"
  );
  let updated = 0;
  db.exec("BEGIN TRANSACTION;");
  try {
    for (const id of ids) {
      const info = stmt.run(id);
      updated += info.changes;
    }
    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }
  console.log(`Updated ${updated} rows to NULL minerals.`);
  return updated;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runNullLikelyMissingMineralsMigration();
}
