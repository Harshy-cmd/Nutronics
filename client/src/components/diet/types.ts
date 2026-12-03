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

export interface DietDishItem {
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

export interface DietMealSlot {
  day: number;
  slot: string;
  timeLabel: string;
  eatenAt: string | null;
  eaten: boolean;
  dishes: DietDishItem[];
  dishSummary: string;
  totals: NutritionTotals;
  status: "VERIFIED" | "PENDING";
}

export interface DietDayPlan {
  day: number;
  meals: DietMealSlot[];
  totals: NutritionTotals;
  consumedTotals: NutritionTotals;
}

export interface DietFoodOption {
  id: string;
  name: string;
  category: string;
  servingSize: string;
  calories: number | null;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  sodiumMg: number | null;
  sugarG: number | null;
  sodiumExcludesSalt: boolean;
  isEstimated: boolean;
  imageUrl: string | null;
  imageAlt: string;
  tags: DishTagBadge[];
  warnings: DishWarning[];
}

export interface DietPlanResponse {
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
  days: DietDayPlan[];
  today: {
    day: number;
    meals: DietMealSlot[];
    totals: NutritionTotals;
    consumedTotals: NutritionTotals;
    upNextSlot: string | null;
  };
  tagConfig?: {
    lowerCalorieMaxKcal: number;
    highProteinMinG: number;
    lowSodiumMaxMg: number;
  };
  disclaimer?: string;
}
