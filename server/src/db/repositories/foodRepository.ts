import { db } from "../schema.js";

export interface FoodItem {
  id: string;
  name: string;
  category: string;
  servingSize: string;
  servingGrams: number | null;
  nutrientBasis: "per_100g" | "per_serving";
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  sodiumMg: number | null;
  sugarG: number | null;
  potassiumMg: number | null;
  phosphorusMg: number | null;
  glycemicIndex: string | null;
  safeForConditions: string[] | null;
  source: string;
  isEstimated: boolean;
  sodiumExcludesSalt: boolean;
  isUnverified: boolean;
  preparationState: "raw" | "cooked" | "processed" | "dried" | "unspecified";
  servingBasis: string;
  ingredients: string[] | null;
}

export function toFoodItem(row: any): FoodItem | null {
  if (!row) return null;
  const isLegacy = row.source === "LEGACY_UNVERIFIED";
  const isEstimated = Boolean(row.isEstimated);
  
  let safeConditions: string[] | null = null;
  if (row.safeForConditions) {
    try {
      safeConditions = typeof row.safeForConditions === "string" 
        ? JSON.parse(row.safeForConditions) 
        : row.safeForConditions;
    } catch {
      safeConditions = null;
    }
  }

  let ingredients: string[] | null = null;
  if (row.ingredients) {
    try {
      ingredients = typeof row.ingredients === "string" ? JSON.parse(row.ingredients) : row.ingredients;
    } catch {
      ingredients = null;
    }
  }

  // Derive preparationState
  const lowerName = (row.name || "").toLowerCase();
  let preparationState: "raw" | "cooked" | "processed" | "dried" | "unspecified" = (row.preparationState as any) || "unspecified";
  if (preparationState === "unspecified") {
    if (/\b(flakes|puffed|flour|powder|oil|refined|syrup|juice|vermicelli)\b/i.test(lowerName)) {
      preparationState = "processed";
    } else if (/\b(dried|dry)\b/i.test(lowerName) && !/\b(raw dry weight)\b/i.test(lowerName)) {
      preparationState = "dried";
    } else if (
      row.source === "IFCT_RECIPE_ESTIMATE" || 
      /\b(cooked|boiled|steamed|fried|baked|sabji|tadka|khichdi|upma|poha|idli|dosa|tikka)\b/i.test(lowerName) ||
      (/\b(roti|chapati|paratha|curry|dal)\b/i.test(lowerName) && !/\b(curry leaves|dal,|, dal|raw dal)\b/i.test(lowerName) && row.source !== "IFCT2017")
    ) {
      // Note: IFCT2017 rows with ", dal" (e.g. "Bengal gram, dal") are RAW dry split pulses, NOT cooked dal dishes!
      // "Curry leaves" is a fresh condiment herb, NOT a cooked curry!
      preparationState = "cooked";
    } else if (
      /\b(raw|fresh|whole|grain|seed|milled|parboiled|leaves)\b/i.test(lowerName) ||
      /,\s*dal\b/i.test(lowerName) ||
      row.source === "IFCT2017"
    ) {
      preparationState = "raw";
    }
  }

  // Derive servingGrams and nutrientBasis from DATA
  let servingGrams: number | null = null;
  const gramsMatch = (row.servingSize || "").match(/(\d+(?:\.\d+)?)\s*g\b/i);
  if (gramsMatch) {
    servingGrams = parseFloat(gramsMatch[1]);
  } else if (/1\s*cup/i.test(row.servingSize || "")) {
    servingGrams = 150;
  }

  // A food item is 'per_100g' IF AND ONLY IF:
  // 1. Its servingSize is exactly 100g without portion descriptors (e.g. standard IFCT row)
  // 2. Any entry with serving descriptors (e.g. "1 medium (150g)", "1 medium", "1 cup", "1 oz", "2 idlis") represents that specific portion ('per_serving')
  const isExact100gWithoutModifier = /^\s*100\s*g\s*$/i.test(row.servingSize || "");
  const hasServingDescriptor = /\b(medium|small|large|cup|roti|dosa|idli|fillet|breast|oz|slice|piece)\b/i.test(row.servingSize || "");

  let nutrientBasis: "per_100g" | "per_serving" = "per_serving";
  if (isExact100gWithoutModifier && !hasServingDescriptor && (row.source === "IFCT2017" || row.source === "USDA_FDC" || row.source === "USDA")) {
    nutrientBasis = "per_100g";
    servingGrams = 100;
  } else {
    nutrientBasis = "per_serving";
  }

  // Derive servingBasis
  let servingBasis = row.servingSize || "100 g";
  if (preparationState === "raw" && /\b(rice|wheat|dal|lentil|beans)\b/i.test(lowerName)) {
    servingBasis += " (raw dry weight; approx. expands on cooking)";
  } else if (preparationState === "cooked") {
    servingBasis += " (cooked portion)";
  }

  return {
    id: row.id,
    name: row.name,
    category: row.category,
    servingSize: row.servingSize,
    servingGrams,
    nutrientBasis,
    // Exclude numeric values if LEGACY_UNVERIFIED
    calories: isLegacy ? null : (row.calories ?? null),
    proteinG: isLegacy ? null : (row.proteinG ?? null),
    carbsG: isLegacy ? null : (row.carbsG ?? null),
    fatG: isLegacy ? null : (row.fatG ?? null),
    fiberG: isLegacy ? null : (row.fiberG ?? null),
    sodiumMg: isLegacy ? null : (row.sodiumMg ?? null),
    sugarG: isLegacy ? null : (row.sugarG ?? null),
    potassiumMg: isLegacy ? null : (row.potassiumMg ?? null),
    phosphorusMg: isLegacy ? null : (row.phosphorusMg ?? null),
    glycemicIndex: row.glycemicIndex || null,
    safeForConditions: safeConditions,
    source: row.source,
    isEstimated,
    sodiumExcludesSalt: isEstimated && row.source === "IFCT_RECIPE_ESTIMATE",
    isUnverified: isLegacy,
    preparationState,
    servingBasis,
    ingredients,
  };
}

