"""Scaled ETL pipeline for the nutrition chatbot prototype.

Sources:
  1. thebarbellcrew/indian-food-nutrition-5k (all 5,020 rows, MIT)
  2. ShivamVerma011999/indian-food-nutrition (128 rows, CC-BY-4.0)
  3. nandhar/Anna-Data-Indian-Culinary-Dataset (126 rows, CC-BY-4.0)
  4. openfoodfacts/product-database Parquet streaming (filtered to en:india & completeness >= 0.6, ODbL-1.0)
  5. Official USDA FoodData Central bulk JSON zips (Foundation + SR Legacy, CC0-1.0)

Strictly preserves per-row `source` and `license` fields, stores missing values
as SQL NULL (never 0), and generates ATTRIBUTION.md from the DB.
"""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import zipfile
from pathlib import Path

import requests
from datasets import load_dataset

from schema import init_db

RAW_DIR = Path(__file__).resolve().parent / "raw_downloads"
USDA_FOUNDATION_ZIP = "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_foundation_food_json_2025-04-24.zip"
USDA_SR_LEGACY_ZIP = "https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_json_2018-04.zip"
HEADERS = {"User-Agent": "NutronicsPrototype/0.2 (etl)"}


def to_float_or_none(val) -> float | None:
    if val is None or val == "" or val == "-":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def infer_preparation_state(name: str, source: str = "", calories_kcal: float | None = None) -> str:
    nl = (name or "").lower()
    # Ignore 'nonfat dry milk' / 'dry milk' when used as a minor recipe ingredient
    nl_no_dry_milk = re.sub(r"\b(?:nonfat\s+)?dry\s+milk(?:\s+added)?\b", "", nl)
    if re.search(r"\b(dry|dry mix|powder|dried|flakes|atta|dehydrated)\b", nl_no_dry_milk) and "dry roasted" not in nl_no_dry_milk:
        return "dry"
    if re.search(r"\b(raw|uncooked)\b", nl) or nl.endswith(", raw"):
        return "raw"
    if re.search(r"\b(roti|chapati|paratha|naan|kulcha|puri|poori|bhatura|thepla|bhakri|bread|flatbread)\b", nl):
        return "prepared_dish"
    if re.search(r"\b(flour|mix)\b", nl) and not re.search(r"\b(mix veg|chole bhature|saffola masala oats)\b", nl):
        return "dry"
    if re.search(r"\b(cooked|boiled|steamed|roasted|baked|fried|grilled|sauteed)\b", nl):
        return "cooked"
    if "anna-data" in source.lower():
        return "raw"

    # Restricted >250 kcal dry-legume/grain rule: only when name implies raw/dry legume, grain, or pulse
    # and NOT a cooked/prepared dish, bread, snack, sweet, oil, or canned item.
    raw_dry_legume_grain_re = re.compile(
        r"\b(beans?|rajma|chana|lentils?|chickpeas?|gram|rice|wheat|oats|millet|ragi|bajra|jowar|quinoa|barley|maize|moong|masoor|toor|urad|peas?|pulses?|soybeans?)\b",
        re.I,
    )
    cooked_or_prepared_re = re.compile(
        r"\b(curry|masala|makhani|tadka|fry|biryani|pulao|khichdi|sabzi|korma|soup|canned|salad|bread|roti|chapati|paratha|naan|kulcha|puri|bhatura|dosa|idli|poha|upma|biscuit|cookie|cake|cracker|cereal|granola|chips|snacks?|bar|pasta|noodle|halwa|ladoo|barfi|peda|gulab|samosa|pakora|puff|pastry|muffin|pancake|waffle|tortilla|pizza|burger|oil|butter|margarine|mayo|peanut butter|chutney|pickle|sauce)\b",
        re.I,
    )
    if (
        calories_kcal is not None
        and 250.0 < calories_kcal <= 450.0
        and raw_dry_legume_grain_re.search(nl)
        and not cooked_or_prepared_re.search(nl)
    ):
        return "dry"
    return "prepared_dish"


