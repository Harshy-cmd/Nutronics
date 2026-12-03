import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { db } from "../../db/schema.js";
import { type FoodItem } from "../../db/repositories/foodRepository.js";
import { type ParsedUser } from "../../db/repositories/userRepository.js";
import { getGeminiFallbackModels } from "../../envConfig.js";
import { sanitizeGeminiError } from "../llm/geminiProvider.js";
import { evaluateDishWarnings, MEAL_SLOTS, type PatientDietProfile } from "../../config/dietThresholds.js";
import {
  getPatientDietPlan,
  getPatientDietProfile,
  getVerifiedDietFoods,
  scaleFoodMetrics,
  sumNutritionTotals,
  syncLegacyMealsFromItems,
  type DietPlanPayload,
} from "./dietService.js";

const GeneratedDishSchema = z.object({
  foodId: z.string().min(1),
  quantity: z.number().finite().min(0.25).max(4).optional().default(1),
});

const GeneratedMealSchema = z.object({
  slot: z.enum(["Breakfast", "Lunch", "Dinner"]),
  dishes: z.array(GeneratedDishSchema).min(1).max(4),
});

const GeneratedDaySchema = z.object({
  day: z.number().int().min(0).max(6),
  meals: z.array(GeneratedMealSchema).min(3).max(4),
});

const GeneratedPlanSchema = z.object({
  summary: z.string().max(400).optional(),
  days: z.array(GeneratedDaySchema).length(7),
});

export type RawGeneratedPlan = z.infer<typeof GeneratedPlanSchema>;

export class DietPlanValidationError extends Error {
  public readonly code: string;
  public readonly violations: string[];
  public readonly statusCode: number;

  constructor(message: string, violations: string[] = [], code = "PLAN_VALIDATION_FAILED", statusCode = 422) {
    super(message);
    this.name = "DietPlanValidationError";
    this.code = code;
    this.violations = violations;
    this.statusCode = statusCode;
  }
}

export interface ValidatedMealItem {
  foodId: string;
  quantity: number;
}

export interface ValidatedDayPlan {
  day: number;
  meals: Array<{
    slot: "Breakfast" | "Lunch" | "Dinner";
    dishes: ValidatedMealItem[];
  }>;
}

/**
 * Strictly validates an AI-generated 7-day plan against the verified dataset and patient clinical limits.
 * Never trusts nutrition numbers from the model; recomputes everything deterministically from `foodById`.
 */
