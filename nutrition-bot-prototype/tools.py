"""Deterministic nutrition lookup and portion math tools using ETL-computed is_plain_ingredient."""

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


def _connect(db_path: str | Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    return conn


def _rank_candidate(cand: dict, query: str) -> tuple:
    """Rank candidates: exact name/slash-part first -> is_plain_ingredient -> prep_state -> shorter name.

    Does NOT demote rows solely for DEVIATION_GT_25PCT.
    """
    ql = query.lower().strip()
    name = (cand.get("name") or "").strip()
    nl = name.lower()
    slash_parts = [p.strip() for p in nl.split("/") if p.strip()]
    comma_head = nl.split(",")[0].strip()
    aliases = [str(a).lower().strip() for a in json.loads(cand.get("aliases_json") or "[]")]

    if nl == ql or ql in slash_parts:
        tier = 0
    elif comma_head == ql or comma_head == ql + "s" or comma_head == ql + "es":
        tier = 1
    elif nl.startswith(ql + " ") or nl.startswith(ql + "(") or nl.startswith(ql + "/") or nl.startswith(ql + ","):
        tier = 2
    elif re.search(rf"\b{re.escape(ql)}\b", nl):
        tier = 3
    elif ql in nl:
        tier = 4
    elif ql in aliases:
        tier = 5
    else:
        tier = 6

    wants_raw_or_dry = bool(re.search(r"\b(raw|dry|powder|flour|mix)\b", ql))
    wants_canned = "canned" in ql
    prep = cand.get("preparation_state") or "prepared_dish"
    is_plain = int(cand.get("is_plain_ingredient") or 0)

    # Exact match (tier 0) always wins; dry rows never outrank cooked/prepared/raw unless user asked for dry/raw
    dry_penalty = 1 if (prep == "dry" and not wants_raw_or_dry) else 0
    plain_pref = 0 if (is_plain == 1 and tier <= 3) else 1
    # For non-plain queries (e.g. Rajma, Chole, Dal), prefer cooked/prepared over raw/dry
    if is_plain == 1:
        prep_penalty = 1 if prep == "dry" else 0
    else:
        prep_penalty = 0 if (wants_raw_or_dry or prep in ("cooked", "prepared_dish")) else 1

    ingredient_penalty = 1 if (not wants_canned and re.search(r"\b(canned|frozen|unenriched|mature seeds)\b", nl)) else 0
    region_pref = 0 if cand.get("region") == "IN" else 1
    return (
        0 if tier == 0 else 1,
        dry_penalty,
        plain_pref if tier <= 3 else 1,
        tier,
        prep_penalty,
        ingredient_penalty,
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

        like_q = f"%{q}%"
        like_rows = conn.execute(
            """
            SELECT food_id, name, aliases_json, region, source, license, preparation_state,
                   is_plain_ingredient, data_quality_flag, serving_label, serving_g,
                   calories_kcal, protein_g, carbs_g, fat_g, allergen_status
            FROM foods
            WHERE (lower(name) LIKE lower(?) OR lower(aliases_json) LIKE lower(?))
              AND COALESCE(data_quality_flag, '') != 'SOURCE_CATEGORY_MISLABELED'
            ORDER BY is_plain_ingredient DESC, length(name) ASC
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
                           f.preparation_state, f.is_plain_ingredient, f.data_quality_flag,
                           f.serving_label, f.serving_g, f.calories_kcal, f.protein_g,
                           f.carbs_g, f.fat_g, f.allergen_status
                    FROM foods_fts fts
                    JOIN foods f ON f.food_id = fts.food_id
                    WHERE foods_fts MATCH ?
                      AND COALESCE(f.data_quality_flag, '') != 'SOURCE_CATEGORY_MISLABELED'
                    ORDER BY f.is_plain_ingredient DESC, length(f.name) ASC
                    LIMIT 250
                    """,
                    (fts_expr,),
                ).fetchall()
                for r in fts_rows:
                    rows_by_id.setdefault(r["food_id"], dict(r))
            except sqlite3.OperationalError:
                pass

        ranked = sorted(rows_by_id.values(), key=lambda c: _rank_candidate(c, q))[:limit]
        for c in ranked:
            c.pop("aliases_json", None)

        if not ranked:
            return {"status": "NOT_FOUND", "candidates": []}

        wants_raw_or_dry = bool(re.search(r"\b(raw|dry|powder|flour|mix)\b", q, re.I))
        top_prep = ranked[0].get("preparation_state")
        top_plain = int(ranked[0].get("is_plain_ingredient") or 0)
        if top_prep in ("raw", "dry") and not wants_raw_or_dry and top_plain == 0:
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
            "is_plain_ingredient": bool(r["is_plain_ingredient"]),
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
