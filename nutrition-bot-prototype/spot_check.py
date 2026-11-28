"""100-dish Indian spot check using ONLY strong sourced references (lab IFCT2017 or USDA)."""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
from pathlib import Path

from tools import get_food_nutrition, search_foods

# Strictly strong references (IFCT2017 lab-measured or USDA SR Legacy). None = unverified.
SOURCED_100 = [
    # Strong USDA / IFCT2017 matched foods (50)
    ("Roti", "usda", "usda:171844"),
    ("Chapati", "usda", "usda:171844"),
    ("White Rice", "usda", "usda:168935"),
    ("Brown Rice", "usda", "usda:169704"),
    ("Paneer", "ifct", "IFCT-L003"),
    ("Curd", "usda", "usda:171284"),
    ("Buttermilk", "usda", "usda:170874"),
    ("Dal", "usda", "usda:172421"),
    ("Rajma", "usda", "usda:175200"),
    ("Chana Masala", "usda", "usda:173757"),
    ("Ghee", "ifct", "IFCT-T013"),
    ("Spinach", "ifct", "IFCT-C033"),
    ("Tomato", "ifct", "IFCT-D075"),
    ("Onion", "ifct", "IFCT-G017"),
    ("Potato", "usda", "usda:170032"),
    ("Sweet Potato", "usda", "usda:168484"),
    ("Carrot", "ifct", "IFCT-F002"),
    ("Beetroot", "ifct", "IFCT-F001"),
    ("Cauliflower", "ifct", "IFCT-D036"),
    ("Cabbage", "ifct", "IFCT-C015"),
    ("Brinjal", "ifct", "IFCT-D031"),
    ("Bottle Gourd", "ifct", "IFCT-D007"),
    ("Bitter Gourd", "ifct", "IFCT-D004"),
    ("Ridge Gourd", "ifct", "IFCT-D068"),
    ("Snake Gourd", "ifct", "IFCT-D070"),
    ("Ash Gourd", "ifct", "IFCT-D001"),
    ("Pumpkin", "ifct", "IFCT-D066"),
    ("Green Peas", "ifct", "IFCT-D061"),
    ("Radish", "ifct", "IFCT-F009"),
    ("Garlic", "ifct", "IFCT-G011"),
    ("Ginger", "ifct", "IFCT-G014"),
    ("Coriander Leaves", "ifct", "IFCT-G009"),
    ("Fenugreek Leaves", "ifct", "IFCT-C020"),
    ("Apple", "ifct", "IFCT-E001"),
    ("Banana", "ifct", "IFCT-E012"),
    ("Mango", "ifct", "IFCT-E039"),
    ("Guava", "usda", "usda:173044"),
    ("Papaya", "usda", "usda:169926"),
    ("Orange", "usda", "usda:169097"),
    ("Pomegranate", "ifct", "IFCT-E055"),
    ("Pineapple", "ifct", "IFCT-E053"),
    ("Coconut Water", "ifct", "IFCT-K002"),
    ("Almond", "ifct", "IFCT-H001"),
    ("Cashew", "ifct", "IFCT-H005"),
    ("Walnut", "ifct", "IFCT-H021"),
    ("Jaggery", "ifct", "IFCT-I001"),
    ("Boiled Egg", "ifct", "IFCT-M004"),
    ("Omelette", "ifct", "IFCT-M007"),
    ("Chicken Breast", "ifct", "IFCT-N003"),
    ("Cow Milk", "ifct", "IFCT-L002"),
    # Prepared Indian dishes without strong IFCT2017/USDA lab records -> unverified (50)
    ("Idli", "none", None),
    ("Dosa", "none", None),
    ("Masala Dosa", "none", None),
    ("Sambar", "none", None),
    ("Rasam", "none", None),
    ("Upma", "none", None),
    ("Poha", "none", None),
    ("Paratha", "none", None),
    ("Aloo Paratha", "none", None),
    ("Biryani", "none", None),
    ("Chole", "none", None),
    ("Khichdi", "none", None),
    ("Palak Paneer", "none", None),
    ("Matar Paneer", "none", None),
    ("Paneer Tikka", "none", None),
    ("Pav Bhaji", "none", None),
    ("Aloo Gobi", "none", None),
    ("Bhindi Masala", "none", None),
    ("Baingan Bharta", "none", None),
    ("Butter Chicken", "none", None),
    ("Tandoori Chicken", "none", None),
    ("Fish Curry", "none", None),
    ("Medu Vada", "none", None),
    ("Pongal", "none", None),
    ("Bisi Bele Bath", "none", None),
    ("Kheer", "none", None),
    ("Carrot Halwa", "none", None),
    ("Gulab Jamun", "none", None),
    ("Jalebi", "none", None),
    ("Samosa", "none", None),
    ("Pakora", "none", None),
    ("Dhokla", "none", None),
    ("Thepla", "none", None),
    ("Khandvi", "none", None),
    ("Lassi", "none", None),
    ("Masala Chai", "none", None),
    ("Filter Coffee", "none", None),
    ("Dal Tadka", "none", None),
    ("Moong Dal", "none", None),
    ("Masoor Dal", "none", None),
    ("Kadhi", "none", None),
    ("Coconut Chutney", "none", None),
    ("Cucumber Raita", "none", None),
    ("Vegetable Pulao", "none", None),
    ("Daliya", "none", None),
    ("Pesarattu", "none", None),
    ("Uttapam", "none", None),
    ("Appam", "none", None),
    ("Puri", "none", None),
    ("Naan", "none", None),
]


