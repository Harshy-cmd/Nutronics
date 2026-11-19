/**
 * Nutronics Condition-Threshold and Clinical Safety Engine
 * 
 * Rules:
 * 1. Doctor-set `clinical_limits` (per patient) strictly override guideline defaults.
 * 2. Missing (NULL) nutrient data returns "CANNOT_EVALUATE", NEVER "PASSES".
 * 3. Explicit units: mg, g, kcal.
 * 4. Per-meal vs per-day limits are strictly distinguished.
 * 5. Allergy matching utilizes a deep multilingual synonym map covering English,
 *    Hindi, and Kannada culinary ingredients.
 */

import { db } from "../db/schema.js";
import { type FoodItem } from "../db/repositories/foodRepository.js";
import { type ParsedUser } from "../db/repositories/userRepository.js";

export type EvaluationStatus = "PASSES" | "EXCEEDS_LIMIT" | "CANNOT_EVALUATE" | "ALLERGY_VIOLATION";

export interface ThresholdCheckItem {
  nutrient: string;
  unit: "mg" | "g" | "kcal";
  scope: "per_meal" | "per_day";
  foodValue: number | null;
  limitValue: number;
  limitSource: "doctor_prescription" | "clinical_guideline";
  status: "PASSES" | "EXCEEDS_LIMIT" | "CANNOT_EVALUATE";
  message: string;
}

export interface AllergyConflict {
  allergenCategory: string;
  matchedSynonym: string;
  foodName: string;
  reason: string;
}

export interface ThresholdEvaluationResult {
  overallStatus: EvaluationStatus;
  requiresReview: boolean;
  checks: ThresholdCheckItem[];
  allergyConflicts: AllergyConflict[];
  summaryNote: string;
}

// Deep allergy synonym dictionary across English, Hindi, and Kannada
export const ALLERGY_SYNONYMS: Record<string, string[]> = {
  DAIRY: [
    "dairy", "milk", "doodh", "haalu", "curd", "yogurt", "dahi", "mosaru", 
    "paneer", "butter", "makhan", "benne", "ghee", "tuppa", "cheese", 
    "whey", "malai", "lassi", "chaas", "majjige", "buttermilk", "cream"
  ],
  PEANUTS: [
    "peanut", "peanuts", "groundnut", "groundnuts", "moongphali", "mungfali", 
    "shenga", "kadale kayi", "kadlekai", "monkey nut", "arachis", "peanut butter", "groundnut oil"
  ],
  TREE_NUTS: [
    "tree nut", "tree nuts", "almond", "badam", "cashew", "kaju", "godambi", 
    "walnut", "akhrot", "akrota", "pistachio", "pista", "hazelnut", "pecan"
  ],
  GLUTEN: [
    "gluten", "wheat", "gehun", "godhi", "atta", "maida", "semolina", 
    "sooji", "suji", "rava", "dalia", "seviyan", "sewayan", "barley", "jau", "rye"
  ],
  SOY: [
    "soy", "soya", "soybean", "edamame", "tofu", "soya chunks", "soya bean", 
    "soy milk", "soy sauce", "miso", "tempeh"
  ],
  EGG: [
    "egg", "eggs", "anda", "ande", "motte", "albumen", "egg white", 
    "egg yolk", "omelet", "omelette", "bhurji"
  ],
  FISH: [
    "fish", "machli", "meen", "meenu", "rohu", "katla", "pomfret", 
    "surmai", "hilsa", "salmon", "tuna", "sardine", "mackerel"
  ],
  SHELLFISH: [
    "shellfish", "prawn", "prawns", "shrimp", "shrimps", "jheenga", 
    "sigadi", "crab", "kekda", "aedi", "lobster", "clam", "mussel", "oyster", "squid"
  ],
  SESAME: [
    "sesame", "til", "ellu", "gingelly", "tahini", "til oil"
  ],
  MUSTARD: [
    "mustard", "sarson", "sasive", "rai", "mustard oil", "sarson ka saag"
  ],
};

// Standard clinical baseline defaults when no specific guideline is found in DB
export const CLINICAL_BASELINE_DEFAULTS: Record<string, Record<string, number>> = {
  HYPERTENSION: {
    maxSodiumMgPerDay: 2000,
    maxSodiumMgPerMeal: 700,
  },
  CKD: {
    maxSodiumMgPerDay: 1800,
    maxSodiumMgPerMeal: 600,
    maxPotassiumMgPerDay: 2000,
    maxPhosphorusMgPerDay: 800,
  },
  DIABETES: {
    maxCarbsGPerMeal: 45,
    maxSugarGPerMeal: 10,
    minFiberGPerDay: 25,
  },
  HEART_DISEASE: {
    maxSodiumMgPerDay: 1500,
    maxSodiumMgPerMeal: 500,
    maxSaturatedFatGPerDay: 15,
  },
  OBESITY: {
    maxCaloriesPerDay: 1800,
    maxSugarGPerMeal: 15,
  },
};

