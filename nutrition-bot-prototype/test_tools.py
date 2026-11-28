"""Regression tests for preparation_state, RAW_OR_DRY_ONLY warning, and plain-dish ranking."""

from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from schema import init_db
from tools import search_foods


def run_regression_tests(db_path: str) -> None:
    # 1. Khichdi: only Bajra Khichdi Dry Mix exists -> MUST NOT return EXACT, must return RAW_OR_DRY_ONLY
    res_khichdi = search_foods(db_path, "Khichdi", limit=3)
    assert res_khichdi["status"] == "RAW_OR_DRY_ONLY", f"Expected RAW_OR_DRY_ONLY for Khichdi, got {res_khichdi['status']}"
    assert "preparation_warning" in res_khichdi
    print(f"PASS Khichdi -> {res_khichdi['candidates'][0]['name']} (status={res_khichdi['status']})")

    # 2. Chole & Dal: must return cooked/prepared dishes first (never raw)
    for query, check_fn in [
        ("Chole", lambda c: c["preparation_state"] in ("cooked", "prepared_dish") and "chole" in c["name"].lower()),
        ("Dal", lambda c: c["preparation_state"] in ("cooked", "prepared_dish") and "dal" in c["name"].lower()),
        ("Sambar", lambda c: c["name"].lower() == "sambar"),
        ("Rasam", lambda c: c["name"].lower() == "rasam"),
        ("Curd", lambda c: "curd" in c["name"].lower() and "rice" not in c["name"].lower()),
    ]:
        res = search_foods(db_path, query, limit=3)
        assert res["candidates"], f"No candidates for {query}"
        top = res["candidates"][0]
        assert check_fn(top), f"Ranking check failed for {query}: got {top}"
        print(f"PASS {query} -> {top['name']} (prep={top['preparation_state']}, status={res['status']})")

    # 3. Rajma: must return a cooked/prepared dish (e.g., Rajma Curry), NOT canned/dry ingredient
    res_rajma = search_foods(db_path, "Rajma", limit=5)
    assert res_rajma["candidates"], "No candidates for Rajma"
    top_rajma = res_rajma["candidates"][0]
    assert top_rajma["preparation_state"] in ("cooked", "prepared_dish") and "canned" not in top_rajma["name"].lower() and "rajma" in top_rajma["name"].lower(), (
        f"Rajma must prefer prepared Rajma dish over canned/dry ingredient, got {top_rajma}"
    )
    print(f"PASS Rajma -> {top_rajma['name']} (prep={top_rajma['preparation_state']}, status={res_rajma['status']})")

    # 4. Temp-DB check: cooked Moong Dal Khichdi outranks Bajra Khichdi Dry Mix
    with tempfile.TemporaryDirectory() as tmp:
        tmp_db = Path(tmp) / "test_prep.sqlite"
        conn = init_db(tmp_db)
        conn.execute(
            "INSERT INTO foods (food_id, source, license, region, name, preparation_state, calories_kcal) VALUES (?, 'test', 'MIT', 'IN', ?, 'dry', 350)",
            ("mix-1", "Bajra Khichdi Dry Mix"),
        )
        conn.execute(
            "INSERT INTO foods (food_id, source, license, region, name, preparation_state, calories_kcal) VALUES (?, 'test', 'MIT', 'IN', ?, 'cooked', 108)",
            ("cooked-1", "Moong Dal Khichdi"),
        )
        conn.commit()
        conn.close()
        res = search_foods(tmp_db, "Khichdi", limit=2)
        assert res["candidates"][0]["name"] == "Moong Dal Khichdi"
        assert res["status"] != "RAW_OR_DRY_ONLY"
        print("PASS Khichdi (temp DB) -> Moong Dal Khichdi ranked ahead of dry mix")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    args = parser.parse_args()
    run_regression_tests(args.db)