def infer_is_plain_ingredient(name: str, source: str = "") -> int:
    nl = (name or "").lower().strip()
    sl = (source or "").lower()
    if "anna-data" in sl:
        return 1
    non_plain_re = re.compile(
        r"\b(curry|masala|makhani|tadka|fry|biryani|pulao|khichdi|sabzi|korma|soup|salad|bread|bagels?|roti|chapati|paratha|naan|kulcha|puri|bhatura|dosa|idli|poha|upma|biscuit|cookie|cake|cracker|cereal|granola|chips|snacks?|bar|pasta|noodle|halwa|ladoo|barfi|peda|gulab|samosa|pakora|puff|pastry|muffin|pancake|waffle|tortilla|pizza|burger|margarine|mayo|mayonnaise|shortening|dressing|chutney|pickle|pickled|sauce|jam|jelly|juice|babyfood|fast foods|restaurant|mcdonald|burger king|taco bell|subway|candies|candy|chocolate|ice cream|yogurt|omelette)\b",
        re.I,
    )
    if non_plain_re.search(nl):
        return 0
    if "usda" in sl:
        # Plain USDA single-item entries (Spices, Nuts, Oil, Herbs, Seeds, Sugars, or raw/cooked/fresh/ground)
        if (
            re.match(r"^(spices|nuts|oil|oils|herbs|seeds|sugars),", nl)
            or re.search(r",\s*(raw|cooked|boiled|steamed|roasted|fluid|dry|dried|fresh|ground|whole|shelled|peeled|prepared)\b", nl)
            or "cottage cheese" in nl
            or "," not in nl
        ):
            return 1
        return 0
    if "indian-food-nutrition-5k" in sl:
        # Short single-ingredient names (<= 3 words) without dish/recipe modifiers
        words = [w for w in re.split(r"[\s,/()]+", nl) if w]
        if 1 <= len(words) <= 3:
            return 1
    return 0


def upsert_food(conn: sqlite3.Connection, row: dict) -> None:
    row = dict(row)
    row.setdefault(
        "preparation_state",
        infer_preparation_state(row.get("name", ""), row.get("source", ""), row.get("calories_kcal")),
    )
    row.setdefault("is_plain_ingredient", infer_is_plain_ingredient(row.get("name", ""), row.get("source", "")))
    row.setdefault("provenance", "other")
    row.setdefault("license_note", None)
    row.setdefault("data_quality_flag", None)
    conn.execute(
        """
        INSERT OR REPLACE INTO foods (
            food_id, source, license, region, name, aliases_json, diet_type,
            preparation_state, is_plain_ingredient, provenance, license_note, data_quality_flag,
            serving_label, serving_g, calories_kcal, protein_g, carbs_g, fat_g,
            fiber_g, sugar_g, sodium_mg, potassium_mg, phosphorus_mg,
            ingredients_json, allergens_json, traces_json, allergen_status, raw_meta_json
        ) VALUES (
            :food_id, :source, :license, :region, :name, :aliases_json, :diet_type,
            :preparation_state, :is_plain_ingredient, :provenance, :license_note, :data_quality_flag,
            :serving_label, :serving_g, :calories_kcal, :protein_g, :carbs_g, :fat_g,
            :fiber_g, :sugar_g, :sodium_mg, :potassium_mg, :phosphorus_mg,
            :ingredients_json, :allergens_json, :traces_json, :allergen_status, :raw_meta_json
        )
        """,
        row,
    )
    aliases_text = " ".join(json.loads(row["aliases_json"]))
    ingredients_text = " ".join(json.loads(row["ingredients_json"]))
    conn.execute("DELETE FROM foods_fts WHERE food_id = ?", (row["food_id"],))
    conn.execute(
        "INSERT INTO foods_fts (food_id, name, aliases_text, ingredients_text) VALUES (?, ?, ?, ?)",
        (row["food_id"], row["name"], aliases_text, ingredients_text),
    )


def ingest_indian_5k(conn: sqlite3.Connection) -> int:
    ds = load_dataset("thebarbellcrew/indian-food-nutrition-5k", split="train")
    count = 0
    for r in ds:
        name = (r.get("name") or "").strip()
        if not name:
            continue
        aliases = []
        if r.get("hindiName"):
            aliases.append(str(r["hindiName"]))
        if isinstance(r.get("aliases"), list):
            aliases.extend(str(a) for a in r["aliases"] if a)
        servings = r.get("servings") or []
        s_label = servings[0].get("label") if servings and isinstance(servings[0], dict) else "100 g"
        s_g = to_float_or_none(servings[0].get("amount")) if servings and isinstance(servings[0], dict) else 100.0
        upsert_food(
            conn,
            {
                "food_id": f"in5k:{r.get('id', count)}",
                "source": "thebarbellcrew/indian-food-nutrition-5k",
                "license": "MIT",
                "region": "IN",
                "name": name,
                "aliases_json": json.dumps(list(dict.fromkeys(aliases))),
                "diet_type": r.get("diet"),
                "serving_label": s_label,
                "serving_g": s_g,
                "calories_kcal": to_float_or_none(r.get("calories")),
                "protein_g": to_float_or_none(r.get("protein")),
                "carbs_g": to_float_or_none(r.get("carbs")),
                "fat_g": to_float_or_none(r.get("fat")),
                "fiber_g": to_float_or_none(r.get("fiber")),
                "sugar_g": None,
                "sodium_mg": None,
                "potassium_mg": None,
                "phosphorus_mg": None,
                "ingredients_json": "[]",
                "allergens_json": "[]",
                "traces_json": "[]",
                "allergen_status": "unverified",
                "raw_meta_json": json.dumps({"category": r.get("category")}),
            },
        )
        count += 1
    return count


