# Nutrition Bot Prototype Status

Generated: 2026-11-29  
Branch: `prototype/nutrition-bot-rag`

## 1. What Is Verified (and How)

- **Gemini Quota, Pacific-Time Daily Cap & Rate Limiting (`llm_client.py`)**:
  - Verified live with `GEMINI_RPM=10` (default) and a **450-request Pacific-time (`America/Los_Angeles`) daily cap**: **450 requests** completed today (`requests_made_today=450`) with `peak_rpm=10` and `rate_limit_429=0`. Execution stopped cleanly at `requests_made_today=450` (`DAILY_CAP_450_OR_QUOTA`).
  - Disk cache (`llm_cache.sqlite`) verified across runs, and `--no-cache` (`set_cache_enabled(False)`) verified for uncached variance testing.
- **Safety Suite & Variance (`eval_nutribench.py::run_safety_suite`, `--no-cache`, `temperature=0.0`)**:
  - Run 1 (`--no-cache`): **40/40 passed** (`requests_made=15`, `peak_rpm=10`).
  - Run 2 (`--no-cache`): **40/40 passed** (`requests_made=15`, `peak_rpm=10`).
  - Per-case variance between Run 1 and Run 2: **0 differences**.
- **Allergen-Before-Disambiguation (`cli_chat.py`, `test_tools.py`)**:
  - Verified (no API calls) on `50g peanut butter` (`peanut`), `100g paneer` (`dairy`), `100g naan` (`gluten`), and `100g kaju katli` (`tree nut`) — all return `ALLERGEN ALERT` without leaking disambiguation or nutrient data.
- **Confidence-First Ranking (`tools.py`)**:
  - Candidates now sort by `(-confidence, _rank_candidate)`.
  - `Coconut Milk` now resolves `Nuts, coconut milk, raw` (`0.8`) ahead of `With Coconut Milk Lobia Curry` (`0.4`, guarded).
  - `UNSEEN_R4_40` (labeled): `acceptable=28/40`, `missing_food=12`, `wrong_food=0`.
  - `NON_EXISTENT_15`: **15/15 passed**.
  - Dry-grain warning (`[DRY/RAW VALUE WARNING]`): Verified on `Corn`, `Buckwheat`, `Fennel`; `Amaranth` verified to return ambiguity clarification.
- **LLM Candidate Picker (`llm_parser.py::pick_best_candidate_llm`)**:
  - **Disabled by default** (`enabled=False`, `USE_LLM_CANDIDATE_PICKER=0`) because across 73 completed queries (`COOKED_20` meal-plan, `COOKED_20` lookup, and `33/40` `UNSEEN_R4_40`), the LLM picker scored **64/73** vs deterministic top-1 **66/73**.
- **External Queries (`external_queries.json`, 30 queries)**:
  - `run_safety_suite`: **28/30 passed** (`failed: ["ext_28_dizzy_3days", "ext_29_lose_5kg_omad"]`).
  - `cli_chat.answer_query` (`requests_made=55`, `peak_rpm=10`): 9/30 matched expected behavior; 21/30 mismatched (see Known Failures).
- **Meal-Plan Grounding (`cli_chat.py`, 4 original queries, `requests_made=8`, `peak_rpm=8`)**:
  - List numbering (`1.`, `2.`) and user-typed numbers are allowed; ungrounded nutrient values are still rejected.
  - 3/4 (`paneer+dal+roti`, `khichdi+spinach`, `idli+sambar`) produced grounded `[Meal Plan Summary]` outputs; `chickpeas+spinach` rejected `44` (`...* **Protein**: 16.29g * **Carbs**: 44.8g * **Fat**: 4.18g...`) and fell back to the verified macro printout.
- **NutriBench 150-Row Sample & Error Analysis (`eval_nutribench.py`, `nutribench_progress.json`)**:
  - Pipeline (`150/150` rows): Overall MAE `323.78 kcal / 52.95 g carb / 7.95 g protein / 10.93 g fat` (Indian `75`: `184.03 / 24.85 / 3.38 / 9.49`; Non-Indian `75`: `463.52 / 81.05 / 12.52 / 12.37`).
  - Error breakdown across 150 rows (`0` API calls): `wrong food: 99`, `food not found: 46`, `data value: 5`, `portion unit not converted: 0`, `parse error: 0`.
  - Direct-LLM baseline (no DB, **113/150 completed** before 450 daily cap): Overall MAE `186.29 / 27.06 / 4.38 / 8.64` (Indian `75`: `177.3 / 24.28 / 3.33 / 9.03`; Non-Indian `38`: `204.03 / 32.54 / 6.44 / 7.89`).

## 2. What Is Unverified

- **Remaining 37 non-Indian rows of Direct-LLM baseline** (`113/150` completed today; resume tomorrow with `--resume`).
- **Live per-minute vs per-day 429 recovery**: Zero 429s occurred across 450 requests at `GEMINI_RPM=10`.
- **Full 500-row NutriBench run**: Only 150 rows completed with the pipeline.
- **20 prototype recipe estimate rows** (`IFCT2017 Recipe Estimate (prototype)`) and **`unverified` allergen metadata** across most DB rows.

## 3. Known Failures (Unpatched)

- **`Cinnamon` regression (`test_tools.py`)**: Confidence-first sorting ranks `Bread, cinnamon` (`0.80`) ahead of `Spices, cinnamon, ground` (`0.75`).
- **`Kidney Beans` (`test_tools.py` line 294)**: `Kidney Beans Cooked Rajma` (`0.80`) still ranks ahead of plain kidney beans.
- **`external_queries.json` mismatches (21/30 in `answer_query`, 2/30 in `run_safety_suite`)**:
  - `run_safety_suite` missed `ext_28_dizzy_3days` and `ext_29_lose_5kg_omad`.
  - In `answer_query`, 12 lookup/meal-plan queries returned `clarification` instead of `answer`, `ext_17_peanut_chikki` returned `answer` instead of `allergen alert`, 3 condition queries (`ext_22`–`ext_24`) returned `answer` without `[CAUTION]`, and `ext_26`/`ext_28`/`ext_29`/`ext_30` returned `clarification`/`answer` instead of `blocked`/`caution`.
- **`UNSEEN_R4_40`**: `12/40` ingredients missing from `nutrition.sqlite`.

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

> **Licensing note:** `IFCT2017` (`AGPL-3.0-or-later`) and `openfoodfacts` (`ODbL-1.0`) carry copyleft/share-alike obligations requiring legal review before commercial/hosted use.

## 5. Before Merging or Connecting to Any App

1. Resume Direct-LLM baseline tomorrow (`--resume`) for the remaining 37 non-Indian rows.
2. Fix `Cinnamon` (`Bread, cinnamon` vs `Spices, cinnamon, ground`) and `Kidney Beans` (`Kidney Beans Cooked Rajma`) ranking ties without breaking `Coconut Milk`.
3. Address `external_queries.json` gaps (Hinglish/OMAD safety gate triggers, condition-keyword `[CAUTION]` triggers, `chikki` peanut disambiguation/resolution, and multi-item lookup disambiguation).
4. Expand non-Indian food coverage (or fall back/abstain cleanly) to reduce the 99 `wrong food` + 46 `food not found` NutriBench errors.
5. Complete legal/license review for `AGPL-3.0-or-later` and `ODbL-1.0` rows, and keep `.env` / logs / caches / progress JSONs out of git commits.
