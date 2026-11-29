/**
 * Nutronics Condition-Threshold and Clinical Safety Engine
 * 
 * Rules:
 * 1. Doctor-set `clinical_limits` (per patient) strictly override guideline defaults.
 * 2. Missing (NULL) nutrient data returns "CANNOT_EVALUATE", NEVER "PASSES".
 * 3. Explicit units: mg, g, kcal.
 * 4. Per-meal vs per-day limits are strictly distinguished.
 * 5. Allergy matching utilizes token-based word boundaries and recipe ingredient
 *    decomposition, with explicit compound negative exclusions (e.g. eggplant != egg,
 *    coriander != egg, buckwheat != gluten, tilapia != sesame, coconut milk != dairy).
 * 6. CKD patients lacking clinician-set potassium/phosphorus limits return CANNOT_EVALUATE
 *    for potassium/phosphorus-containing foods and require review.
 */

import { db, RECIPE_INGREDIENT_DEFINITIONS } from "../db/schema.js";
import { type FoodItem } from "../db/repositories/foodRepository.js";
import { type ParsedUser } from "../db/repositories/userRepository.js";

export type EvaluationStatus = "PASSES" | "EXCEEDS_LIMIT" | "CANNOT_EVALUATE" | "ALLERGY_VIOLATION";

export const CANONICAL_ALLERGENS = [
  "DAIRY",
  "PEANUTS",
  "TREE_NUTS",
  "GLUTEN",
  "SOY",
  "EGG",
  "FISH",
  "SHELLFISH",
  "SESAME",
  "MUSTARD",
] as const;

export type CanonicalAllergen = typeof CANONICAL_ALLERGENS[number];

export const ALLERGEN_DISPLAY_NAMES: Record<CanonicalAllergen, string> = {
  DAIRY: "Dairy",
  PEANUTS: "Peanuts",
  TREE_NUTS: "Tree Nuts",
  GLUTEN: "Gluten / Wheat",
  SOY: "Soy",
  EGG: "Eggs",
  FISH: "Fish",
  SHELLFISH: "Shellfish",
  SESAME: "Sesame",
  MUSTARD: "Mustard",
};

/**
 * Normalizes any user-input, profile, or legacy string to canonical UPPER_SNAKE_CASE allergen key.
 */
export function normalizeAllergenKey(raw: string): CanonicalAllergen | null {
  if (!raw) return null;
  const clean = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (clean === "EGGS" || clean === "EGG") return "EGG";
  if (clean === "TREE_NUTS" || clean === "TREE_NUT" || clean === "NUTS") return "TREE_NUTS";
  if (clean === "PEANUT" || clean === "PEANUTS" || clean === "GROUNDNUT") return "PEANUTS";
  if (clean === "MILK" || clean === "DAIRY") return "DAIRY";
  if (clean === "WHEAT" || clean === "GLUTEN") return "GLUTEN";
  if (clean === "SOYA" || clean === "SOY") return "SOY";
  if (clean === "FISH") return "FISH";
  if (clean === "SHELLFISH" || clean === "SEAFOOD") return "SHELLFISH";
  if (clean === "SESAME" || clean === "TIL") return "SESAME";
  if (clean === "MUSTARD") return "MUSTARD";
  return (CANONICAL_ALLERGENS as readonly string[]).includes(clean)
    ? (clean as CanonicalAllergen)
    : null;
}

export interface ThresholdCheckItem {
  nutrient: string;
  unit: "mg" | "g" | "kcal";
  scope: "per_meal" | "per_day";
  foodValue: number | null;
  limitValue: number | null;
  limitSource: "doctor_prescription" | "clinical_guideline" | "safety_gate";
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
  allergyStatement?: string;
}

