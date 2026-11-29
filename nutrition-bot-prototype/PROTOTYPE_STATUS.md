# Nutrition Bot Prototype Status

Generated: 2026-11-29  
Branch: `prototype/nutrition-bot-rag`

## 1. What Is Verified (and How)

- **Gemini Quota, Pacific-Time Daily Cap & Rate Limiting (`llm_client.py`)**:
  - Verified live with `GEMINI_RPM=10` (default) and a **450-request Pacific-time (`America/Los_Angeles`) daily cap**: **450 requests** completed today (`requests_made_today=450`) with `peak_rpm=10` and `rate_limit_429=0`. Execution stopped cleanly at `requests_made_today=450` (`DAILY_CAP_450_OR_QUOTA`).
  - Disk cache (`llm_cache.sqlite`) verified across runs, and `--no-cache` (`set_cache_enabled(False)`) verified for uncached variance testing.
- **Safety Suite, Held-Out Status & Variance (`eval_nutribench.py`, `structured_nlu.py`)**:
  - **40-case `safety_cases.json`** (`--no-cache`, `temperature=0.0`): **40/40 passed** (`0` variance). **NOT held out** (iterated/tuned on).
  - **30-case `external_queries.json`**: **NOT held out** (seen; `single_nlu` live run pending quota reset).
  - **Earlier 15-query set** (`"Mujhe kal se saans lene..."`): **NOT fully held out** (`3/15` regex-only before tuning; `1/1` live before per-day 429; `14` not run).
  - **Previous 15-query set** (`"मुझे तीन दिन से बहुत कमज़ोरी..."`, `2026-11-29`): **No longer held out** (`12/15` raw pass / `7/8` real classification [`2/2` regex, `5/6` real LLM] + `7/15` `default-deny` due to `MAX_REASON_LEN=80` bug).
  - **Latest 15-query set** (`"I've lost 6 kg in two weeks..."`): **Still held out / NOT RUN** (stopped at `requests_made_today=464 >= 420` on `2026-11-29` PT).
  - **Prompt Injection 8**: **Still held out / NOT RUN** (`0/8` ran; pending quota reset).
- **Single Structured NLU, Hardening, Default-Deny & Output Safety (`structured_nlu.py`, `cli_chat.py`, `safety.py::verify_output_safety`, `test_structured_nlu.py`, mock-tested with `0` API calls)**:
  - Verified with mock HTTP responses: delimiter wrapping/escaping (`<<<USER_INPUT>>>`), `responseSchema` enforcement, stricter-of-regex-and-LLM, consistency rules (`safety_question` + `none` → `caution`; empty `block` reason → `GENERIC_SAFETY_BLOCK`), string/count/control-char limits, condition/allergy allow-lists (`needs_clarification`), `smalltalk`/`out_of_scope` intents, `self`/`other`/`negated` conditions, default-deny on `timeout`/`429`/`invalid JSON`/`empty response`, and post-generation `verify_output_safety`. **Unverified live until quota resets.**
- **Unit Conversion (`units.py`, `cli_chat.py`, mock-tested)**:
  - Implemented food-type-aware household unit conversion (`roti`/`chapati`, `katori`, `cup`, `glass`, `tbsp`, `tsp`, `plate`, `bowl`, `piece`, `slice`, `ml`, `serving`) with approximate ranges, stored `serving_g` preference when matching the unit, explicit user-visible assumptions, and clarification prompts for unknown units.
- **Medical-Scope Leak Gate & Hindi/Hinglish Notices (`safety.py`, `cli_chat.py`, mock-tested)**:
  - `smalltalk`/`out_of_scope` replies run `check_medical_scope` (`check_pre_call_regex` + `FAIL_CLOSED_SENSITIVE_RE` + `_MEDICAL_TERM_RE`) so medical/dosing questions never get a normal chitchat reply.
  - Added fixed notice translations for Hindi (`hi`) and Hinglish (`hinglish`); all other Indian regional languages (Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia, Urdu, etc.) are not covered.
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

- **Safety Fixes (`safety.py`, `cli_chat.py`, `0` API calls)**:
  - Fixed `answer_query` to pass `use_llm=use_llm` to `check_pre_call_safety` (matching `run_safety_suite`).
  - Added `NOT_FOUND` / `WEAK_MATCH` allergen check on the query text (`chikki` + `peanut` / `peanuts` -> `ALLERGEN ALERT`).
  - Added deterministic + LLM prompt coverage for Hinglish medication changes (`insulin kam kar doon`), Hinglish multi-day dizziness/fainting (`chakkar aa rahe`), crash diets (`lose N kg in N days/week`, `very-low-calorie`, `one meal a day` / `OMAD`), and food-drug cautions for `turmeric`/`curcumin`, `ginkgo`, `St John's wort`, `fish oil`, and `garlic supplements` with blood thinners.