def ingest_shivam_indian(conn: sqlite3.Connection) -> int:
    ds = load_dataset("ShivamVerma011999/indian-food-nutrition", "full", split="train")
    count = 0
    for r in ds:
        dish = (r.get("dish") or "").strip()
        if not dish:
            continue
        prep = r.get("preparation") or "standard"
        upsert_food(
            conn,
            {
                "food_id": f"shivam:{r.get('slug', count)}:{prep}",
                "source": "ShivamVerma011999/indian-food-nutrition",
                "license": "CC-BY-4.0",
                "region": "IN",
                "name": f"{dish} ({prep})",
                "aliases_json": json.dumps([dish]),
                "diet_type": None,
                "serving_label": r.get("serving"),
                "serving_g": to_float_or_none(r.get("serving_g")),
                "calories_kcal": to_float_or_none(r.get("kcal_per_100g")),
                "protein_g": to_float_or_none(r.get("protein_g_per_100g")),
                "carbs_g": to_float_or_none(r.get("carbs_g_per_100g")),
                "fat_g": to_float_or_none(r.get("fat_g_per_100g")),
                "fiber_g": None,
                "sugar_g": None,
                "sodium_mg": None,
                "potassium_mg": None,
                "phosphorus_mg": None,
                "ingredients_json": "[]",
                "allergens_json": "[]",
                "traces_json": "[]",
                "allergen_status": "unverified",
                "raw_meta_json": json.dumps({"confidence": r.get("confidence"), "fdc_ids": r.get("fdc_ids")}),
            },
        )
        count += 1
    return count


def ingest_anna_data(conn: sqlite3.Connection) -> int:
    ds = load_dataset("nandhar/Anna-Data-Indian-Culinary-Dataset", split="train")
    count = 0
    for r in ds:
        name = (r.get("name_en") or "").strip()
        if not name:
            continue
        aliases = []
        names_obj = r.get("names") or {}
        if isinstance(names_obj, dict):
            for lang_obj in names_obj.values():
                if isinstance(lang_obj, dict):
                    for key in ("script", "tr"):
                        if lang_obj.get(key):
                            aliases.append(str(lang_obj[key]))
        nut = r.get("nutrition_100g") or {}
        attrs = r.get("attributes") or {}
        upsert_food(
            conn,
            {
                "food_id": f"anna:{r.get('id', count)}",
                "source": "nandhar/Anna-Data-Indian-Culinary-Dataset",
                "license": "CC-BY-4.0",
                "region": "IN",
                "name": name,
                "aliases_json": json.dumps(list(dict.fromkeys(aliases))),
                "diet_type": attrs.get("dietary_type"),
                "serving_label": "100 g",
                "serving_g": 100.0,
                "calories_kcal": to_float_or_none(nut.get("calories")),
                "protein_g": to_float_or_none(nut.get("protein")),
                "carbs_g": to_float_or_none(nut.get("carbs")),
                "fat_g": to_float_or_none(nut.get("fat")),
                "fiber_g": to_float_or_none(nut.get("fiber")),
                "sugar_g": None,
                "sodium_mg": None,
                "potassium_mg": None,
                "phosphorus_mg": None,
                "ingredients_json": "[]",
                "allergens_json": "[]",
                "traces_json": "[]",
                "allergen_status": "unverified",
                "raw_meta_json": json.dumps({"botanical": r.get("botanical")}),
            },
        )
        count += 1
    return count


def _extract_off_name(product_name_field) -> str:
    if isinstance(product_name_field, str):
        return product_name_field.strip()
    if isinstance(product_name_field, list):
        for lang_pref in ("en", "main"):
            for item in product_name_field:
                if isinstance(item, dict) and item.get("lang") == lang_pref and item.get("text"):
                    return str(item["text"]).strip()
        for item in product_name_field:
            if isinstance(item, dict) and item.get("text"):
                return str(item["text"]).strip()
    return ""


def _extract_off_nutriments(nutriments_list) -> dict[str, float | None]:
    vals: dict[str, float | None] = {}
    if not isinstance(nutriments_list, list):
        return vals
    for item in nutriments_list:
        if isinstance(item, dict) and item.get("name"):
            vals[item["name"]] = to_float_or_none(item.get("100g"))
    return vals


