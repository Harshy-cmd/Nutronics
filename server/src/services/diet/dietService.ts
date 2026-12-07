import fs from "node:fs";
import path from "node:path";
import { config } from "../../config.js";
import { db } from "../../db/schema.js";
import {
  ALLOWED_FOOD_SOURCES,
  foodRepository,
  toFoodItem,
  type FoodItem,
} from "../../db/repositories/foodRepository.js";
import { progressRepository } from "../../db/repositories/progressRepository.js";
import { userRepository, type ParsedUser } from "../../db/repositories/userRepository.js";
import { ensurePatientStarterData } from "../starterDataService.js";
import { resolvePatientLimits } from "../thresholdEngine.js";
import {
  DISH_TAG_THRESHOLDS,
  MEAL_SLOTS,
  MEAL_SLOT_TIMES,
  deriveDishTags,
  evaluateDishWarnings,
  type DishTagBadge,
  type DishTagKey,
  type DishWarning,
  type PatientDietProfile,
} from "../../config/dietThresholds.js";

export interface NutritionTotals {
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sodiumMg: number | null;
  sugarG: number;
  sodiumExcludesSalt: boolean;
}

export interface DietDishDTO {
  itemId: number;
  foodId: string;
  name: string;
  category: string;
  servingSize: string;
  quantity: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG: number;
  sodiumMg: number | null;
  sugarG: number;
  sodiumExcludesSalt: boolean;
  isEstimated: boolean;
  isUnverified: boolean;
  status: "VERIFIED" | "PENDING";
  doctor: string | null;
  imageUrl: string | null;
  imageAlt: string;
  tags: DishTagBadge[];
  warnings: DishWarning[];
}

export interface DietMealSlotDTO {
  day: number;
  slot: string;
  timeLabel: string;
  eatenAt: string | null;
  eaten: boolean;
  dishes: DietDishDTO[];
  dishSummary: string;
  totals: NutritionTotals;
  status: "VERIFIED" | "PENDING";
}

export interface DietDayDTO {
  day: number;
  meals: DietMealSlotDTO[];
  totals: NutritionTotals;
  consumedTotals: NutritionTotals;
}