/**
 * Checks a food item for allergen conflicts against patient allergy list.
 * Evaluates both food name and category against the synonym map.
 */
export function checkAllergyConflicts(food: FoodItem, patientAllergies: string[]): AllergyConflict[] {
  const conflicts: AllergyConflict[] = [];
  if (!patientAllergies || patientAllergies.length === 0) return conflicts;

  const targetText = `${food.name} ${food.category}`.toLowerCase();

  for (const allergy of patientAllergies) {
    const key = allergy.trim().toUpperCase();
    const synonyms = ALLERGY_SYNONYMS[key] || [allergy.toLowerCase()];

    for (const syn of synonyms) {
      // Use regex word boundary check to avoid partial word accidents
      const escaped = syn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const pattern = new RegExp(`\\b${escaped}\\b`, "i");
      if (pattern.test(targetText)) {
        conflicts.push({
          allergenCategory: key,
          matchedSynonym: syn,
          foodName: food.name,
          reason: `Food "${food.name}" contains or matches allergen "${syn}" under declared allergy "${key}"`,
        });
        break; // matched this allergen, move to next
      }
    }
  }

  return conflicts;
}

/**
 * Resolves active clinical limits for a patient:
 * Priority 1: Doctor-prescribed limits in user.clinicalLimits
 * Priority 2: Guidelines in guidelines table for patient conditions
 * Priority 3: Clinical baseline defaults
 */
export function resolvePatientLimits(user: ParsedUser): {
  limits: Record<string, number>;
  sources: Record<string, "doctor_prescription" | "clinical_guideline">;
} {
  const limits: Record<string, number> = {};
  const sources: Record<string, "doctor_prescription" | "clinical_guideline"> = {};

  // 1. Load defaults for all active patient conditions
  for (const condition of user.conditions) {
    const condKey = condition.toUpperCase();
    // Check DB guidelines first
    try {
      const row = db.prepare("SELECT data FROM guidelines WHERE condition = ?").get(condKey) as any;
      if (row?.data) {
        const parsed = JSON.parse(row.data);
        if (parsed.maxSodiumMgPerDay) {
          limits.maxSodiumMgPerDay = parsed.maxSodiumMgPerDay;
          sources.maxSodiumMgPerDay = "clinical_guideline";
        }
        if (parsed.maxSugarGPerMeal) {
          limits.maxSugarGPerMeal = parsed.maxSugarGPerMeal;
          sources.maxSugarGPerMeal = "clinical_guideline";
        }
        if (parsed.maxCaloriesPerDay) {
          limits.maxCaloriesPerDay = parsed.maxCaloriesPerDay;
          sources.maxCaloriesPerDay = "clinical_guideline";
        }
        if (parsed.minFiberGPerDay) {
          limits.minFiberGPerDay = parsed.minFiberGPerDay;
          sources.minFiberGPerDay = "clinical_guideline";
        }
      }
    } catch {}

    // Fall back to clinical baseline if not in DB
    const baseline = CLINICAL_BASELINE_DEFAULTS[condKey];
    if (baseline) {
      for (const [k, v] of Object.entries(baseline)) {
        if (!limits[k]) {
          limits[k] = v;
          sources[k] = "clinical_guideline";
        }
      }
    }
  }

  // 2. Doctor limits OVERRIDE guidelines unconditionally
  if (user.clinicalLimits) {
    for (const [key, val] of Object.entries(user.clinicalLimits)) {
      if (typeof val === "number") {
        limits[key] = val;
        sources[key] = "doctor_prescription";
      }
    }
  }

  return { limits, sources };
}

/**
 * Evaluates a specific food item against the patient's resolved limits and allergies.
 * Applies strict rule: NULL nutrient cannot pass; returns "CANNOT_EVALUATE".
 */
