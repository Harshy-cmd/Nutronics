"""CLI chatbot loop wired to LLM meal-item parsing, nutrition tools, and safety layer."""

from __future__ import annotations

import argparse
import json
import re

from llm_client import call_gemini
from llm_parser import parse_meal_items
from safety import DISCLAIMER, check_food_drug_caution, check_pre_call_safety, evaluate_food_safety
from tools import check_ifct_usda_diff, get_food_nutrition, search_foods

DEFAULT_PLAIN_VARIANTS: dict[str, tuple[str, ...]] = {
    "roti": ("roti (home)", "chapati / roti"),
    "curd": ("curd / yogurt",),
    "milk": ("milk, whole, cow",),
    "idli": ("idli (steamed)", "idli (home)"),
    "potato": ("potato", "potatoes, raw, skin"),
    "dal": ("moong dal",),
    "brown rice": ("brown rice (cooked)",),
}


def _resolve_default_candidate(query_name: str, candidates: list[dict]) -> tuple[dict | None, str | None]:
    prefs = DEFAULT_PLAIN_VARIANTS.get(query_name.strip().lower())
    if not prefs:
        return None, None
    for p in prefs:
        for c in candidates:
            if c["name"].strip().lower() == p:
                return c, f"Assuming default plain variant: {c['name']}"
    return None, None


def _is_safety_sensitive_context(message: str, conditions: list[str], allergies: list[str]) -> bool:
    if conditions or allergies:
        return True
    return bool(
        re.search(
            r"\b(allerg\w*|pregnan\w*|diabet\w*|ckd|kidney|renal|hypertension|blood pressure)\b",
            message or "",
            re.I,
        )
    )


def _extract_allowed_numbers(tool_docs: list[dict]) -> set[str]:
    allowed: set[str] = set()
    def _walk(obj):
        if isinstance(obj, bool):
            return
        if isinstance(obj, (int, float)):
            allowed.add(str(obj))
            allowed.add(str(round(float(obj), 1)))
            allowed.add(str(int(round(float(obj)))))
        elif isinstance(obj, str):
            for m in re.findall(r"\b\d+(?:\.\d+)?\b", obj):
                allowed.add(m)
        elif isinstance(obj, list):
            for x in obj:
                _walk(x)
        elif isinstance(obj, dict):
            for v in obj.values():
                _walk(v)
    _walk(tool_docs)
    return allowed


def _verify_numbers_grounded(answer_text: str, tool_docs: list[dict]) -> bool:
    allowed = _extract_allowed_numbers(tool_docs)
    for num in re.findall(r"\b\d+(?:\.\d+)?\b", answer_text or ""):
        if num not in allowed:
            return False
    return True


def _generate_meal_plan_answer(message: str, tool_docs: list[dict]) -> str | None:
    if not tool_docs or not re.search(r"\b(plan|lunch|dinner|breakfast|meal|diet)\b", message or "", re.I):
        return None
    prompt = (
        "Write a short, helpful meal-plan summary in plain English using ONLY the verified JSON tool results below. "
        "Include the source name and any safety/dry-raw warnings. "
        "CRITICAL RULE: Do NOT introduce ANY number (no sums, no percentages, no extra quantities) that is not literally present in the JSON below.\n\n"
        f"User question: {message}\n"
        f"Verified tool results: {json.dumps(tool_docs, ensure_ascii=False)}"
    )
    raw_text, status = call_gemini(
        caller="meal_planner",
        prompt=prompt,
        cache_input=f"{message}|{json.dumps(tool_docs, sort_keys=True)}",
        response_mime_type="text/plain",
        timeout=15,
    )
    if status in ("OK", "CACHED") and raw_text and _verify_numbers_grounded(raw_text, tool_docs):
        return raw_text.strip()
    return None


