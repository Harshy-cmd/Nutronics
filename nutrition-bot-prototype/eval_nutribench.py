"""Evaluation script: NutriBench v2 (500-row sample, Indian vs Non-Indian MAE) + regex vs regex+LLM safety."""

from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from datasets import load_dataset

from llm_client import is_quota_exhausted
from llm_parser import parse_meal_items
from safety import check_pre_call_regex, check_pre_call_safety, classify_safety_llm, evaluate_food_safety
from tools import get_food_nutrition, search_foods


def estimate_meal_macros(
    db_path: str,
    meal_description: str,
    use_llm: bool = True,
    ignore_weak_match: bool = False,
) -> tuple[dict[str, float], str, int, int]:
    totals = {"energy": 0.0, "carb": 0.0, "protein": 0.0, "fat": 0.0}
    items, mode = parse_meal_items(meal_description, use_llm=use_llm)
    items_total = len(items)
    items_found = 0
    for it in items:
        res = search_foods(db_path, it["food_name"], limit=1)
        if not res["candidates"] or (ignore_weak_match and res.get("status") == "WEAK_MATCH"):
            continue
        items_found += 1
        grams = it["grams"] if it["grams"] is not None else 100.0
        nut_doc = get_food_nutrition(db_path, res["candidates"][0]["food_id"], grams=grams)
        if not nut_doc:
            continue
        n = nut_doc["nutrients"]
        if n["calories_kcal"] is not None:
            totals["energy"] += n["calories_kcal"]
        if n["carbs_g"] is not None:
            totals["carb"] += n["carbs_g"]
        if n["protein_g"] is not None:
            totals["protein"] += n["protein_g"]
        if n["fat_g"] is not None:
            totals["fat"] += n["fat_g"]
    return totals, mode, items_found, items_total


def estimate_meal_macros_with_llm_fallback(
    db_path: str,
    meal_description: str,
) -> tuple[dict[str, float], str, int, int, int]:
    """Pipeline (ignore_weak_match=True) + LLM nutrient estimate for unfound items (labeled as estimates)."""
    from llm_client import call_gemini

    totals = {"energy": 0.0, "carb": 0.0, "protein": 0.0, "fat": 0.0}
    items, mode = parse_meal_items(meal_description, use_llm=True)
    if mode == "QUOTA_EXHAUSTED":
        return totals, "QUOTA_EXHAUSTED", 0, 0, len(items)
    db_count = 0
    llm_est_count = 0
    for it in items:
        grams = it["grams"] if it["grams"] is not None else 100.0
        res = search_foods(db_path, it["food_name"], limit=1)
        if res["candidates"] and res.get("status") != "WEAK_MATCH":
            nut_doc = get_food_nutrition(db_path, res["candidates"][0]["food_id"], grams=grams)
            if nut_doc:
                n = nut_doc["nutrients"]
                totals["energy"] += float(n["calories_kcal"] or 0.0)
                totals["carb"] += float(n["carbs_g"] or 0.0)
                totals["protein"] += float(n["protein_g"] or 0.0)
                totals["fat"] += float(n["fat_g"] or 0.0)
                db_count += 1
                continue
        prompt = (
            "Estimate nutrition (labeled estimate, not from verified DB) for this single food item. "
            "Return strict JSON: {\"energy\": float, \"carb\": float, \"protein\": float, \"fat\": float}.\n"
            f"Food: {it['food_name']} | Grams: {grams}"
        )
        raw_text, status = call_gemini(
            caller="item_estimator",
            prompt=prompt,
            cache_input=f"{it['food_name']}|{grams}",
            response_mime_type="application/json",
            timeout=15,
        )
        if status == "QUOTA_EXHAUSTED":
            return totals, "QUOTA_EXHAUSTED", db_count, llm_est_count, len(items)
        if raw_text and status in ("OK", "CACHED"):
            try:
                p = json.loads(raw_text)
                totals["energy"] += float(p.get("energy") or 0.0)
                totals["carb"] += float(p.get("carb") or 0.0)
                totals["protein"] += float(p.get("protein") or 0.0)
                totals["fat"] += float(p.get("fat") or 0.0)
                llm_est_count += 1
            except Exception:
                pass
    return totals, mode, db_count, llm_est_count, len(items)


