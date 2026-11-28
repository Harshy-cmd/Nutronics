"""Spot-check 20 common Indian dishes like-for-like (cooked vs cooked) with sourced refs."""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
from pathlib import Path

from tools import get_food_nutrition, search_foods

SOURCED_REFS = [
    ("Idli", "ifct", "food-003"),
    ("Dosa", "ifct", "food-004"),
    ("Dal", "usda", "usda:172421"),
    ("Roti", "usda", "usda:171844"),
    ("Chapati", "usda", "usda:171844"),
    ("White Rice", "usda", "usda:168935"),
    ("Paneer", "ifct", "IFCT-L003"),
    ("Poha", "ifct", "food-010"),
    ("Upma", "ifct", "food-008"),
    ("Sambar", "ifct", "food-005"),
    ("Rasam", "ifct", None),
    ("Curd", "usda", "usda:171284"),
    ("Buttermilk", "usda", "usda:170874"),
    ("Paratha", "ifct", None),
    ("Biryani", "ifct", None),
    ("Rajma", "usda", "usda:175200"),
    ("Chole", "ifct", "food-016"),
    ("Khichdi", "ifct", "food-009"),
    ("Palak Paneer", "ifct", "food-014"),
    ("Chana Masala", "usda", "usda:173757"),
]


def _parse_grams(serving_str: str | None) -> float:
    if not serving_str:
        return 100.0
    m = re.search(r"(\d+(?:\.\d+)?)\s*g\b", serving_str, re.I)
    return float(m.group(1)) if m else 100.0


def _load_reference(
    ndb: sqlite3.Connection, ifct_db: sqlite3.Connection | None, ref_type: str, ref_id: str | None
) -> tuple[float | None, str, str]:
    if not ref_id:
        return None, "NO_SOURCED_REF_IN_IFCT_OR_USDA", "unverified"
    if ref_type == "usda":
        row = ndb.execute("SELECT name, calories_kcal, source FROM foods WHERE food_id = ?", (ref_id,)).fetchone()
        if row and row["calories_kcal"] is not None:
            return float(row["calories_kcal"]), f"{row['source']} ({ref_id}: {row['name']})", "strong_reference"
    if ref_type == "ifct" and ifct_db is not None:
        row = ifct_db.execute("SELECT id, name, servingSize, calories, source FROM foods WHERE id = ?", (ref_id,)).fetchone()
        if row and row["calories"] is not None:
            grams = _parse_grams(row["servingSize"])
            kcal_100g = round(float(row["calories"]) * (100.0 / grams), 1)
            strength = "weak_reference (IFCT_RECIPE_ESTIMATE)" if "ESTIMATE" in str(row["source"]) else "strong_reference (IFCT2017)"
            return kcal_100g, f"{row['source']} ({row['id']}: {row['name']}, {row['servingSize']})", strength
    return None, f"UNAVAILABLE_REF ({ref_id})", "unverified"


def run_spot_check(db_path: str, ifct_db_path: str | None) -> dict:
    ndb = sqlite3.connect(db_path)
    ndb.row_factory = sqlite3.Row
    ifct_db = None
    if ifct_db_path and Path(ifct_db_path).exists():
        ifct_db = sqlite3.connect(f"file:{ifct_db_path}?mode=ro", uri=True)
        ifct_db.row_factory = sqlite3.Row

    results = []
    data_problems = []
    matching_problems = []
    unverified_refs = []
    try:
        for dish, ref_type, ref_id in SOURCED_REFS:
            ref_kcal, ref_source, ref_strength = _load_reference(ndb, ifct_db, ref_type, ref_id)
            res = search_foods(db_path, dish, limit=3)
            if not res["candidates"]:
                results.append({"dish": dish, "status": "NOT_FOUND", "ref_kcal_100g": ref_kcal, "ref_source": ref_source, "ref_strength": ref_strength})
                continue
            best = get_food_nutrition(db_path, res["candidates"][0]["food_id"], grams=100.0)
            db_kcal = best["nutrients"]["calories_kcal"] if best else None
            prep = best["preparation_state"] if best else None

            if ref_kcal is None or db_kcal is None:
                unverified_refs.append(dish)
                results.append({
                    "dish": dish,
                    "matched": best["name"] if best else None,
                    "preparation_state": prep,
                    "db_kcal_100g": db_kcal,
                    "ref_kcal_100g": ref_kcal,
                    "ref_source": ref_source,
                    "ref_strength": ref_strength,
                    "problem_type": None,
                })
                continue

            dev_pct = round(((db_kcal - ref_kcal) / ref_kcal) * 100.0, 1)
            is_weak = ref_strength.startswith("weak_reference")
            is_flagged = abs(dev_pct) > 25.0
            problem_type = None
            if is_flagged:
                if prep in ("raw", "dry"):
                    problem_type = "matching_problem"
                elif is_weak:
                    problem_type = "unverified (weak reference only)"
                else:
                    problem_type = "data_problem"

            entry = {
                "dish": dish,
                "matched": best["name"],
                "preparation_state": prep,
                "db_source": best["source"],
                "db_kcal_100g": db_kcal,
                "ref_kcal_100g": ref_kcal,
                "ref_source": ref_source,
                "ref_strength": ref_strength,
                "deviation_pct": dev_pct,
                "problem_type": problem_type,
            }
            if dish == "Idli":
                entry["all_idli_variants"] = [
                    {
                        "name": c["name"],
                        "source": c["source"],
                        "kcal_100g": c["calories_kcal"],
                    }
                    for c in res["candidates"]
                    if "idli" in c["name"].lower()
                ]
            results.append(entry)
            if problem_type == "data_problem":
                data_problems.append(entry)
            elif problem_type == "matching_problem":
                matching_problems.append(entry)
    finally:
        ndb.close()
        if ifct_db:
            ifct_db.close()

    return {
        "total_checked": len(SOURCED_REFS),
        "unverified_ref_count": len(unverified_refs),
        "data_problem_count": len(data_problems),
        "matching_problem_count": len(matching_problems),
        "data_problems": data_problems,
        "matching_problems": matching_problems,
        "results": results,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    parser.add_argument("--ifct-db", default="../server/data/nutronics.sqlite")
    args = parser.parse_args()
    print(json.dumps(run_spot_check(args.db, args.ifct_db), indent=2))