export function evaluateFoodSafety(
  food: FoodItem,
  user: ParsedUser,
  scope: "per_meal" | "per_day" = "per_meal"
): ThresholdEvaluationResult {
  const checks: ThresholdCheckItem[] = [];
  const allergyConflicts = checkAllergyConflicts(food, user.allergies);

  const { limits, sources } = resolvePatientLimits(user);

  let hasExceeded = false;
  let hasCannotEvaluate = false;

  // Helper to evaluate a nutrient limit
  const checkNutrient = (
    nutrient: string,
    unit: "mg" | "g" | "kcal",
    checkScope: "per_meal" | "per_day",
    foodVal: number | null,
    limitKey: string
  ) => {
    const limitVal = limits[limitKey];
    if (limitVal === undefined) return; // No limit configured for this patient

    const source = sources[limitKey] || "clinical_guideline";

    // STRICT RULE: NULL nutrient returns CANNOT_EVALUATE, NEVER passes
    if (foodVal === null || foodVal === undefined) {
      hasCannotEvaluate = true;
      checks.push({
        nutrient,
        unit,
        scope: checkScope,
        foodValue: null,
        limitValue: limitVal,
        limitSource: source,
        status: "CANNOT_EVALUATE",
        message: `Nutrient ${nutrient} (${unit}) is missing/unmeasured in database; cannot verify compliance with limit of ${limitVal} ${unit}`,
      });
      return;
    }

    if (foodVal > limitVal) {
      hasExceeded = true;
      checks.push({
        nutrient,
        unit,
        scope: checkScope,
        foodValue: foodVal,
        limitValue: limitVal,
        limitSource: source,
        status: "EXCEEDS_LIMIT",
        message: `Exceeds ${source === "doctor_prescription" ? "doctor's limit" : "clinical guideline"}: ${foodVal} ${unit} > ${limitVal} ${unit}`,
      });
    } else {
      checks.push({
        nutrient,
        unit,
        scope: checkScope,
        foodValue: foodVal,
        limitValue: limitVal,
        limitSource: source,
        status: "PASSES",
        message: `Within ${source === "doctor_prescription" ? "doctor's limit" : "guideline"}: ${foodVal} ${unit} <= ${limitVal} ${unit}`,
      });
    }
  };

  // Evaluate per-meal limits
  if (scope === "per_meal") {
    checkNutrient("sodiumMg", "mg", "per_meal", food.sodiumMg, "maxSodiumMgPerMeal");
    checkNutrient("carbsG", "g", "per_meal", food.carbsG, "maxCarbsGPerMeal");
    checkNutrient("sugarG", "g", "per_meal", food.sugarG, "maxSugarGPerMeal");
    // If patient has doctor limit for sodium without explicit suffix, apply to meal conservatively
    if (limits.maxSodiumMg && !limits.maxSodiumMgPerMeal) {
      checkNutrient("sodiumMg", "mg", "per_meal", food.sodiumMg, "maxSodiumMg");
    }
    if (limits.maxPotassiumMg) {
      checkNutrient("potassiumMg", "mg", "per_meal", food.potassiumMg, "maxPotassiumMg");
    }
    if (limits.maxPhosphorusMg) {
      checkNutrient("phosphorusMg", "mg", "per_meal", food.phosphorusMg, "maxPhosphorusMg");
    }
  } else {
    // Evaluate per-day limits
    checkNutrient("sodiumMg", "mg", "per_day", food.sodiumMg, "maxSodiumMgPerDay");
    checkNutrient("calories", "kcal", "per_day", food.calories, "maxCaloriesPerDay");
    checkNutrient("potassiumMg", "mg", "per_day", food.potassiumMg, "maxPotassiumMgPerDay");
    checkNutrient("phosphorusMg", "mg", "per_day", food.phosphorusMg, "maxPhosphorusMgPerDay");
  }

  // Determine overall status
  let overallStatus: EvaluationStatus = "PASSES";
  let summaryNote = "Food adheres to all checked clinical limits.";

  if (allergyConflicts.length > 0) {
    overallStatus = "ALLERGY_VIOLATION";
    summaryNote = `ALLERGY WARNING: Food conflicts with patient allergy: ${allergyConflicts.map(c => c.matchedSynonym).join(", ")}.`;
  } else if (hasExceeded) {
    overallStatus = "EXCEEDS_LIMIT";
    summaryNote = "Exceeds patient clinical limit. Needs portion adjustment or clinician review.";
  } else if (hasCannotEvaluate) {
    overallStatus = "CANNOT_EVALUATE";
    summaryNote = "Nutrient data is incomplete in database; cannot safely verify compliance with clinical limits.";
  }

  const requiresReview = overallStatus !== "PASSES";

  return {
    overallStatus,
    requiresReview,
    checks,
    allergyConflicts,
    summaryNote,
  };
}
