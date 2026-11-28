"""Deterministic nutrition lookup and portion math tools."""

from __future__ import annotations

import json
import re
import sqlite3
from pathlib import Path

NUTRIENT_COLUMNS = [
    "calories_kcal",
    "protein_g",
    "carbs_g",
    "fat_g",
    "fiber_g",
    "sugar_g",
    "sodium_mg",
    "potassium_mg",
    "phosphorus_mg",
]

# Compound dish/carrier tokens that should not beat a plain ingredient when not requested
COMPOUND_CARRIER_RE = re.compile(
    r"\b(pancakes?|bread|naan|roti|paratha|dal|sambar|kootu|rasam|chutney|salad|seeds|curry|soup|pie|cake|chips|burrito|sandwich|cookies?|crackers?|muffins?|juice|oil|flour|powder|jam|pickle)\b",
    re.I,
)
PLAIN_PRODUCE_DAIRY_RE = re.compile(
    r"^(potato|potatoes|pumpkin|spinach|tomato|tomatoes|guava|guavas|papaya|papayas|orange|oranges|garlic|ginger|beetroot|beets|radish|radishes|carrot|carrots|onion|onions|cauliflower|cabbage|brinjal|eggplant|buttermilk|milk|apple|banana|mango|pineapple|pomegranate|sweet potato|coriander|snake gourd|ash gourd|ridge gourd|bottle gourd|bitter gourd)\b",
    re.I,
)


