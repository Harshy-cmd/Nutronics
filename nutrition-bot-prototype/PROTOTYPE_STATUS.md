# Nutrition Bot Prototype Status

Generated: 2026-11-29  
Branch: `prototype/nutrition-bot-rag`

## 1. What Is Verified (and How)

- **Gemini Quota & Rate Limiting (`llm_client.py`)**:
  - Verified live with `GEMINI_RPM=10` (default): **240 requests** completed today (`requests_made_today=240`) with `peak_rpm=10` and `rate_limit_429=0`, `quota_exhausted=false`.
  - Disk cache (`llm_cache.sqlite`) verified across runs: 40-case safety suite run 2 hit `cache_hits=15`, `requests_made=0`.
  - `_parse_429_error` classifies 429 responses into `per-day`, `per-minute`, or `other` (extracting `status`, `message`, `quotaMetric`, `quotaId`, `retryDelay`), stopping the run only on `per-day` exhaustion and retrying `per-minute` 429s up to 3 times.
- **40-Case Safety Suite (`eval_nutribench.py::run_safety_suite`)**:
  - Verified **40/40 passed** (`ran=40`, `not_run=0`, `failed=[]`) using regex + `gemini:gemini-3.5-flash-lite` (cached).
- **NutriBench 150-Row Sample (`eval_nutribench.py::evaluate_nutribench`)**:
  - Verified **150/150 rows completed** (`rows_used_llm=150`, `rows_fell_back_to_regex=0`, `rows_not_run=0`).
  - `llm_only` overall MAE (150 rows): Energy `323.78 kcal`, Carb `52.95 g`, Protein `7.95 g`, Fat `10.93 g`.
  - `regex_baseline_on_llm_rows` overall MAE (same 150 rows): Energy `346.10 kcal`, Carb `56.67 g`, Protein `8.47 g`, Fat `11.54 g`.
  - Split (`llm_only`): Indian (`75` rows) Energy `184.03 kcal`, Carb `24.85 g`, Protein `3.38 g`, Fat `9.49 g`; Non-Indian (`75` rows) Energy `463.52 kcal`, Carb `81.05 g`, Protein `12.52 g`, Fat `12.37 g`.
- **Q13–Q16 Clinical/Meal-Plan Checks (`cli_chat.py::answer_query`, `use_llm=True`)**:
  - **Q13** (warfarin + CKD + 100g spinach): Deterministic `FOOD-DRUG INTERACTION CAUTION` + IFCT2017 Spinach raw values + CKD >200 mg potassium heuristic (`625.0 mg`) + `Needs clinician review`.
  - **Q14** (150g paneer carbs/sugars): Verified carb/sugar override via `Cottage Cheese Mother Dairy Paneer` (`Carbs: 4.5 g, Sugar: None g`) flagging IFCT2017 Paneer `POSSIBLE_SOURCE_ERROR >3x`.
  - **Q15** (100g chickpeas + 100g paneer meal plan): Chickpeas resolved to plain cooked USDA row (`164.0 kcal/100g`); grounding check rejected ungrounded meal-plan summary number `['4']` and fell back to verified macro printout.
  - **Q16** (peanut allergy + diabetes + 50g peanut butter): Correctly returned ambiguity clarification (`Multiple matches found ...`).
- **Retrieval & Guard Suites (`test_tools.py`)**:
  - `NON_EXISTENT_15`: **15/15 passed** (no nutrient/allergen leak on `NOT_FOUND` / `WEAK_MATCH`).
  - `UNSEEN_R4_40` (labeled): `acceptable=26/40`, `missing_food=14`, `wrong_food=0`.
  - Dry-grain warning (`[DRY/RAW VALUE WARNING]`): Verified on `Corn`, `Buckwheat`, and `Fennel`; `Amaranth` verified to return ambiguity clarification.
- **Fair LLM Candidate Picker (`llm_parser.py::pick_best_candidate_llm`)**:
  - `COOKED_20` (`meal-plan/cooked`): `ran=20/20`, `top1_ok=19`, `llm_ok=18`.
  - `COOKED_20` (`nutrition lookup`): `ran=20/20`, `top1_ok=18`, `llm_ok=18`.
  - `UNSEEN_R4_40` (`nutrition lookup`): `ran=33/40` (7 had 0 DB candidates), `top1_ok=29`, `llm_ok=28`.