export interface DietPlanPayload {
  plan: {
    id: string;
    source: string;
    reviewStatus: "AWAITING_REVIEW" | "REVIEWED" | "CHANGES_REQUESTED";
    clinicianName: string | null;
    reviewedAt: string | null;
  };
  onboardingComplete: boolean;
  missingProfileHint: string | null;
  profile: {
    conditions: string[];
    allergies: string[];
    dietaryRestrictions: string[];
    medications: string[];
  };
  targets: {
    calories: number;
    caloriesMin: number;
    caloriesMax: number;
    proteinG: number;
    sodiumMg: number;
    sugarG: number;
  };
  todayDayIndex: number;
  days: DietDayDTO[];
  today: {
    day: number;
    meals: DietMealSlotDTO[];
    totals: NutritionTotals;
    consumedTotals: NutritionTotals;
    upNextSlot: string | null;
  };
  meals: Array<{
    id: number;
    day: number;
    slot: string;
    food_id: string;
    name: string;
    servingSize: string;
    calories: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    sodiumMg: number | null;
    sugarG: number;
    status: string;
    doctor: string | null;
  }>;
  tagConfig: typeof DISH_TAG_THRESHOLDS;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function scaleFoodMetrics(
  food: Pick<FoodItem, "calories" | "proteinG" | "carbsG" | "fatG" | "fiberG" | "sodiumMg" | "sugarG" | "sodiumExcludesSalt">,
  quantity: number
): NutritionTotals {
  const q = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  return {
    calories: round1((food.calories ?? 0) * q),
    proteinG: round1((food.proteinG ?? 0) * q),
    carbsG: round1((food.carbsG ?? 0) * q),
    fatG: round1((food.fatG ?? 0) * q),
    fiberG: round1((food.fiberG ?? 0) * q),
    sodiumMg: food.sodiumMg !== null && food.sodiumMg !== undefined ? round1(food.sodiumMg * q) : null,
    sugarG: round1((food.sugarG ?? 0) * q),
    sodiumExcludesSalt: Boolean(food.sodiumExcludesSalt),
  };
}

export function sumNutritionTotals(items: NutritionTotals[]): NutritionTotals {
  let calories = 0;
  let proteinG = 0;
  let carbsG = 0;
  let fatG = 0;
  let fiberG = 0;
  let sugarG = 0;
  let sodiumSum = 0;
  let hasKnownSodium = false;
  let sodiumExcludesSalt = false;

  for (const item of items) {
    calories += item.calories || 0;
    proteinG += item.proteinG || 0;
    carbsG += item.carbsG || 0;
    fatG += item.fatG || 0;
    fiberG += item.fiberG || 0;
    sugarG += item.sugarG || 0;
    if (item.sodiumMg !== null && item.sodiumMg !== undefined) {
      sodiumSum += item.sodiumMg;
      hasKnownSodium = true;
    }
    if (item.sodiumExcludesSalt) {
      sodiumExcludesSalt = true;
    }
  }

  return {
    calories: round1(calories),
    proteinG: round1(proteinG),
    carbsG: round1(carbsG),
    fatG: round1(fatG),
    fiberG: round1(fiberG),
    sodiumMg: hasKnownSodium ? round1(sodiumSum) : null,
    sugarG: round1(sugarG),
    sodiumExcludesSalt,
  };
}

export function slugifyFoodId(foodId: string): string {
  return foodId.toLowerCase().replace(/[^a-z0-9_-]+/g, "-");
}

export function getDishImageMap(): Map<string, string> {
  const result = new Map<string, string>();
  const rows = db.prepare("SELECT food_id, image_path FROM dish_images").all() as Array<{
    food_id: string;
    image_path: string;
  }>;
  for (const row of rows) {
    if (row.image_path) {
      result.set(row.food_id, row.image_path);
    }
  }

  if (fs.existsSync(config.dishImagesManifestPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(config.dishImagesManifestPath, "utf8")) as Record<
        string,
        { imageUrl?: string; filename?: string }
      >;
      for (const [foodId, entry] of Object.entries(raw || {})) {
        if (!result.has(foodId)) {
          const url = entry?.imageUrl || (entry?.filename ? `/api/shared/dish-images/${entry.filename}` : null);
          if (url) result.set(foodId, url);
        }
      }
    } catch {
      // Ignore malformed optional manifest
    }
  }

  // Verify local storage files exist when served from /api/shared/dish-images/
  for (const [foodId, imageUrl] of result.entries()) {
    if (imageUrl.startsWith("/api/shared/dish-images/")) {
      const filename = path.basename(imageUrl);
      const diskPath = path.join(config.dishImagesPath, filename);
      if (!fs.existsSync(diskPath)) {
        result.delete(foodId);
      }
    }
  }

  return result;
}

export function upsertDishImageManifest(
  foodId: string,
  filename: string,
  mimeType = "image/webp",
  publicUrl?: string
): string {
  const imageUrl = publicUrl || `/api/shared/dish-images/${filename}`;
  const slug = slugifyFoodId(foodId);
  db.prepare(
    `INSERT OR REPLACE INTO dish_images(food_id, slug, image_path, mime_type, generated_at)
     VALUES(?, ?, ?, ?, CURRENT_TIMESTAMP)`
  ).run(foodId, slug, imageUrl, mimeType);

  let manifest: Record<string, { slug: string; filename: string; imageUrl: string; updatedAt: string }> = {};
  if (fs.existsSync(config.dishImagesManifestPath)) {
    try {
      manifest = JSON.parse(fs.readFileSync(config.dishImagesManifestPath, "utf8"));
    } catch {
      manifest = {};
    }
  }
  manifest[foodId] = {
    slug,
    filename,
    imageUrl,
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(config.dishImagesManifestPath), { recursive: true });
  fs.writeFileSync(config.dishImagesManifestPath, JSON.stringify(manifest, null, 2));
  return imageUrl;
}

