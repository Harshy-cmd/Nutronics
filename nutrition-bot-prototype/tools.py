"""Deterministic nutrition lookup and portion math tools using unified scoring and micronutrient fallback."""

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


def _tokens(text: str) -> list[str]:
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def _token_matches(q_tok: str, name_tokens: set[str]) -> bool:
    if q_tok in name_tokens:
        return True
    if q_tok.endswith("s") and q_tok[:-1] in name_tokens:
        return True
    if (q_tok + "s") in name_tokens or (q_tok + "es") in name_tokens:
        return True
    return False


def _source_rank(source: str) -> int:
    sl = (source or "").lower()
    if "anna-data" in sl or "indian-food-nutrition" in sl:
        return 0
    if "usda" in sl:
        return 1
    return 2


def _rank_candidate(cand: dict, query: str) -> tuple:
    """Single unified scoring function:
    1. Exact name match (or slash-part / comma-head exact match)
    2. All query tokens present with fewest extra tokens
    3. Plain-ingredient or cooked-dish preference by query type
    4. Source preference (Indian local -> USDA -> OpenFoodFacts)
    """
    ql = query.lower().strip()
    q_tokens = _tokens(ql)
    name = (cand.get("name") or "").strip()
    nl = name.lower()
    n_tokens = _tokens(nl)
    n_token_set = set(n_tokens)
    slash_parts = [p.strip() for p in nl.split("/") if p.strip()]
    comma_head = nl.split(",")[0].strip()
    aliases = [str(a).lower().strip() for a in json.loads(cand.get("aliases_json") or "[]")]

    # 1. Exact name match
    if nl == ql or ql in slash_parts or ql in aliases:
        exact_rank = 0
    elif comma_head == ql or comma_head == ql + "s" or comma_head == ql + "es":
        exact_rank = 1
    else:
        exact_rank = 2

    # 2. All query tokens present with fewest extra tokens
    all_present = 0 if (q_tokens and all(_token_matches(t, n_token_set) for t in q_tokens)) else 1
    extra_tokens = max(0, len(n_tokens) - len(q_tokens)) if all_present == 0 else len(n_tokens)

    # 3. Plain-ingredient or cooked-dish preference by query type
    wants_raw_or_dry = bool(re.search(r"\b(raw|dry|powder|flour|mix)\b", ql))
    wants_salad = "salad" in ql
    wants_canned = "canned" in ql
    prep = cand.get("preparation_state") or "prepared_dish"
    is_plain = int(cand.get("is_plain_ingredient") or 0)

    dry_penalty = 1 if (prep == "dry" and not wants_raw_or_dry) else 0
    salad_penalty = 1 if ("salad" in n_token_set and not wants_salad) else 0
    canned_penalty = 1 if (not wants_canned and re.search(r"\b(canned|frozen|unenriched)\b", nl)) else 0
    state_pref = 0 if (is_plain == 1 or prep in ("cooked", "prepared_dish")) else 1

    # 4. Source preference
    src_rank = _source_rank(cand.get("source", ""))

    return (
        exact_rank,
        all_present,
        dry_penalty,
        salad_penalty,
        extra_tokens,
        state_pref,
        canned_penalty,
        src_rank,
        len(nl),
        nl,
    )


def _has_ckd_htn_micronutrients(row: dict) -> bool:
    return any(row.get(k) is not None for k in ("potassium_mg", "phosphorus_mg", "sodium_mg"))


def search_foods(db_path: str | Path, query: str, limit: int = 5, prefer_micronutrients: bool = False) -> dict:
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
                   is_plain_ingredient, provenance, data_quality_flag, serving_label, serving_g,
                   calories_kcal, protein_g, carbs_g, fat_g, sodium_mg, potassium_mg, phosphorus_mg,
                   allergen_status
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
                           f.preparation_state, f.is_plain_ingredient, f.provenance, f.data_quality_flag,
                           f.serving_label, f.serving_g, f.calories_kcal, f.protein_g,
                           f.carbs_g, f.fat_g, f.sodium_mg, f.potassium_mg, f.phosphorus_mg,
                           f.allergen_status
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

        all_ranked = sorted(rows_by_id.values(), key=lambda c: _rank_candidate(c, q))
        micronutrient_fallback_note = None
        if prefer_micronutrients and all_ranked and not _has_ckd_htn_micronutrients(all_ranked[0]):
            orig_source = all_ranked[0]["source"]
            for idx, cand in enumerate(all_ranked[1:], start=1):
                if _has_ckd_htn_micronutrients(cand) and _rank_candidate(cand, q)[1] == 0:
                    all_ranked.insert(0, all_ranked.pop(idx))
                    micronutrient_fallback_note = (
                        f"Switched from {orig_source} (missing potassium/phosphorus/sodium) "
                        f"to {cand['source']} ({cand['name']})."
                    )
                    break

        ranked = all_ranked[:limit]
        for c in ranked:
            c.pop("aliases_json", None)

        if not ranked:
            return {"status": "NOT_FOUND", "candidates": []}

        wants_raw_or_dry = bool(re.search(r"\b(raw|dry|powder|flour|mix)\b", q, re.I))
        top_prep = ranked[0].get("preparation_state")
        top_plain = int(ranked[0].get("is_plain_ingredient") or 0)
        if top_prep in ("raw", "dry") and not wants_raw_or_dry and top_plain == 0:
            out = {
                "status": "RAW_OR_DRY_ONLY",
                "preparation_warning": f"Only a {top_prep} entry ('{ranked[0]['name']}') is available; cooked values differ.",
                "candidates": ranked,
            }
            if micronutrient_fallback_note:
                out["micronutrient_fallback_note"] = micronutrient_fallback_note
            return out

        exact = ranked[0]["name"].lower() == q.lower()
        status = "EXACT" if (exact or len(ranked) == 1) else "AMBIGUOUS"
        out = {"status": status, "candidates": ranked}
        if micronutrient_fallback_note:
            out["micronutrient_fallback_note"] = micronutrient_fallback_note
        return out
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
            "provenance": r["provenance"],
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
