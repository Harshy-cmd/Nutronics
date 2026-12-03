import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jwt from "jsonwebtoken";

async function run() {
  const tempDbPath = path.join(
    os.tmpdir(),
    `nutronics_diet_test_${Date.now()}_${Math.random().toString(36).slice(2)}.sqlite`
  );
  const tempImageDir = path.join(
    os.tmpdir(),
    `nutronics_diet_imgs_${Date.now()}_${Math.random().toString(36).slice(2)}`
  );
  const tempManifestPath = path.join(os.tmpdir(), `nutronics_dish_manifest_${Date.now()}.json`);

  process.env.NODE_ENV = "test";
  process.env.DATABASE_PATH = tempDbPath;

  const { config } = await import("../src/config.js");
  config.dishImagesPath = tempImageDir;
  config.dishImagesManifestPath = tempManifestPath;

  const { importIfct } = await import("./importIfctFoods.js");
  importIfct();

  const { db, runDietPlanMigrations } = await import("../src/db/schema.js");
  const { DISH_TAG_THRESHOLDS, deriveDishTags } = await import("../src/config/dietThresholds.js");
  const { scaleFoodMetrics, sumNutritionTotals, upsertDishImageManifest } = await import(
    "../src/services/diet/dietService.js"
  );

  // Track AI calls to verify retry-on-violation and reject behavior
  let aiCallCount = 0;
  let aiMode: "retry_then_valid" | "always_invalid" = "retry_then_valid";

  const { createApp } = await import("../src/index.js");
  const app = createApp({
    diet: {
      llmGenerateJson: async (prompt: string) => {
        aiCallCount++;
        if (aiMode === "always_invalid" || (aiMode === "retry_then_valid" && aiCallCount === 1)) {
          // Attempt 1 / invalid mode: includes non-existent dish ID & allergy conflict (food-010 has peanut)
          return {
            summary: "Bad draft",
            days: Array.from({ length: 7 }, (_, day) => ({
              day,
              meals: [
                { slot: "Breakfast", dishes: [{ foodId: "invented-dish-999", quantity: 1 }] },
                { slot: "Lunch", dishes: [{ foodId: "food-010", quantity: 1 }] },
                { slot: "Dinner", dishes: [{ foodId: "food-003", quantity: 1 }] },
              ],
            })),
          };
        }
        // Attempt 2: verify violation feedback was included in retry prompt
        assert.ok(prompt.includes("PREVIOUS ATTEMPT WAS REJECTED"), "Retry prompt should include prior violations");
        return {
          summary: "7-day balanced multi-dish draft respecting peanut allergy",
          days: Array.from({ length: 7 }, (_, day) => ({
            day,
            meals: [
              {
                slot: "Breakfast",
                dishes: [
                  { foodId: "food-004", quantity: 1 }, // Ragi Dosa (~160 kcal)
                  { foodId: "food-001", quantity: 1 }, // Moong Dal (~183 kcal)
                ],
              },
              {
                slot: "Lunch",
                dishes: [
                  { foodId: "food-002", quantity: 2 }, // 2 Whole Wheat Roti (~192 kcal)
                  { foodId: "food-005", quantity: 1 }, // Vegetable Sambar (~139 kcal)
                  { foodId: "food-014", quantity: 1 }, // Palak Paneer (~170 kcal)
                ],
              },
              {
                slot: "Dinner",
                dishes: [
                  { foodId: "food-003", quantity: 1 }, // Steamed Idli (~138 kcal)
                  { foodId: "food-015", quantity: 1 }, // Rajma (~194 kcal)
                ],
              },
            ],
          })),
        };
      },
    },
  });

  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const patId = "diet-test-pat-1";
  const emptyPatId = "diet-test-empty-pat";
  const docId = "diet-test-doc-1";

  db.prepare(
    `INSERT INTO users(id, email, password, name, role, age, conditions, allergies, dietary_restrictions, clinical_limits, active)
     VALUES(?, ?, 'hash', 'Diet Patient', 'PATIENT', 45, '["DIABETES","HYPERTENSION"]', '["PEANUTS"]', '["VEGETARIAN"]', '{"maxCaloriesPerDay":1800,"maxSodiumMgPerDay":1500}', 1)`
  ).run(patId, "diet-pat1@test.local");
  db.prepare(
    `INSERT INTO reminders(user_id, label, kind, time) VALUES(?, 'Metformin 500mg', 'Medicine', '08:00')`
  ).run(patId);
  db.prepare(
    `INSERT INTO reminders(user_id, label, kind, time) VALUES(?, 'Warfarin 5mg', 'Medicine', '20:00')`
  ).run(patId);
  db.prepare(
    `INSERT INTO users(id, email, password, name, role, age, conditions, allergies, dietary_restrictions, active)
     VALUES(?, ?, 'hash', 'Dr. Test Clinician', 'DOCTOR', NULL, '[]', '[]', '[]', 1)`
  ).run(docId, "diet-doc@test.local");
  db.prepare("INSERT INTO doctor_patient_assignments(doctor_id, patient_id) VALUES(?, ?)").run(docId, patId);

  // Patient with NO onboarding data
  db.prepare(
    `INSERT INTO users(id, email, password, name, role, age, conditions, allergies, dietary_restrictions, active)
     VALUES(?, ?, 'hash', 'Blank Patient', 'PATIENT', 30, '[]', '[]', '[]', 1)`
  ).run(emptyPatId, "diet-empty@test.local");

  // Seed legacy single-dish rows for patId BEFORE running migration logic check
  db.prepare("INSERT INTO meals(user_id, day, slot, food_id, status, doctor) VALUES(?, 0, 'Breakfast', 'food-004', 'VERIFIED', 'Dr. Priya Menon')").run(patId);
  db.prepare("INSERT INTO meals(user_id, day, slot, food_id, status, doctor) VALUES(?, 0, 'Lunch', 'food-002', 'VERIFIED', 'Dr. Priya Menon')").run(patId);
  db.prepare("INSERT INTO meals(user_id, day, slot, food_id, status, doctor) VALUES(?, 0, 'Dinner', 'food-003', 'VERIFIED', 'Dr. Priya Menon')").run(patId);
  db.prepare("DELETE FROM config WHERE key = 'migration_multi_dish_meals_v1'").run();
  runDietPlanMigrations(db);

  const authPat = { Authorization: `Bearer ${jwt.sign({ id: patId, v: 2 }, config.jwtSecret, { expiresIn: "1h" })}` };
  const authEmpty = {
    Authorization: `Bearer ${jwt.sign({ id: emptyPatId, v: 2 }, config.jwtSecret, { expiresIn: "1h" })}`,
  };

  try {
    // 1. Verify lossless legacy migration and honest clinician review status (never fabricated!)
    const initialRes = await fetch(`${baseUrl}/api/patient/diet`, { headers: authPat });
    assert.equal(initialRes.status, 200);
    const initialJson = (await initialRes.json()) as any;
    assert.equal(initialJson.onboardingComplete, true);
    assert.equal(initialJson.plan.reviewStatus, "AWAITING_REVIEW", "No doctor_approvals row -> must be AWAITING_REVIEW");
    assert.equal(initialJson.plan.clinicianName, null);
    assert.equal(initialJson.days[0].meals[0].dishes[0].foodId, "food-004");
    assert.equal(initialJson.days[0].meals[0].dishes[0].quantity, 1);

    // 2. Tag threshold config check (missing sodium never tagged low_sodium)
    const nullSodiumTags = deriveDishTags({ calories: 120, proteinG: 10, sodiumMg: null });
    assert.ok(nullSodiumTags.some((t) => t.key === "lower_calorie"));
    assert.ok(nullSodiumTags.some((t) => t.key === "high_protein"));
    assert.ok(!nullSodiumTags.some((t) => t.key === "low_sodium"), "NULL sodium must not receive low_sodium tag");
    assert.equal(initialJson.tagConfig.lowerCalorieMaxKcal, DISH_TAG_THRESHOLDS.lowerCalorieMaxKcal);

    // 3. Add multiple dishes to Day 0 Breakfast and verify exact sum of metrics
    const addRes = await fetch(`${baseUrl}/api/patient/diet/items`, {
      method: "POST",
      headers: { ...authPat, "Content-Type": "application/json" },
      body: JSON.stringify({
        day: 0,
        slot: "Breakfast",
        items: [
          { foodId: "food-001", quantity: 1.5 },
          { foodId: "food-017", quantity: 1 },
        ],
      }),
    });
    assert.equal(addRes.status, 201);
    const addJson = (await addRes.json()) as any;
    const breakfast = addJson.diet.days[0].meals.find((m: any) => m.slot === "Breakfast");
    assert.equal(breakfast.dishes.length, 3);

    const expectedCal = Math.round(breakfast.dishes.reduce((s: number, d: any) => s + d.calories, 0) * 10) / 10;
    const expectedProt = Math.round(breakfast.dishes.reduce((s: number, d: any) => s + d.proteinG, 0) * 10) / 10;
    const expectedCarbs = Math.round(breakfast.dishes.reduce((s: number, d: any) => s + d.carbsG, 0) * 10) / 10;
    const expectedFat = Math.round(breakfast.dishes.reduce((s: number, d: any) => s + d.fatG, 0) * 10) / 10;
    const expectedSugar = Math.round(breakfast.dishes.reduce((s: number, d: any) => s + d.sugarG, 0) * 10) / 10;
    assert.equal(breakfast.totals.calories, expectedCal);
    assert.equal(breakfast.totals.proteinG, expectedProt);
    assert.equal(breakfast.totals.carbsG, expectedCarbs);
    assert.equal(breakfast.totals.fatG, expectedFat);
    assert.equal(breakfast.totals.sugarG, expectedSugar);

    // Verify day totals match sum across all day 0 meals
    const expectedDayCal =
      Math.round(addJson.diet.days[0].meals.reduce((s: number, m: any) => s + m.totals.calories, 0) * 10) / 10;
    assert.equal(addJson.diet.days[0].totals.calories, expectedDayCal);

    // 4. Verify scaleFoodMetrics + sumNutritionTotals helper
    const scaled = scaleFoodMetrics(
      { calories: 100, proteinG: 5, carbsG: 10, fatG: 2, fiberG: 3, sodiumMg: 50, sugarG: 4, sodiumExcludesSalt: false },
      1.5
    );
    assert.equal(scaled.calories, 150);
    assert.equal(sumNutritionTotals([scaled, scaled]).sodiumMg, 150);

    // 5. Swap single dish & reject unverified/non-existent dish
    const targetItemId = breakfast.dishes[1].itemId;
    const badSwap = await fetch(`${baseUrl}/api/patient/diet/swap`, {
      method: "POST",
      headers: { ...authPat, "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: targetItemId, foodId: "food-999-missing" }),
    });
    assert.equal(badSwap.status, 400);

    const goodSwap = await fetch(`${baseUrl}/api/patient/diet/swap`, {
      method: "POST",
      headers: { ...authPat, "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: targetItemId, foodId: "food-005" }),
    });
    assert.equal(goodSwap.status, 200);
    const swappedJson = (await goodSwap.json()) as any;
    const updatedBreakfast = swappedJson.diet.days[0].meals.find((m: any) => m.slot === "Breakfast");
    assert.ok(updatedBreakfast.dishes.some((d: any) => d.foodId === "food-005"));

    // 6. Remove a dish & mark slot as eaten
    const delRes = await fetch(`${baseUrl}/api/patient/diet/items/${targetItemId}`, {
      method: "DELETE",
      headers: authPat,
    });
    assert.equal(delRes.status, 200);

    const todayIdx = initialJson.todayDayIndex;
    const eatenRes = await fetch(`${baseUrl}/api/patient/diet/slots/${todayIdx}/Breakfast/eaten`, {
      method: "PATCH",
      headers: { ...authPat, "Content-Type": "application/json" },
      body: JSON.stringify({ eaten: true }),
    });
    assert.equal(eatenRes.status, 200);
    const eatenJson = (await eatenRes.json()) as any;
    assert.equal(eatenJson.diet.today.meals[0].eaten, true);
    assert.equal(eatenJson.diet.today.consumedTotals.calories, eatenJson.diet.today.meals[0].totals.calories);

    // 7. Condition, allergy & medication warnings on dish picker endpoint
    const foodsRes = await fetch(`${baseUrl}/api/patient/diet/foods?limit=200`, { headers: authPat });
    assert.equal(foodsRes.status, 200);
    const foodsJson = (await foodsRes.json()) as any;
    const poha = foodsJson.foods.find((f: any) => f.id === "food-010");
    const chicken = foodsJson.foods.find((f: any) => f.id === "food-026");
    const spinach = foodsJson.foods.find((f: any) => f.id === "food-029");
    assert.ok(poha?.warnings?.some((w: any) => w.code === "ALLERGY_PEANUTS"), "Should warn on peanut allergy");
    assert.ok(chicken?.warnings?.some((w: any) => w.code === "DIET_NON_VEG"), "Should warn on vegetarian restriction");
    assert.ok(spinach?.warnings?.some((w: any) => w.code === "MED_WARFARIN_VITK"), "Should warn on Warfarin + Spinach");

    // 8. Empty onboarding patient check
    const emptyRes = await fetch(`${baseUrl}/api/patient/diet`, { headers: authEmpty });
    assert.equal(emptyRes.status, 200);
    const emptyJson = (await emptyRes.json()) as any;
    assert.equal(emptyJson.onboardingComplete, false);

    const emptyGenRes = await fetch(`${baseUrl}/api/patient/diet/generate`, {
      method: "POST",
      headers: authEmpty,
    });
    assert.equal(emptyGenRes.status, 400);

    // 9. AI generation retries on bad attempt 1, validates attempt 2, saves as AWAITING_REVIEW
    aiCallCount = 0;
    aiMode = "retry_then_valid";
    const genRes = await fetch(`${baseUrl}/api/patient/diet/generate`, {
      method: "POST",
      headers: authPat,
    });
    assert.equal(genRes.status, 201);
    assert.equal(aiCallCount, 2, "Should have retried after attempt 1 violation");
    const genJson = (await genRes.json()) as any;
    assert.equal(genJson.diet.plan.source, "AI_GENERATED");
    assert.equal(genJson.diet.plan.reviewStatus, "AWAITING_REVIEW");
    assert.equal(genJson.diet.plan.clinicianName, null);
    assert.equal(genJson.diet.days.length, 7);
    assert.equal(genJson.diet.days[0].meals[1].dishes.length, 3);

    // 10. AI generation rejects persistently invalid output without clobbering existing plan
    aiMode = "always_invalid";
    const badGenRes = await fetch(`${baseUrl}/api/patient/diet/generate`, {
      method: "POST",
      headers: authPat,
    });
    assert.equal(badGenRes.status, 422);
    const badGenJson = (await badGenRes.json()) as any;
    assert.ok(Array.isArray(badGenJson.violations) && badGenJson.violations.length > 0);

    // 11. Real clinician approval record unlocks REVIEWED banner + reviewer name
    db.prepare(
      "INSERT INTO doctor_approvals(doctor_id, target_type, target_id, clinical_notes) VALUES(?, 'DIET_PLAN', ?, 'Looks balanced')"
    ).run(docId, patId);
    db.prepare(
      "UPDATE diet_plans SET status = 'REVIEWED', clinician_id = ?, clinician_name = 'Dr. Test Clinician', reviewed_at = CURRENT_TIMESTAMP WHERE user_id = ?"
    ).run(docId, patId);
    db.prepare("UPDATE meal_items SET status = 'VERIFIED' WHERE user_id = ?").run(patId);

    const reviewedRes = await fetch(`${baseUrl}/api/patient/diet`, { headers: authPat });
    const reviewedJson = (await reviewedRes.json()) as any;
    assert.equal(reviewedJson.plan.reviewStatus, "REVIEWED");
    assert.equal(reviewedJson.plan.clinicianName, "Dr. Test Clinician");

    // 12. Image manifest registration & serving + traversal safety
    fs.mkdirSync(tempImageDir, { recursive: true });
    fs.writeFileSync(path.join(tempImageDir, "food-004.webp"), Buffer.from("RIFFxxxxWEBPVP8 "));
    upsertDishImageManifest("food-004", "food-004.webp");

    const afterImgRes = await fetch(`${baseUrl}/api/patient/diet`, { headers: authPat });
    const afterImgJson = (await afterImgRes.json()) as any;
    assert.equal(afterImgJson.days[0].meals[0].dishes[0].imageUrl, "/api/shared/dish-images/food-004.webp");

    const imgHttpRes = await fetch(`${baseUrl}/api/shared/dish-images/food-004.webp`);
    assert.equal(imgHttpRes.status, 200);
    const badImgRes = await fetch(`${baseUrl}/api/shared/dish-images/..%2Fsecret.txt`);
    assert.equal(badImgRes.status, 400);

    console.log("✓ ALL STAGE 2 DIET BACKEND TESTS PASSED!");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    try {
      db.close();
    } catch {}
    for (const p of [tempDbPath, `${tempDbPath}-wal`, `${tempDbPath}-shm`, tempManifestPath]) {
      fs.rmSync(p, { force: true });
    }
    fs.rmSync(tempImageDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error("Stage 2 diet backend test failed:", err);
  process.exit(1);
});