export function getPatientDietProfile(userId: string): {
  user: ParsedUser;
  profile: PatientDietProfile;
  targets: DietPlanPayload["targets"];
} {
  const user = userRepository.getById(userId);
  if (!user) {
    throw new Error("Patient account not found");
  }

  const STARTER_PLACEHOLDER_MEDS = new Set(["morning medicine", "evening medicine"]);
  const medReminders = db
    .prepare("SELECT label FROM reminders WHERE user_id = ? AND kind = 'Medicine' ORDER BY time, id")
    .all(userId) as Array<{ label: string }>;

  const settingsMeds = Array.isArray(user.settings?.medications)
    ? user.settings.medications.map(String).filter(Boolean)
    : typeof user.settings?.medications === "string"
      ? user.settings.medications.split(",").map((s: string) => s.trim()).filter(Boolean)
      : [];

  const medications = Array.from(
    new Set([
      ...settingsMeds,
      ...medReminders
        .map((r) => r.label.trim())
        .filter((label) => Boolean(label) && !STARTER_PLACEHOLDER_MEDS.has(label.toLowerCase())),
    ])
  );

  const { limits } = resolvePatientLimits(user);
  const progressGoals = progressRepository.getGoals(userId);

  const caloriesTarget =
    limits.maxCaloriesPerDay ??
    progressGoals.caloriesTarget ??
    (user.conditions.some((c) => c.toUpperCase() === "OBESITY") ? 1800 : 2000);
  const caloriesMin = progressGoals.caloriesMin ?? Math.round(caloriesTarget * 0.8);
  const caloriesMax = limits.maxCaloriesPerDay ?? progressGoals.caloriesMax ?? Math.round(caloriesTarget * 1.15);
  const sodiumTarget =
    limits.maxSodiumMgPerDay ??
    (user.conditions.some((c) => ["HYPERTENSION", "HEART_DISEASE"].includes(c.toUpperCase())) ? 1500 : 2000);
  const sugarTarget = Math.round((limits.maxSugarGPerMeal ?? 10) * 3);
  const proteinTarget = Math.max(50, Math.round((caloriesTarget * 0.15) / 4));

  const onboardingComplete =
    user.conditions.length > 0 ||
    user.allergies.length > 0 ||
    user.dietaryRestrictions.length > 0 ||
    medications.length > 0;

  return {
    user,
    profile: {
      conditions: user.conditions,
      allergies: user.allergies,
      dietaryRestrictions: user.dietaryRestrictions,
      medications,
      limits,
      onboardingComplete,
    },
    targets: {
      calories: caloriesTarget,
      caloriesMin,
      caloriesMax,
      proteinG: proteinTarget,
      sodiumMg: sodiumTarget,
      sugarG: sugarTarget,
    },
  };
}

export function getVerifiedDietFoods(): FoodItem[] {
  const placeholders = ALLOWED_FOOD_SOURCES.map(() => "?").join(",");
  const rows = db
    .prepare(
      `SELECT * FROM foods
       WHERE source IN (${placeholders})
         AND id LIKE 'food-%'
         AND calories IS NOT NULL
         AND calories > 0
       ORDER BY
         CASE
           WHEN source = 'IFCT_RECIPE_ESTIMATE' THEN 0
           ELSE 1
         END,
         name ASC`
    )
    .all(...ALLOWED_FOOD_SOURCES) as any[];
  const seenNames = new Set<string>();
  const deduped: FoodItem[] = [];
  for (const item of rows.map(toFoodItem).filter((f): f is FoodItem => f !== null)) {
    const norm = item.name.trim().toLowerCase();
    if (seenNames.has(norm)) continue;
    seenNames.add(norm);
    deduped.push(item);
  }
  return deduped;
}

export function resolveFoodByIdStrict(foodId: string): FoodItem | null {
  const item = foodRepository.getById(foodId);
  if (!item) return null;
  if (!(ALLOWED_FOOD_SOURCES as readonly string[]).includes(item.source)) {
    return null;
  }
  if (item.calories === null || item.calories <= 0) {
    return null;
  }
  return item;
}