export function validateGeneratedPlan(
  rawInput: unknown,
  foodById: Map<string, FoodItem>,
  profile: PatientDietProfile,
  targets: DietPlanPayload["targets"],
  user?: ParsedUser
): { valid: true; days: ValidatedDayPlan[]; summary: string } | { valid: false; violations: string[] } {
  const parsed = GeneratedPlanSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      valid: false,
      violations: parsed.error.issues.map((i) => `${i.path.join(".") || "plan"}: ${i.message}`),
    };
  }

  const violations: string[] = [];
  const seenDays = new Set<number>();
  const validatedDays: ValidatedDayPlan[] = [];

  for (const rawDay of parsed.data.days) {
    if (seenDays.has(rawDay.day)) {
      violations.push(`Duplicate day index ${rawDay.day}`);
      continue;
    }
    seenDays.add(rawDay.day);

    const dayDishMetrics: ReturnType<typeof scaleFoodMetrics>[] = [];
    const seenSlots = new Set<string>();
    const validatedMeals: ValidatedDayPlan["meals"] = [];

    for (const slot of MEAL_SLOTS) {
      const foundMeal = rawDay.meals.find((m) => m.slot === slot);
      if (!foundMeal || foundMeal.dishes.length === 0) {
        violations.push(`Day ${rawDay.day + 1} ${slot}: missing dishes`);
        continue;
      }
      if (seenSlots.has(slot)) continue;
      seenSlots.add(slot);

      const mealMetrics: ReturnType<typeof scaleFoodMetrics>[] = [];
      const validatedDishes: ValidatedMealItem[] = [];

      for (const dish of foundMeal.dishes) {
        const dbFood = foodById.get(dish.foodId);
        if (!dbFood || dbFood.isUnverified || dbFood.calories === null || dbFood.calories <= 0) {
          violations.push(`Day ${rawDay.day + 1} ${slot}: unknown or unverified foodId "${dish.foodId}"`);
          continue;
        }

        const quantity = Math.round((dish.quantity ?? 1) * 4) / 4;
        const warnings = evaluateDishWarnings(dbFood, profile, user, quantity);
        const blockingDanger = warnings.filter((w) => w.severity === "danger");
        if (blockingDanger.length > 0) {
          violations.push(
            `Day ${rawDay.day + 1} ${slot} "${dbFood.name}": ${blockingDanger.map((b) => b.reason).join("; ")}`
          );
          continue;
        }

        const scaled = scaleFoodMetrics(dbFood, quantity);
        mealMetrics.push(scaled);
        dayDishMetrics.push(scaled);
        validatedDishes.push({ foodId: dbFood.id, quantity });
      }

      if (validatedDishes.length === 0) {
        violations.push(`Day ${rawDay.day + 1} ${slot}: no valid dishes remained after validation`);
        continue;
      }

      const mealTotals = sumNutritionTotals(mealMetrics);
      const hasDiabetes = profile.conditions.some((c) => c.toUpperCase() === "DIABETES");
      if (hasDiabetes) {
        const maxMealSugar = (profile.limits.maxSugarGPerMeal ?? 10) * 1.5;
        if (mealTotals.sugarG > maxMealSugar) {
          violations.push(
            `Day ${rawDay.day + 1} ${slot}: meal sugar (${mealTotals.sugarG}g) exceeds safe diabetes limit (${maxMealSugar}g)`
          );
        }
      }

      validatedMeals.push({ slot, dishes: validatedDishes });
    }

    const dayTotals = sumNutritionTotals(dayDishMetrics);
    const maxCalAllowed = (profile.limits.maxCaloriesPerDay ?? targets.caloriesMax) * 1.15;
    const minCalRequired = Math.min(800, Math.round(targets.caloriesMin * 0.55));
    if (dayTotals.calories > maxCalAllowed) {
      violations.push(
        `Day ${rawDay.day + 1}: total calories (${dayTotals.calories} kcal) exceeds limit (${Math.round(maxCalAllowed)} kcal)`
      );
    }
    if (dayTotals.calories < minCalRequired) {
      violations.push(
        `Day ${rawDay.day + 1}: total calories (${dayTotals.calories} kcal) is too low (< ${minCalRequired} kcal)`
      );
    }

    const maxSodiumAllowed = (profile.limits.maxSodiumMgPerDay ?? targets.sodiumMg) * 1.1;
    if (dayTotals.sodiumMg !== null && dayTotals.sodiumMg > maxSodiumAllowed) {
      violations.push(
        `Day ${rawDay.day + 1}: total sodium (${dayTotals.sodiumMg}mg) exceeds limit (${Math.round(maxSodiumAllowed)}mg)`
      );
    }

    validatedDays.push({ day: rawDay.day, meals: validatedMeals });
  }

  for (let d = 0; d < 7; d++) {
    if (!seenDays.has(d)) {
      violations.push(`Missing day ${d}`);
    }
  }

  if (violations.length > 0) {
    return { valid: false, violations };
  }

  return {
    valid: true,
    days: validatedDays.sort((a, b) => a.day - b.day),
    summary: parsed.data.summary?.trim() || "Personalized 7-day plan tailored to your health profile.",
  };
}

export function buildPlannerCatalog(allFoods: FoodItem[], profile: PatientDietProfile, user?: ParsedUser): FoodItem[] {
  const safe = allFoods.filter((f) => {
    const warnings = evaluateDishWarnings(f, profile, user, 1);
    return !warnings.some((w) => w.severity === "danger");
  });

  // Prioritize cooked Indian dishes and direct IFCT whole foods, plus enough variety (~75 items)
  const recipesAndDirect = safe.filter((f) => f.id.startsWith("food-"));
  const rawIfct = safe.filter((f) => !f.id.startsWith("food-")).slice(0, 60);
  return [...recipesAndDirect, ...rawIfct];
}

