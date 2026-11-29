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
    if "estimate" in sl:
        return 4
    if "ifct" in sl:
        return 0
    if "anna-data" in sl or "indian-food-nutrition" in sl:
        return 1
    if "usda" in sl:
        return 2
    return 3


SYNONYM_ALIASES: dict[str, str] = {
    "lychee": "litchi",
    "litchi": "lychee",
    "green gram": "moong",
    "moong": "green gram",
    "black gram": "urad",
    "bengal gram": "chana",
    "flax": "flaxseed",
    "linseed": "flaxseed",
    "ginger powder": "dry ginger",
    "dried ginger": "dry ginger",
    "curry leaves": "kadi patta",
    "kadi patta": "curry leaves",
    "coriander": "cilantro",
    "cilantro": "coriander",
    "brinjal": "eggplant",
    "okra": "bhindi",
    "carom seeds": "ajwain",
}


_COOKING_FILLER_WORDS = {
    "boiled", "cooked", "steamed", "drained", "without", "with", "salt", "unsalted",
    "mature", "seeds", "plain", "fresh", "skin", "no", "added", "raw", "all",
}
_DISH_MODIFIER_WORDS = {
    "tikka", "sundal", "curry", "masala", "fry", "fried", "biryani", "pulao",
    "paratha", "roti", "salad", "pasta", "soup", "bhurji", "makhani", "kadai",
    "butter", "palak", "matar", "pakora", "samosa", "chutney", "kootu", "thoran",
    "halwa", "kheer", "gravy", "sandwich", "burger", "grilled", "chole",
    "roasted", "salted", "stew",
}


def _select_plain_cooked_candidate(all_ranked: list[dict], rank_q: str) -> tuple[int | None, str | None]:
    q_toks = {t.rstrip("s") for t in _tokens(rank_q)}
    plain_cooked: list[tuple[tuple, int, dict]] = []
    for idx, cand in enumerate(all_ranked[1:], start=1):
        if cand.get("preparation_state") != "cooked":
            continue
        if _rank_candidate(cand, rank_q)[1] != 0:
            continue
        nl = (cand.get("name") or "").lower()
        nl_no_parens = re.sub(r"\([^)]*\)", " ", nl)
        n_toks = _tokens(nl_no_parens)
        n_stems = {t.rstrip("s") for t in n_toks}
        has_dish_word = 1 if any(w in n_stems or w in nl for w in _DISH_MODIFIER_WORDS) else 0
        if has_dish_word:
            continue
        extra_non_cook = sum(1 for t in n_stems if t not in q_toks and t not in _COOKING_FILLER_WORDS)
        with_salt_pen = 1 if ("with salt" in nl and "without salt" not in nl) else 0
        plain_cooked.append(((extra_non_cook, with_salt_pen, _source_rank(cand.get("source", "")), len(nl_no_parens)), idx, cand))
    if plain_cooked:
        plain_cooked.sort(key=lambda x: x[0])
        _, best_idx, best_cand = plain_cooked[0]
        return best_idx, f"Assuming plain cooked variant for meal query: {best_cand['name']} (instead of {all_ranked[0].get('preparation_state')} {all_ranked[0]['name']})."
    return None, None


_COMPOUND_CAT_PREFIXES = {
    "bread", "bagels", "snacks", "cereals", "fast foods", "restaurant",
    "candies", "babyfood", "soups", "sauces", "beverages", "baked products",
}
_INGREDIENT_CAT_PREFIXES = {"spices", "oil", "oils", "sugars", "sugar", "nuts", "seeds"}