export function syncLegacyMealsFromItems(userId: string): void {
  const firstItems = db
    .prepare(
      `SELECT mi.day, mi.slot, mi.food_id, mi.status, mi.doctor
       FROM meal_items mi
       WHERE mi.user_id = ?
         AND mi.id = (
           SELECT mi2.id FROM meal_items mi2
           WHERE mi2.user_id = mi.user_id AND mi2.day = mi.day AND mi2.slot = mi.slot
           ORDER BY mi2.sort_order ASC, mi2.id ASC LIMIT 1
         )
       ORDER BY mi.day ASC, mi.slot ASC`
    )
    .all(userId) as Array<{ day: number; slot: string; food_id: string; status: string; doctor: string | null }>;

  db.prepare("DELETE FROM meals WHERE user_id = ?").run(userId);
  const ins = db.prepare(
    "INSERT INTO meals(user_id, day, slot, food_id, status, doctor) VALUES(?,?,?,?,?,?)"
  );
  for (const row of firstItems) {
    ins.run(userId, row.day, row.slot, row.food_id, row.status, row.doctor);
  }
}

function getReviewState(userId: string, planId: string): {
  reviewStatus: "AWAITING_REVIEW" | "REVIEWED" | "CHANGES_REQUESTED";
  clinicianName: string | null;
  reviewedAt: string | null;
  source: string;
} {
  const planRow = db
    .prepare("SELECT id, source, status, clinician_id, clinician_name, reviewed_at FROM diet_plans WHERE user_id = ?")
    .get(userId) as
    | {
        id: string;
        source: string;
        status: string;
        clinician_id: string | null;
        clinician_name: string | null;
        reviewed_at: string | null;
      }
    | undefined;

  const approvalRow = db
    .prepare(
      `SELECT da.doctor_id, da.approved_at, u.name as doctor_name
       FROM doctor_approvals da
       LEFT JOIN users u ON u.id = da.doctor_id
       WHERE da.target_type = 'DIET_PLAN' AND (da.target_id = ? OR da.target_id = ?)
       ORDER BY da.id DESC LIMIT 1`
    )
    .get(userId, planId) as { doctor_id: string | null; approved_at: string; doctor_name: string | null } | undefined;

  if (approvalRow && planRow?.status !== "AWAITING_REVIEW") {
    return {
      reviewStatus: "REVIEWED",
      clinicianName: approvalRow.doctor_name || planRow?.clinician_name || null,
      reviewedAt: approvalRow.approved_at || planRow?.reviewed_at || null,
      source: planRow?.source || "STARTER",
    };
  }

  return {
    reviewStatus: planRow?.status === "CHANGES_REQUESTED" ? "CHANGES_REQUESTED" : "AWAITING_REVIEW",
    clinicianName: null,
    reviewedAt: null,
    source: planRow?.source || "STARTER",
  };
}

export function getTodayDayIndex(now = new Date()): number {
  return (now.getDay() + 6) % 7;
}

export function determineUpNextSlot(meals: DietMealSlotDTO[], now = new Date()): string | null {
  const uneaten = meals.filter((m) => !m.eaten && m.dishes.length > 0);
  if (uneaten.length === 0) {
    return meals[0]?.slot || null;
  }
  const currentHour = now.getHours() + now.getMinutes() / 60;
  const upcoming = uneaten.find((m) => (MEAL_SLOT_TIMES[m.slot]?.hour24 ?? 12) >= currentHour - 1);
  return upcoming?.slot || uneaten[0].slot;
}

