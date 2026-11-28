"""Recipe-based IFCT2017 dish verification estimates for unverified cooked Indian dishes."""

from __future__ import annotations

import argparse
import json
import sqlite3
from pathlib import Path

# Standard cooked-yield recipes using IFCT2017 food_ids (grams per 100g cooked dish, accounting for water/cooking yield)
DISH_RECIPES: dict[str, list[tuple[str, float]]] = {
    "Idli": [("ifct:IFCT-A015", 22.0), ("ifct:IFCT-B002", 10.0)],  # rice + black gram dal + water
    "Dosa": [("ifct:IFCT-A015", 35.0), ("ifct:IFCT-B002", 12.0), ("ifct:IFCT-T013", 6.0)],
    "Masala Dosa": [("ifct:IFCT-A015", 26.0), ("ifct:IFCT-B002", 9.0), ("ifct:IFCT-F007", 25.0), ("ifct:IFCT-T013", 6.0)],
    "Sambar": [("ifct:IFCT-B017", 12.0), ("ifct:IFCT-D075", 15.0), ("ifct:IFCT-G017", 10.0), ("ifct:IFCT-T013", 2.0)],
    "Rasam": [("ifct:IFCT-B017", 4.0), ("ifct:IFCT-D075", 15.0), ("ifct:IFCT-T013", 1.0)],
    "Upma": [("ifct:IFCT-A019", 25.0), ("ifct:IFCT-G017", 10.0), ("ifct:IFCT-T013", 5.0)],
    "Poha": [("ifct:IFCT-A012", 40.0), ("ifct:IFCT-G017", 10.0), ("ifct:IFCT-T013", 5.0)],
    "Paratha": [("ifct:IFCT-A018", 65.0), ("ifct:IFCT-T013", 10.0)],
    "Aloo Paratha": [("ifct:IFCT-A018", 45.0), ("ifct:IFCT-F007", 35.0), ("ifct:IFCT-T013", 8.0)],
    "Biryani": [("ifct:IFCT-A015", 35.0), ("ifct:IFCT-N003", 25.0), ("ifct:IFCT-G017", 12.0), ("ifct:IFCT-T013", 5.0)],
    "Chole": [("ifct:IFCT-B001", 38.0), ("ifct:IFCT-D075", 15.0), ("ifct:IFCT-G017", 12.0), ("ifct:IFCT-T013", 4.0)],
    "Khichdi": [("ifct:IFCT-A015", 20.0), ("ifct:IFCT-B010", 12.0), ("ifct:IFCT-T013", 3.0)],
    "Palak Paneer": [("ifct:IFCT-C033", 45.0), ("ifct:IFCT-L003", 35.0), ("ifct:IFCT-G017", 10.0), ("ifct:IFCT-T013", 5.0)],
    "Matar Paneer": [("ifct:IFCT-D059", 30.0), ("ifct:IFCT-L003", 35.0), ("ifct:IFCT-D075", 15.0), ("ifct:IFCT-T013", 6.0)],
    "Paneer Tikka": [("ifct:IFCT-L003", 75.0), ("ifct:IFCT-D015", 15.0), ("ifct:IFCT-T013", 5.0)],
    "Dal Makhani": [("ifct:IFCT-B002", 25.0), ("ifct:IFCT-D075", 15.0), ("ifct:IFCT-T013", 6.0)],
    "Dal Tadka": [("ifct:IFCT-B017", 25.0), ("ifct:IFCT-G017", 10.0), ("ifct:IFCT-T013", 4.0)],
    "Pav Bhaji": [("ifct:IFCT-A018", 25.0), ("ifct:IFCT-F007", 25.0), ("ifct:IFCT-D075", 15.0), ("ifct:IFCT-T013", 7.0)],
    "Samosa": [("ifct:IFCT-A018", 35.0), ("ifct:IFCT-F007", 35.0), ("ifct:IFCT-T013", 15.0)],
    "Aloo Gobi": [("ifct:IFCT-F007", 40.0), ("ifct:IFCT-D036", 40.0), ("ifct:IFCT-T013", 5.0)],
}


def run_dish_estimates(db_path: str) -> dict:
    from tools import search_foods

    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    results = []
    try:
        for dish, recipe in DISH_RECIPES.items():
            est_kcal = 0.0
            used = []
            missing = []
            for fid, g in recipe:
                row = conn.execute("SELECT name, calories_kcal FROM foods WHERE food_id = ?", (fid,)).fetchone()
                if row and row["calories_kcal"] is not None:
                    est_kcal += float(row["calories_kcal"]) * (g / 100.0)
                    used.append(f"{row['name']} ({g}g)")
                else:
                    missing.append(fid)
            est_kcal = round(est_kcal, 1)
            sr = search_foods(db_path, dish, limit=1)
            cand = sr["candidates"][0] if sr["candidates"] else None
            stored_name = cand["name"] if cand else None
            stored_kcal = cand["calories_kcal"] if cand else None
            is_stored_estimate = bool(cand and (cand.get("provenance") == "estimate" or str(cand.get("food_id", "")).startswith("est:")))
            dev = (
                round(((float(stored_kcal) - est_kcal) / est_kcal) * 100.0, 1)
                if (stored_kcal is not None and est_kcal > 0 and not is_stored_estimate)
                else None
            )
            results.append({
                "dish": dish,
                "status": "unverified estimate" if is_stored_estimate else "estimate",
                "stored_name": stored_name,
                "stored_kcal_100g": stored_kcal,
                "ifct_recipe_estimate_kcal_100g": est_kcal,
                "deviation_pct": dev,
                "missing_ifct_ids": missing,
            })
        within_15 = sum(1 for r in results if r["deviation_pct"] is not None and abs(r["deviation_pct"]) <= 15.0)
        gt_15 = sum(1 for r in results if r["deviation_pct"] is not None and abs(r["deviation_pct"]) > 15.0)
        unverified_est = sum(1 for r in results if r["status"] == "unverified estimate")
        return {
            "estimated_dishes": len(results),
            "within_15pct_count": within_15,
            "gt_15pct_count": gt_15,
            "unverified_estimate_count": unverified_est,
            "results": results,
        }
    finally:
        conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    args = parser.parse_args()
    print(json.dumps(run_dish_estimates(args.db), indent=2))