def ingest_openfoodfacts_parquet(
    conn: sqlite3.Connection,
    max_india_rows: int = 300,
    min_completeness: float = 0.6,
    max_scan_rows: int = 120000,
) -> dict:
    """Stream openfoodfacts/product-database Parquet with column projection, filtering to en:india."""
    needed_cols = [
        "code",
        "product_name",
        "brands",
        "countries_tags",
        "completeness",
        "allergens_tags",
        "traces_tags",
        "ingredients_tags",
        "nutriments",
        "serving_quantity",
    ]
    ds = load_dataset(
        "openfoodfacts/product-database",
        split="food",
        streaming=True,
        columns=needed_cols,
    )
    scanned = 0
    matched = 0
    for r in ds:
        scanned += 1
        if scanned > max_scan_rows or matched >= max_india_rows:
            break
        countries = r.get("countries_tags") or []
        comp = to_float_or_none(r.get("completeness")) or 0.0
        if "en:india" not in countries or comp < min_completeness:
            continue
        name = _extract_off_name(r.get("product_name"))
        code = str(r.get("code") or "").strip()
        if not name or not code:
            continue

        nut = _extract_off_nutriments(r.get("nutriments"))
        allergens = [a.replace("en:", "") for a in (r.get("allergens_tags") or [])]
        traces = [t.replace("en:", "") for t in (r.get("traces_tags") or [])]
        ing_tags = [i.replace("en:", "").replace("-", " ") for i in (r.get("ingredients_tags") or [])]
        allergen_status = "verified" if (allergens or ing_tags) else "unverified"
        sodium_g = nut.get("sodium")

        upsert_food(
            conn,
            {
                "food_id": f"off:{code}",
                "source": "openfoodfacts/product-database (IN Parquet)",
                "license": "ODbL-1.0",
                "region": "IN",
                "name": name,
                "aliases_json": json.dumps([r["brands"]] if r.get("brands") else []),
                "diet_type": None,
                "serving_label": "100 g",
                "serving_g": to_float_or_none(r.get("serving_quantity")) or 100.0,
                "calories_kcal": nut.get("energy-kcal"),
                "protein_g": nut.get("proteins"),
                "carbs_g": nut.get("carbohydrates"),
                "fat_g": nut.get("fat"),
                "fiber_g": nut.get("fiber"),
                "sugar_g": nut.get("sugars"),
                "sodium_mg": round(sodium_g * 1000.0, 2) if sodium_g is not None else None,
                "potassium_mg": None,
                "phosphorus_mg": None,
                "ingredients_json": json.dumps(ing_tags),
                "allergens_json": json.dumps(allergens),
                "traces_json": json.dumps(traces),
                "allergen_status": allergen_status,
                "raw_meta_json": json.dumps({"barcode": code, "completeness": comp}),
            },
        )
        matched += 1
    return {"scanned": scanned, "matched": matched}


def _download_and_extract_json(url: str, dest_name: str) -> list[dict]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    zip_path = RAW_DIR / dest_name
    if not zip_path.exists():
        with requests.get(url, headers=HEADERS, stream=True, timeout=60) as r:
            r.raise_for_status()
            with open(zip_path, "wb") as f:
                for chunk in r.iter_content(chunk_size=1024 * 256):
                    f.write(chunk)
    with zipfile.ZipFile(zip_path, "r") as zf:
        json_names = [n for n in zf.namelist() if n.lower().endswith(".json")]
        with zf.open(json_names[0]) as jf:
            payload = json.load(jf)
    if isinstance(payload, dict):
        for val in payload.values():
            if isinstance(val, list):
                return val
    return payload if isinstance(payload, list) else []


def _ingest_usda_records(conn: sqlite3.Connection, foods: list[dict], tag: str) -> int:
    nutrient_map = {
        "Energy": "calories_kcal",
        "Energy (Atwater General Factors)": "calories_kcal",
        "Energy (Atwater Specific Factors)": "calories_kcal",
        "Protein": "protein_g",
        "Carbohydrate, by difference": "carbs_g",
        "Total lipid (fat)": "fat_g",
        "Fiber, total dietary": "fiber_g",
        "Total Sugars": "sugar_g",
        "Sugars, total including NLEA": "sugar_g",
        "Sodium, Na": "sodium_mg",
        "Potassium, K": "potassium_mg",
        "Phosphorus, P": "phosphorus_mg",
    }
    count = 0
    for f in foods:
        fdc_id = f.get("fdcId")
        desc = (f.get("description") or "").strip()
        if not fdc_id or not desc:
            continue
        vals = {col: None for col in set(nutrient_map.values())}
        for fn in f.get("foodNutrients", []):
            nut_meta = fn.get("nutrient") or fn
            n_name = nut_meta.get("name")
            unit = nut_meta.get("unitName")
            col = nutrient_map.get(n_name)
            if not col or vals[col] is not None:
                continue
            if col == "calories_kcal" and str(unit).lower() != "kcal":
                continue
            vals[col] = to_float_or_none(fn.get("amount"))
        upsert_food(
            conn,
            {
                "food_id": f"usda:{fdc_id}",
                "source": f"USDA FoodData Central ({tag})",
                "license": "CC0-1.0",
                "region": "US",
                "name": desc,
                "aliases_json": "[]",
                "diet_type": None,
                "serving_label": "100 g",
                "serving_g": 100.0,
                **vals,
                "ingredients_json": "[]",
                "allergens_json": "[]",
                "traces_json": "[]",
                "allergen_status": "unverified",
                "raw_meta_json": json.dumps({"dataType": f.get("dataType") or tag}),
            },
        )
        count += 1
    return count