def _connect(db_path: str | Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    return conn


def _rank_candidate(cand: dict, query: str) -> tuple:
    """Rank candidates: exclude mislabeled, prefer plain ingredients for bare queries and cooked dishes for dish queries."""
    ql = query.lower().strip()
    name = (cand.get("name") or "").strip()
    nl = name.lower()
    slash_parts = [p.strip() for p in nl.split("/") if p.strip()]
    aliases = [str(a).lower().strip() for a in json.loads(cand.get("aliases_json") or "[]")]

    if nl == ql or ql in slash_parts:
        tier = 0
    elif nl.startswith(ql + " ") or nl.startswith(ql + "(") or nl.startswith(ql + "/") or nl.startswith(ql + ","):
        tier = 1
    elif re.search(rf"\b{re.escape(ql)}\b", nl):
        tier = 2
    elif ql in nl:
        tier = 3
    elif ql in aliases:
        tier = 4
    else:
        tier = 5

    # Check if query is a bare ingredient (e.g. "Potato", "Buttermilk", "Spinach")
    is_bare_ingredient_query = bool(PLAIN_PRODUCE_DAIRY_RE.match(ql)) and not COMPOUND_CARRIER_RE.search(ql)
    has_unrequested_compound = bool(COMPOUND_CARRIER_RE.search(nl)) and not bool(COMPOUND_CARRIER_RE.search(ql))
    compound_penalty = 1 if (is_bare_ingredient_query and has_unrequested_compound) else 0

    wants_raw_or_dry = bool(re.search(r"\b(raw|dry|powder|flour|mix)\b", ql))
    wants_canned = "canned" in ql
    prep = cand.get("preparation_state") or "prepared_dish"

    if is_bare_ingredient_query:
        # For bare produce/dairy queries, prefer plain cooked/raw USDA or Indian ingredient over dry/prepared snacks
        prep_penalty = 1 if prep == "dry" else 0
        # Slight preference for plain 'raw' or 'cooked' produce over composite dishes
        usda_plain_bonus = 0 if (re.search(r",\s*(raw|cooked|fluid)\b", nl) or tier == 0) else 1
    else:
        prep_penalty = 0 if (wants_raw_or_dry or prep in ("cooked", "prepared_dish")) else 1
        usda_plain_bonus = 0

    ingredient_penalty = 1 if (not wants_canned and re.search(r"\b(canned|frozen|unenriched|mature seeds)\b", nl)) else 0
    quality_penalty = 1 if cand.get("data_quality_flag") else 0
    region_pref = 0 if cand.get("region") == "IN" else 1
    return (
        compound_penalty,
        quality_penalty,
        prep_penalty,
        ingredient_penalty,
        usda_plain_bonus if is_bare_ingredient_query else 0,
        tier,
        len(nl),
        region_pref,
        nl,
    )


def search_foods(db_path: str | Path, query: str, limit: int = 5) -> dict:
    """Search canonical foods, excluding SOURCE_CATEGORY_MISLABELED rows."""
    q = (query or "").strip()
    if not q:
        return {"status": "NOT_FOUND", "candidates": []}

    conn = _connect(db_path)
    try:
        tokens = [t for t in "".join(c if c.isalnum() else " " for c in q).split() if len(t) >= 2]
        rows_by_id: dict[str, dict] = {}

        # Order by length(name) ASC so short plain names (USDA/Indian) are never truncated by LIMIT
        like_q = f"%{q}%"
        like_rows = conn.execute(
            """
            SELECT food_id, name, aliases_json, region, source, license, preparation_state, data_quality_flag,
                   serving_label, serving_g, calories_kcal, protein_g, carbs_g, fat_g, allergen_status
            FROM foods
            WHERE (lower(name) LIKE lower(?) OR lower(aliases_json) LIKE lower(?))
              AND COALESCE(data_quality_flag, '') != 'SOURCE_CATEGORY_MISLABELED'
            ORDER BY length(name) ASC
            LIMIT 250
            """,
            (like_q, like_q),
        ).fetchall()
        for r in like_rows:
            rows_by_id[r["food_id"]] = dict(r)

        if tokens:
            fts_expr = " AND ".join(f"{t}*" for t in tokens)
            try:
                fts_rows = conn.execute(
                    """
                    SELECT f.food_id, f.name, f.aliases_json, f.region, f.source, f.license,
                           f.preparation_state, f.data_quality_flag, f.serving_label, f.serving_g,
                           f.calories_kcal, f.protein_g, f.carbs_g, f.fat_g, f.allergen_status
                    FROM foods_fts fts
                    JOIN foods f ON f.food_id = fts.food_id
                    WHERE foods_fts MATCH ?
                      AND COALESCE(f.data_quality_flag, '') != 'SOURCE_CATEGORY_MISLABELED'
                    ORDER BY length(f.name) ASC
                    LIMIT 250
                    """,
                    (fts_expr,),
                ).fetchall()
                for r in fts_rows:
                    rows_by_id.setdefault(r["food_id"], dict(r))
            except sqlite3.OperationalError:
                pass

        # Also query singular stem for English plurals (e.g. Potato -> Potatoes, Tomato -> Tomatoes)
        if not rows_by_id or PLAIN_PRODUCE_DAIRY_RE.match(q.lower()):
            stem_rows = conn.execute(
                """
                SELECT food_id, name, aliases_json, region, source, license, preparation_state, data_quality_flag,
                       serving_label, serving_g, calories_kcal, protein_g, carbs_g, fat_g, allergen_status
                FROM foods
                WHERE lower(name) LIKE lower(?)
                  AND COALESCE(data_quality_flag, '') != 'SOURCE_CATEGORY_MISLABELED'
                ORDER BY length(name) ASC
                LIMIT 100
                """,
                (f"{q}%",),
            ).fetchall()
            for r in stem_rows:
                rows_by_id.setdefault(r["food_id"], dict(r))

        ranked = sorted(rows_by_id.values(), key=lambda c: _rank_candidate(c, q))[:limit]
        for c in ranked:
            c.pop("aliases_json", None)

        if not ranked:
            return {"status": "NOT_FOUND", "candidates": []}

        wants_raw_or_dry = bool(re.search(r"\b(raw|dry|powder|flour|mix)\b", q, re.I))
        top_prep = ranked[0].get("preparation_state")
        is_bare_ing = bool(PLAIN_PRODUCE_DAIRY_RE.match(q.lower())) and not COMPOUND_CARRIER_RE.search(q.lower())
        if top_prep in ("raw", "dry") and not wants_raw_or_dry and not is_bare_ing:
            return {
                "status": "RAW_OR_DRY_ONLY",
                "preparation_warning": f"Only a {top_prep} entry ('{ranked[0]['name']}') is available; cooked values differ.",
                "candidates": ranked,
            }

        exact = ranked[0]["name"].lower() == q.lower()
        status = "EXACT" if (exact or len(ranked) == 1) else "AMBIGUOUS"
        return {"status": status, "candidates": ranked}
    finally:
        conn.close()


def get_food_nutrition(db_path: str | Path, food_id: str, grams: float | None = None) -> dict | None:
    """Return grounded nutrition facts scaled deterministically to `grams` (or serving_g / 100g)."""
    conn = _connect(db_path)
    try:
        row = conn.execute("SELECT * FROM foods WHERE food_id = ?", (food_id,)).fetchone()
        if not row:
            return None
        r = dict(row)
        target_g = float(grams) if grams is not None else float(r["serving_g"] or 100.0)
        factor = target_g / 100.0
        scaled = {}
        for col in NUTRIENT_COLUMNS:
            val = r[col]
            scaled[col] = round(float(val) * factor, 2) if val is not None else None

        return {
            "food_id": r["food_id"],
            "name": r["name"],
            "source": r["source"],
            "license": r["license"],
            "region": r["region"],
            "preparation_state": r["preparation_state"],
            "data_quality_flag": r["data_quality_flag"],
            "grams": target_g,
            "serving_label": r["serving_label"],
            "nutrients": scaled,
            "ingredients": json.loads(r["ingredients_json"]),
            "allergens": json.loads(r["allergens_json"]),
            "traces": json.loads(r["traces_json"]),
            "allergen_status": r["allergen_status"],
        }
    finally:
        conn.close()
