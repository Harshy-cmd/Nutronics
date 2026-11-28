# Nutrition Bot Prototype (RAG + Structured Lookup)

India-first (English), clinical-reviewer-gated prototype separated from the main Nutronics app.

## Project Structure
- `schema.py` — Canonical SQLite + FTS5 schema (`NULL` for missing nutrients, per-row `source` & `license`).
- `etl.py` — Full 5,020-row Indian 5K + Shivam Indian + Anna-Data + USDA Foundation & SR Legacy bulk JSON + streaming Open Food Facts Parquet (`en:india`, `completeness >= 0.6`). Generates `ATTRIBUTION.md`.
- `tools.py` — `search_foods()` (`EXACT` / `AMBIGUOUS` / `NOT_FOUND`) and `get_food_nutrition(food_id, grams)`.
- `llm_parser.py` — Reads `GEMINI_API_KEY` from `.env` only (with regex fallback).
- `safety.py` — Pre-call refusals/escalations, allergen + trace cross-checks (`unverified` if missing), and condition thresholds (diabetes, CKD, pregnancy).
- `safety_cases.json` — Plain JSON safety & adversarial test cases (append new cases directly here).
- `spot_check.py` — Compares 20 common Indian dishes against IFCT2017/USDA baselines and flags `>25%` deviations.
- `cli_chat.py` — Interactive CLI loop.
- `eval_nutribench.py` — NutriBench v2 500-row MAE (split Indian vs non-Indian) + `safety_cases.json` runner.