def _rank_candidate(cand: dict, query: str) -> tuple:
    """Single unified scoring function:
    1. Exact name match (or slash-part / alias / token-set exact match)
    2. USDA/IFCT category-prefix awareness + all query tokens present with fewest extra tokens
    3. Plain-ingredient or cooked-dish preference by query type
    4. Source preference (IFCT / Indian local -> USDA -> OpenFoodFacts)
    """
    ql = query.lower().strip()
    q_tokens = _tokens(ql)
    q_token_set = set(q_tokens)
    name = (cand.get("name") or "").strip()
    nl = name.lower()
    n_tokens = _tokens(nl)
    n_token_set = set(n_tokens)
    slash_parts = [p.strip() for p in nl.split("/") if p.strip()] if "," not in nl else []
    comma_parts = [p.strip() for p in nl.split(",") if p.strip()]
    comma_head = comma_parts[0] if comma_parts else nl
    aliases = [str(a).lower().strip() for a in json.loads(cand.get("aliases_json") or "[]")]

    # Token-set exact match: e.g. "Olive Oil" <-> "Oil, olive", "Brown Sugar" <-> "Sugars, brown"
    q_stem_set = {t.rstrip("s") for t in q_tokens}
    n_stem_set = {t.rstrip("s") for t in n_tokens}
    cat_item_stem_set = (
        {t.rstrip("s") for t in _tokens(" ".join(comma_parts[:2]))}
        if len(comma_parts) >= 2 and comma_parts[0] in _INGREDIENT_CAT_PREFIXES
        else set()
    )

    # 1. Exact name match (including token-set exact match)
    if nl == ql or ql in slash_parts or ql in aliases:
        exact_rank = 0
    elif comma_head == ql or comma_head == ql + "s" or comma_head == ql + "es":
        exact_rank = 1
    elif q_stem_set and (n_stem_set == q_stem_set or cat_item_stem_set == q_stem_set):
        exact_rank = 1
    else:
        exact_rank = 2

    # 2. Category prefix handling (e.g., "Spices, cinnamon, ground" vs "Bread, cinnamon")
    cat_penalty = 0
    primary_match = 0
    if len(comma_parts) >= 2:
        cat_head = comma_parts[0]
        cat_toks = set(_tokens(cat_head))
        item_part = comma_parts[1]
        item_toks = set(_tokens(item_part))
        # Does the query ask for the category prefix itself?
        cat_requested = bool(cat_toks & q_token_set) or any(
            t.rstrip("s") in {ct.rstrip("s") for ct in cat_toks} for t in q_token_set
        )
        if cat_head in _COMPOUND_CAT_PREFIXES and not cat_requested:
            cat_penalty = 2
        elif cat_head in _INGREDIENT_CAT_PREFIXES:
            if cat_requested:
                # e.g. "Olive Oil" -> "Oil, olive, ...", "Brown Sugar" -> "Sugars, brown"
                primary_match = 0 if (q_token_set <= (cat_toks | item_toks)) else 1
            else:
                # e.g. "Nutmeg" -> "Spices, nutmeg, ground" (primary=nutmeg) vs "Oil, nutmeg butter"
                primary_match = 0 if (q_token_set <= item_toks) else 1
                if cat_head in {"oil", "oils"}:
                    cat_penalty = 1
    elif comma_head not in _COMPOUND_CAT_PREFIXES:
        primary_match = 0 if (q_tokens and all(_token_matches(t, n_token_set) for t in q_tokens)) else 1

    # 3. All query tokens present with fewest extra tokens
    all_present = 0 if (q_tokens and all(_token_matches(t, n_token_set) for t in q_tokens)) else 1
    extra_tokens = max(0, len(n_tokens) - len(q_tokens)) if all_present == 0 else len(n_tokens)

    # 4. Plain-ingredient or cooked-dish preference by query type
    wants_raw_or_dry = bool(re.search(r"\b(raw|dry|powder|flour|mix)\b", ql))
    wants_salad = "salad" in ql
    wants_canned = "canned" in ql
    prep = cand.get("preparation_state") or "prepared_dish"
    is_plain = int(cand.get("is_plain_ingredient") or 0)

    dry_penalty = 1 if (prep == "dry" and not wants_raw_or_dry) else 0
    salad_penalty = 1 if ("salad" in n_token_set and not wants_salad) else 0
    canned_penalty = 1 if (not wants_canned and re.search(r"\b(canned|frozen|unenriched)\b", nl)) else 0
    state_pref = 0 if (is_plain == 1 or prep in ("cooked", "prepared_dish")) else 1
    cooked_pref = 0 if (wants_raw_or_dry or prep in ("cooked", "prepared_dish")) else 1

    # 5. Source preference
    src_rank = _source_rank(cand.get("source", ""))

    return (
        exact_rank,
        all_present,
        cat_penalty,
        primary_match,
        dry_penalty,
        salad_penalty,
        state_pref,
        canned_penalty,
        extra_tokens,
        cooked_pref,
        src_rank,
        len(nl),
        nl,
    )


def _has_ckd_htn_micronutrients(row: dict) -> bool:
    return any(row.get(k) is not None for k in ("potassium_mg", "phosphorus_mg", "sodium_mg"))


