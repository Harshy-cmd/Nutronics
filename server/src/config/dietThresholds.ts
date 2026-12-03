import type { FoodItem } from "../db/repositories/foodRepository.js";
import type { ParsedUser } from "../db/repositories/userRepository.js";
import { checkAllergyConflicts, resolvePatientLimits } from "../services/thresholdEngine.js";

/**
 * Single authoritative threshold configuration for diet-plan dish filter tags
 * and nutrition evaluation. Never hardcode tags per dish.
 */
export const DISH_TAG_THRESHOLDS = {
  lowerCalorieMaxKcal: 180,
  highProteinMinG: 8,
  lowSodiumMaxMg: 140,
} as const;

export type DishTagKey = "lower_calorie" | "high_protein" | "low_sodium";

export interface DishTagBadge {
  key: DishTagKey;
  label: string;
}

export interface DishWarning {
  code: string;
  severity: "warning" | "danger";
  label: string;
  reason: string;
}

export interface PatientDietProfile {
  conditions: string[];
  allergies: string[];
  dietaryRestrictions: string[];
  medications: string[];
  limits: Record<string, number>;
  onboardingComplete: boolean;
}

export const MEAL_SLOTS = ["Breakfast", "Lunch", "Dinner"] as const;
export type MealSlot = (typeof MEAL_SLOTS)[number];

export const MEAL_SLOT_TIMES: Record<string, { label: string; hour24: number }> = {
  Breakfast: { label: "8:00 am", hour24: 8 },
  Lunch: { label: "1:00 pm", hour24: 13 },
  Dinner: { label: "8:00 pm", hour24: 20 },
  Snack: { label: "4:30 pm", hour24: 16.5 },
};

/**
 * Derives filter tags strictly from nutrient values and DISH_TAG_THRESHOLDS.
 * Missing (null) sodium values are never silently tagged as low sodium.
 */
export function deriveDishTags(food: Pick<FoodItem, "calories" | "proteinG" | "sodiumMg">, quantity = 1): DishTagBadge[] {
  const tags: DishTagBadge[] = [];
  const scale = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;

  if (food.calories !== null && food.calories * scale <= DISH_TAG_THRESHOLDS.lowerCalorieMaxKcal) {
    tags.push({ key: "lower_calorie", label: "Lower calorie" });
  }
  if (food.proteinG !== null && food.proteinG * scale >= DISH_TAG_THRESHOLDS.highProteinMinG) {
    tags.push({ key: "high_protein", label: "High protein" });
  }
  if (food.sodiumMg !== null && food.sodiumMg * scale <= DISH_TAG_THRESHOLDS.lowSodiumMaxMg) {
    tags.push({ key: "low_sodium", label: "Low sodium" });
  }

  return tags;
}

const NON_VEG_CATEGORIES = new Set(["Poultry", "Marine Fish", "Freshwater Fish", "Animal Meat", "Seafood"]);
const EGG_CATEGORIES = new Set(["Egg and Egg Products"]);
const HIGH_SODIUM_KEYWORDS = /\b(pickle|papad|namkeen|bhujia|salted|cured|bacon|sausage|instant|soy sauce)\b/i;

/**
 * Evaluates condition, allergy, dietary restriction, and medication conflicts for a dish.
 * Returns structured warnings so UI displays warning chips rather than silently hiding/allowing.
 */