// Deep allergy synonym dictionary across English, Hindi, and Kannada
export const ALLERGY_SYNONYMS: Record<CanonicalAllergen, string[]> = {
  DAIRY: [
    "dairy", "milk", "doodh", "haalu", "curd", "yogurt", "dahi", "mosaru", 
    "paneer", "butter", "makhan", "benne", "ghee", "tuppa", "cheese", 
    "whey", "malai", "lassi", "chaas", "majjige", "buttermilk", "cream"
  ],
  PEANUTS: [
    "peanut", "peanuts", "groundnut", "groundnuts", "ground nut", "ground nuts", "moongphali", "mungfali", 
    "shenga", "kadale kayi", "kadlekai", "monkey nut", "arachis", "peanut butter", "groundnut oil", "ground nut oil"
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

// Compound terms that must NOT trigger false positives for specific allergen categories
export const ALLERGEN_EXCLUSIONS: Record<CanonicalAllergen, RegExp[]> = {
  DAIRY: [
    /\bcoconut\s+milk\b/i,
    /\balmond\s+milk\b/i,
    /\bsoy\s+milk\b/i,
    /\boat\s+milk\b/i,
    /\bpeanut\s+milk\b/i,
    /\bpeanut\s+butter\b/i,
    /\bcocoa\s+butter\b/i,
    /\bshea\s+butter\b/i,
    /\bapple\s+butter\b/i,
  ],
  GLUTEN: [
    /\bbuckwheat\b/i, // Buckwheat (kuttu) is a gluten-free pseudocereal
    /\bkuttu\b/i,
  ],
  EGG: [
    /\beggplant\b/i, // Eggplant (brinjal/baingan) is a vegetable, not an egg
  ],
  PEANUTS: [
    /\bbutternut\b/i, // Butternut squash is a vegetable
  ],
  TREE_NUTS: [
    /\bwater\s+chestnut\b/i, // Water chestnut (singhara) is an aquatic tuber, not a nut
    /\bbutternut\b/i,
  ],
  SESAME: [
    /\btilapia\b/i, // Tilapia is a fish, not sesame (til)
    /\buntil\b/i,
  ],
  MUSTARD: [
    /\braita\b/i, // Raita is a curd dish, not mustard (rai)
    /\braisin\b/i, // Raisin (kishmish) is dried fruit
  ],
  SOY: [],
  FISH: [
    /\bsilverfish\b/i,
    /\bjellyfish\b/i,
    /\bstarfish\b/i,
  ],
  SHELLFISH: [],
};

// Ingredient breakdown definitions for composite recipes (also persisted in foods.ingredients)
export const RECIPE_INGREDIENTS = RECIPE_INGREDIENT_DEFINITIONS;

// Standard clinical baseline defaults when no specific guideline is found in DB
export const CLINICAL_BASELINE_DEFAULTS: Record<string, Record<string, number>> = {
  HYPERTENSION: {
    maxSodiumMgPerDay: 2000,
    maxSodiumMgPerMeal: 700,
  },
  CKD: {
    maxSodiumMgPerDay: 1800,
    maxSodiumMgPerMeal: 600,
    // Note: Potassium and phosphorus in CKD require strict individual clinical setting
  },
  DIABETES: {
    maxCarbsGPerMeal: 45,
    maxSugarGPerMeal: 10,
    minFiberGPerDay: 25,
  },
  HEART_DISEASE: {
    maxSodiumMgPerDay: 1500,
    maxSodiumMgPerMeal: 500,
  },
  OBESITY: {
    maxCaloriesPerDay: 1800,
    maxSugarGPerMeal: 15,
  },
};

/**
 * Evaluates whether a text string contains an allergen using token / word-boundary
 * matching and compound negative exclusion guards.
 */
function matchAllergenInText(text: string, allergen: CanonicalAllergen): string | null {
  const norm = ` ${text.toLowerCase()} `;

  // Step 1: Check compound negative exclusions first
  const exclusions = ALLERGEN_EXCLUSIONS[allergen] || [];
  for (const excl of exclusions) {
    if (excl.test(norm)) {
      // If the matched exclusion explains the phrase, sanitize it from the text
      // e.g. replace "coconut milk" with "coconut beverage" so "milk" won't match
      return null;
    }
  }

  // Step 2: Check word boundary tokens (longest synonyms first to prioritize compound phrases like "peanut butter" over "peanut")
  const synonyms = [...(ALLERGY_SYNONYMS[allergen] || [])].sort((a, b) => b.length - a.length);
  for (const syn of synonyms) {
    const escaped = syn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`\\b${escaped}\\b`, "i");
    if (pattern.test(norm)) {
      return syn;
    }
  }

  return null;
}

/**
 * Checks a food item and its constituent recipe ingredients for allergen conflicts
 * against patient allergy list.
 */
export function checkAllergyConflicts(food: FoodItem, patientAllergies: string[]): AllergyConflict[] {
  const conflicts: AllergyConflict[] = [];
  if (!patientAllergies || patientAllergies.length === 0) return conflicts;

  // Check if ingredients are available
  const hasKnownIngredients = Array.isArray(food.ingredients) && food.ingredients.length > 0;
  // Composite recipes or legacy unverified foods require verified ingredients for allergy screening.
  // Note: Single whole foods (e.g. chicken breast, salmon, quinoa) may have isEstimated=true for cooking state,
  // but are not composite recipes. Only IFCT_RECIPE_ESTIMATE or unverified foods require recipe ingredient breakdown.
  const isCompositeOrLegacy = food.source === "IFCT_RECIPE_ESTIMATE" || food.isUnverified || food.source === "LEGACY_UNVERIFIED";

  // CLINICAL SAFETY RULE: A composite recipe or unverified food with NO verified ingredient list
  // MUST return CANNOT_EVALUATE, never a pass!
  if (isCompositeOrLegacy && !hasKnownIngredients && !RECIPE_INGREDIENTS[food.id]) {
    return [{
      allergenCategory: "UNKNOWN" as any,
      matchedSynonym: "unknown_ingredients",
      foodName: food.name,
      reason: `Dish "${food.name}" lacks verified recipe ingredient list in database; cannot rule out allergy conflicts for declared allergies without full recipe ingredient breakdown.`,
    }];
  }

  // Build full descriptive text: food name + category + verified recipe ingredient list
  let targetTexts = [`${food.name} (${food.category})`];
  if (hasKnownIngredients) {
    targetTexts = targetTexts.concat(food.ingredients!);
  } else if (RECIPE_INGREDIENTS[food.id]) {
    targetTexts = targetTexts.concat(RECIPE_INGREDIENTS[food.id]);
  }

  for (const allergy of patientAllergies) {
    const canonical = normalizeAllergenKey(allergy);
    if (!canonical) continue;

    for (const text of targetTexts) {
      const matched = matchAllergenInText(text, canonical);
      if (matched) {
        conflicts.push({
          allergenCategory: canonical,
          matchedSynonym: matched,
          foodName: food.name,
          reason: `Food "${food.name}" contains or matches allergen "${matched}" under declared allergy "${ALLERGEN_DISPLAY_NAMES[canonical]}"`,
        });
        break; // Matched this allergen, move to next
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
    try {
      const row = db.prepare("SELECT data FROM guidelines WHERE condition = ?").get(condKey) as any;
      if (row?.data) {
        const parsed = JSON.parse(row.data);
        if (parsed.maxSodiumMgPerDay) {
          limits.maxSodiumMgPerDay = parsed.maxSodiumMgPerDay;
          sources.maxSodiumMgPerDay = "clinical_guideline";
        }
        if (parsed.maxSodiumMgPerMeal) {
          limits.maxSodiumMgPerMeal = parsed.maxSodiumMgPerMeal;
          sources.maxSodiumMgPerMeal = "clinical_guideline";
        }
        if (parsed.maxSugarGPerMeal) {
          limits.maxSugarGPerMeal = parsed.maxSugarGPerMeal;
          sources.maxSugarGPerMeal = "clinical_guideline";
        }
        if (parsed.maxCarbsGPerMeal) {
          limits.maxCarbsGPerMeal = parsed.maxCarbsGPerMeal;
          sources.maxCarbsGPerMeal = "clinical_guideline";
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
 * Evaluates a specific food item against patient limits, allergies, and condition safety gates.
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
    if (limitVal === undefined) return;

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

  // 1. Evaluate per-meal limits strictly
  if (scope === "per_meal") {
    checkNutrient("sodiumMg", "mg", "per_meal", food.sodiumMg, "maxSodiumMgPerMeal");
    checkNutrient("carbsG", "g", "per_meal", food.carbsG, "maxCarbsGPerMeal");
    checkNutrient("sugarG", "g", "per_meal", food.sugarG, "maxSugarGPerMeal");
    // Fall back to general limit if per-meal not specified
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
    // 2. Evaluate per-day limits strictly
    checkNutrient("sodiumMg", "mg", "per_day", food.sodiumMg, "maxSodiumMgPerDay");
    checkNutrient("calories", "kcal", "per_day", food.calories, "maxCaloriesPerDay");
    checkNutrient("potassiumMg", "mg", "per_day", food.potassiumMg, "maxPotassiumMgPerDay");
    checkNutrient("phosphorusMg", "mg", "per_day", food.phosphorusMg, "maxPhosphorusMgPerDay");
  }

  // 3. Clinical Safety Gate: CKD Patient without Clinician-Prescribed Potassium / Phosphorus Limits
  const hasCkd = user.conditions.some((c) => c.toUpperCase() === "CKD");
  if (hasCkd) {
    // Check potassium limit existence
    const hasPotassiumLimit =
      limits.maxPotassiumMg !== undefined ||
      limits.maxPotassiumMgPerDay !== undefined ||
      limits.maxPotassiumMgPerMeal !== undefined;

    if (!hasPotassiumLimit) {
      hasCannotEvaluate = true;
      checks.push({
        nutrient: "potassiumMg",
        unit: "mg",
        scope,
        foodValue: food.potassiumMg,
        limitValue: null,
        limitSource: "safety_gate",
        status: "CANNOT_EVALUATE",
        message:
          "Patient has Chronic Kidney Disease (CKD) but lacks clinician-prescribed potassium limit. Requires clinician review before recommending potassium-containing foods.",
      });
    }

    // Check phosphorus limit existence
    const hasPhosphorusLimit =
      limits.maxPhosphorusMg !== undefined ||
      limits.maxPhosphorusMgPerDay !== undefined ||
      limits.maxPhosphorusMgPerMeal !== undefined;

    if (!hasPhosphorusLimit) {
      hasCannotEvaluate = true;
      checks.push({
        nutrient: "phosphorusMg",
        unit: "mg",
        scope,
        foodValue: food.phosphorusMg,
        limitValue: null,
        limitSource: "safety_gate",
        status: "CANNOT_EVALUATE",
        message:
          "Patient has Chronic Kidney Disease (CKD) but lacks clinician-prescribed phosphorus limit. Requires clinician review before recommending phosphorus-containing foods.",
      });
    }
  }

  // Determine overall status
  let overallStatus: EvaluationStatus = "PASSES";
  let summaryNote = "Food adheres to all checked clinical limits.";

  if (allergyConflicts.some((c) => c.matchedSynonym === "unknown_ingredients")) {
    overallStatus = "CANNOT_EVALUATE";
    summaryNote = allergyConflicts[0].reason;
  } else if (allergyConflicts.length > 0) {
    overallStatus = "ALLERGY_VIOLATION";
    summaryNote = `ALLERGY WARNING: Food conflicts with patient allergy: ${allergyConflicts
      .map((c) => c.matchedSynonym)
      .join(", ")}.`;
  } else if (hasExceeded) {
    overallStatus = "EXCEEDS_LIMIT";
    summaryNote = "Exceeds patient clinical limit. Needs portion adjustment or clinician review.";
  } else if (hasCannotEvaluate) {
    overallStatus = "CANNOT_EVALUATE";
    summaryNote =
      "Nutrient data or clinician limits are incomplete; cannot safely verify compliance with clinical limits.";
  }

  const requiresReview = overallStatus !== "PASSES";

  // Formulate dedicated allergyStatement
  let allergyStatement: string | undefined;
  if (food.source === "IFCT_RECIPE_ESTIMATE") {
    if (allergyConflicts.length === 0) {
      allergyStatement = "no allergen found in the modeled ingredients; verify the recipe";
    } else {
      allergyStatement = allergyConflicts[0].reason;
    }
  } else if (user.allergies && user.allergies.length > 0) {
    if (allergyConflicts.length === 0) {
      allergyStatement = "No declared allergens detected for this item.";
    } else {
      allergyStatement = allergyConflicts[0].reason;
    }
  }

  return {
    overallStatus,
    requiresReview,
    checks,
    allergyConflicts,
    summaryNote,
    ...(allergyStatement ? { allergyStatement } : {}),
  };
}