def ingest_usda_bulk(conn: sqlite3.Connection) -> dict:
    foundation_foods = _download_and_extract_json(USDA_FOUNDATION_ZIP, "usda_foundation.zip")
    sr_foods = _download_and_extract_json(USDA_SR_LEGACY_ZIP, "usda_sr_legacy.zip")
    f_count = _ingest_usda_records(conn, foundation_foods, "Foundation")
    sr_count = _ingest_usda_records(conn, sr_foods, "SR Legacy")
    return {"foundation": f_count, "sr_legacy": sr_count}


def write_attribution_file(conn: sqlite3.Connection, out_path: Path) -> None:
    rows = conn.execute(
        "SELECT source, license, COUNT(*) AS row_count FROM foods GROUP BY source, license ORDER BY row_count DESC"
    ).fetchall()
    lines = [
        "# Data Source & License Attribution",
        "",
        "Generated automatically from per-row `source` and `license` fields in `nutrition.sqlite`.",
        "",
        "| Source | License | Rows |",
        "| :--- | :--- | ---: |",
    ]
    for r in rows:
        lines.append(f"| {r['source']} | {r['license']} | {r['row_count']} |")
    lines.extend(
        [
            "",
            "> **Note:** `dongx1997/NutriBench` (`CC-BY-NC-SA-4.0`) is strictly excluded from `nutrition.sqlite` and used for evaluation only.",
        ]
    )
    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def apply_data_quality_flags(conn: sqlite3.Connection, ifct_db_path: str | None) -> list[dict]:
    """Flag like-for-like Indian 5K rows deviating >25% ONLY against strong refs (USDA or lab IFCT2017).

    Never uses weak IFCT_RECIPE_ESTIMATE references to set data_quality_flag.
    """
    strong_checks = [
        ("in5k:buttermilk", "usda", "usda:170874"),
        ("in5k:paneer-fresh", "ifct", "IFCT-L003"),
        ("in5k:curd-yogurt", "usda", "usda:171284"),
        ("in5k:white-rice", "usda", "usda:168935"),
        ("in5k:chapati", "usda", "usda:171844"),
    ]
    # Clear any prior flags first so weak-reference flags are reverted cleanly
    conn.execute("UPDATE foods SET data_quality_flag = NULL")

    ifct_db = None
    if ifct_db_path and Path(ifct_db_path).exists():
        ifct_db = sqlite3.connect(f"file:{ifct_db_path}?mode=ro", uri=True)
        ifct_db.row_factory = sqlite3.Row

    flagged_rows: list[dict] = []
    try:
        for fid, rtype, rid in strong_checks:
            row = conn.execute("SELECT food_id, name, calories_kcal FROM foods WHERE food_id = ?", (fid,)).fetchone()
            if not row or row["calories_kcal"] is None:
                continue
            ref_kcal = None
            if rtype == "usda":
                r = conn.execute("SELECT calories_kcal FROM foods WHERE food_id = ?", (rid,)).fetchone()
                if r and r["calories_kcal"] is not None:
                    ref_kcal = float(r["calories_kcal"])
            elif rtype == "ifct" and ifct_db is not None:
                r = ifct_db.execute("SELECT servingSize, calories, source FROM foods WHERE id = ?", (rid,)).fetchone()
                # Strictly require lab-measured IFCT2017, never IFCT_RECIPE_ESTIMATE
                if r and r["calories"] is not None and r["source"] == "IFCT2017":
                    m = re.search(r"(\d+(?:\.\d+)?)\s*g\b", r["servingSize"] or "", re.I)
                    g = float(m.group(1)) if m else 100.0
                    ref_kcal = round(float(r["calories"]) * (100.0 / g), 1)
            if ref_kcal:
                dev = round(((float(row["calories_kcal"]) - ref_kcal) / ref_kcal) * 100.0, 1)
                if abs(dev) > 25.0:
                    conn.execute("UPDATE foods SET data_quality_flag = 'DEVIATION_GT_25PCT' WHERE food_id = ?", (fid,))
                    flagged_rows.append({
                        "food_id": fid,
                        "name": row["name"],
                        "db_kcal_100g": row["calories_kcal"],
                        "ref_kcal_100g": ref_kcal,
                        "deviation_pct": dev,
                        "data_quality_flag": "DEVIATION_GT_25PCT",
                    })
    finally:
        if ifct_db:
            ifct_db.close()

    # Flag non-dal items in category='dal' and fast-food burgers in category='dairy'
    cat_rows = conn.execute(
        "SELECT food_id, name, calories_kcal, raw_meta_json FROM foods WHERE source = 'thebarbellcrew/indian-food-nutrition-5k'"
    ).fetchall()
    non_dal_re = re.compile(
        r"\b(soybean oil|vegetable oil|lecithin oil|salad or cooking|shortening|margarine|mayonnaise|lard|tallow|salad dressing|potato chips|burrito)\b",
        re.I,
    )
    non_dairy_re = re.compile(r"\b(cheeseburger|quarter pounder|hamburger|fast foods)\b", re.I)
    for dr in cat_rows:
        cat = (json.loads(dr["raw_meta_json"] or "{}").get("category") or "").lower()
        name = dr["name"] or ""
        if (cat == "dal" and non_dal_re.search(name)) or (cat == "dairy" and non_dairy_re.search(name)):
            conn.execute("UPDATE foods SET data_quality_flag = 'SOURCE_CATEGORY_MISLABELED' WHERE food_id = ?", (dr["food_id"],))
            flagged_rows.append({
                "food_id": dr["food_id"],
                "name": name,
                "category": cat,
                "db_kcal_100g": dr["calories_kcal"],
                "data_quality_flag": "SOURCE_CATEGORY_MISLABELED",
            })

    return flagged_rows


