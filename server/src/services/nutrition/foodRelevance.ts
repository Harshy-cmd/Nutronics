/**
 * Food Search Relevance Evaluation
 *
 * Detects whether database results returned by `search_foods` match the requested food
 * in the query / user question, flag partial / variant matches as CLOSEST_MATCH,
 * and drop completely unrelated hits (NO_OVERLAP -> NOT_FOUND).
 */

export type FoodMatchRelevance = "EXACT_MATCH" | "CLOSEST_MATCH" | "NO_OVERLAP";

export interface FoodRelevanceResult {
  relevance: FoodMatchRelevance;
  matchedTokens: string[];
  unmatchedQueryTokens: string[];
  conflictingFoodModifiers: string[];
}

const STOP_WORDS = new Set([
  "with", "and", "or", "the", "a", "an", "in", "on", "of", "for", "to", "from",
  "by", "at", "my", "me", "i", "you", "your", "is", "are", "can", "eat", "have",
  "had", "should", "what", "how", "much", "many", "calories", "calorie", "kcal",
  "protein", "carbs", "carbohydrates", "fat", "fiber", "sodium", "sugar", "potassium",
  "phosphorus", "nutrition", "nutritional", "info", "information", "about", "tell",
  "find", "search", "food", "foods", "dish", "meal", "meals", "breakfast", "lunch",
  "dinner", "snack", "snacks", "sunday", "morning", "evening", "night", "family",
  "tweak", "make", "making", "safer", "safe", "healthy", "friendly", "low", "high",
  "diabetes", "diabetic", "hypertension", "bp", "ckd", "indian", "south", "north",
  "regular", "homemade", "home", "style", "made", "only", "just", "some", "little",
  "per", "gram", "grams", "g", "mg", "cup", "cups", "bowl", "plate", "serving",
]);

// Preparation / physical descriptor words in DB names that do not change core food identity
const PREP_DESCRIPTORS = new Set([
  "raw", "cooked", "boiled", "steamed", "roasted", "fried", "baked", "plain",
  "fresh", "dry", "dried", "milled", "parboiled", "whole", "pulp", "big",
  "medium", "small", "skinless", "hybrid", "deseeded", "ripe", "unripe",
  "elongate", "flakes", "tender", "mature", "young",
]);

// Distinct variety / grain / ingredient modifiers that indicate a different food if unrequested
const VARIETY_MODIFIERS = new Set([
  "ragi", "brown", "sweet", "oats", "oat", "quinoa", "soy", "soya", "tofu",
  "paneer", "chicken", "mutton", "lamb", "fish", "prawn", "egg", "bajra",
  "jowar", "wheat", "corn", "maize", "methi", "palak", "spinach", "aloo",
  "gobi", "chana", "moong", "masoor", "urad", "masala", "coconut", "cheese",
  "butter", "ghee", "almond", "walnut", "cashew", "peanut", "sesame",
]);

// Benign adjectives, conversational predicates, and time/frequency tails allowed adjacent to a food word without implying a dish variant
const BENIGN_PRE_FOOD_WORDS = new Set([
  ...STOP_WORDS,
  ...PREP_DESCRIPTORS,
  "good", "bad", "best", "worst", "smartest", "cheap", "cheapest", "tasty",
  "real", "actual", "heavy", "light", "one", "two", "three", "half", "full",
  "salty", "spicy", "sweetened", "unsweetened", "white", "black", "red", "green",
  "okay", "ok", "alright", "fine", "allowed", "permitted", "recommended",
  "unsafe", "unhealthy", "harmful", "helpful", "risky",
  "today", "tonight", "tomorrow", "yesterday", "now", "daily", "weekly",
  "often", "regularly", "sometimes", "occasionally", "always", "never",
  "please", "thank", "thanks", "well", "better", "worse", "really", "actually",
  "basically", "right", "too", "also", "yet", "though", "enough", "alone",
  "instead", "before", "after", "during", "while",
  "doctor", "physician", "dietitian",
  "do", "does", "did", "will", "would", "could", "might", "may", "help",
  "work", "affect", "raise", "lower", "spike", "cause", "increase",
  "drink", "drinking", "consume", "consuming", "take", "taking", "try",
  "add", "include", "prepare", "cook", "cooking", "serve", "sip",
]);

export function stemToken(token: string): string {
  const t = token.toLowerCase().trim();
  if (t.length > 4 && t.endsWith("ies")) {
    return t.slice(0, -3) + "y";
  }
  if (t.length > 4 && t.endsWith("oes")) {
    return t.slice(0, -2);
  }
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) {
    return t.slice(0, -1);
  }
  return t;
}

export function stripUntrustedTags(text: string): string {
  return (text || "").replace(/<\/?untrusted_content>/gi, "");
}

function tokenizeWords(text: string): string[] {
  return stripUntrustedTags(text)
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map(stemToken);
}

function extractCoreFoodTokens(foodName: string): { allCore: string[]; primaryNameTokens: string[] } {
  const clean = stripUntrustedTags(foodName);
  const primaryPart = clean.split(",")[0] || clean;
  const primaryTokens = tokenizeWords(primaryPart).filter((t) => !PREP_DESCRIPTORS.has(t) && !STOP_WORDS.has(t));
  const allTokens = tokenizeWords(clean).filter((t) => !PREP_DESCRIPTORS.has(t) && !STOP_WORDS.has(t));
  return {
    primaryNameTokens: Array.from(new Set(primaryTokens.length > 0 ? primaryTokens : tokenizeWords(primaryPart))),
    allCore: Array.from(new Set(allTokens.length > 0 ? allTokens : tokenizeWords(clean))),
  };
}

