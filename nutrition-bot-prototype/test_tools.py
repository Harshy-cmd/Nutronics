"""Regression tests for plain-ingredient ranking, dish vs ingredient, prep_state, and mislabeled exclusion."""

from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from schema import init_db
from tools import search_foods


def run_regression_tests(db_path: str) -> None:
    # 1. Prepared dishes
    res_khichdi = search_foods(db_path, "Khichdi", limit=3)
    assert res_khichdi["status"] == "RAW_OR_DRY_ONLY", f"Expected RAW_OR_DRY_ONLY for Khichdi, got {res_khichdi['status']}"
    print(f"PASS Khichdi -> {res_khichdi['candidates'][0]['name']} (status={res_khichdi['status']})")

    for query, check_fn in [
        ("Chole", lambda c: c["preparation_state"] in ("cooked", "prepared_dish") and "chole" in c["name"].lower()),
        ("Dal", lambda c: c["preparation_state"] in ("cooked", "prepared_dish") and "dal" in c["name"].lower() and c.get("data_quality_flag") != "SOURCE_CATEGORY_MISLABELED"),
        ("Sambar", lambda c: c["name"].lower() == "sambar"),
        ("Rasam", lambda c: c["name"].lower() == "rasam"),
        ("Curd", lambda c: "curd" in c["name"].lower() and "rice" not in c["name"].lower()),
        ("Rajma", lambda c: c["preparation_state"] in ("cooked", "prepared_dish") and "canned" not in c["name"].lower() and "rajma" in c["name"].lower()),
    ]:
        res = search_foods(db_path, query, limit=3)
        assert res["candidates"], f"No candidates for {query}"
        top = res["candidates"][0]
        assert check_fn(top), f"Ranking check failed for {query}: got {top}"
        print(f"PASS {query} -> {top['name']} (prep={top['preparation_state']}, status={res['status']})")

    # 2. 16 plain ingredients must return plain ingredient (never pancakes/bread/seeds/dal/sambar/chutney)
    compound_bad = ("pancake", "bread", "dal", "sambar", "kootu", "rasam", "naan", "chutney", "salad", "seeds", "curry")
    plain_ingredients = [
        "Potato",
        "Pumpkin",
        "Spinach",
        "Buttermilk",
        "Tomato",
        "Guava",
        "Papaya",
        "Orange",
        "Beetroot",
        "Radish",
        "Garlic",
        "Ginger",
        "Coriander Leaves",
        "Snake Gourd",
        "Ash Gourd",
        "Sweet Potato",
    ]
    for ing in plain_ingredients:
        res = search_foods(db_path, ing, limit=3)
        assert res["candidates"], f"No candidates for plain ingredient {ing}"
        top = res["candidates"][0]
        nl = top["name"].lower()
        assert not any(bad in nl for bad in compound_bad), f"Plain ingredient '{ing}' returned compound '{top['name']}'"
        print(f"PASS plain ingredient '{ing}' -> {top['name']} ({top['source']})")

    # 3. Mislabeled rows must not appear in 'dal' search
    dal_res = search_foods(db_path, "dal", limit=20)
    for c in dal_res["candidates"]:
        assert c.get("data_quality_flag") != "SOURCE_CATEGORY_MISLABELED", f"Mislabeled row leaked into dal search: {c}"
    print("PASS zero SOURCE_CATEGORY_MISLABELED rows in dal search")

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
        print("PASS Khichdi (temp DB) -> Moong Dal Khichdi ranked ahead of dry mix")

    # 5. Held-out 40 plain ingredients (not used while tuning)
    held_out_40 = [
        "Almond", "Apple", "Apricot", "Avocado", "Banana", "Barley", "Black Pepper", "Blueberries",
        "Broccoli", "Cabbage", "Carrot", "Cauliflower", "Celery", "Cherries", "Chickpeas", "Cinnamon",
        "Cloves", "Coconut", "Cucumber", "Dates", "Fennel", "Figs", "Flaxseed", "Grapes",
        "Green Beans", "Honey", "Kiwi", "Lemon", "Lettuce", "Mango", "Mushroom", "Oats",
        "Okra", "Onion", "Peanuts", "Pear", "Peas", "Pineapple", "Strawberries", "Watermelon",
    ]
    held_out_failures = []
    for ing in held_out_40:
        res = search_foods(db_path, ing, limit=3)
        if not res["candidates"]:
            held_out_failures.append((ing, "NO_CANDIDATES"))
            print(f"FAIL held-out '{ing}' -> NO_CANDIDATES")
            continue
        top = res["candidates"][0]
        nl = top["name"].lower()
        if any(bad in nl for bad in compound_bad) or "oil" in nl or "juice" in nl or "pie" in nl or "cake" in nl:
            held_out_failures.append((ing, f"{top['name']} ({top['source']})"))
            print(f"FAIL held-out '{ing}' -> {top['name']} ({top['source']})")
        else:
            print(f"PASS held-out '{ing}' -> {top['name']} ({top['source']})")
    print(f"HELD_OUT_SUMMARY: {len(held_out_40) - len(held_out_failures)}/{len(held_out_40)} passed; {len(held_out_failures)} failures")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    args = parser.parse_args()
    run_regression_tests(args.db)
