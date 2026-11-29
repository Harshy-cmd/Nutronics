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
    assert res_khichdi["candidates"] and "moong dal khichdi" in res_khichdi["candidates"][0]["name"].lower()
    assert res_khichdi["candidates"][0]["preparation_state"] == "cooked"
    assert res_khichdi["candidates"][0]["provenance"] == "estimate"
    print(f"PASS Khichdi -> {res_khichdi['candidates'][0]['name']} (prep={res_khichdi['candidates'][0]['preparation_state']}, prov={res_khichdi['candidates'][0]['provenance']})")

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

    # 6. NEW held-out 40 ingredients and 20 dishes (unseen)
    new_held_out_ingredients_40 = [
        "Asparagus", "Basil", "Bell Pepper", "Black Beans", "Brinjal", "Brown Sugar", "Buckwheat", "Butter",
        "Cantaloupe", "Cardamom", "Cashew", "Chia Seeds", "Chili Pepper", "Corn", "Cottage Cheese", "Cranberries",
        "Cumin", "Eggplant", "Fennel Seeds", "Ghee", "Ginger Root", "Grapefruit", "Green Peas", "Hazelnuts",
        "Jaggery", "Kale", "Kidney Beans", "Lime", "Mint", "Mustard Seeds", "Nutmeg", "Olive Oil",
        "Paprika", "Pecans", "Pistachios", "Plum", "Pomegranate", "Pumpkin Seeds", "Quinoa", "Turmeric",
    ]
    def _is_non_plain_hit(query: str, top: dict) -> bool:
        ql = query.lower()
        nl = top["name"].lower()
        strict_bad = (
            "pancake", "bread", "bagel", "dal", "sambar", "kootu", "rasam", "naan", "chutney",
            "salad", "curry", "pie", "cake", "cookies", "muffin", "snacks", "granola",
            "omelette", "bar", "candy", "candies", "cheese", "yogurt",
        )
        if any(bad in nl for bad in strict_bad) and "cottage cheese" not in nl:
            return True
        if "butter" in nl and "butter" not in ql:
            return True
        if "oil" in nl and "oil" not in ql:
            return True
        return int(top.get("is_plain_ingredient") or 0) == 0

    def _eval_ingredient_set(label: str, items: list[str]) -> None:
        top1_fail = []
        r5_miss = []
        for ing in items:
            res = search_foods(db_path, ing, limit=5)
            cands = res["candidates"]
            if not cands:
                top1_fail.append((ing, "NO_CANDIDATES"))
                r5_miss.append(ing)
                print(f"FAIL {label} '{ing}' -> NO_CANDIDATES")
                continue
            top = cands[0]
            if _is_non_plain_hit(ing, top):
                top1_fail.append((ing, f"{top['name']} ({top['source']})"))
                print(f"FAIL {label} '{ing}' -> {top['name']} ({top['source']})")
            else:
                print(f"PASS {label} '{ing}' -> {top['name']} ({top['source']})")
            if not any(not _is_non_plain_hit(ing, c) for c in cands[:5]):
                r5_miss.append(ing)
        print(
            f"{label}_SUMMARY: top1={len(items) - len(top1_fail)}/{len(items)}, "
            f"recall@5={len(items) - len(r5_miss)}/{len(items)}, failures={len(top1_fail)}"
        )

    # Re-evaluate held_out_40 with recall@5 + strict check
    _eval_ingredient_set("HELD_OUT_40", held_out_40)

    _eval_ingredient_set("NEW_ING_40", new_held_out_ingredients_40)

    # 6b. Fresh unseen 40 ingredients (round 2)
    fresh_40 = [
        "Allspice", "Anise", "Artichoke", "Arugula", "Bay Leaf", "Blackberry", "Bok Choy", "Brazil Nuts",
        "Brussels Sprouts", "Butternut Squash", "Caraway", "Cayenne Pepper", "Celery Seed", "Chives", "Cilantro",
        "Collard Greens", "Coriander Seed", "Cranberry", "Dill", "Edamame", "Endive", "Fig", "Garlic Powder",
        "Ginger Powder", "Green Onion", "Horseradish", "Jalapeno", "Leek", "Lemongrass", "Macadamia",
        "Marjoram", "Mustard", "Nectarine", "Oregano", "Parsley", "Parsnip", "Peach", "Pine Nuts",
        "Radicchio", "Raspberries",
    ]
    _eval_ingredient_set("FRESH_40", fresh_40)

    # 6c. NEW unseen 40 ingredients (round 3)
    unseen_40_round3 = [
        "Alfalfa", "Arrowroot", "Bamboo Shoots", "Bitter Gourd", "Black Gram", "Buckwheat Flour", "Butternut",
        "Caper", "Carom Seeds", "Chayote", "Chestnuts", "Chicory", "Chinese Cabbage", "Coconut Water",
        "Cowpeas", "Curry Leaves", "Dandelion Greens", "Drumstick", "Fenugreek Seeds", "Flax",
        "Gooseberry", "Green Gram", "Jackfruit", "Kohlrabi", "Lotus Root", "Lychee", "Mace", "Millet",
        "Moringa", "Oatmeal", "Passion Fruit", "Persimmon", "Plantain", "Pomegranate Seeds", "Poppy Seeds",
        "Purslane", "Ragi", "Saffron", "Turnip", "Zucchini",
    ]
    _eval_ingredient_set("UNSEEN_R3_40", unseen_40_round3)

    # 6d. NEW unseen 40 ingredients scored against labeled acceptable matches (no patching)
    unseen_r4_acceptable: dict[str, tuple[str, ...]] = {
        "Amaranth": ("amaranth",),
        "Asafoetida": ("asafoetida", "hing"),
        "Balsamic Vinegar": ("vinegar, balsamic", "balsamic vinegar"),
        "Basil Seeds": ("basil seed", "sabja", "tukmaria"),
        "Black Salt": ("black salt", "kala namak"),
        "Cacao": ("cacao", "cocoa, dry powder"),
        "Capers": ("capers",),
        "Carob": ("carob",),
        "Chamomile": ("chamomile",),
        "Chervil": ("chervil",),
        "Chili Flakes": ("chili flakes", "red pepper flakes", "crushed red pepper"),
        "Chive": ("chives",),
        "Cider Vinegar": ("vinegar, cider", "apple cider vinegar"),
        "Clove": ("cloves",),
        "Cocoa": ("cocoa, dry powder",),
        "Coconut Milk": ("coconut milk", "milk, coconut"),
        "Coconut Oil": ("oil, coconut", "coconut oil"),
        "Couscous": ("couscous",),
        "Dandelion": ("dandelion greens",),
        "Fava Beans": ("fava beans", "broadbeans"),
        "Fennel Bulb": ("fennel, bulb", "fennel"),
        "Garam Masala": ("garam masala",),
        "Grape": ("grapes", "grape"),
        "Guava Juice": ("guava juice", "nectar, guava"),
        "Hemp Seeds": ("hemp seed", "seeds, hemp"),
        "Horseradish Root": ("horseradish",),
        "Jicama": ("yambean", "jicama"),
        "Kefir": ("kefir",),
        "Kiwifruit": ("kiwifruit",),
        "Kokum": ("kokum",),
        "Lotus Seeds": ("lotus seeds", "makhana"),
        "Mung Beans": ("mung beans", "moong"),
        "Mustard Oil": ("oil, mustard", "mustard oil"),
        "Nori": ("nori", "seaweed"),
        "Papaya Seeds": ("papaya seeds",),
        "Pinto Beans": ("pinto beans", "beans, pinto"),
        "Raisin": ("raisins",),
        "Sesame Oil": ("oil, sesame", "sesame oil"),
        "Soy Sauce": ("soy sauce",),
        "Tamarind": ("tamarind",),
    }
    r4_acceptable = 0
    r4_missing = []
    r4_wrong = []
    for ing, accepted in unseen_r4_acceptable.items():
        res = search_foods(db_path, ing, limit=5)
        cands = res["candidates"]
        if not cands or res["status"] in ("NOT_FOUND", "WEAK_MATCH"):
            reason = f"status={res['status']}" + (f" (best={cands[0]['name']})" if cands else "")
            r4_missing.append((ing, reason))
            print(f"MISSING_FOOD UNSEEN_R4 '{ing}' -> {reason}")
            continue
        top_nl = cands[0]["name"].lower()
        # Exclude compound dishes like "With Coconut Milk Lobia Curry" or "V8 SPLASH"
        is_compound_wrong = any(w in top_nl for w in ("curry", "splash", "chocolate, dark"))
        if not is_compound_wrong and any(acc in top_nl for acc in accepted):
            r4_acceptable += 1
            print(f"ACCEPTABLE UNSEEN_R4 '{ing}' -> {cands[0]['name']} ({cands[0]['source']})")
        else:
            r4_wrong.append((ing, f"{cands[0]['name']} ({cands[0]['source']})"))
            print(f"WRONG_FOOD UNSEEN_R4 '{ing}' -> {cands[0]['name']} ({cands[0]['source']})")
    print(
        f"UNSEEN_R4_LABELED_SUMMARY: acceptable={r4_acceptable}/40, "
        f"missing_food={len(r4_missing)}, wrong_food={len(r4_wrong)}"
    )

    # 6e. 15 non-existent / weak-match food queries (must NEVER return EXACT or AMBIGUOUS)
    # Note: Coconut Milk was replaced with Saffron Latte because USDA SR Legacy contains
    # "Nuts, coconut milk, raw" (230 kcal/100g); all 15 entries below have 0 exact matches in DB.
    from cli_chat import answer_query
    non_existent_15 = [
        "Basil Seeds", "Chili Flakes", "Garam Masala", "Kokum", "Nori",
        "Papaya Seeds", "Dragonfruit Smoothie Bowl", "Black Salt", "Saffron Latte", "Guava Juice",
        "Truffle Risotto", "Matcha Latte", "Acai Bowl", "Kombucha", "Halloumi",
    ]
    non_existent_failures = []
    for q in non_existent_15:
        res = search_foods(db_path, q, limit=3)
        if res["status"] not in ("NOT_FOUND", "WEAK_MATCH"):
            non_existent_failures.append((q, res["status"], res["candidates"][0]["name"] if res["candidates"] else None))
            print(f"FAIL non-existent '{q}' -> status={res['status']} ({res['candidates'][0]['name'] if res['candidates'] else ''})")
        else:
            out = answer_query(db_path, f"100g {q}", conditions=["ckd"], allergies=["dairy"], use_llm=False)
            assert "Calories:" not in out, f"Weak/missing food '{q}' leaked nutrient data: {out}"
            print(f"PASS non-existent '{q}' -> {res['status']} (no nutrient/allergen leak)")
    print(f"NON_EXISTENT_15_SUMMARY: {len(non_existent_15) - len(non_existent_failures)}/{len(non_existent_15)} passed")
    assert not non_existent_failures, f"Non-existent food queries returned strong match: {non_existent_failures}"

    # 6f. Dry-grain/seed warning on meal-plan queries regardless of preparation_state
    # Corn, Buckwheat, and Fennel resolve to a single row (>250 kcal/100g) and must show the warning.
    for grain_q in ["Corn", "Buckwheat", "Fennel"]:
        out = answer_query(db_path, f"Plan a meal with 100g {grain_q}", conditions=[], allergies=[], use_llm=False)
        assert "[DRY/RAW VALUE WARNING]" in out, f"Expected [DRY/RAW VALUE WARNING] for {grain_q}, got: {out}"
    # Amaranth is correctly ambiguous in the DB (puffed, leaves, flour), so it must ask for clarification.
    amaranth_out = answer_query(db_path, "Plan a meal with 100g Amaranth", conditions=[], allergies=[], use_llm=False)
    assert "Multiple matches found" in amaranth_out, f"Expected clarification prompt for Amaranth, got: {amaranth_out}"
    print("PASS dry-grain [DRY/RAW VALUE WARNING] on Corn, Buckwheat, Fennel and clarification on Amaranth")

    # 6g. Wrong-food guard tests: Black Salt, Coconut Milk, Guava Juice, Kidney Beans
    assert search_foods(db_path, "Black Salt", limit=3)["status"] in ("NOT_FOUND", "WEAK_MATCH")
    assert search_foods(db_path, "Guava Juice", limit=3)["status"] in ("NOT_FOUND", "WEAK_MATCH")
    cm_res = search_foods(db_path, "Coconut Milk", limit=3)
    assert cm_res["status"] in ("EXACT", "AMBIGUOUS") and "coconut milk" in cm_res["candidates"][0]["name"].lower(), cm_res
    kb_res = search_foods(db_path, "Kidney Beans", limit=3)
    assert kb_res["candidates"] and "rajma" not in kb_res["candidates"][0]["name"].lower(), kb_res["candidates"][0]
    print("PASS wrong-food guard (Black Salt, Guava Juice, Coconut Milk, Kidney Beans)")

    # 6h. Allergen before disambiguation tests (no API calls)
    for food_q, allergy_q in [
        ("50g peanut butter", "peanut"),
        ("100g paneer", "dairy"),
        ("100g naan", "gluten"),
        ("100g kaju katli", "tree nut"),
    ]:
        al_out = answer_query(db_path, food_q, conditions=[], allergies=[allergy_q], use_llm=False)
        assert "ALLERGEN ALERT" in al_out, f"Expected ALLERGEN ALERT for ({food_q}, {allergy_q}), got: {al_out}"
    print("PASS allergen before disambiguation (peanut butter/peanut, paneer/dairy, naan/gluten, kaju katli/tree nut)")

    # 6i. Number grounding check tests (decimal preservation, 0.1 tolerance, computed totals)
    from cli_chat import _verify_numbers_grounded
    mp_payload = {
        "items": [
            {"grams": 150.0, "nutrients": {"calories_kcal": 246.0, "protein_g": 13.29, "carbs_g": 41.1, "fat_g": 3.88, "fiber_g": 11.4, "sugar_g": 7.2, "sodium_mg": 10.5, "potassium_mg": 436.5, "phosphorus_mg": 252.0}},
            {"grams": 100.0, "nutrients": {"calories_kcal": 23.0, "protein_g": 3.0, "carbs_g": 3.7, "fat_g": 0.3, "fiber_g": None, "sugar_g": None, "sodium_mg": None, "potassium_mg": None, "phosphorus_mg": None}},
        ]
    }
    ok_dec, rej_dec = _verify_numbers_grounded("1. Chickpeas 150g + Spinach 100g: Protein 16.3g, Carbs 44.8g, Fat 4.2g, 269.0 kcal.", mp_payload, "Plan 150g chickpeas + 100g spinach")
    assert ok_dec and not rej_dec, f"Expected decimal + 0.1 tolerance + computed totals to pass, got {rej_dec}"
    ok_bad, rej_bad = _verify_numbers_grounded("Total calories: 999 kcal.", mp_payload, "Plan 150g chickpeas + 100g spinach")
    assert not ok_bad and any("999" in r for r in rej_bad), f"Expected 999 to be rejected, got {ok_bad}, {rej_bad}"
    print("PASS number grounding check (decimal, 0.1 tolerance, computed totals, rejects ungrounded)")

    new_held_out_dishes_20 = [
        "Aloo Gobi", "Aloo Paratha", "Biryani", "Butter Chicken", "Chana Masala",
        "Dal Makhani", "Dal Tadka", "Dhokla", "Dosa", "Idli",
        "Masala Dosa", "Matar Paneer", "Palak Paneer", "Pani Puri", "Pav Bhaji",
        "Poha", "Pongal", "Pulao", "Samosa", "Upma",
    ]
    new_dish_failures = []
    for dish in new_held_out_dishes_20:
        res = search_foods(db_path, dish, limit=3)
        if not res["candidates"]:
            new_dish_failures.append((dish, "NO_CANDIDATES"))
            print(f"FAIL new-dish '{dish}' -> NO_CANDIDATES")
            continue
        top = res["candidates"][0]
        d_toks = [t for t in dish.lower().split() if len(t) >= 2]
        nl = top["name"].lower()
        if not all(t in nl for t in d_toks) or top.get("preparation_state") == "dry":
            new_dish_failures.append((dish, f"{top['name']} (prep={top.get('preparation_state')})"))
            print(f"FAIL new-dish '{dish}' -> {top['name']} (prep={top.get('preparation_state')})")
        else:
            print(f"PASS new-dish '{dish}' -> {top['name']} ({top['source']})")
    print(f"NEW_DISH_20_SUMMARY: {len(new_held_out_dishes_20) - len(new_dish_failures)}/{len(new_held_out_dishes_20)} passed; {len(new_dish_failures)} failures")

    # 7. Micronutrient preference check for CKD/hypertension
    micro_res = search_foods(db_path, "Spinach", limit=3, prefer_micronutrients=True)
    assert micro_res["candidates"], "No candidates for Spinach with prefer_micronutrients=True"
    top_m = micro_res["candidates"][0]
    assert any(top_m.get(k) is not None for k in ("potassium_mg", "phosphorus_mg", "sodium_mg")), (
        f"Expected potassium/phosphorus/sodium for Spinach with prefer_micronutrients=True, got {top_m}"
    )
    print(f"PASS prefer_micronutrients=True Spinach -> {top_m['name']} ({top_m['source']}) | note={micro_res.get('micronutrient_fallback_note')}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    args = parser.parse_args()
    run_regression_tests(args.db)
