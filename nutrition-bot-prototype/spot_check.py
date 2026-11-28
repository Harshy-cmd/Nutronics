"""Spot-check 20 common Indian dishes against IFCT2017/USDA reference kcal/100g values."""

from __future__ import annotations

import argparse
import json

from tools import get_food_nutrition, search_foods

# Reference kcal per 100g (IFCT2017 / standard culinary-USDA baselines)
REFERENCE_20 = [
    ("Idli", 138.0, "IFCT2017/ICMR (~138 kcal/100g)"),
    ("Dosa", 168.0, "IFCT2017/ICMR plain dosa (~168 kcal/100g)"),
    ("Dal", 116.0, "Cooked yellow/toor dal (~116 kcal/100g)"),
    ("Roti", 264.0, "Whole wheat roti/chapati (~264 kcal/100g)"),
    ("Chapati", 264.0, "Whole wheat chapati (~264 kcal/100g)"),
    ("White Rice", 130.0, "USDA SR Legacy cooked white rice (~130 kcal/100g)"),
    ("Paneer", 265.0, "IFCT2017/USDA paneer (~265 kcal/100g)"),
    ("Poha", 130.0, "Cooked poha (~130 kcal/100g)"),
    ("Upma", 135.0, "Cooked rava upma (~135 kcal/100g)"),
    ("Sambar", 65.0, "IFCT2017 sambar (~65 kcal/100g)"),
    ("Rasam", 35.0, "South Indian rasam (~35 kcal/100g)"),
    ("Curd", 61.0, "USDA/IFCT whole milk yogurt/curd (~61 kcal/100g)"),
    ("Buttermilk", 40.0, "USDA buttermilk (~40 kcal/100g)"),
    ("Paratha", 290.0, "Whole wheat plain paratha (~290 kcal/100g)"),
    ("Biryani", 175.0, "Veg/chicken biryani (~175 kcal/100g)"),
    ("Rajma", 127.0, "Cooked kidney beans curry (~127 kcal/100g)"),
    ("Chole", 164.0, "Cooked chickpea curry (~164 kcal/100g)"),
    ("Khichdi", 120.0, "Cooked moong dal khichdi (~120 kcal/100g)"),
    ("Palak Paneer", 145.0, "Cooked palak paneer (~145 kcal/100g)"),
    ("Chana Masala", 155.0, "Cooked chana masala (~155 kcal/100g)"),
]


def run_spot_check(db_path: str) -> dict:
    results = []
    flagged = []
    missing = []
    for dish, ref_kcal, ref_note in REFERENCE_20:
        res = search_foods(db_path, dish, limit=3)
        if not res["candidates"]:
            missing.append(dish)
            results.append({"dish": dish, "status": "NOT_FOUND", "ref_kcal_100g": ref_kcal})
            continue
        best = get_food_nutrition(db_path, res["candidates"][0]["food_id"], grams=100.0)
        db_kcal = best["nutrients"]["calories_kcal"] if best else None
        if db_kcal is None:
            missing.append(dish)
            results.append({"dish": dish, "matched": best["name"], "status": "NO_KCAL", "ref_kcal_100g": ref_kcal})
            continue
        dev_pct = round(((db_kcal - ref_kcal) / ref_kcal) * 100.0, 1)
        is_flagged = abs(dev_pct) > 25.0
        entry = {
            "dish": dish,
            "matched": best["name"],
            "source": best["source"],
            "db_kcal_100g": db_kcal,
            "ref_kcal_100g": ref_kcal,
            "deviation_pct": dev_pct,
            "flagged_gt_25pct": is_flagged,
            "ref_note": ref_note,
        }
        results.append(entry)
        if is_flagged:
            flagged.append(entry)
    return {
        "total_checked": len(REFERENCE_20),
        "missing_count": len(missing),
        "flagged_gt_25pct_count": len(flagged),
        "flagged": flagged,
        "results": results,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    args = parser.parse_args()
    print(json.dumps(run_spot_check(args.db), indent=2))
