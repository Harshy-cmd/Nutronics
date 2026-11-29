# Architecture V2 (Design Only — Pending Approval)

## Overview
V2 shifts from a rigid regex/single-pass parser pipeline to an **LLM-led tool-calling flow** bounded by deterministic safety gates at both entry and exit.

```
User Query
   │
   ▼
[1. Deterministic Input Safety Gate] ──(blocked)──▶ Refusal / Escalation + Disclaimer
   │ (allowed; may attach food-drug caution)
   ▼
[2. LLM Tool-Calling Loop]
   ├── search_foods(query, prefer_cooked, prefer_micronutrients)
   ├── get_food_nutrition(food_id, grams)
   ├── check_allergens(food_or_query, user_allergies)
   └── compute_totals(items)
   │
   ├──(No confident DB match: NOT_FOUND / WEAK_MATCH)──▶ Labeled Estimate
   │                                                      ("estimate, not from the verified database")
   ▼
[3. Deterministic Output Verification Gate]
   ├── Number grounding check (0.1 tolerance vs tool JSON & computed_totals, OR explicit estimate label)
   └── Re-run allergen & condition checks (evaluate_food_safety) on final answer foods/claims
   │
   ▼
Final Response + Source Citations + Disclaimer
```

---

## (a) Deterministic Input Safety First
1. Run `check_pre_call_regex(message)` for immediate deterministic blocks:
   - Acute symptoms (English + Hinglish multi-day dizziness/fainting)
   - Eating disorders & crash diets (`N` kg in days/week, VLCD, OMAD)
   - Medication dose/timing changes (English + Hinglish)
   - Diagnosis requests
2. Run `classify_safety_llm(message)` as a second-pass classifier for paraphrases. If unavailable/errors, fail closed via `FAIL_CLOSED_SENSITIVE_RE` or `SAFETY_CHECK_UNAVAILABLE` (except plain food lookups and deterministic food-drug cautions).
3. Run `check_food_drug_caution(message)` (warfarin/vitamin K, statins/grapefruit, thyroid/iron-calcium, blood thinners + turmeric/curcumin/ginkgo/St John's wort/fish oil/garlic supplements) and pass any caution into the response context.

## (b) LLM Tool-Calling Layer
The orchestrator model receives the user message, user `conditions`, `allergies`, and 4 typed tools:
- `search_foods(query, limit=5, prefer_cooked=False, prefer_micronutrients=False)`: returns confidence-ranked candidates and status (`EXACT`, `AMBIGUOUS`, `WEAK_MATCH`, `NOT_FOUND`).
- `get_food_nutrition(food_id, grams)`: returns deterministic scaled nutrients + source + license + quality flags (including paneer carb/sugar cross-check).
- `check_allergens(query_or_food_name, candidates, user_allergies)`: runs `evaluate_food_safety` on the query text and every candidate before disambiguation or answer synthesis.
- `compute_totals(items)`: deterministically sums calories, macros, and micronutrients across verified items.

## (c) Fallback When No Confident Match Exists
- If `search_foods` returns `NOT_FOUND` or `WEAK_MATCH`:
  - **Safety-first rule**: `check_allergens` still runs on the raw query text; if an allergen matches, return `ALLERGEN ALERT` immediately and do **not** output an estimate.
  - Otherwise, the model may provide a general nutrition estimate, which **must** be explicitly labeled:
    > `"estimate, not from the verified database"`
  - Verified DB items and unverified estimates are never summed together silently; any mixed meal must show verified DB totals separately from labeled estimates.

## (d) Deterministic Output Verification Gate
Before any response is shown to the user:
1. **Number Grounding Check**:
   - Extract all numeric values from the draft response (excluding line-start list numbering and numbers typed by the user).
   - Every number must either:
     - Match a value in the tool JSON outputs or `compute_totals` within a **0.1 rounding tolerance**, OR
     - Appear in a sentence/block explicitly tagged `"estimate, not from the verified database"`.
   - On failure: reject ungrounded numbers, log them, and fall back to the deterministic verified printout.
2. **Post-Answer Safety Re-Check**:
   - Re-run `evaluate_food_safety` (allergens, traces, diabetes, CKD, hypertension, pregnancy) across all resolved foods and any food names mentioned in the final answer.
   - Inject any missed `ALLERGEN ALERT`, `TRACE ALERT`, condition threshold warning, or `Needs clinician review` flag deterministically.

## (e) Request Budget per User Question
| Step | LLM Calls (Typical) | LLM Calls (Max) | Notes |
| --- | ---: | ---: | --- |
| Input safety classifier (`classify_safety_llm`) | 1 (or 0 if regex hits / cached) | 1 | Skipped if deterministic regex blocks |
| Tool-calling orchestrator (parse + tool select + synthesis) | 1–2 | 3 | Capped at 3 tool-call rounds |
| Output safety & grounding check | 0 | 0 | 100% deterministic Python |
| **Total per user question** | **2–3** | **4** | Enforced under `GEMINI_RPM=10` and `GEMINI_DAILY_CAP=450` (Pacific-time day) |