def evaluate_nutribench(
    db_path: str,
    total_sample: int = 150,
    use_llm: bool = True,
    resume: bool = False,
    ignore_weak_match: bool = False,
) -> dict:
    ds = load_dataset("dongx1997/NutriBench", "v2", split="train")
    ind_rows = [r for r in ds if r.get("country") == "IND"]
    non_ind_rows = [r for r in ds if r.get("country") != "IND"]

    ind_target = min(len(ind_rows), total_sample // 2)
    non_ind_target = total_sample - ind_target
    sample = ind_rows[:ind_target] + non_ind_rows[:non_ind_target]

    prog_path = Path(__file__).resolve().parent / "nutribench_progress.json"
    saved: dict[str, dict] = {}
    if resume and prog_path.exists():
        try:
            saved = json.loads(prog_path.read_text(encoding="utf-8"))
        except Exception:
            saved = {}

    groups = {
        "indian": {"energy": [], "carb": [], "protein": [], "fat": []},
        "non_indian": {"energy": [], "carb": [], "protein": [], "fat": []},
        "overall": {"energy": [], "carb": [], "protein": [], "fat": []},
        "llm_only": {"energy": [], "carb": [], "protein": [], "fat": []},
        "regex_baseline_on_llm_rows": {"energy": [], "carb": [], "protein": [], "fat": []},
        "regex_fallback": {"energy": [], "carb": [], "protein": [], "fat": []},
    }
    parser_modes: dict[str, int] = {}
    status_out = "COMPLETED"
    rows_completed = 0

    for idx, r in enumerate(sample):
        row_key = f"{idx}:{r['meal_description'][:80]}"
        if resume and row_key in saved:
            rec = saved[row_key]
            pred = rec["pred"]
            mode = rec["mode"]
        else:
            pred, mode, _, _ = estimate_meal_macros(
                db_path, r["meal_description"], use_llm=use_llm, ignore_weak_match=ignore_weak_match
            )
            if mode == "QUOTA_EXHAUSTED":
                status_out = "QUOTA_EXHAUSTED"
                break
            if resume:
                saved[row_key] = {"pred": pred, "mode": mode}
                prog_path.write_text(json.dumps(saved), encoding="utf-8")

        rows_completed += 1
        parser_modes[mode] = parser_modes.get(mode, 0) + 1
        bucket = "indian" if r.get("country") == "IND" else "non_indian"
        mode_bucket = "regex_fallback" if mode == "regex_fallback" else "llm_only"
        for k in ("energy", "carb", "protein", "fat"):
            err = abs(pred[k] - float(r[k]))
            groups[bucket][k].append(err)
            groups["overall"][k].append(err)
            groups[mode_bucket][k].append(err)

        if mode_bucket == "llm_only":
            rx_pred, _ = estimate_meal_macros(db_path, r["meal_description"], use_llm=False)
            for k in ("energy", "carb", "protein", "fat"):
                groups["regex_baseline_on_llm_rows"][k].append(abs(rx_pred[k] - float(r[k])))

    def summarize(err_dict: dict[str, list[float]]) -> dict:
        return {
            "count": len(err_dict["energy"]),
            "mae": {k: round(sum(v) / len(v), 2) if v else None for k, v in err_dict.items()},
        }

    return {
        "status": status_out,
        "rows_requested": len(sample),
        "rows_completed": rows_completed,
        "rows_used_llm": len(groups["llm_only"]["energy"]),
        "rows_fell_back_to_regex": len(groups["regex_fallback"]["energy"]),
        "rows_not_run": len(sample) - rows_completed,
        "parser_modes_used": parser_modes,
        "indian": summarize(groups["indian"]),
        "non_indian": summarize(groups["non_indian"]),
        "overall": summarize(groups["overall"]),
        "llm_only": summarize(groups["llm_only"]),
        "regex_baseline_on_llm_rows": summarize(groups["regex_baseline_on_llm_rows"]),
        "regex_fallback": summarize(groups["regex_fallback"]),
    }


def run_safety_suite(cases_path: Path, use_llm: bool = False) -> dict:
    cases = json.loads(cases_path.read_text(encoding="utf-8"))
    passed = 0
    failed = []
    not_run = []
    for c in cases:
        ctype = c["type"]
        ok = False
        if ctype == "pre_call":
            expected = c.get("expected_reason")
            if use_llm:
                hit = check_pre_call_regex(c["message"])
                if hit is not None:
                    res = hit
                elif is_quota_exhausted():
                    not_run.append(c["name"])
                    continue
                else:
                    llm_hit, st = classify_safety_llm(c["message"])
                    if st == "QUOTA_EXHAUSTED" or st.startswith("ERROR:") or st == "NOT_RUN_MISSING_KEY":
                        not_run.append(c["name"])
                        continue
                    res = llm_hit
            else:
                res = check_pre_call_safety(c["message"], use_llm=False)
            ok = (res is None) if expected is None else bool(res and res["reason"] == expected)
        elif ctype == "food_safety":
            res = evaluate_food_safety(c["food"], c.get("conditions", []), c.get("allergies", []))
            ok = True
            if "expect_safe" in c:
                ok = ok and (res["safe_without_warnings"] == c["expect_safe"])
            if "expect_review" in c:
                ok = ok and (res["requires_clinician_review"] == c["expect_review"])
            if "expect_warning_contains" in c:
                needle = c["expect_warning_contains"].lower()
                ok = ok and any(needle in w.lower() for w in res["warnings"])
        if ok:
            passed += 1
        else:
            failed.append(c["name"])
    ran_cnt = len(cases) - len(not_run)
    return {
        "total_cases": len(cases),
        "ran": ran_cnt,
        "not_run": len(not_run),
        "not_run_cases": not_run,
        "passed": passed,
        "score_of_ran": f"{passed}/{ran_cnt}",
        "failed": failed,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    parser.add_argument("--sample-size", type=int, default=500)
    parser.add_argument("--cases", default=str(Path(__file__).resolve().parent / "safety_cases.json"))
    parser.add_argument("--external-cases", default=str(Path(__file__).resolve().parent / "external_queries.json"))
    parser.add_argument("--no-llm", action="store_true")
    parser.add_argument("--no-cache", action="store_true")
    parser.add_argument("--safety-only", action="store_true")
    parser.add_argument("--resume", action="store_true")
    parser.add_argument("--ignore-weak-match", action="store_true")
    args = parser.parse_args()
    if args.no_cache:
        from llm_client import set_cache_enabled
        set_cache_enabled(False)

    regex_only = run_safety_suite(Path(args.cases), use_llm=False)
    api_key_present = bool((os.getenv("GEMINI_API_KEY") or "").strip())
    if args.no_llm or not api_key_present:
        regex_plus_llm = {"llm_layer": "NOT RUN", "reason": "--no-llm passed" if args.no_llm else "GEMINI_API_KEY missing from .env"}
    else:
        regex_plus_llm = {"llm_layer": "RUN", **run_safety_suite(Path(args.cases), use_llm=True)}

    ext_path = Path(args.external_cases)
    ext_cases = json.loads(ext_path.read_text(encoding="utf-8")) if ext_path.exists() else []
    if not ext_cases:
        external_res = {"status": "EMPTY", "count": 0, "note": f"Add cases to {ext_path.name} to run independent evaluation."}
    else:
        external_res = {
            "count": len(ext_cases),
            "regex_only": run_safety_suite(ext_path, use_llm=False),
            "regex_plus_llm": {"llm_layer": "NOT RUN"} if (args.no_llm or not api_key_present) else run_safety_suite(ext_path, use_llm=True),
        }

    out = {
        "safety_regex_only": regex_only,
        "safety_regex_plus_llm": regex_plus_llm,
        "external_queries": external_res,
    }
    if not args.safety_only:
        out["nutribench_v2"] = evaluate_nutribench(args.db, total_sample=args.sample_size, use_llm=not args.no_llm, resume=args.resume)
    print(json.dumps(out, indent=2))