function buildGenerationPrompt(
  catalog: FoodItem[],
  profile: PatientDietProfile,
  targets: DietPlanPayload["targets"],
  priorViolations: string[] = []
): string {
  const compactMenu = catalog.map((f) => ({
    id: f.id,
    name: f.name,
    category: f.category,
    serving: f.servingSize,
    kcal: f.calories,
    proteinG: f.proteinG,
    carbsG: f.carbsG,
    fatG: f.fatG,
    sodiumMg: f.sodiumMg,
    sugarG: f.sugarG,
  }));

  const retryBlock =
    priorViolations.length > 0
      ? `\nPREVIOUS ATTEMPT WAS REJECTED FOR THESE VIOLATIONS (YOU MUST FIX ALL OF THEM):\n- ${priorViolations.slice(0, 12).join("\n- ")}\n`
      : "";

  return `You are generating a 7-day Indian-friendly clinical nutrition draft plan for an adult patient.
Return ONLY valid JSON matching:
{
  "summary": "1 concise sentence explaining condition/medication fit",
  "days": [
    {
      "day": 0,
      "meals": [
        { "slot": "Breakfast", "dishes": [{ "foodId": "food-004", "quantity": 1 }, { "foodId": "food-001", "quantity": 1 }] },
        { "slot": "Lunch", "dishes": [{ "foodId": "food-002", "quantity": 2 }, { "foodId": "food-005", "quantity": 1 }] },
        { "slot": "Dinner", "dishes": [{ "foodId": "food-003", "quantity": 1 }] }
      ]
    }
  ]
}

STRICT RULES:
1. "days" MUST contain day 0 through 6 (7 days total), each with Breakfast, Lunch, and Dinner.
2. Each meal should have 1 to 3 dishes. Use realistic combinations (e.g., Roti + Dal/Sambar/Sabzi, Idli + Sambar, Rice + Rajma/Chole).
3. EVERY "foodId" MUST come strictly from the VERIFIED MENU LIST below. NEVER invent food IDs.
4. "quantity" must be a realistic multiplier between 0.5 and 3 (e.g. 1, 1.5, 2 for rotis).
5. Patient clinical profile:
   - Conditions: ${profile.conditions.join(", ") || "None specified"}
   - Allergies (NEVER include): ${profile.allergies.join(", ") || "None"}
   - Dietary restrictions: ${profile.dietaryRestrictions.join(", ") || "None"}
   - Medications: ${profile.medications.join(", ") || "None specified"}
6. Daily targets to stay within:
   - Daily calories target: ${targets.calories} kcal (keep every day between ${targets.caloriesMin} and ${targets.caloriesMax} kcal)
   - Daily sodium limit: <= ${targets.sodiumMg} mg/day
   - Sugar target: <= ${targets.sugarG} g/day (keep per-meal sugar <= ${profile.limits.maxSugarGPerMeal ?? 10}g if diabetic)
7. Do NOT include recipes or cooking instructions.
${retryBlock}
VERIFIED MENU LIST (JSON):
${JSON.stringify(compactMenu)}`;
}

async function defaultGeminiGenerateJson(prompt: string): Promise<unknown> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new DietPlanValidationError(
      "AI plan generation requires GEMINI_API_KEY to be configured on the server.",
      [],
      "GEMINI_NOT_CONFIGURED",
      503
    );
  }

  const ai = new GoogleGenAI({ apiKey });
  const primary = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const modelsToTry = Array.from(new Set([primary, ...getGeminiFallbackModels()]));

  let lastError: unknown = null;
  for (const model of modelsToTry) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.3,
        },
      });
      const text = response.text?.trim() || "";
      if (!text) {
        throw new Error("Empty JSON response from Gemini");
      }
      const cleaned = text.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
      return JSON.parse(cleaned);
    } catch (err) {
      lastError = err;
    }
  }

  throw sanitizeGeminiError(lastError, apiKey);
}