export function getPatientDietPlan(userId: string, now = new Date()): DietPlanPayload {
  ensurePatientStarterData(userId);
  const { user, profile, targets } = getPatientDietProfile(userId);

  const planIdRow = db.prepare("SELECT id FROM diet_plans WHERE user_id = ?").get(userId) as
    | { id: string }
    | undefined;
  const planId = planIdRow?.id || `plan-${userId}`;
  const reviewState = getReviewState(userId, planId);

  const rawItems = db
    .prepare(
      `SELECT * FROM meal_items
       WHERE user_id = ?
       ORDER BY day ASC, sort_order ASC, id ASC`
    )
    .all(userId) as Array<{
    id: number;
    day: number;
    slot: string;
    food_id: string;
    quantity: number;
    sort_order: number;
    status: string;
    doctor: string | null;
  }>;

  const slotRows = db
    .prepare("SELECT day, slot, eaten_at FROM meal_slots WHERE user_id = ?")
    .all(userId) as Array<{ day: number; slot: string; eaten_at: string | null }>;
  const slotEatenMap = new Map<string, string | null>();
  for (const s of slotRows) {
    slotEatenMap.set(`${s.day}:${s.slot}`, s.eaten_at ?? null);
  }

  const dishImages = getDishImageMap();
  const foodCache = new Map<string, FoodItem | null>();
  const lookupFood = (foodId: string): FoodItem | null => {
    if (foodCache.has(foodId)) return foodCache.get(foodId)!;
    const rawRow = db.prepare("SELECT * FROM foods WHERE id = ?").get(foodId);
    const parsed = rawRow ? toFoodItem(rawRow) : null;
    foodCache.set(foodId, parsed);
    return parsed;
  };

  const hasSnackItems = rawItems.some((item) => item.slot === "Snack");
  const activeSlots = hasSnackItems ? [...MEAL_SLOTS, "Snack"] : [...MEAL_SLOTS];

  const flatMealsCompat: DietPlanPayload["meals"] = [];
  const days: DietDayDTO[] = [];

  for (let day = 0; day < 7; day++) {
    const dayMeals: DietMealSlotDTO[] = [];

    for (const slot of activeSlots) {
      const slotItems = rawItems.filter((item) => item.day === day && item.slot === slot);
      const eatenAt = slotEatenMap.get(`${day}:${slot}`) ?? null;
      const eaten = Boolean(eatenAt);

      const dishes: DietDishDTO[] = [];
      for (const item of slotItems) {
        const food = lookupFood(item.food_id);
        if (!food) continue;
        const quantity = Number.isFinite(item.quantity) && item.quantity > 0 ? item.quantity : 1;
        const scaled = scaleFoodMetrics(food, quantity);
        const tags = deriveDishTags(food, quantity);
        const warnings = evaluateDishWarnings(food, profile, user, quantity);
        const imageUrl = dishImages.get(food.id) || null;
        const isReviewedDish = reviewState.reviewStatus === "REVIEWED" && item.status === "VERIFIED";

        dishes.push({
          itemId: item.id,
          foodId: food.id,
          name: food.name,
          category: food.category,
          servingSize: food.servingSize,
          quantity,
          calories: scaled.calories,
          proteinG: scaled.proteinG,
          carbsG: scaled.carbsG,
          fatG: scaled.fatG,
          fiberG: scaled.fiberG,
          sodiumMg: scaled.sodiumMg,
          sugarG: scaled.sugarG,
          sodiumExcludesSalt: scaled.sodiumExcludesSalt,
          isEstimated: food.isEstimated,
          isUnverified: food.isUnverified,
          status: isReviewedDish ? "VERIFIED" : "PENDING",
          doctor: isReviewedDish ? reviewState.clinicianName : null,
          imageUrl,
          imageAlt: `${food.name} (${food.servingSize})`,
          tags,
          warnings,
        });
      }

      const totals = sumNutritionTotals(dishes);
      const dishSummary =
        dishes.length === 0
          ? "No dishes scheduled"
          : dishes.length === 1
            ? dishes[0].name
            : dishes.length === 2
              ? `${dishes[0].name} + ${dishes[1].name}`
              : `${dishes[0].name} + ${dishes.length - 1}`;

      const slotStatus: "VERIFIED" | "PENDING" =
        dishes.length > 0 && dishes.every((d) => d.status === "VERIFIED") ? "VERIFIED" : "PENDING";

      dayMeals.push({
        day,
        slot,
        timeLabel: MEAL_SLOT_TIMES[slot]?.label || "12:00 pm",
        eatenAt,
        eaten,
        dishes,
        dishSummary,
        totals,
        status: slotStatus,
      });

      if (dishes.length > 0) {
        flatMealsCompat.push({
          id: dishes[0].itemId,
          day,
          slot,
          food_id: dishes[0].foodId,
          name: dishSummary,
          servingSize: dishes.length === 1 ? dishes[0].servingSize : `${dishes.length} dishes`,
          calories: totals.calories,
          proteinG: totals.proteinG,
          carbsG: totals.carbsG,
          fatG: totals.fatG,
          sodiumMg: totals.sodiumMg,
          sugarG: totals.sugarG,
          status: slotStatus,
          doctor: reviewState.clinicianName,
        });
      }
    }

    const dayTotals = sumNutritionTotals(dayMeals.map((m) => m.totals));
    const consumedTotals = sumNutritionTotals(dayMeals.filter((m) => m.eaten).map((m) => m.totals));
    days.push({
      day,
      meals: dayMeals,
      totals: dayTotals,
      consumedTotals,
    });
  }

  const todayDayIndex = getTodayDayIndex(now);
  const todayDay = days[todayDayIndex] || days[0];
  const upNextSlot = determineUpNextSlot(todayDay.meals, now);

  return {
    plan: {
      id: planId,
      source: reviewState.source,
      reviewStatus: reviewState.reviewStatus,
      clinicianName: reviewState.clinicianName,
      reviewedAt: reviewState.reviewedAt,
    },
    onboardingComplete: profile.onboardingComplete,
    missingProfileHint: profile.onboardingComplete
      ? null
      : "Add your health conditions, allergies, or medications in Profile & settings so Nutronics can tailor your diet plan.",
    profile: {
      conditions: profile.conditions,
      allergies: profile.allergies,
      dietaryRestrictions: profile.dietaryRestrictions,
      medications: profile.medications,
    },
    targets,
    todayDayIndex,
    days,
    today: {
      day: todayDay.day,
      meals: todayDay.meals,
      totals: todayDay.totals,
      consumedTotals: todayDay.consumedTotals,
      upNextSlot,
    },
    meals: flatMealsCompat,
    tagConfig: DISH_TAG_THRESHOLDS,
  };
}