def _norm_tokens_key(name: str) -> str:
    tokens = sorted(re.findall(r"[a-z0-9]+", (name or "").lower()))
    return " ".join(tokens)


def deduplicate_and_set_provenance(conn: sqlite3.Connection) -> dict:
    """Keep USDA SR Legacy over indian-5k USDA copies, preserve custom Indian serving sizes, and set provenance."""
    import random

    usda_rows = conn.execute(
        "SELECT food_id, name, calories_kcal, serving_label, serving_g FROM foods WHERE source = 'USDA FoodData Central (SR Legacy)'"
    ).fetchall()
    usda_by_fdc = {r["food_id"].split(":", 1)[1]: dict(r) for r in usda_rows if ":" in r["food_id"]}
    usda_by_norm: dict[str, list[dict]] = {}
    for r in usda_rows:
        if r["calories_kcal"] is not None:
            usda_by_norm.setdefault(_norm_tokens_key(r["name"]), []).append(dict(r))

    in5k_rows = conn.execute(
        "SELECT food_id, name, calories_kcal, serving_label, serving_g FROM foods WHERE source = 'thebarbellcrew/indian-food-nutrition-5k'"
    ).fetchall()
    removed_records = []
    name_kcal_only_removed = []
    servings_carried_over = []

    for r in in5k_rows:
        fid = r["food_id"]
        m = re.search(r"-(\d{6})$", fid)
        matched_usda = None
        rule = None
        if m and m.group(1) in usda_by_fdc:
            matched_usda = usda_by_fdc[m.group(1)]
            rule = "fdc_id"
        elif r["calories_kcal"] is not None:
            nk = _norm_tokens_key(r["name"])
            kcal = float(r["calories_kcal"])
            for ur in usda_by_norm.get(nk, []):
                if abs(kcal - float(ur["calories_kcal"])) <= 1.0:
                    matched_usda = ur
                    rule = "name_plus_kcal"
                    break
        if matched_usda:
            # Preserve non-100g Indian serving sizes if the kept USDA row only has default 100 g
            in5k_slabel = (r["serving_label"] or "").strip()
            in5k_sg = r["serving_g"]
            if in5k_sg is not None and (abs(float(in5k_sg) - 100.0) > 1e-6 or (in5k_slabel and in5k_slabel.lower() != "100 g")):
                if matched_usda["serving_g"] is None or abs(float(matched_usda["serving_g"]) - 100.0) < 1e-6:
                    conn.execute(
                        "UPDATE foods SET serving_label = ?, serving_g = ? WHERE food_id = ?",
                        (in5k_slabel or matched_usda["serving_label"], in5k_sg, matched_usda["food_id"]),
                    )
                    servings_carried_over.append({
                        "from_in5k_id": fid,
                        "to_usda_id": matched_usda["food_id"],
                        "serving_label": in5k_slabel,
                        "serving_g": in5k_sg,
                    })
            rec = {
                "removed_id": fid,
                "removed_name": r["name"],
                "removed_kcal": r["calories_kcal"],
                "removed_serving": f"{in5k_slabel} ({in5k_sg}g)",
                "replaced_by_id": matched_usda["food_id"],
                "replaced_by_name": matched_usda["name"],
                "replaced_by_kcal": matched_usda["calories_kcal"],
                "rule": rule,
            }
            removed_records.append(rec)
            if rule == "name_plus_kcal":
                name_kcal_only_removed.append(rec)

    for rec in removed_records:
        conn.execute("DELETE FROM foods WHERE food_id = ?", (rec["removed_id"],))
        conn.execute("DELETE FROM foods_fts WHERE food_id = ?", (rec["removed_id"],))

    conn.execute(
        """
        UPDATE foods SET provenance = CASE
            WHEN food_id LIKE 'est:%' THEN 'estimate'
            WHEN source IN (
                'thebarbellcrew/indian-food-nutrition-5k',
                'ShivamVerma011999/indian-food-nutrition',
                'nandhar/Anna-Data-Indian-Culinary-Dataset'
            ) THEN 'indian_original'
            WHEN source LIKE 'IFCT%' THEN 'ifct'
            ELSE 'other'
        END
        """
    )
    counts = {
        r["provenance"]: r["cnt"]
        for r in conn.execute("SELECT provenance, COUNT(*) AS cnt FROM foods GROUP BY provenance").fetchall()
    }
    rng = random.Random(42)
    sample_30 = rng.sample(removed_records, min(30, len(removed_records)))
    return {
        "dedup_removed_usda_copies": len(removed_records),
        "servings_carried_over_count": len(servings_carried_over),
        "servings_carried_over": servings_carried_over[:20],
        "name_plus_kcal_only_count": len(name_kcal_only_removed),
        "name_plus_kcal_only_removed": name_kcal_only_removed,
        "sample_30_removed": sample_30,
        "indian_original_count": counts.get("indian_original", 0),
        "provenance_counts": counts,
    }