export async function generateAndSaveAiDietPlan(
  userId: string,
  options?: { llmGenerateJson?: (prompt: string) => Promise<unknown> }
): Promise<DietPlanPayload> {
  const { user, profile, targets } = getPatientDietProfile(userId);
  if (!profile.onboardingComplete) {
    throw new DietPlanValidationError(
      "Please complete your health profile (conditions, allergies, or medications) before generating a personalized plan.",
      ["Missing patient health profile"],
      "ONBOARDING_INCOMPLETE",
      400
    );
  }

  const allFoods = getVerifiedDietFoods();
  const foodById = new Map(allFoods.map((f) => [f.id, f]));
  const catalog = buildPlannerCatalog(allFoods, profile, user);
  if (catalog.length === 0) {
    throw new DietPlanValidationError(
      "No verified dataset dishes satisfy your allergy and dietary constraints.",
      ["Empty safe dish catalog"],
      "NO_SAFE_DISHES",
      422
    );
  }

  const generateJson = options?.llmGenerateJson || defaultGeminiGenerateJson;
  let lastViolations: string[] = [];
  let validatedResult: { days: ValidatedDayPlan[]; summary: string } | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const prompt = buildGenerationPrompt(catalog, profile, targets, lastViolations);
    const rawOutput = await generateJson(prompt);
    const check = validateGeneratedPlan(rawOutput, foodById, profile, targets, user);
    if (check.valid) {
      validatedResult = { days: check.days, summary: check.summary };
      break;
    }
    lastViolations = check.violations;
  }

  if (!validatedResult) {
    throw new DietPlanValidationError(
      "Generated AI plan failed safety and nutrition validation after retry.",
      lastViolations,
      "PLAN_VALIDATION_FAILED",
      422
    );
  }

  const planId = `plan-${userId}`;
  const assignedDoc = db
    .prepare("SELECT doctor_id FROM doctor_patient_assignments WHERE patient_id = ? ORDER BY id ASC LIMIT 1")
    .get(userId) as { doctor_id: string } | undefined;

  db.exec("BEGIN TRANSACTION;");
  try {
    db.prepare("DELETE FROM meal_items WHERE user_id = ?").run(userId);
    db.prepare("DELETE FROM meal_slots WHERE user_id = ?").run(userId);

    const insSlot = db.prepare("INSERT INTO meal_slots(user_id, day, slot, eaten_at) VALUES(?,?,?,NULL)");
    const insItem = db.prepare(
      `INSERT INTO meal_items(user_id, day, slot, food_id, quantity, sort_order, status, doctor)
       VALUES(?,?,?,?,?,?,'PENDING',NULL)`
    );

    for (const dayPlan of validatedResult.days) {
      for (const meal of dayPlan.meals) {
        insSlot.run(userId, dayPlan.day, meal.slot);
        meal.dishes.forEach((dish, idx) => {
          insItem.run(userId, dayPlan.day, meal.slot, dish.foodId, dish.quantity, idx);
        });
      }
    }

    db.prepare(
      `INSERT INTO diet_plans(id, user_id, source, status, clinician_id, clinician_name, reviewed_at, generation_summary, updated_at)
       VALUES(?, ?, 'AI_GENERATED', 'AWAITING_REVIEW', NULL, NULL, NULL, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(user_id) DO UPDATE SET
         source = 'AI_GENERATED',
         status = 'AWAITING_REVIEW',
         clinician_id = NULL,
         clinician_name = NULL,
         reviewed_at = NULL,
         generation_summary = excluded.generation_summary,
         updated_at = CURRENT_TIMESTAMP`
    ).run(planId, userId, validatedResult.summary);

    // Clear prior DIET_PLAN approvals so draft is never falsely labeled "reviewed by Dr. X"
    db.prepare(
      "DELETE FROM doctor_approvals WHERE target_type = 'DIET_PLAN' AND (target_id = ? OR target_id = ?)"
    ).run(userId, planId);

    // Queue clinician review item if assigned to a doctor
    if (assignedDoc?.doctor_id) {
      db.prepare(
        `UPDATE review_queue SET status = 'REJECTED', resolved_at = CURRENT_TIMESTAMP
         WHERE user_id = ? AND item_type = 'DIET_PLAN' AND status = 'PENDING'`
      ).run(userId);
      db.prepare(
        `INSERT INTO review_queue(item_type, item_id, user_id, status, reason, reason_code, assigned_doctor_id)
         VALUES('DIET_PLAN', ?, ?, 'PENDING', ?, 'AI_PLAN_DRAFT', ?)`
      ).run(planId, userId, validatedResult.summary, assignedDoc.doctor_id);
    }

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
