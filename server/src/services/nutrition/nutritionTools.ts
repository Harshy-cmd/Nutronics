import { z } from "zod";
import { foodRepository, FoodItem } from "../../db/repositories/foodRepository.js";
import { userRepository, ParsedUser } from "../../db/repositories/userRepository.js";
import { checkAllergyConflicts, CanonicalAllergen } from "../thresholdEngine.js";
import { evaluateFoodMatchRelevance } from "./foodRelevance.js";

const IFCT_CACHE_TTL_MS = 5 * 60 * 1000;
const IFCT_CACHE_MAX = 250;
const ifctLookupCache = new Map<string, { value: any; expiresAt: number }>();

function getCachedIfct<T>(key: string): T | undefined {
  const entry = ifctLookupCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    ifctLookupCache.delete(key);
    return undefined;
  }
  return entry.value as T;
}

function setCachedIfct<T>(key: string, value: T): T {
  if (ifctLookupCache.size >= IFCT_CACHE_MAX) {
    const firstKey = ifctLookupCache.keys().next().value;
    if (firstKey !== undefined) ifctLookupCache.delete(firstKey);
  }
  ifctLookupCache.set(key, { value, expiresAt: Date.now() + IFCT_CACHE_TTL_MS });
  return value;
}

// Helper to wrap database strings in untrusted data delimiters
export function wrapUntrusted(text: string | null | undefined): string {
  if (!text) return "";
  // Sanitize any existing internal boundary tags
  const sanitized = text.replace(/<\/?untrusted_content>/gi, "");
  return `<untrusted_content>${sanitized}</untrusted_content>`;
}

// --------------------------------------------------------------------------
// 1. Zod Schemas (All strictly disallow extra keys such as patient_id/user_id)
// --------------------------------------------------------------------------

export const searchFoodsSchema = z.object({
  query: z.string().min(1).max(100),
  limit: z.number().int().min(1).max(20).optional().default(10),
}).strict();

export const getFoodNutritionSchema = z.object({
  food_id: z.string().min(1).max(50),
  grams: z.number().min(1).max(2000).optional(),
  servings: z.number().min(0.25).max(20).optional(),
}).strict().refine((data) => !(data.grams !== undefined && data.servings !== undefined), {
  message: "Specify either grams or servings, not both",
});

export const compareFoodsSchema = z.object({
  food_id_1: z.string().min(1).max(50),
  food_id_2: z.string().min(1).max(50),
}).strict();

export const findFoodAlternativesSchema = z.object({
  food_id: z.string().min(1).max(50),
  preferences: z.array(z.string().max(50)).max(5).optional(),
  restrictions: z.array(z.string().max(50)).max(5).optional(),
}).strict();

export const getPatientDietaryContextSchema = z.object({}).strict();

export const getApprovedDietPlanSchema = z.object({}).strict();

export type SearchFoodsInput = z.infer<typeof searchFoodsSchema>;
export type GetFoodNutritionInput = z.infer<typeof getFoodNutritionSchema>;
export type CompareFoodsInput = z.infer<typeof compareFoodsSchema>;
export type FindFoodAlternativesInput = z.infer<typeof findFoodAlternativesSchema>;
export type GetPatientDietaryContextInput = z.infer<typeof getPatientDietaryContextSchema>;
export type GetApprovedDietPlanInput = z.infer<typeof getApprovedDietPlanSchema>;

export interface NutritionToolContext {
  userId: string;
  allowPatientContext: boolean;
  userQuestion?: string;
  isThirdPartyQuery?: boolean;
}

// --------------------------------------------------------------------------
// 2. Closure-bound Tool Implementations
// --------------------------------------------------------------------------