export const ALLOWED_FOOD_SOURCES = ["IFCT2017", "IFCT_RECIPE_ESTIMATE"] as const;
export type AllowedFoodSource = typeof ALLOWED_FOOD_SOURCES[number];

const FOOD_SEARCH_ALIASES: Record<string, string> = {
  "cottage cheese": "paneer",
  "indian cottage cheese": "paneer",
  "finger millet": "ragi",
  "pearl millet": "bajra",
  "sorghum": "jowar",
  "chickpea": "chana",
  "chickpeas": "chana",
  "bengal gram": "chana",
  "green gram": "moong",
  "black gram": "urad",
  "pigeon pea": "toor",
  "clarified butter": "ghee",
};

export const foodRepository = {
  getById(id: string): FoodItem | null {
    const row = db.prepare("SELECT * FROM foods WHERE id=?").get(id);
    return toFoodItem(row);
  },

  searchFoods(query: string, limit = 10): FoodItem[] {
    const rawClean = query.replace(/[^\w\s]/g, " ").trim();
    if (!rawClean) return [];
    const aliased = FOOD_SEARCH_ALIASES[rawClean.toLowerCase()];
    const cleanQuery = aliased || rawClean;

    const allowedSources = [...ALLOWED_FOOD_SOURCES];
    const placeholders = allowedSources.map(() => "?").join(",");

    // Attempt 1: FTS5 query
    try {
      const ftsTerm = cleanQuery.split(/\s+/).filter(Boolean).map(t => `${t}*`).join(" ");
      const rows = db.prepare(`
        SELECT f.* 
        FROM foods_fts fts
        JOIN foods f ON f.id = fts.id
        WHERE foods_fts MATCH ? AND f.source IN (${placeholders})
        ORDER BY 
          CASE 
            WHEN lower(f.name) = lower(?) THEN 1
            WHEN lower(f.name) = lower(? || ', raw, milled') THEN 2
            WHEN lower(f.name) = lower(? || ', parboiled, milled') THEN 3
            WHEN lower(f.name) = lower(? || ', raw, brown') THEN 4
            WHEN lower(f.name) = lower('brown ' || ?) THEN 5
            WHEN f.name LIKE (? || ', raw%') THEN 6
            WHEN f.name LIKE (? || ', parboiled%') THEN 7
            WHEN f.name LIKE (? || ', %') THEN 8
            ELSE 9
          END,
          rank,
          f.name ASC
        LIMIT ?
      `).all(
        ftsTerm,
        ...allowedSources,
        cleanQuery, cleanQuery, cleanQuery, cleanQuery, cleanQuery, cleanQuery, cleanQuery, cleanQuery,
        limit
      ) as any[];

      if (rows.length > 0) {
        return rows.map(toFoodItem).filter((f): f is FoodItem => f !== null);
      }
    } catch {
      // Graceful fallback on FTS syntax error
    }

    // Attempt 2: LIKE fallback
    const likeRows = db.prepare(`
      SELECT * FROM foods
      WHERE (name LIKE ? OR category LIKE ?) AND source IN (${placeholders})
      ORDER BY 
        CASE 
          WHEN lower(name) = lower(?) THEN 1
          WHEN lower(name) = lower(? || ', raw, milled') THEN 2
          WHEN lower(name) = lower(? || ', parboiled, milled') THEN 3
          WHEN lower(name) = lower(? || ', raw, brown') THEN 4
          WHEN lower(name) = lower('brown ' || ?) THEN 5
          WHEN name LIKE (? || ', raw%') THEN 6
          WHEN name LIKE (? || ', parboiled%') THEN 7
          WHEN name LIKE (? || ', %') THEN 8
          ELSE 9
        END,
        name ASC
      LIMIT ?
    `).all(
      `%${cleanQuery}%`, `%${cleanQuery}%`, 
      ...allowedSources,
      cleanQuery, cleanQuery, cleanQuery, cleanQuery, cleanQuery, cleanQuery, cleanQuery, cleanQuery,
      limit
    ) as any[];

    return likeRows.map(toFoodItem).filter((f): f is FoodItem => f !== null);
  },

  findAlternatives(foodId: string, conditions: string[] = [], limit = 4): FoodItem[] {
    const current = this.getById(foodId);
    const category = current?.category;

    const allowedSources = [...ALLOWED_FOOD_SOURCES];
    const placeholders = allowedSources.map(() => "?").join(",");

    let sql = `
      SELECT * FROM foods
      WHERE id != ? 
        AND source IN (${placeholders})
        AND calories IS NOT NULL
    `;
    const params: any[] = [foodId, ...allowedSources];

    if (category) {
      sql += ` AND category = ?`;
      params.push(category);
    }

    // Order by lower sodium and lower calories for healthier swaps
    sql += ` ORDER BY COALESCE(sodiumMg, 9999) ASC, calories ASC LIMIT ?`;
    params.push(limit);

    const rows = db.prepare(sql).all(...params) as any[];
    return rows.map(toFoodItem).filter((f): f is FoodItem => f !== null);
  },

  compareFoods(id1: string, id2: string): { food1: FoodItem | null; food2: FoodItem | null; delta: Record<string, number | null> | null } {
    const f1 = this.getById(id1);
    const f2 = this.getById(id2);
    if (!f1 || !f2) return { food1: f1, food2: f2, delta: null };

    const calcDelta = (v1: number | null, v2: number | null) => {
      if (v1 === null || v2 === null) return null;
      return Math.round((v2 - v1) * 10) / 10;
    };

    return {
      food1: f1,
      food2: f2,
      delta: {
        calories: calcDelta(f1.calories, f2.calories),
        proteinG: calcDelta(f1.proteinG, f2.proteinG),
        carbsG: calcDelta(f1.carbsG, f2.carbsG),
        fatG: calcDelta(f1.fatG, f2.fatG),
        fiberG: calcDelta(f1.fiberG, f2.fiberG),
        sodiumMg: calcDelta(f1.sodiumMg, f2.sodiumMg),
        potassiumMg: calcDelta(f1.potassiumMg, f2.potassiumMg),
        sugarG: calcDelta(f1.sugarG, f2.sugarG),
      }
    };
  }
};
