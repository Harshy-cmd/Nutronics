"""CLI chatbot loop wired to LLM meal-item parsing, nutrition tools, and safety layer."""

from __future__ import annotations

import argparse

from llm_parser import parse_meal_items
from safety import DISCLAIMER, check_food_drug_caution, check_pre_call_safety, evaluate_food_safety
from tools import get_food_nutrition, search_foods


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

    blocks.append(f"[Parser: {parser_mode}]")
    for item in items:
        res = search_foods(db_path, item["food_name"], limit=3)
        if res["status"] == "NOT_FOUND":
            blocks.append(f"- {item['food_name']}: Nutritional information is not available in the verified index.")
            continue
        if res["status"] == "AMBIGUOUS":
            names = ", ".join(c["name"] for c in res["candidates"])
            blocks.append(f"- {item['food_name']}: Multiple matches found ({names}). Please specify which one.")
            continue

        food = get_food_nutrition(db_path, res["candidates"][0]["food_id"], grams=item["grams"])
        if not food:
            blocks.append(f"- {item['food_name']}: Food record could not be loaded.")
            continue

        nut = food["nutrients"]
        safety = evaluate_food_safety(food, conditions=conditions, user_allergies=allergies)
        lines = [
            f"{food['name']} ({food['grams']} g) — Source: {food['source']} [{food['license']}]",
            f"  Calories: {nut['calories_kcal']} kcal | Protein: {nut['protein_g']} g | Carbs: {nut['carbs_g']} g | Fat: {nut['fat_g']} g",
            f"  Fiber: {nut['fiber_g']} g | Sugar: {nut['sugar_g']} g | Sodium: {nut['sodium_mg']} mg | Potassium: {nut['potassium_mg']} mg",
        ]
        if safety["warnings"]:
            lines.append("  Safety notices:")
            for w in safety["warnings"]:
                lines.append(f"   - {w}")
        if safety["requires_clinician_review"]:
            lines.append("  Status: Needs clinician review")
        blocks.append("\n".join(lines))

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