export function createNutritionTools(context: NutritionToolContext) {
  const { userId, allowPatientContext } = context;

  return {
    /**
     * Tool 1: search_foods
     */
    async search_foods(input: SearchFoodsInput) {
      const parsed = searchFoodsSchema.parse(input);
      const cacheKey = `search:${parsed.query.toLowerCase().trim()}:${parsed.limit}:${(context.userQuestion || "").toLowerCase().trim()}`;
      const cached = getCachedIfct<any>(cacheKey);
      if (cached) return cached;

      const rawResults = foodRepository.searchFoods(parsed.query, parsed.limit);

      if (rawResults.length === 0) {
        return setCachedIfct(cacheKey, {
          status: "NOT_FOUND",
          query: parsed.query,
          items: [],
          message: "No verified foods found matching query.",
        });
      }

      // Filter out irrelevant (NO_OVERLAP) results and classify EXACT_MATCH vs CLOSEST_MATCH
      const evaluated = rawResults
        .map((r) => ({
          item: r,
          relevance: evaluateFoodMatchRelevance({
            foodName: r.name,
            foodCategory: r.category,
            query: parsed.query,
            userQuestion: context.userQuestion,
          }),
        }))
        .filter((entry) => entry.relevance.relevance !== "NO_OVERLAP");

      if (evaluated.length === 0) {
        return {
          status: "NOT_FOUND",
          query: parsed.query,
          items: [],
          message: "No verified foods found matching query.",
        };
      }

      // Check for ambiguity: multiple items where user query is generic or multiple categories match
      const genericTerms = new Set(["rice", "dal", "bread", "oil", "curry", "milk", "sweet"]);
      const isGeneric = genericTerms.has(parsed.query.toLowerCase().trim());
      if (isGeneric && evaluated.length >= 3) {
        return {
          status: "AMBIGUOUS",
          query: parsed.query,
          message: `Query "${parsed.query}" matches multiple distinct foods. Top options listed below.`,
          candidates: evaluated.slice(0, 3).map(({ item: r }) => ({
            id: r.id,
            name: wrapUntrusted(r.name),
            category: wrapUntrusted(r.category),
            preparationState: r.preparationState,
            source: r.source,
          })),
        };
      }

      const topIsClosestOnly = evaluated[0].relevance.relevance === "CLOSEST_MATCH" &&
        !evaluated.some((e) => e.relevance.relevance === "EXACT_MATCH");

      return setCachedIfct(cacheKey, {
        status: topIsClosestOnly ? "CLOSEST_MATCH" : "FOUND",
        matchQuality: topIsClosestOnly ? "CLOSEST_MATCH" : "EXACT_MATCH",
        closestMatchNotice: topIsClosestOnly ? "CLOSEST MATCH, NOT THE REQUESTED FOOD" : undefined,
        query: parsed.query,
        count: evaluated.length,
        items: evaluated.map(({ item: r, relevance }) => ({
          id: r.id,
          name: wrapUntrusted(r.name),
          category: wrapUntrusted(r.category),
          matchQuality: relevance.relevance,
          servingSize: wrapUntrusted(r.servingSize),
          servingGrams: r.servingGrams,
          source: r.source,
          isEstimated: r.isEstimated,
          preparationState: r.preparationState,
          servingBasis: wrapUntrusted(r.servingBasis),
          nutrientBasis: r.nutrientBasis,
          calories: r.calories,
          proteinG: r.proteinG,
          carbsG: r.carbsG,
          fatG: r.fatG,
          fiberG: r.fiberG,
          sodiumMg: r.sodiumMg,
          potassiumMg: r.potassiumMg,
          phosphorusMg: r.phosphorusMg,
          sugarG: r.sugarG,
        })),
      });
    },

    /**
     * Tool 2: get_food_nutrition
     */
    async get_food_nutrition(input: GetFoodNutritionInput) {
      const parsed = getFoodNutritionSchema.parse(input);
      const food = foodRepository.getById(parsed.food_id);

      if (!food) {
        return {
          status: "NOT_FOUND",
          food_id: parsed.food_id,
          message: "Food item not found in database.",
        };
      }

      // If LEGACY_UNVERIFIED, strictly return null nutrient numbers
      if (food.source === "LEGACY_UNVERIFIED" || food.isUnverified) {
        return {
          status: "UNVERIFIED",
          food_id: food.id,
          name: wrapUntrusted(food.name),
          category: wrapUntrusted(food.category),
          source: food.source,
          isEstimated: true,
          preparationState: food.preparationState,
          servingBasis: wrapUntrusted(food.servingBasis),
          nutrientBasis: food.nutrientBasis,
          nutrients: {
            calories: null,
            proteinG: null,
            carbsG: null,
            fatG: null,
            fiberG: null,
            sodiumMg: null,
            sugarG: null,
            potassiumMg: null,
            phosphorusMg: null,
          },
          message: "This food has unverified nutrient values in the clinical database.",
        };
      }

      // Deterministic nutrient scaling
      let ratio = 1.0;
      let effectiveGrams = food.servingGrams || 100;

      if (parsed.grams !== undefined) {
        if (food.nutrientBasis === "per_100g") {
          ratio = parsed.grams / 100;
          effectiveGrams = parsed.grams;
        } else {
          // per_serving
          if (food.servingGrams === null || food.servingGrams === undefined || food.servingGrams <= 0) {
            return {
              status: "ERROR",
              food_id: food.id,
              message: "Cannot scale by grams: reference food has no servingGrams defined in database.",
            };
          }
          ratio = parsed.grams / food.servingGrams;
          effectiveGrams = parsed.grams;
        }
      } else if (parsed.servings !== undefined) {
        effectiveGrams = parsed.servings * (food.servingGrams || 100);
        if (food.nutrientBasis === "per_serving") {
          ratio = parsed.servings;
        } else {
          // per_100g: scale (servings * servingGrams) / 100
          ratio = (parsed.servings * (food.servingGrams || 100)) / 100;
        }
      }

      const scaleNutrient = (val: number | null | undefined): number | null => {
        if (val === null || val === undefined) return null;
        return Math.round(val * ratio * 10) / 10;
      };

      return {
        status: "SUCCESS",
        food_id: food.id,
        name: wrapUntrusted(food.name),
        category: wrapUntrusted(food.category),
        servingSize: wrapUntrusted(food.servingSize),
        portionRequested: {
          grams: parsed.grams,
          servings: parsed.servings,
          effectiveGrams: Math.round(effectiveGrams * 10) / 10,
          scaleFactor: Math.round(ratio * 1000) / 1000,
        },
        source: food.source,
        isEstimated: food.isEstimated,
        preparationState: food.preparationState,
        servingBasis: wrapUntrusted(food.servingBasis),
        nutrientBasis: food.nutrientBasis,
        ingredients: (food.ingredients || []).map((i) => wrapUntrusted(i)),
        nutrients: {
          calories: scaleNutrient(food.calories),
          proteinG: scaleNutrient(food.proteinG),
          carbsG: scaleNutrient(food.carbsG),
          fatG: scaleNutrient(food.fatG),
          fiberG: scaleNutrient(food.fiberG),
          sodiumMg: scaleNutrient(food.sodiumMg),
          sugarG: scaleNutrient(food.sugarG),
          potassiumMg: scaleNutrient(food.potassiumMg),
          phosphorusMg: scaleNutrient(food.phosphorusMg),
        },
      };
    },

    /**
     * Tool 3: compare_foods
     */
    async compare_foods(input: CompareFoodsInput) {
      const parsed = compareFoodsSchema.parse(input);

      if (parsed.food_id_1 === parsed.food_id_2) {
        return {
          status: "ERROR",
          message: "Cannot compare a food item to itself.",
          food_id_1: parsed.food_id_1,
          food_id_2: parsed.food_id_2,
        };
      }

      const food1 = await this.get_food_nutrition({ food_id: parsed.food_id_1 });
      const food2 = await this.get_food_nutrition({ food_id: parsed.food_id_2 });

      if (food1.status === "NOT_FOUND" || food2.status === "NOT_FOUND") {
        return {
          status: "ERROR",
          message: "One or both foods could not be found for comparison.",
          food_1: food1,
          food_2: food2,
        };
      }

      const diffNotes: string[] = [];
      let differingBasis = false;
      let differingPreparation = false;

      if (food1.status === "SUCCESS" && food2.status === "SUCCESS") {
        if (food1.nutrientBasis !== food2.nutrientBasis) {
          differingBasis = true;
          diffNotes.push(`Different nutrient basis: Food 1 is '${food1.nutrientBasis}', Food 2 is '${food2.nutrientBasis}'.`);
        }
        if (food1.preparationState !== food2.preparationState) {
          differingPreparation = true;
          diffNotes.push(`Different preparation states: Food 1 is '${food1.preparationState}', Food 2 is '${food2.preparationState}'. Direct nutritional comparison may be misleading without cooking adjustments.`);
        }
      }

      const unverifiedIncluded = food1.status === "UNVERIFIED" || food2.status === "UNVERIFIED";
      if (unverifiedIncluded) {
        diffNotes.push("One or both foods have unverified clinical nutrients (values are null).");
      }

      // Calculate numeric differences where both are verified numbers
      const nutrientDiff: Record<string, { food1: number | null; food2: number | null; diff: number | null }> = {};
      const nutrientsList = ["calories", "proteinG", "carbsG", "fatG", "fiberG", "sodiumMg", "sugarG", "potassiumMg", "phosphorusMg"] as const;

      for (const n of nutrientsList) {
        const v1 = (food1 as any).nutrients?.[n] ?? null;
        const v2 = (food2 as any).nutrients?.[n] ?? null;
        const diff = (v1 !== null && v2 !== null) ? Math.round((v1 - v2) * 10) / 10 : null;
        nutrientDiff[n] = { food1: v1, food2: v2, diff };
      }

      return {
        status: "SUCCESS",
        food_1: food1,
        food_2: food2,
        comparison: {
          differingBasis,
          differingPreparation,
          unverifiedIncluded,
          notes: diffNotes,
          nutrientDiff,
        },
      };
    },

    /**
     * Tool 4: find_food_alternatives
     * Server-side enforces patient's allergens and dietary restrictions from closure profile!
     */
    async find_food_alternatives(input: FindFoodAlternativesInput) {
      const parsed = findFoodAlternativesSchema.parse(input);
      const target = foodRepository.getById(parsed.food_id);

      if (!target) {
        return {
          status: "NOT_FOUND",
          food_id: parsed.food_id,
          message: "Target food not found.",
        };
      }

      // Fetch patient's clinical safety profile server-side unless the query is attributed to a third party
      const applyPatientProfile = !context.isThirdPartyQuery;
      const user = applyPatientProfile ? userRepository.getById(userId) : null;
      const patientAllergies = (user?.allergies || []).map((a) => a.toUpperCase());
      const dietaryRestrictions = (user?.dietaryRestrictions || []).map((r) => r.toUpperCase());

      const isVegOnly = dietaryRestrictions.some((r) => r.includes("VEG") && !r.includes("NON"));
      const isVeganOnly = dietaryRestrictions.some((r) => r.includes("VEGAN"));

      // Find candidates in same category excluding target
      const categoryResults = foodRepository.searchFoods(target.category, 30);
      const candidates: Array<{
        id: string;
        name: string;
        category: string;
        calories: number | null;
        proteinG: number | null;
        source: string;
        preparationState: string;
      }> = [];

      for (const c of categoryResults) {
        if (candidates.length >= 5) break;
        if (c.id === target.id) continue;
        if (c.source === "LEGACY_UNVERIFIED" || c.isUnverified) continue;

        // 1. Strict Server-side Allergy Exclusion
        if (patientAllergies.length > 0) {
          const conflicts = checkAllergyConflicts(c, patientAllergies);
          if (conflicts.length > 0) {
            // Unsafe: candidate contains an allergen of the patient!
            continue;
          }
        }

        // 2. Strict Server-side Dietary Restriction Exclusion
        const cCategoryUpper = (c.category || "").toUpperCase();
        const cNameUpper = (c.name || "").toUpperCase();

        if (isVegOnly || isVeganOnly) {
          const isNonVeg = 
            cCategoryUpper.includes("MEAT") ||
            cCategoryUpper.includes("POULTRY") ||
            cCategoryUpper.includes("FISH") ||
            cCategoryUpper.includes("SEAFOOD") ||
            /\b(CHICKEN|EGG|EGGS|MUTTON|BEEF|PORK|FISH|PRAWN|PRAWNS|SEAFOOD|LAMB)\b/i.test(cNameUpper);

          if (isNonVeg) continue;
        }

        if (isVeganOnly) {
          const isAnimalProduct =
            cCategoryUpper.includes("DAIRY") ||
            /\b(MILK|CURD|YOGURT|PANEER|GHEE|BUTTER|CHEESE|DAHI|WHEY)\b/i.test(cNameUpper);

          if (isAnimalProduct) continue;
        }

        candidates.push({
          id: c.id,
          name: wrapUntrusted(c.name),
          category: wrapUntrusted(c.category),
          calories: c.calories,
          proteinG: c.proteinG,
          source: c.source,
          preparationState: c.preparationState,
        });
      }

      return {
        status: "SUCCESS",
        targetFood: {
          id: target.id,
          name: wrapUntrusted(target.name),
          category: wrapUntrusted(target.category),
        },
        alternatives: candidates,
      };
    },

    /**
     * Tool 5: get_patient_dietary_context
     * Takes NO arguments from model.
     * Enforces privacy gate from closure context.
     */
    async get_patient_dietary_context(input: GetPatientDietaryContextInput = {}) {
      getPatientDietaryContextSchema.parse(input);

      if (context.isThirdPartyQuery) {
        return {
          consented: allowPatientContext,
          thirdPartyQuery: true,
          conditions: [],
          allergies: [],
          clinicalLimits: {},
          message: "Query asks about another person; patient profile is not applicable.",
        };
      }

      if (!allowPatientContext) {
        return {
          consented: false,
          conditions: [],
          allergies: [],
          clinicalLimits: {},
          message: "Patient has not consented to external AI personalization.",
        };
      }

      const user = userRepository.getById(userId);
      if (!user) {
        return {
          consented: false,
          conditions: [],
          allergies: [],
          clinicalLimits: {},
          message: "User not found.",
        };
      }

      return {
        consented: true,
        conditions: user.conditions,
        allergies: user.allergies,
        dietaryRestrictions: user.dietaryRestrictions,
        preferences: user.preferences,
        clinicalLimits: user.clinicalLimits,
      };
    },

    /**
     * Tool 6: get_approved_diet_plan
     * Takes NO arguments from model. Returns NONE until Phase B.
     */
    async get_approved_diet_plan(input: GetApprovedDietPlanInput = {}) {
      getApprovedDietPlanSchema.parse(input);
      return {
        status: "NONE",
        message: "No approved diet plan currently exists for this patient.",
      };
    },
  };
}