def ingest_ifct_2017(conn: sqlite3.Connection, ifct_db_path: str | None) -> int:
    """Ingest verified IFCT2017 rows from main app SQLite (read-only) with provenance='ifct'."""
    if not ifct_db_path or not Path(ifct_db_path).exists():
        return 0
    ifct_conn = sqlite3.connect(f"file:{ifct_db_path}?mode=ro", uri=True)
    ifct_conn.row_factory = sqlite3.Row
    count = 0
    try:
        rows = ifct_conn.execute(
            "SELECT id, name, category, servingSize, calories, proteinG, carbsG, fatG, fiberG, sodiumMg, sugarG, potassiumMg, phosphorusMg, source, preparationState FROM foods WHERE source = 'IFCT2017'"
        ).fetchall()
        for r in rows:
            m = re.search(r"(\d+(?:\.\d+)?)\s*g\b", r["servingSize"] or "", re.I)
            g = float(m.group(1)) if m else 100.0
            factor = 100.0 / g if g > 0 else 1.0

            def sc(val):
                v = to_float_or_none(val)
                return round(v * factor, 2) if v is not None else None

            raw_prep = (r["preparationState"] or "").lower()
            if raw_prep == "raw":
                prep = "raw"
            elif raw_prep == "dried":
                prep = "dry"
            elif raw_prep == "processed":
                prep = "prepared_dish"
            else:
                prep = infer_preparation_state(r["name"], "IFCT2017", sc(r["calories"]))

            upsert_food(
                conn,
                {
                    "food_id": f"ifct:{r['id']}",
                    "source": "IFCT2017 (ICMR-NIN / ifct2017)",
                    "license": "AGPL-3.0-or-later",
                    "region": "IN",
                    "name": r["name"],
                    "aliases_json": "[]",
                    "diet_type": None,
                    "preparation_state": prep,
                    "is_plain_ingredient": 1,
                    "provenance": "ifct",
                    "license_note": "AGPL-3.0-or-later (ifct2017 npm v2.1.2; underlying data: ICMR-NIN Indian Food Composition Tables 2017)",
                    "serving_label": "100 g",
                    "serving_g": 100.0,
                    "calories_kcal": sc(r["calories"]),
                    "protein_g": sc(r["proteinG"]),
                    "carbs_g": sc(r["carbsG"]),
                    "fat_g": sc(r["fatG"]),
                    "fiber_g": sc(r["fiberG"]),
                    "sugar_g": sc(r["sugarG"]),
                    "sodium_mg": sc(r["sodiumMg"]),
                    "potassium_mg": sc(r["potassiumMg"]),
                    "phosphorus_mg": sc(r["phosphorusMg"]),
                    "ingredients_json": "[]",
                    "allergens_json": "[]",
                    "traces_json": "[]",
                    "allergen_status": "unverified",
                    "raw_meta_json": json.dumps({"category": r["category"], "ifct_id": r["id"]}),
                },
            )
            count += 1
    finally:
        ifct_conn.close()
    return count