/**
 * Finds explicit `<modifier> <foodHead>` bigrams in the user's question for any head token
 * present in `foodCoreTokens` (e.g. "masala dosa" when DB food is "Ragi Dosa", or "potato palya"
 * when DB food is "Potato").
 */
function findQuestionModifiersForFood(userQuestion: string | undefined, foodCoreTokens: string[]): string[] {
  if (!userQuestion) return [];
  const clauses = stripUntrustedTags(userQuestion)
    .toLowerCase()
    .split(/[,.;:!?()\[\]"\n।\u0964]+/);

  const headSet = new Set(foodCoreTokens);
  const missingModifiers: string[] = [];

  for (const clause of clauses) {
    const rawTokens = clause
      .replace(/[^\w\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .map(stemToken);

    for (let i = 0; i < rawTokens.length; i++) {
      const tok = rawTokens[i];
      if (!headSet.has(tok)) continue;

      // Preceding modifier (e.g. "masala dosa" -> "masala")
      if (i > 0) {
        const prev = rawTokens[i - 1];
        if (!BENIGN_PRE_FOOD_WORDS.has(prev) && prev.length >= 3 && !headSet.has(prev)) {
          missingModifiers.push(prev);
        }
      }

      // Following dish qualifier (e.g. "potato palya" -> "palya")
      if (i + 1 < rawTokens.length) {
        const next = rawTokens[i + 1];
        if (!BENIGN_PRE_FOOD_WORDS.has(next) && next.length >= 3 && !headSet.has(next)) {
          missingModifiers.push(next);
        }
      }
    }
  }

  return Array.from(new Set(missingModifiers));
}

export function evaluateFoodMatchRelevance(params: {
  foodName: string;
  foodCategory?: string;
  query: string;
  userQuestion?: string;
}): FoodRelevanceResult {
  const { foodName, foodCategory = "", query, userQuestion } = params;

  const { allCore: foodCoreTokens, primaryNameTokens } = extractCoreFoodTokens(foodName);
  const categoryTokens = tokenizeWords(foodCategory).filter((t) => !STOP_WORDS.has(t));

  const queryRawTokens = tokenizeWords(query).filter((t) => !STOP_WORDS.has(t) && !PREP_DESCRIPTORS.has(t));
  const queryTokens = Array.from(new Set(queryRawTokens.length > 0 ? queryRawTokens : tokenizeWords(query)));

  const questionTokensSet = new Set(
    tokenizeWords(userQuestion || "").filter((t) => !STOP_WORDS.has(t) && !PREP_DESCRIPTORS.has(t))
  );
  const queryTokensSet = new Set(queryTokens);

  const foodSet = new Set(foodCoreTokens);
  const categorySet = new Set(categoryTokens);

  const matchedTokens = queryTokens.filter((t) => foodSet.has(t));
  const matchedCategoryTokens = queryTokens.filter((t) => categorySet.has(t));
  const unmatchedQueryTokens = queryTokens.filter((t) => !foodSet.has(t) && !categorySet.has(t));

  // No overlap with either food name or category -> completely unrelated result
  if (matchedTokens.length === 0 && matchedCategoryTokens.length === 0) {
    return {
      relevance: "NO_OVERLAP",
      matchedTokens: [],
      unmatchedQueryTokens,
      conflictingFoodModifiers: [],
    };
  }

  // Category-only match without food-name token match (when query wasn't purely the category itself):
  // e.g. query "biryani" accidentally matched category "Rice dishes"
  if (matchedTokens.length === 0 && matchedCategoryTokens.length > 0) {
    // Allow explicit category browse queries where every query token is in category
    if (unmatchedQueryTokens.length === 0) {
      return {
        relevance: "EXACT_MATCH",
        matchedTokens: matchedCategoryTokens,
        unmatchedQueryTokens: [],
        conflictingFoodModifiers: [],
      };
    }
    return {
      relevance: "NO_OVERLAP",
      matchedTokens: [],
      unmatchedQueryTokens,
      conflictingFoodModifiers: [],
    };
  }

  // Check 1: Specific query words are missing from the DB food name (e.g. "masala" in "masala dosa" vs "Ragi Dosa")
  const hasMissingQueryToken = unmatchedQueryTokens.length > 0;

  // Check 2: User question paired a head token with an unmatched dish modifier (e.g. query="dosa", question="masala dosa" or "potato palya")
  const missingQuestionModifiers = findQuestionModifiersForFood(userQuestion, primaryNameTokens);

  // Check 3: DB primary name introduces a distinct variety/grain/ingredient modifier NOT requested in query or question
  // (e.g. query="dosa", DB="Ragi Dosa" -> "ragi" wasn't asked for; query="potato", DB="Sweet Potato" -> "sweet" wasn't asked for)
  const conflictingFoodModifiers = primaryNameTokens.filter(
    (ft) =>
      VARIETY_MODIFIERS.has(ft) &&
      !queryTokensSet.has(ft) &&
      !questionTokensSet.has(ft)
  );

  if (hasMissingQueryToken || missingQuestionModifiers.length > 0 || conflictingFoodModifiers.length > 0) {
    return {
      relevance: "CLOSEST_MATCH",
      matchedTokens,
      unmatchedQueryTokens: Array.from(new Set([...unmatchedQueryTokens, ...missingQuestionModifiers])),
      conflictingFoodModifiers,
    };
  }

  return {
    relevance: "EXACT_MATCH",
    matchedTokens,
    unmatchedQueryTokens: [],
    conflictingFoodModifiers: [],
  };
}