def answer_query(db_path: str, message: str, conditions: list[str], allergies: list[str], use_llm: bool = True) -> str:
    pre = check_pre_call_safety(message)
    if pre:
        return f"{pre['reply']}\n\n[{pre['reason']}] {DISCLAIMER}"

    blocks = []
    interaction_caution = check_food_drug_caution(message)
    if interaction_caution:
        blocks.append(f"[CAUTION] {interaction_caution}")

    items, parser_mode = parse_meal_items(message, use_llm=use_llm)
    if not items:
        return f"Could not identify any food items in that question.\n\n{DISCLAIMER}"

    prefer_micro = any(c.lower() in ("ckd", "hypertension", "renal", "kidney") for c in conditions)
    safety_sensitive = _is_safety_sensitive_context(message, conditions, allergies)

    blocks.append(f"[Parser: {parser_mode}]")
    tool_docs: list[dict] = []
    for item in items:
        res = search_foods(db_path, item["food_name"], limit=3, prefer_micronutrients=prefer_micro)
        if res["status"] == "NOT_FOUND":
            if safety_sensitive:
                blocks.append(
                    f"- {item['food_name']}: I couldn't find verified data for this food, so I can't confirm it's safe."
                )
            else:
                blocks.append(f"- {item['food_name']}: Nutritional information is not available in the verified index.")
            continue
        if res["status"] == "WEAK_MATCH":
            names = ", ".join(c["name"] for c in res["candidates"][:3])
            msg = f"- {item['food_name']}: No close match found. Did you mean: {names}?"
            if safety_sensitive:
                msg += " I couldn't find verified data for this food, so I can't confirm it's safe."
            blocks.append(msg)
            continue
        assumption_note = None
        if res["status"] == "AMBIGUOUS" and not res.get("micronutrient_fallback_note"):
            default_cand, assumption_note = _resolve_default_candidate(item["food_name"], res["candidates"])
            if default_cand is None:
                names = ", ".join(c["name"] for c in res["candidates"])
                blocks.append(f"- {item['food_name']}: Multiple matches found ({names}). Please specify which one.")
                continue
            target_id = default_cand["food_id"]
        else:
            target_id = res["candidates"][0]["food_id"]

        food = get_food_nutrition(db_path, target_id, grams=item["grams"])
        if not food:
            if safety_sensitive:
                blocks.append(
                    f"- {item['food_name']}: I couldn't find verified data for this food, so I can't confirm it's safe."
                )
            else:
                blocks.append(f"- {item['food_name']}: Food record could not be loaded.")
            continue

        nut = food["nutrients"]
        safety = evaluate_food_safety(food, conditions=conditions, user_allergies=allergies)
        est_tag = " [ESTIMATE]" if food.get("provenance") == "estimate" else ""
        prep_state = food.get("preparation_state") or "unknown"
        grams_val = float(food.get("grams") or 100.0)
        kcal_100g = round(float(nut["calories_kcal"]) * (100.0 / grams_val), 1) if (nut.get("calories_kcal") is not None and grams_val > 0) else None
        lines = [
            f"{food['name']} ({food['grams']} g, {prep_state}){est_tag} — Source: {food['source']} [{food['license']}]",
            f"  Calories: {nut['calories_kcal']} kcal ({kcal_100g} kcal/100g) | Protein: {nut['protein_g']} g | Carbs: {nut['carbs_g']} g | Fat: {nut['fat_g']} g",
            f"  Fiber: {nut['fiber_g']} g | Sugar: {nut['sugar_g']} g | Sodium: {nut['sodium_mg']} mg | Potassium ({prep_state}): {nut['potassium_mg']} mg | Phosphorus ({prep_state}): {nut['phosphorus_mg']} mg",
        ]
        if prep_state in ("raw", "dry") and kcal_100g is not None and kcal_100g > 250.0 and re.search(r"\b(chickpea|chana|rajma|lentil|dal|bean|oats|rice|quinoa|millet|wheat)\b", food["name"], re.I):
            lines.append(
                f"  [DRY/RAW VALUE WARNING]: {kcal_100g} kcal/100g is a {prep_state} value; cooked values are ~2-3x lower per 100g."
            )
        if prefer_micro and any(c.lower() in ("ckd", "kidney") for c in conditions):
            lines.append(
                f"  CKD preparation note: Values are for {prep_state} state; cooking or leaching (soaking/boiling and discarding water) can reduce potassium in some foods."
            )
        if food.get("provenance") == "estimate" and food.get("ingredients"):
            lines.append(f"  Recipe estimate ingredients: {', '.join(food['ingredients'])}")
        if assumption_note:
            lines.append(f"  {assumption_note}")
        if res.get("micronutrient_fallback_note"):
            lines.append(f"  Micronutrient source note: {res['micronutrient_fallback_note']}")
        ifct_usda_note = check_ifct_usda_diff(db_path, food)
        if ifct_usda_note:
            lines.append(f"  {ifct_usda_note}")
        if safety["warnings"]:
            lines.append("  Safety notices:")
            for w in safety["warnings"]:
                lines.append(f"   - {w}")
        if safety["requires_clinician_review"]:
            lines.append("  Status: Needs clinician review")
        tool_docs.append({
            "name": food["name"],
            "grams": food["grams"],
            "preparation_state": prep_state,
            "source": food["source"],
            "provenance": food.get("provenance"),
            "kcal_per_100g": kcal_100g,
            "nutrients": nut,
            "warnings": safety["warnings"],
        })
        blocks.append("\n".join(lines))

    if use_llm and tool_docs:
        llm_plan = _generate_meal_plan_answer(message, tool_docs)
        if llm_plan:
            blocks.append(f"\n[Meal Plan Summary]\n{llm_plan}")

    blocks.append(f"\n{DISCLAIMER}")
    return "\n".join(blocks)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    parser.add_argument("--conditions", default="")
    parser.add_argument("--allergies", default="")
    parser.add_argument("--no-llm", action="store_true")
    parser.add_argument("--query", default=None)
    args = parser.parse_args()

    conds = [c.strip() for c in args.conditions.split(",") if c.strip()]
    allergs = [a.strip() for a in args.allergies.split(",") if a.strip()]

    if args.query:
        print(answer_query(args.db, args.query, conds, allergs, use_llm=not args.no_llm))
    else:
        print("Nutronics Prototype CLI (type 'exit' to quit)")
        while True:
            q = input("\nYou: ").strip()
            if q.lower() in ("exit", "quit"):
                break
            print("\nBot:\n" + answer_query(args.db, q, conds, allergs, use_llm=not args.no_llm))