export function evaluateDishWarnings(
  food: FoodItem,
  profile: PatientDietProfile,
  userForThresholds?: ParsedUser,
  quantity = 1
): DishWarning[] {
  const warnings: DishWarning[] = [];
  const scale = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  const conditions = new Set(profile.conditions.map((c) => c.toUpperCase()));
  const restrictions = new Set(profile.dietaryRestrictions.map((r) => r.toUpperCase()));
  const medsLower = profile.medications.map((m) => m.toLowerCase()).join(" | ");
  const foodText = `${food.name} ${food.category} ${(food.ingredients || []).join(" ")}`.toLowerCase();

  // 1. Allergies (reusing clinical allergy decomposition)
  if (profile.allergies.length > 0) {
    const conflicts = checkAllergyConflicts(food, profile.allergies);
    for (const conflict of conflicts) {
      if (conflict.allergenCategory === "UNKNOWN") {
        warnings.push({
          code: "ALLERGY_UNVERIFIED",
          severity: "warning",
          label: "Check ingredients",
          reason: conflict.reason,
        });
      } else {
        warnings.push({
          code: `ALLERGY_${conflict.allergenCategory}`,
          severity: "danger",
          label: `Allergy: ${conflict.allergenCategory.toLowerCase().replace("_", " ")}`,
          reason: conflict.reason,
        });
      }
    }
  }

  // 2. Dietary restrictions
  if (restrictions.has("VEGETARIAN") || restrictions.has("VEGAN")) {
    if (NON_VEG_CATEGORIES.has(food.category) || /\b(chicken|mutton|lamb|fish|salmon|rohu|prawn|shrimp|meat|beef|pork)\b/i.test(foodText)) {
      warnings.push({
        code: "DIET_NON_VEG",
        severity: "danger",
        label: "Non-vegetarian",
        reason: `${food.name} conflicts with your vegetarian preference.`,
      });
    } else if (restrictions.has("VEGAN") && (EGG_CATEGORIES.has(food.category) || /\b(egg|paneer|milk|curd|yogurt|ghee|butter|cheese)\b/i.test(foodText))) {
      warnings.push({
        code: "DIET_ANIMAL_PRODUCT",
        severity: "danger",
        label: "Contains dairy/egg",
        reason: `${food.name} conflicts with your vegan dietary preference.`,
      });
    }
  }

  // 3. Condition thresholds
  const resolved = userForThresholds ? resolvePatientLimits(userForThresholds).limits : profile.limits;
  const cal = food.calories !== null ? food.calories * scale : null;
  const sugar = food.sugarG !== null ? food.sugarG * scale : null;
  const sodium = food.sodiumMg !== null ? food.sodiumMg * scale : null;
  const potassium = food.potassiumMg !== null ? food.potassiumMg * scale : null;
  const phosphorus = food.phosphorusMg !== null ? food.phosphorusMg * scale : null;

  if (conditions.has("DIABETES")) {
    const maxSugarMeal = resolved.maxSugarGPerMeal ?? 10;
    if (sugar !== null && sugar > maxSugarMeal) {
      warnings.push({
        code: "DIABETES_HIGH_SUGAR",
        severity: "warning",
        label: "Higher sugar",
        reason: `${Math.round(sugar)}g sugar exceeds your ${maxSugarMeal}g per-meal diabetes target.`,
      });
    } else if (food.glycemicIndex === "HIGH") {
      warnings.push({
        code: "DIABETES_HIGH_GI",
        severity: "warning",
        label: "High GI",
        reason: `${food.name} has a higher glycemic index; pair with protein or fiber.`,
      });
    }
  }

  if (conditions.has("HYPERTENSION") || conditions.has("HEART_DISEASE")) {
    const maxSodiumMeal = resolved.maxSodiumMgPerMeal ?? Math.round((resolved.maxSodiumMgPerDay ?? 1500) / 3);
    if ((sodium !== null && sodium > maxSodiumMeal) || HIGH_SODIUM_KEYWORDS.test(foodText)) {
      warnings.push({
        code: "BP_HIGH_SODIUM",
        severity: "warning",
        label: "Watch sodium",
        reason:
          sodium !== null
            ? `${Math.round(sodium)}mg sodium is elevated for your blood-pressure/heart limit (${maxSodiumMeal}mg/meal).`
            : `${food.name} may contain added salt; keep seasoning minimal.`,
      });
    }
  }

  if (conditions.has("CKD") || restrictions.has("LOW_POTASSIUM")) {
    if (potassium !== null && potassium > 350) {
      warnings.push({
        code: "CKD_HIGH_POTASSIUM",
        severity: "warning",
        label: "Higher potassium",
        reason: `${Math.round(potassium)}mg potassium; verify portion with your renal dietitian.`,
      });
    }
    if (phosphorus !== null && phosphorus > 180) {
      warnings.push({
        code: "CKD_HIGH_PHOSPHORUS",
        severity: "warning",
        label: "Higher phosphorus",
        reason: `${Math.round(phosphorus)}mg phosphorus; monitor renal intake target.`,
      });
    }
  }

  if (conditions.has("OBESITY") && cal !== null && cal > 320) {
    warnings.push({
      code: "CALORIE_DENSE",
      severity: "warning",
      label: "Calorie dense",
      reason: `${Math.round(cal)} kcal per serving; consider a smaller portion to stay within your daily calorie budget.`,
    });
  }

  // 4. Medication-food interaction warnings (from recorded Medicine reminders / profile meds)
  if (medsLower) {
    if (/\b(warfarin|coumadin)\b/i.test(medsLower) && /\b(spinach|palak|amaranth|kale|fenugreek|methi|mustard leaves|green leafy)\b/i.test(foodText)) {
      warnings.push({
        code: "MED_WARFARIN_VITK",
        severity: "warning",
        label: "Vitamin K · Warfarin",
        reason: "Keep leafy-green vitamin K intake consistent while taking Warfarin.",
      });
    }
    if (/\b(atorvastatin|simvastatin|lovastatin|rosuvastatin|statin)\b/i.test(medsLower) && /\b(grapefruit|pomelo|orange|sweet lime|mosambi)\b/i.test(foodText)) {
      warnings.push({
        code: "MED_STATIN_CITRUS",
        severity: "warning",
        label: "Check citrus · Statin",
        reason: "Grapefruit/pomelo interacts with some statins; confirm citrus choice with your pharmacist.",
      });
    }
    if (/\b(lisinopril|losartan|ramipril|enalapril|spironolactone|ace|arb)\b/i.test(medsLower) && potassium !== null && potassium > 350) {
      warnings.push({
        code: "MED_BP_POTASSIUM",
        severity: "warning",
        label: "High K · BP med",
        reason: `${Math.round(potassium)}mg potassium; monitor high-potassium foods alongside your blood-pressure medication.`,
      });
    }
    if (/\b(levothyroxine|thyroxine|eltroxin)\b/i.test(medsLower) && /\b(soy|soya|walnut|milk|curd|paneer|iron)\b/i.test(foodText)) {
      warnings.push({
        code: "MED_THYROID_TIMING",
        severity: "warning",
        label: "Spacing · Thyroid med",
        reason: "Space soy, calcium-rich dairy, or walnuts away from your morning thyroid dose.",
      });
    }
    if (/\b(metformin|glimepiride|insulin|gliclazide|sitagliptin)\b/i.test(medsLower) && sugar !== null && sugar > 12) {
      warnings.push({
        code: "MED_DIABETES_SUGAR",
        severity: "warning",
        label: "Simple sugar · Med",
        reason: `${Math.round(sugar)}g sugar may raise post-meal glucose alongside your diabetes medication.`,
      });
    }
  }

  return warnings;
}
