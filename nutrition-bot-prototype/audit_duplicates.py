"""Duplicate detection: compare indian-5k against USDA SR Legacy by FDC ID and normalized name+macros."""

from __future__ import annotations

import argparse
import json
import re
import sqlite3


def norm_name(s: str) -> str:
    tokens = re.findall(r"[a-z0-9]+", (s or "").lower())
    return " ".join(sorted(tokens))


def run_duplicate_audit(db_path: str) -> dict:
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row

    usda_rows = conn.execute(
        "SELECT food_id, name, calories_kcal, protein_g, carbs_g, fat_g FROM foods WHERE source LIKE 'USDA%SR Legacy%'"
    ).fetchall()
    in5k_rows = conn.execute(
        "SELECT food_id, name, calories_kcal, protein_g, carbs_g, fat_g FROM foods WHERE source = 'thebarbellcrew/indian-food-nutrition-5k'"
    ).fetchall()
    conn.close()

    usda_by_id = {r["food_id"].split(":")[1]: dict(r) for r in usda_rows}
    usda_by_norm: dict[str, list[dict]] = {}
    for r in usda_rows:
        usda_by_norm.setdefault(norm_name(r["name"]), []).append(dict(r))

    fdc_id_copies = []
    diff_value_dupes = []
    exact_macro_dupes = []

    for r in in5k_rows:
        m = re.search(r"-(\d{6})$", r["food_id"])
        if m and m.group(1) in usda_by_id:
            u = usda_by_id[m.group(1)]
            fdc_id_copies.append({"in5k_id": r["food_id"], "in5k_name": r["name"], "usda_id": u["food_id"], "usda_name": u["name"], "in5k_kcal": r["calories_kcal"], "usda_kcal": u["calories_kcal"]})

        nn = norm_name(r["name"])
        if nn in usda_by_norm:
            for u in usda_by_norm[nn]:
                k1, k2 = r["calories_kcal"], u["calories_kcal"]
                if k1 is not None and k2 is not None:
                    if abs(k1 - k2) <= 1.0:
                        exact_macro_dupes.append({"in5k_name": r["name"], "usda_name": u["name"], "kcal": k1})
                    else:
                        diff_value_dupes.append({"in5k_name": r["name"], "in5k_kcal": k1, "usda_name": u["name"], "usda_kcal": k2})

    return {
        "indian_5k_total": len(in5k_rows),
        "usda_sr_legacy_total": len(usda_rows),
        "fdc_id_suffix_copies_count": len(fdc_id_copies),
        "fdc_id_copies_sample": fdc_id_copies[:10],
        "same_norm_name_exact_kcal_count": len(exact_macro_dupes),
        "same_norm_name_different_kcal_count": len(diff_value_dupes),
        "different_kcal_sample": diff_value_dupes[:15],
        "dedup_rule": "Keep official USDA SR Legacy (CC0-1.0, full micronutrients) over indian-5k rows carrying a USDA FDC-ID suffix or identical normalized name+kcal; keep indian-5k/Shivam for authentic Indian dishes.",
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    args = parser.parse_args()
    print(json.dumps(run_duplicate_audit(args.db), indent=2))