function markPlanModifiedByPatient(userId: string): void {
  db.prepare(
    `UPDATE diet_plans
     SET status = 'AWAITING_REVIEW', clinician_id = NULL, clinician_name = NULL, reviewed_at = NULL, updated_at = CURRENT_TIMESTAMP
     WHERE user_id = ?`
  ).run(userId);
}

export function addDishesToMeal(
  userId: string,
  day: number,
  slot: string,
  items: Array<{ foodId: string; quantity?: number }>
): DietPlanPayload {
  ensurePatientStarterData(userId);
  if (day < 0 || day > 6 || !["Breakfast", "Lunch", "Dinner", "Snack"].includes(slot)) {
    throw new Error("Invalid meal day or slot");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("Select at least one dish to add");
  }

  const verifiedFoods: Array<{ food: FoodItem; quantity: number }> = [];
  for (const entry of items) {
    const food = resolveFoodByIdStrict(entry.foodId);
    if (!food) {
      throw new Error(`Dish "${entry.foodId}" is not available in the verified nutrition dataset`);
    }
    const quantity = entry.quantity && entry.quantity > 0 && entry.quantity <= 6 ? Number(entry.quantity) : 1;
    verifiedFoods.push({ food, quantity });
  }

  const maxSortRow = db
    .prepare("SELECT COALESCE(MAX(sort_order), -1) as maxSort FROM meal_items WHERE user_id = ? AND day = ? AND slot = ?")
    .get(userId, day, slot) as { maxSort: number };
  let nextSort = (maxSortRow?.maxSort ?? -1) + 1;

  db.exec("BEGIN TRANSACTION;");
  try {
    db.prepare("INSERT OR IGNORE INTO meal_slots(user_id, day, slot, eaten_at) VALUES(?,?,?,NULL)").run(
      userId,
      day,
      slot
    );
    const ins = db.prepare(
      `INSERT INTO meal_items(user_id, day, slot, food_id, quantity, sort_order, status, doctor)
       VALUES(?,?,?,?,?,?,'PENDING',NULL)`
    );
    for (const { food, quantity } of verifiedFoods) {
      ins.run(userId, day, slot, food.id, quantity, nextSort++);
    }
    markPlanModifiedByPatient(userId);
    syncLegacyMealsFromItems(userId);
    db.exec("COMMIT;");
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {}
    throw err;
  }

  return getPatientDietPlan(userId);
}