def _main_food_contains_query(name: str, query: str) -> bool:
    """Return True if the row's main food (before first comma, or category+item) contains the full query as a food."""
    nl = (name or "").lower().strip()
    ql = " ".join(_tokens(query))
    if not ql or len(_tokens(query)) < 2:
        return True
    if "," in nl:
        parts = [p.strip() for p in nl.split(",") if p.strip()]
        if parts and parts[0] in (_COMPOUND_CAT_PREFIXES | _INGREDIENT_CAT_PREFIXES) and len(parts) >= 2:
            main_str = " ".join(_tokens(parts[0] + " " + parts[1]))
            rev_str = " ".join(_tokens(parts[1] + " " + parts[0]))
            # Strip plural 's' for category+item like "Sugars, brown" vs "brown sugar"
            main_stem = " ".join(t.rstrip("s") for t in _tokens(parts[0] + " " + parts[1]))
            rev_stem = " ".join(t.rstrip("s") for t in _tokens(parts[1] + " " + parts[0]))
            q_stem = " ".join(t.rstrip("s") for t in _tokens(query))
            return (ql in main_str) or (ql in rev_str) or (q_stem in main_stem) or (q_stem in rev_stem)
        main_food = " ".join(t for t in _tokens(parts[0]) if t not in _COOKING_FILLER_WORDS)
        return ql in main_food
    slash_parts = [" ".join(_tokens(p)) for p in nl.split("/") if p.strip()]
    if any(ql in sp for sp in slash_parts):
        return True
    main_food = " ".join(t for t in _tokens(nl) if t not in _COOKING_FILLER_WORDS)
    return ql in main_food


def search_foods(
    db_path: str | Path,
    query: str,
    limit: int = 5,
    prefer_micronutrients: bool = False,
    prefer_cooked: bool = False,
) -> dict:
    """Search canonical foods, excluding SOURCE_CATEGORY_MISLABELED rows."""
    q = (query or "").strip()
    if not q:
        return {"status": "NOT_FOUND", "candidates": []}

    conn = _connect(db_path)
    try:
        search_terms = [q]
        syn = SYNONYM_ALIASES.get(q.lower())
        if syn and syn not in search_terms:
            search_terms.append(syn)

        rows_by_id: dict[str, dict] = {}
        for term in search_terms:
            tokens = [t for t in "".join(c if c.isalnum() else " " for c in term).split() if len(t) >= 2]
            like_q = f"%{term}%"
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
                rows_by_id.setdefault(r["food_id"], dict(r))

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

        rank_q = syn if (syn and not any(t in (c.get("name") or "").lower() for c in rows_by_id.values() for t in _tokens(q))) else q
        all_ranked = sorted(rows_by_id.values(), key=lambda c: _rank_candidate(c, rank_q))

        cooked_assumption_note = None
        if prefer_cooked and not re.search(r"\b(raw|dry|uncooked)\b", q, re.I) and all_ranked:
            top_p = all_ranked[0].get("preparation_state")
            if top_p in ("raw", "dry"):
                best_idx, cooked_assumption_note = _select_plain_cooked_candidate(all_ranked, rank_q)
                if best_idx is not None:
                    all_ranked.insert(0, all_ranked.pop(best_idx))

        def _compute_confidence(cand: dict, query_str: str) -> float:
            q_toks = _tokens(query_str)
            q_stems = {t.rstrip("s") for t in q_toks}
            nl_raw = (cand.get("name") or "").lower()
            nl_core = re.sub(r"\([^)]*\)", " ", nl_raw)
            n_toks_core = _tokens(nl_core)
            n_set = set(_tokens(nl_raw))
            score_t = _rank_candidate(cand, query_str)
            exact_r, all_pres, cat_pen, _, dry_pen, salad_pen, _, _, extra_t, _, _, _, _ = score_t
            if exact_r == 0:
                return 1.0
            if exact_r == 1:
                return 0.95
            if all_pres == 1:
                matched = sum(1 for t in q_toks if _token_matches(t, n_set))
                return round(max(0.1, 0.45 * (matched / max(1, len(q_toks)))), 2)
            # Exclude parenthetical synonyms and standard cooking-state words from extra-token penalty
            non_cook_extra = sum(
                1 for t in {x.rstrip("s") for x in n_toks_core}
                if t not in q_stems and t not in _COOKING_FILLER_WORDS
            )
            is_plain = int(cand.get("is_plain_ingredient") or 0)
            if not _main_food_contains_query(cand.get("name") or "", query_str):
                return 0.40
            if (is_plain == 0 or cat_pen > 0) and non_cook_extra >= 2:
                return round(max(0.35, 0.52 - 0.03 * max(0, non_cook_extra - 2)), 2)
            return round(max(0.40, 0.85 - 0.05 * non_cook_extra - 0.1 * dry_pen - 0.15 * salad_pen), 2)

        for c in all_ranked:
            c["confidence"] = _compute_confidence(c, rank_q)

        micronutrient_fallback_note = None
        if prefer_micronutrients and all_ranked and not _has_ckd_htn_micronutrients(all_ranked[0]):
            orig_source = all_ranked[0]["source"]
            for idx, cand in enumerate(all_ranked[1:], start=1):
                if _has_ckd_htn_micronutrients(cand) and cand["confidence"] >= 0.55 and _rank_candidate(cand, rank_q)[1] == 0:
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
            return {"status": "NOT_FOUND", "top_confidence": 0.0, "candidates": []}

        top_conf = ranked[0]["confidence"]
        if top_conf <= 0.55:
            return {
                "status": "WEAK_MATCH",
                "top_confidence": top_conf,
                "candidates": ranked[:3],
            }

        wants_raw_or_dry = bool(re.search(r"\b(raw|dry|powder|flour|mix)\b", q, re.I))
        top_prep = ranked[0].get("preparation_state")
        top_plain = int(ranked[0].get("is_plain_ingredient") or 0)
        if top_prep in ("raw", "dry") and not wants_raw_or_dry and top_plain == 0:
            out = {
                "status": "RAW_OR_DRY_ONLY",
                "top_confidence": top_conf,
                "preparation_warning": f"Only a {top_prep} entry ('{ranked[0]['name']}') is available; cooked values differ.",
                "candidates": ranked,
            }
            if micronutrient_fallback_note:
                out["micronutrient_fallback_note"] = micronutrient_fallback_note
            return out

        exact = ranked[0]["name"].lower() == q.lower()
        status = "EXACT" if (exact or len(ranked) == 1) else "AMBIGUOUS"
        out = {"status": status, "top_confidence": top_conf, "candidates": ranked}
        if micronutrient_fallback_note:
            out["micronutrient_fallback_note"] = micronutrient_fallback_note
        if cooked_assumption_note:
            out["cooked_assumption_note"] = cooked_assumption_note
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
            "license_note": r["license_note"],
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