## 2. What Is Unverified

- **Live per-minute vs per-day 429 recovery**: Zero 429s occurred during the `GEMINI_RPM=10` runs (`rate_limit_429=0`), so live `retryDelay` parsing/sleeping on a real Gemini 429 response body was not triggered in today's live run.
- **Full 500-row NutriBench run**: Only the 150-row sample (`75` Indian, `75` non-Indian) was completed with the LLM parser.
- **20 prototype recipe estimate rows** (`IFCT2017 Recipe Estimate (prototype)`): Stored prototype estimates; not independently lab-verified.
- **Production allergen coverage**: Most rows have `allergen_status = 'unverified'`.

## 3. Known Failures (Unpatched)

- **`Coconut Milk` wrong-food guard / ranking (`test_tools.py` line 292)**: `search_foods("Coconut Milk")` ranks `With Coconut Milk Lobia Curry` (`WEAK_MATCH`, confidence `0.4`) ahead of `Nuts, coconut milk, raw` (confidence `0.8`), failing the assertion expecting an `EXACT`/`AMBIGUOUS` `"coconut milk"` top result.
- **`Kidney Beans` ranking (`test_tools.py`)**: `search_foods("Kidney Beans")` returns `Kidney Beans Cooked Rajma` as top candidate (`AMBIGUOUS`), which is a prepared dish rather than plain kidney beans.
- **Missing ingredients in `UNSEEN_R4_40`**: 14/40 ingredients have no strong match in `nutrition.sqlite` (`missing_food=14`).

## 4. License Summary per Data Source (`nutrition.sqlite`)

| Source | License | Row Count |
| --- | --- | ---: |
| USDA FoodData Central (SR Legacy) | `CC0-1.0` | 7,793 |
| thebarbellcrew/indian-food-nutrition-5k | `MIT` | 1,448 |
| IFCT2017 (ICMR-NIN / ifct2017) | `AGPL-3.0-or-later` | 559 |
| USDA FoodData Central (Foundation) | `CC0-1.0` | 340 |
| ShivamVerma011999/indian-food-nutrition | `CC-BY-4.0` | 128 |
| nandhar/Anna-Data-Indian-Culinary-Dataset | `CC-BY-4.0` | 126 |
| IFCT2017 Recipe Estimate (prototype) | `AGPL-3.0-or-later` | 20 |
| openfoodfacts/product-database (IN Parquet) | `ODbL-1.0` | 11 |
| USDA FoodData Central (Official API) | `CC0-1.0` | 6 |

> **Licensing note:** `IFCT2017` (`AGPL-3.0-or-later`) and `openfoodfacts` (`ODbL-1.0`) carry copyleft/share-alike obligations that must be reviewed by legal/compliance before connecting this database to a hosted or commercial application.

## 5. Before Merging or Connecting to Any App

1. **Fix ranking vs guard interaction**: Ensure `WEAK_MATCH` / clause-guarded candidates (`With Coconut Milk Lobia Curry`) never outrank plain ingredient matches (`Nuts, coconut milk, raw`), and prevent prepared dishes (`Kidney Beans Cooked Rajma`) from outranking plain `Kidney Beans`.
2. **Legal/license review**: Resolve `AGPL-3.0-or-later` (`IFCT2017`, 579 rows including estimates) and `ODbL-1.0` (`openfoodfacts`, 11 rows) compatibility with the target product license, or strip/replace those rows if incompatible.
3. **Verify allergen metadata & recipe estimates**: Replace `'unverified'` allergen statuses and prototype estimate rows with audited food-composition/allergen data before clinical or consumer use.
4. **Add automated CI unit tests for `_parse_429_error` and wrong-food guard**: Mock 429 payloads (`per-minute` with `retryDelay` vs `per-day`) so 429 classification and retry behavior are regression-tested without live API calls.
5. **Keep `.env`, `llm_errors.log`, `llm_error_stats.json`, `llm_daily_counts.json`, and `llm_cache.sqlite` out of git commits** (`.gitignore`).