def _parse_grams(serving_str: str | None) -> float:
    if not serving_str:
        return 100.0
    m = re.search(r"(\d+(?:\.\d+)?)\s*g\b", serving_str, re.I)
    return float(m.group(1)) if m else 100.0


def _load_strong_ref(
    ndb: sqlite3.Connection, ifct_db: sqlite3.Connection | None, ref_type: str, ref_id: str | None
) -> tuple[float | None, str]:
    if not ref_id or ref_type == "none":
        return None, "UNVERIFIED_NO_STRONG_REF"
    if ref_type == "usda":
        row = ndb.execute("SELECT name, calories_kcal, source FROM foods WHERE food_id = ?", (ref_id,)).fetchone()
        if row and row["calories_kcal"] is not None:
            return float(row["calories_kcal"]), f"{row['source']} ({ref_id}: {row['name']})"
    if ref_type == "ifct" and ifct_db is not None:
        row = ifct_db.execute("SELECT id, name, servingSize, calories, source FROM foods WHERE id = ?", (ref_id,)).fetchone()
        if row and row["calories"] is not None and row["source"] == "IFCT2017":
            grams = _parse_grams(row["servingSize"])
            kcal_100g = round(float(row["calories"]) * (100.0 / grams), 1)
            return kcal_100g, f"IFCT2017 ({row['id']}: {row['name']})"
    return None, "UNVERIFIED_NO_STRONG_REF"


def run_spot_check(db_path: str, ifct_db_path: str | None) -> dict:
    ndb = sqlite3.connect(db_path)
    ndb.row_factory = sqlite3.Row
    ifct_db = None
    if ifct_db_path and Path(ifct_db_path).exists():
        ifct_db = sqlite3.connect(f"file:{ifct_db_path}?mode=ro", uri=True)
        ifct_db.row_factory = sqlite3.Row

    data_problems = []
    matching_problems = []
    unverified = []
    within_25pct = []
    usda_vs_usda_excluded = []

    try:
        for dish, ref_type, ref_id in SOURCED_100:
            ref_kcal, ref_source = _load_strong_ref(ndb, ifct_db, ref_type, ref_id)
            res = search_foods(db_path, dish, limit=3)
            if not res["candidates"]:
                unverified.append({"dish": dish, "status": "NOT_FOUND_IN_DB", "ref_source": ref_source})
                continue
            best = get_food_nutrition(db_path, res["candidates"][0]["food_id"], grams=100.0)
            db_kcal = best["nutrients"]["calories_kcal"] if best else None
            prep = best["preparation_state"] if best else None

            if best and best.get("provenance") == "usda_copy":
                unverified.append({
                    "dish": dish,
                    "matched": best["name"],
                    "status": "EXCLUDED_USDA_COPY",
                    "ref_source": ref_source,
                })
                continue

            if best and best["source"].startswith("USDA") and ref_source.startswith("USDA"):
                usda_vs_usda_excluded.append({
                    "dish": dish,
                    "matched": best["name"],
                    "db_source": best["source"],
                    "ref_source": ref_source,
                })
                continue

            if ref_kcal is None or db_kcal is None:
                unverified.append({
                    "dish": dish,
                    "matched": best["name"] if best else None,
                    "preparation_state": prep,
                    "db_kcal_100g": db_kcal,
                    "ref_source": ref_source,
                })
                continue

            dev_pct = round(((db_kcal - ref_kcal) / ref_kcal) * 100.0, 1)
            entry = {
                "dish": dish,
                "matched": best["name"],
                "preparation_state": prep,
                "db_source": best["source"],
                "db_kcal_100g": db_kcal,
                "ref_kcal_100g": ref_kcal,
                "ref_source": ref_source,
                "deviation_pct": dev_pct,
            }
            if abs(dev_pct) > 25.0:
                # Cooked-vs-raw or dish-vs-ingredient mismatch is a matching problem
                matched_lower = best["name"].lower()
                dish_lower = dish.lower()
                mismatch_markers = ("curry", "oil,", " oil", "rasam", "sambar", "kootu", "chutney", "pancake", "bread", "pickle", "powder", "halwa", "jam", "seeds")
                is_dish_or_oil_mismatch = any(m in matched_lower and m not in dish_lower for m in mismatch_markers)
                if (
                    prep in ("raw", "dry")
                    or is_dish_or_oil_mismatch
                    or ("rajma" in dish_lower and "curry" in matched_lower and "without salt" in ref_source.lower())
                ):
                    matching_problems.append({**entry, "problem_type": "matching_problem"})
                else:
                    data_problems.append({**entry, "problem_type": "data_problem"})
            else:
                within_25pct.append(entry)
    finally:
        ndb.close()
        if ifct_db:
            ifct_db.close()

    return {
        "total_checked": len(SOURCED_100),
        "within_25pct_count": len(within_25pct),
        "data_problem_count": len(data_problems),
        "matching_problem_count": len(matching_problems),
        "unverified_count": len(unverified),
        "usda_vs_usda_excluded_count": len(usda_vs_usda_excluded),
        "data_problems": data_problems,
        "matching_problems": matching_problems,
        "unverified_sample": unverified[:15],
        "within_25pct_sample": within_25pct[:15],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    parser.add_argument("--ifct-db", default="../../Nutronics/server/data/nutronics.sqlite")
    args = parser.parse_args()
    print(json.dumps(run_spot_check(args.db, args.ifct_db), indent=2))