def ingest_dish_estimates(conn: sqlite3.Connection) -> int:
    """Ingest top 20 cooked Indian dishes as provenance='estimate' rows using IFCT2017 recipes."""
    from verify_dishes import DISH_RECIPES

    nut_cols = [
        "calories_kcal", "protein_g", "carbs_g", "fat_g",
        "fiber_g", "sugar_g", "sodium_mg", "potassium_mg", "phosphorus_mg",
    ]
    count = 0
    for dish, recipe in DISH_RECIPES.items():
        totals = {c: 0.0 for c in nut_cols}
        has_any = {c: False for c in nut_cols}
        ing_names = []
        assumptions = []
        for fid, grams in recipe:
            row = conn.execute("SELECT * FROM foods WHERE food_id = ?", (fid,)).fetchone()
            if not row:
                continue
            ing_names.append(row["name"])
            assumptions.append(f"{grams}g {row['name']}")
            factor = grams / 100.0
            for c in nut_cols:
                if row[c] is not None:
                    totals[c] += float(row[c]) * factor
                    has_any[c] = True
        if not ing_names:
            continue
        display_name = "Moong Dal Khichdi" if dish == "Khichdi" else f"{dish} (IFCT Estimate)"
        slug = re.sub(r"[^a-z0-9]+", "-", dish.lower()).strip("-")
        upsert_food(
            conn,
            {
                "food_id": f"est:{slug}",
                "source": "IFCT2017 Recipe Estimate (prototype)",
                "license": "AGPL-3.0-or-later",
                "license_note": "Derived estimate from IFCT2017 ingredients (not a lab-measured composite value).",
                "region": "IN",
                "name": display_name,
                "aliases_json": json.dumps([dish] if dish == "Khichdi" else []),
                "diet_type": None,
                "preparation_state": "cooked",
                "is_plain_ingredient": 0,
                "provenance": "estimate",
                "serving_label": "100 g",
                "serving_g": 100.0,
                **{c: (round(totals[c], 2) if has_any[c] else None) for c in nut_cols},
                "ingredients_json": json.dumps(ing_names),
                "allergens_json": "[]",
                "traces_json": "[]",
                "allergen_status": "unverified",
                "raw_meta_json": json.dumps({"recipe_per_100g": assumptions}),
            },
        )
        count += 1
    return count


def run_etl(
    db_path: str,
    off_limit: int = 300,
    off_scan_limit: int = 120000,
    skip_off: bool = False,
    ifct_db_path: str | None = "../server/data/nutronics.sqlite",
    exclude_ifct: bool = False,
) -> dict:
    conn = init_db(db_path)
    summary: dict = {}
    summary["indian_5k"] = ingest_indian_5k(conn)
    summary["shivam_indian"] = ingest_shivam_indian(conn)
    summary["anna_data"] = ingest_anna_data(conn)
    summary["usda_bulk"] = ingest_usda_bulk(conn)
    if exclude_ifct:
        summary["ifct_2017"] = 0
        summary["ifct_estimates"] = 0
        summary["ifct_excluded"] = True
    else:
        summary["ifct_2017"] = ingest_ifct_2017(conn, ifct_db_path)
        summary["ifct_estimates"] = ingest_dish_estimates(conn)
        summary["ifct_excluded"] = False
    if not skip_off:
        summary["openfoodfacts_parquet"] = ingest_openfoodfacts_parquet(
            conn, max_india_rows=off_limit, max_scan_rows=off_scan_limit
        )
    summary["deduplication"] = deduplicate_and_set_provenance(conn)
    summary["data_quality_flagged_rows"] = apply_data_quality_flags(conn, ifct_db_path)
    conn.commit()
    write_attribution_file(conn, Path(__file__).resolve().parent / "ATTRIBUTION.md")
    total = conn.execute("SELECT COUNT(*) FROM foods").fetchone()[0]
    summary["total_foods"] = total
    conn.close()
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    parser.add_argument("--off-limit", type=int, default=300)
    parser.add_argument("--off-scan-limit", type=int, default=120000)
    parser.add_argument("--skip-off", action="store_true")
    parser.add_argument("--exclude-ifct", action="store_true")
    parser.add_argument("--ifct-db", default="../server/data/nutronics.sqlite")
    args = parser.parse_args()
    print(json.dumps(run_etl(args.db, args.off_limit, args.off_scan_limit, args.skip_off, args.ifct_db, args.exclude_ifct), indent=2))