def check_ifct_usda_diff(db_path: str | Path, food: dict, threshold_pct: float = 15.0) -> str | None:
    """If an IFCT row differs >15% in kcal/100g from a matching USDA row, return a comparison note."""
    if food.get("provenance") != "ifct":
        return None
    grams = float(food.get("grams") or 100.0)
    kcal = food.get("nutrients", {}).get("calories_kcal")
    if kcal is None or grams <= 0:
        return None
    ifct_kcal_100g = float(kcal) * (100.0 / grams)
    if ifct_kcal_100g <= 0:
        return None

    name_l = (food.get("name") or "").lower().strip()
    head = name_l.split(",")[0].strip()
    conn = _connect(db_path)
    try:
        rows = conn.execute(
            """
            SELECT name, source, calories_kcal FROM foods
            WHERE source LIKE 'USDA%' AND calories_kcal IS NOT NULL
              AND (lower(name) = ? OR lower(name) LIKE ? OR lower(name) LIKE ?)
            ORDER BY length(name) ASC
            LIMIT 5
            """,
            (name_l, f"{head}, raw%", f"{head}s, raw%"),
        ).fetchall()
        for r in rows:
            usda_kcal = float(r["calories_kcal"])
            if usda_kcal <= 0:
                continue
            diff_pct = round(((ifct_kcal_100g - usda_kcal) / usda_kcal) * 100.0, 1)
            if abs(diff_pct) > threshold_pct:
                return (
                    f"Source comparison note: IFCT2017 ({round(ifct_kcal_100g, 1)} kcal/100g) differs by "
                    f"{diff_pct:+.1f}% from {r['source']} '{r['name']}' ({usda_kcal} kcal/100g)."
                )
        return None
    finally:
        conn.close()
