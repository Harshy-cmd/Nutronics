"""Deterministic nutrition lookup and portion math tools."""

from __future__ import annotations

import json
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


def search_foods(db_path: str | Path, query: str, limit: int = 5) -> dict:
    """Search canonical foods using FTS5 + LIKE fallback, returning EXACT / AMBIGUOUS / NOT_FOUND."""
    q = (query or "").strip()
    if not q:
        return {"status": "NOT_FOUND", "candidates": []}

    conn = _connect(db_path)
    try:
        tokens = [t for t in "".join(c if c.isalnum() else " " for c in q).split() if len(t) >= 2]
        rows = []
        if tokens:
            fts_expr = " AND ".join(f"{t}*" for t in tokens)
            try:
                rows = conn.execute(
                    """
                    SELECT f.food_id, f.name, f.region, f.source, f.license, f.serving_label, f.serving_g,
                           f.calories_kcal, f.protein_g, f.carbs_g, f.fat_g, f.allergen_status
                    FROM foods_fts fts
                    JOIN foods f ON f.food_id = fts.food_id
                    WHERE foods_fts MATCH ?
                    LIMIT ?
                    """,
                    (fts_expr, limit),
                ).fetchall()
            except sqlite3.OperationalError:
                rows = []

        if not rows:
            like_q = f"%{q}%"
            rows = conn.execute(
                """
                SELECT food_id, name, region, source, license, serving_label, serving_g,
                       calories_kcal, protein_g, carbs_g, fat_g, allergen_status
                FROM foods
                WHERE lower(name) LIKE lower(?) OR lower(aliases_json) LIKE lower(?)
                LIMIT ?
                """,
                (like_q, like_q, limit),
            ).fetchall()

        candidates = [dict(r) for r in rows]
        if not candidates:
            return {"status": "NOT_FOUND", "candidates": []}
        exact = any(c["name"].lower() == q.lower() for c in candidates)
        status = "EXACT" if (exact or len(candidates) == 1) else "AMBIGUOUS"
        return {"status": status, "candidates": candidates}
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
