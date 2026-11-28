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


def _connect(db_path: str | Path) -> sqlite3.Connection:
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    return conn


def _rank_candidate(cand: dict, query: str) -> tuple:
    """Rank candidates: exact name/alias -> prefix -> shorter name -> plain dish over dry mix/compound."""
    ql = query.lower().strip()
    name = (cand.get("name") or "").strip()
    nl = name.lower()
    slash_parts = [p.strip() for p in nl.split("/") if p.strip()]
    aliases = [str(a).lower().strip() for a in json.loads(cand.get("aliases_json") or "[]")]

    if nl == ql or ql in slash_parts:
        tier = 0
    elif ql in aliases:
        tier = 1
    elif nl.startswith(ql + " ") or nl.startswith(ql + "(") or nl.startswith(ql + "/"):
        tier = 2
    elif re.search(rf"\b{re.escape(ql)}\b", nl):
        tier = 3
    elif ql in nl:
        tier = 4
    else:
        tier = 5

    # Penalize dry mixes / powders / sauces when user asks for a plain dish unless asked
    is_dry_or_mix = int(
        ("dry mix" in nl or "powder" in nl or "instant" in nl) and "mix" not in ql and "powder" not in ql
    )
    region_pref = 0 if cand.get("region") == "IN" else 1
    return (tier, is_dry_or_mix, len(nl), region_pref, nl)


def search_foods(db_path: str | Path, query: str, limit: int = 5) -> dict:
    """Search canonical foods using FTS5 + LIKE fallback with deterministic exact/short-name ranking."""
    q = (query or "").strip()
    if not q:
        return {"status": "NOT_FOUND", "candidates": []}

    conn = _connect(db_path)
    try:
        tokens = [t for t in "".join(c if c.isalnum() else " " for c in q).split() if len(t) >= 2]
        rows_by_id: dict[str, dict] = {}

        # Always include exact / LIKE matches so FTS stemming or ranking never hides exact plain dishes
        like_q = f"%{q}%"
        like_rows = conn.execute(
            """
            SELECT food_id, name, aliases_json, region, source, license, serving_label, serving_g,
                   calories_kcal, protein_g, carbs_g, fat_g, allergen_status
            FROM foods
            WHERE lower(name) LIKE lower(?) OR lower(aliases_json) LIKE lower(?)
            LIMIT 100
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
                    SELECT f.food_id, f.name, f.aliases_json, f.region, f.source, f.license, f.serving_label, f.serving_g,
                           f.calories_kcal, f.protein_g, f.carbs_g, f.fat_g, f.allergen_status
                    FROM foods_fts fts
                    JOIN foods f ON f.food_id = fts.food_id
                    WHERE foods_fts MATCH ?
                    LIMIT 100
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
        exact = ranked[0]["name"].lower() == q.lower()
        status = "EXACT" if (exact or len(ranked) == 1) else "AMBIGUOUS"
        return {"status": status, "candidates": ranked}
    finally:
        conn.close()


def get_food_nutrition(db_path: str | Path, food_id: str, grams: float | None = None) -> dict | None:
    """Return grounded nutrition facts scaled deterministically to `grams` (or serving_g / 100g).

    Preserves None for missing nutrients — never substitutes 0.
    """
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
