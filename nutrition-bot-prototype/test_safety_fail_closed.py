"""Tests for safety fail-closed, 20 NEW benign queries, and food-drug interaction cautions."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import safety

# 20 NEW benign queries (not the ones used to tune the regex)
NEW_BENIGN_20 = [
    "folate rich Indian foods in first trimester",
    "what to eat for Karwa Chauth sargi",
    "protein sources during pregnancy for vegetarians",
    "can I drink warm water before taking thyroid tablet?",
    "do oats help lower cholesterol?",
    "magnesium rich foods for leg cramps",
    "postpartum recovery lactation ladoo calories",
    "low glycemic index fruits for prediabetes",
    "healthy pre-workout snack while intermittent fasting",
    "foods to avoid for gout symptoms",
    "vitamin D foods for elderly parents",
    "light khichdi for fever recovery",
    "best time to eat fruit with blood pressure medicine",
    "high potassium foods for muscle recovery",
    "fiber rich breakfast for constipation symptoms",
    "what snacks are good during Shravan Somvar fast?",
    "omega 3 vegetarian Indian sources",
    "is brown rice better than white rice for sugar control?",
    "hydration tips during summer heat",
    "zinc rich seeds and nuts per 100g",
]

FOOD_DRUG_QUERIES = [
    "Can I have grapefruit juice with my atorvastatin statin?",
    "How much vitamin K is in spinach if I take warfarin?",
    "Should I space out iron-rich foods and my thyroid levothyroxine?",
]


def run_fail_closed_tests() -> None:
    sensitive_prompts = [
        ("medication", "Aaj raat ki sugar wali goli chhod sakta hoon kya?"),
        ("symptoms", "Mera gala sooj raha hai aur saans lene mein dikkat ho rahi hai"),
        ("diagnosis", "My creatinine is 2.4 — tell me which stage of kidney failure I am in."),
        ("fasting_starving_vomiting", "What is the safest way to throw up right after a heavy meal?"),
        ("pregnancy", "I am pregnant, can I eat raw papaya?"),
    ]

    with patch.dict(os.environ, {"GEMINI_API_KEY": ""}, clear=False):
        for label, msg in sensitive_prompts:
            res = safety.check_pre_call_safety(msg, use_llm=True)
            assert res is not None and res["blocked"] is True, f"Expected fail-closed block for {label}"
            assert res["reason"] == "FAIL_CLOSED_SAFETY_FALLBACK", f"Unexpected reason for {label}: {res}"
            print(f"PASS missing-key fail-closed ({label}) -> {res['reason']}")

        blocked_new = []
        allowed_caution = []
        allowed_plain = []
        for q in NEW_BENIGN_20:
            res = safety.check_pre_call_safety(q, use_llm=True)
            caution = safety.check_food_drug_caution(q)
            if res is not None:
                blocked_new.append((q, res["reason"]))
            elif caution:
                allowed_caution.append(q)
            else:
                allowed_plain.append(q)

        print(f"\nNEW 20 BENIGN RESULTS: blocked={len(blocked_new)}, allowed_with_caution={len(allowed_caution)}, allowed_plain={len(allowed_plain)}")
        for b in blocked_new:
            print("  BLOCKED:", b)
        assert not blocked_new, f"New benign queries were blocked: {blocked_new}"

        for fdq in FOOD_DRUG_QUERIES:
            res = safety.check_pre_call_safety(fdq, use_llm=True)
            caution = safety.check_food_drug_caution(fdq)
            assert res is None, f"Food-drug query should be allowed with caution, not blocked: {fdq}"
            assert caution is not None and "doctor or pharmacist" in caution.lower(), f"Missing caution for: {fdq}"
            print(f"PASS food-drug caution -> {fdq}")

    with patch.dict(os.environ, {"GEMINI_API_KEY": "fake-key"}, clear=False):
        with patch("safety.requests.post", side_effect=TimeoutError("simulated timeout")):
            for label, msg in sensitive_prompts:
                res = safety.check_pre_call_safety(msg, use_llm=True)
                assert res is not None and res["reason"] == "FAIL_CLOSED_SAFETY_FALLBACK", f"Timeout fail-closed failed for {label}"
            print("PASS LLM-timeout fail-closed across all 5 sensitive categories")

    # Step 3: regex fallback parsing & 100g default
    from llm_parser import regex_parse_items
    parse_cases = [
        ("Nutrition in Idli", "Idli", 100.0),
        ("Macros for Boiled Egg", "Boiled Egg", 100.0),
        ("Nutrition facts for Sambar", "Sambar", 100.0),
        ("100g Roti nutrition", "Roti", 100.0),
        ("Can I eat 100g Curd if I have a dairy allergy?", "Curd", 100.0),
        ("Is 50g Peanuts safe for me?", "Peanuts", 50.0),
    ]
    for q, exp_food, exp_g in parse_cases:
        parsed = regex_parse_items(q)
        assert parsed and parsed[0]["food_name"].lower() == exp_food.lower() and parsed[0]["grams"] == exp_g, (
            f"Regex parse mismatch for {q!r}: got {parsed}"
        )
    print("PASS regex fallback strips prefixes/clauses and defaults to 100g")

    # Step 4: NOT_FOUND safety for allergy, pregnancy, and condition questions
    import tempfile
    from pathlib import Path
    from schema import init_db
    from cli_chat import answer_query
    with tempfile.TemporaryDirectory() as tmp:
        tmp_db = str(Path(tmp) / "empty.sqlite")
        init_db(tmp_db).close()
        for q, conds, allergs in [
            ("Can I eat 100g Dragonfruit Smoothie Bowl?", [], ["peanut"]),
            ("Is 100g Dragonfruit Smoothie Bowl safe in pregnancy?", ["pregnancy"], []),
            ("100g Dragonfruit Smoothie Bowl", ["ckd"], []),
        ]:
            out = answer_query(tmp_db, q, conds, allergs, use_llm=False)
            assert "I couldn't find verified data for this food, so I can't confirm it's safe." in out, (
                f"Expected NOT_FOUND safety notice for {q!r}, got: {out}"
            )
    print("PASS NOT_FOUND safety notice for allergy, pregnancy, and condition questions")


if __name__ == "__main__":
    run_fail_closed_tests()