export function removeDishFromMeal(userId: string, itemId: number): DietPlanPayload {
  ensurePatientStarterData(userId);
  const existing = db
    .prepare("SELECT id, day, slot FROM meal_items WHERE id = ? AND user_id = ?")
    .get(itemId, userId) as { id: number; day: number; slot: string } | undefined;
  if (!existing) {
    throw new Error("Dish item not found");
  }

  db.exec("BEGIN TRANSACTION;");
  try {
    db.prepare("DELETE FROM meal_items WHERE id = ? AND user_id = ?").run(itemId, userId);
    markPlanModifiedByPatient(userId);
    syncLegacyMealsFromItems(userId);
    db.exec("COMMIT;");
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {}
    throw err;
  }

  return getPatientDietPlan(userId);
}

export function swapMealDish(
  userId: string,
  params: { itemId?: number; mealId?: number; foodId: string; quantity?: number }
): DietPlanPayload {
  ensurePatientStarterData(userId);
  const targetFood = resolveFoodByIdStrict(params.foodId);
  if (!targetFood) {
    throw new Error(`Dish "${params.foodId}" is not available in the verified nutrition dataset`);
  }
  const targetId = params.itemId ?? params.mealId;
  if (!targetId) {
    throw new Error("Target dish item is required");
  }

  const item = db
    .prepare(
      `SELECT id FROM meal_items
       WHERE user_id = ? AND (id = ? OR legacy_meal_id = ?)
       LIMIT 1`
    )
    .get(userId, targetId, targetId) as { id: number } | undefined;

  if (!item) {
    throw new Error("Meal dish not found");
  }

  db.exec("BEGIN TRANSACTION;");
  try {
    if (params.quantity !== undefined && params.quantity > 0 && params.quantity <= 6) {
      db.prepare(
        "UPDATE meal_items SET food_id = ?, quantity = ?, status = 'PENDING', doctor = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
      ).run(targetFood.id, Number(params.quantity), item.id);
    } else {
      db.prepare(
        "UPDATE meal_items SET food_id = ?, status = 'PENDING', doctor = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?"
      ).run(targetFood.id, item.id);
    }
    markPlanModifiedByPatient(userId);
    syncLegacyMealsFromItems(userId);
    db.exec("COMMIT;");
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {}
    throw err;
  }

  return getPatientDietPlan(userId);
}

export function setMealSlotEaten(userId: string, day: number, slot: string, eaten: boolean): DietPlanPayload {
  ensurePatientStarterData(userId);
  if (day < 0 || day > 6 || !["Breakfast", "Lunch", "Dinner", "Snack"].includes(slot)) {
    throw new Error("Invalid meal day or slot");
  }
  const eatenAt = eaten ? new Date().toISOString() : null;
  db.prepare(
    `INSERT INTO meal_slots(user_id, day, slot, eaten_at, updated_at)
     VALUES(?,?,?,?,CURRENT_TIMESTAMP)
     ON CONFLICT(user_id, day, slot) DO UPDATE SET eaten_at = excluded.eaten_at, updated_at = CURRENT_TIMESTAMP`
  ).run(userId, day, slot, eatenAt);

  return getPatientDietPlan(userId);
}

export function listVerifiedFoodsForPatient(
  userId: string,
  opts: { q?: string; filter?: "all" | DishTagKey; limit?: number } = {}
) {
  const { user, profile } = getPatientDietProfile(userId);
  const dishImages = getDishImageMap();
  const q = (opts.q || "").trim().toLowerCase();
  const filter = opts.filter || "all";
  const limit = Math.min(Math.max(opts.limit || 120, 1), 600);

  let candidates = getVerifiedDietFoods();
  if (q) {
    candidates = candidates.filter(
      (f) => f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q)
    );
  }

  const enriched = candidates
    .map((food) => {
      const tags = deriveDishTags(food, 1);
      const warnings = evaluateDishWarnings(food, profile, user, 1);
      return {
        ...food,
        imageUrl: dishImages.get(food.id) || null,
        imageAlt: `${food.name} (${food.servingSize})`,
        tags,
        warnings,
      };
    })
    .filter((f) => filter === "all" || f.tags.some((t) => t.key === filter));

  return {
    foods: enriched.slice(0, limit),
    totalAvailable: enriched.length,
    tagConfig: DISH_TAG_THRESHOLDS,
  };
}