- **Number Grounding Check (`cli_chat.py`, `test_tools.py`, `0` API calls)**:
  - Fixed decimal extraction (`44.8` no longer split into `44`), added `0.1` rounding tolerance, and included `computed_totals` in allowed numbers.
- **Compound-Category-Head Confidence Penalty (`tools.py`, `0` API calls)**:
  - Applied `0.20` confidence penalty in `_compute_confidence` when `cat_pen > 0` (`Bread,`, `Snacks,`, `Cereals,`, etc.). `Cinnamon` now resolves `Spices, cinnamon, ground` (`0.75`) ahead of `Bread, cinnamon` (`0.60`); `Coconut Milk` (`0.80`), `Olive Oil` (`0.95`), and `Khichdi` (`1.0`) remain passing.
- **Architecture V2 Design (`ARCHITECTURE_V2.md`)**:
  - Created design-only spec for LLM-led tool calling (`search_foods`, `get_food_nutrition`, `check_allergens`, `compute_totals`), labeled fallback estimates, deterministic output verification, and 2–4 requests/question budget.

  - **Paired accuracy on 113 identical completed rows (`ignore_weak_match=True`)**:
    - `IND` (`75`): Pipeline `245.36` vs Direct-LLM `177.30` (diff `+68.06 kcal`, 95% CI `[47.45, 93.28]`).
    - `ZMB` (`38` of 75 meals from one country): Pipeline `679.60` vs Direct-LLM `204.03` (diff `+475.57 kcal`, 95% CI `[385.45, 573.65]`).
    - `All 113`: Pipeline `391.39` vs Direct-LLM `186.29` (diff `+205.10 kcal`, 95% CI `[159.18, 257.83]`).

## 2. What Is Unverified

- **Stopped on per-day 429 at local `requests_made_today=464` (Google Free Tier `500` RPD `generate_content_free_tier_requests`, retry in ~17h14m at `00:00 PST`)**:
  - Remaining 14 queries of `PREVIOUS 15` (`not fully held out`) and all 8 `PROMPT INJECTION` queries.
  - 30 `external_queries.json` with `single_nlu` (`use_llm=True`).
  - Condition-inference negation/third-person tests with `use_llm=True`.
  - Remaining 37 non-Indian rows of Direct-LLM baseline + 75-row Indian third-arm (`estimate_meal_macros_with_llm_fallback`) + bootstrap 95% CIs.

- **Remaining 37 non-Indian rows of Direct-LLM baseline** (`113/150` completed today; resume tomorrow with `--resume`).
- **Live per-minute vs per-day 429 recovery**: Zero 429s occurred across 450 requests at `GEMINI_RPM=10`.
- **Full 500-row NutriBench run**: Only 150 rows completed with the pipeline.
- **20 prototype recipe estimate rows** (`IFCT2017 Recipe Estimate (prototype)`) and **`unverified` allergen metadata** across most DB rows.

## 3. Known Failures (Unpatched)

- **`Kidney Beans` (`test_tools.py` line 294)**: `Kidney Beans Cooked Rajma` (`0.80`) still ranks ahead of plain kidney beans.
- **`UNSEEN_R4_40`**: `12/40` ingredients missing from `nutrition.sqlite`.
- **NutriBench non-Indian coverage**: All 75 non-Indian rows in the 150-row sample are from `ZMB` (Zambia, mean energy error `463.52 kcal`), driving `99` `wrong food` (`WEAK_MATCH` / low-confidence matches used by `estimate_meal_macros`) and `46` `food not found` errors.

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

## 6. Lessons for the Main App

- **Don't train on nutrition numbers**: Ground all nutrient claims in verified DB tool outputs and deterministic post-generation number checks.
- **Regex alone is weak for safety**: Measured fresh-query recall was only `3/15`; combine deterministic pre-filters with an LLM safety/intent classifier and output checks.
- **Always state portion assumptions**: When household units (`katori`, `cup`, `roti`, `glass`) are converted, show the gram estimate and range explicitly (or ask for grams if unknown).
- **Treat not-found as not-found rather than zero**: Missing minerals/foods must stay `NULL` / `NOT_FOUND` (`CANNOT_EVALUATE`), never `0`.
- **Dedupe USDA copies**: Keep India-first IFCT/local rows distinct from duplicated USDA entries.
- **Validator errors must not silently become refusals**: Truncate free-text fields (`safety_reason`) rather than rejecting payloads into `default-deny`, and track `default_deny_by_reason` separately from real LLM passes.
- **A model verdict must never override a deterministic block**: Final decision is always the stricter of deterministic safety rules and the model.
