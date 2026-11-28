"""Regression tests for search_foods exact/short-name ranking on Indian staples."""

from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from schema import init_db
from tools import search_foods


def run_regression_tests(db_path: str) -> None:
    checks = [
        ("Sambar", lambda name: name.lower() == "sambar", "Sambar must return plain 'Sambar' before 'Sambar Rice'"),
        ("Rasam", lambda name: name.lower() == "rasam", "Rasam must return plain 'Rasam' before 'Rasam Rice'"),
        ("Curd", lambda name: "curd" in name.lower() and "rice" not in name.lower(), "Curd must return plain Curd/Dahi before 'Curd Rice'"),
        ("Dal", lambda name: "dal" in name.lower(), "Dal must return a dal dish, not an unrelated alias"),
        ("Khichdi", lambda name: "khichdi" in name.lower(), "Khichdi must return a khichdi entry"),
    ]
    for query, pred, err_msg in checks:
        res = search_foods(db_path, query, limit=3)
        assert res["candidates"], f"No candidates returned for {query}"
        top_name = res["candidates"][0]["name"]
        assert pred(top_name), f"{err_msg} (got '{top_name}')"
        print(f"PASS {query} -> {top_name} (status={res['status']})")

    # Temp-DB regression test: plain cooked Khichdi must outrank Bajra Khichdi Dry Mix
    with tempfile.TemporaryDirectory() as tmp:
        tmp_db = Path(tmp) / "test_rank.sqlite"
        conn = init_db(tmp_db)
        conn.execute(
            "INSERT INTO foods (food_id, source, license, region, name, calories_kcal) VALUES (?, 'test', 'MIT', 'IN', ?, 350)",
            ("mix-1", "Bajra Khichdi Dry Mix"),
        )
        conn.execute(
            "INSERT INTO foods (food_id, source, license, region, name, calories_kcal) VALUES (?, 'test', 'MIT', 'IN', ?, 108)",
            ("cooked-1", "Moong Dal Khichdi"),
        )
        conn.commit()
        conn.close()
        res = search_foods(tmp_db, "Khichdi", limit=2)
        assert res["candidates"][0]["name"] == "Moong Dal Khichdi", f"Expected cooked khichdi first, got {res['candidates']}"
        print("PASS Khichdi (temp DB) -> Moong Dal Khichdi ranked before Bajra Khichdi Dry Mix")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    args = parser.parse_args()
    run_regression_tests(args.db)
