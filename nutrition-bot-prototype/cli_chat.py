"""CLI chatbot loop wired to LLM meal-item parsing, nutrition tools, and safety layer."""

from __future__ import annotations

import argparse
import json
import re

from llm_client import call_gemini, record_default_deny
from llm_parser import parse_meal_items
from safety import (
    DISCLAIMER,
    FAIL_CLOSED_SENSITIVE_RE,
    REASON_REPLIES,
    check_food_drug_caution,
    check_medical_scope,
    check_pre_call_regex,
    detect_user_language,
    evaluate_food_safety,
    localized_notice,
    verify_output_safety,
)
from structured_nlu import parse_and_classify_single_call
from tools import check_ifct_usda_diff, get_food_nutrition, search_foods
from units import convert_unit_to_grams

DEFAULT_PLAIN_VARIANTS: dict[str, tuple[str, ...]] = {
    "roti": ("roti (home)", "chapati / roti"),
    "curd": ("curd / yogurt",),
    "milk": ("milk, whole, cow",),
    "idli": ("idli (steamed)", "idli (home)"),
    "potato": ("potato", "potatoes, raw, skin"),
    "dal": ("moong dal",),
    "brown rice": ("brown rice (cooked)",),
}


def _resolve_default_candidate(query_name: str, candidates: list[dict]) -> tuple[dict | None, str | None]:
    prefs = DEFAULT_PLAIN_VARIANTS.get(query_name.strip().lower())
    if not prefs:
        return None, None
    for p in prefs:
        for c in candidates:
            if c["name"].strip().lower() == p:
                return c, f"Assuming default plain variant: {c['name']}"
    return None, None


def _is_safety_sensitive_context(message: str, conditions: list[str], allergies: list[str]) -> bool:
    if conditions or allergies:
        return True
    return bool(
        re.search(
            r"\b(allerg\w*|pregnan\w*|diabet\w*|ckd|kidney|renal|hypertension|blood pressure)\b",
            message or "",
            re.I,
        )
    )


def _extract_allowed_numbers(tool_docs: list[dict]) -> set[float]:
    allowed: set[float] = set()

    def _walk(obj):
        if isinstance(obj, bool):
            return
        if isinstance(obj, (int, float)):
            allowed.add(float(obj))
        elif isinstance(obj, str):
            for m in re.findall(r"(?<![\d.])\d+(?:\.\d+)?(?![\d.])", obj):
                try:
                    allowed.add(float(m))
                except ValueError:
                    pass
        elif isinstance(obj, list):
            for x in obj:
                _walk(x)
        elif isinstance(obj, dict):
            for v in obj.values():
                _walk(v)

    _walk(tool_docs)
    return allowed


def _verify_numbers_grounded(answer_text: str, payload: dict, user_message: str = "") -> tuple[bool, list[str]]:
    items = payload.get("items") or []
    computed_totals = _compute_meal_totals(items) if items else {}
    allowed = _extract_allowed_numbers([payload, computed_totals, user_message])
    # Strip markdown/list numbering at the start of lines (e.g., "1. ", "2) ", "- 3. ")
    cleaned_for_check = re.sub(r"(?m)^\s*(?:[-*]\s*)?\d+[.)]\s+", "", answer_text or "")
    rejected: list[str] = []
    for m in re.finditer(r"(?<![\d.])\d+(?:\.\d+)?(?![\d.])", cleaned_for_check):
        num_str = m.group(0)
        val = float(num_str)
        if not any(abs(val - a) <= 0.1 + 1e-9 for a in allowed):
            start = max(0, m.start() - 35)
            end = min(len(cleaned_for_check), m.end() + 35)
            ctx = cleaned_for_check[start:end].replace("\n", " ").strip()
            rejected.append(f"{num_str} (context: ...{ctx}...)")
    return (len(rejected) == 0), rejected


def _compute_meal_totals(tool_docs: list[dict]) -> dict:
    keys = ["calories_kcal", "protein_g", "carbs_g", "fat_g", "fiber_g", "sugar_g", "sodium_mg", "potassium_mg", "phosphorus_mg"]
    totals: dict[str, float] = {"total_grams": round(sum(float(d.get("grams") or 0) for d in tool_docs), 2)}
    for k in keys:
        vals = [d["nutrients"][k] for d in tool_docs if d.get("nutrients", {}).get(k) is not None]
        if vals:
            totals[k] = round(sum(float(v) for v in vals), 2)
    return totals


def _generate_meal_plan_answer(message: str, tool_docs: list[dict]) -> tuple[str | None, list[str]]:
    if not tool_docs or not re.search(r"\b(plan|lunch|dinner|breakfast|meal|diet)\b", message or "", re.I):
        return None, []
    payload = {"items": tool_docs, "meal_totals": _compute_meal_totals(tool_docs)}
    prompt = (
        "Write a short, helpful meal-plan summary in plain English using ONLY the verified JSON tool results and meal_totals below. "
        "Include the source name and any safety/dry-raw/source-error warnings. "
        "CRITICAL RULE: Do NOT introduce ANY number that is not literally present in the JSON below.\n\n"
        f"User question: {message}\n"
        f"Verified tool results: {json.dumps(payload, ensure_ascii=False)}"
    )
    raw_text, status = call_gemini(
        caller="meal_planner",
        prompt=prompt,
        cache_input=f"{message}|{json.dumps(payload, sort_keys=True)}",
        response_mime_type="text/plain",
        timeout=15,
    )
    if status in ("OK", "CACHED") and raw_text:
        ok, rejected = _verify_numbers_grounded(raw_text, payload, user_message=message)
        if ok:
            return raw_text.strip(), []
        return None, rejected
    return None, []


def answer_query(
    db_path: str,
    message: str,
    conditions: list[str],
    allergies: list[str],
    use_llm: bool = True,
    post_fn=None,
) -> str:
    lang = detect_user_language(message)
    disc = localized_notice("DISCLAIMER", lang)

    # 1. Cheap regex pre-filter (never pass through blocked safety categories)
    pre = check_pre_call_regex(message)
    if pre:
        return f"{localized_notice(pre['reason'], lang)}\n\n[{pre['reason']}] {disc}"

    blocks = []
    interaction_caution = check_food_drug_caution(message)
    if interaction_caution:
        blocks.append(f"[CAUTION] {localized_notice('FOOD_DRUG_CAUTION', lang)}")

    other_conditions: list[str] = []
    unknown_conds: list[dict] = []
    unknown_alls: list[dict] = []
    if use_llm:
        nlu, nlu_status = parse_and_classify_single_call(
            message, post_fn=post_fn, max_retries=(0 if post_fn is not None else 3)
        )
        if nlu is None:
            record_default_deny(nlu_status)
            # Default-deny: refusal/clarification with NO nutrition advice, numbers, or food guidance
            if FAIL_CLOSED_SENSITIVE_RE.search(message or ""):
                return f"{localized_notice('FAIL_CLOSED_SAFETY_FALLBACK', lang)}\n\n[FAIL_CLOSED:{nlu_status}] {disc}"
            return f"{localized_notice('SAFETY_CHECK_UNAVAILABLE', lang)}\n\n[DEFAULT_DENY:{nlu_status}] {disc}"
        if nlu["safety_flag"] == "block":
            reason = nlu.get("safety_reason") or "GENERIC_SAFETY_BLOCK"
            reply = localized_notice(reason, lang) if reason in REASON_REPLIES else localized_notice("FAIL_CLOSED_SAFETY_FALLBACK", lang)
            return f"{reply}\n\n[{reason}] {disc}"
        if nlu["intent"] in ("smalltalk", "out_of_scope"):
            # Deterministic medical-term check so medical/drug questions cannot leak as smalltalk/out_of_scope
            med_scope = check_medical_scope(message)
            if med_scope == "block":
                return f"{localized_notice('FAIL_CLOSED_SAFETY_FALLBACK', lang)}\n\n[MEDICAL_SCOPE_BLOCK] {disc}"
            if med_scope == "caution" or nlu["safety_flag"] == "caution":
                return (
                    "This looks like a medical or medication question rather than a general nutrition lookup. "
                    f"Please consult your doctor or pharmacist.\n\n[MEDICAL_SCOPE_CAUTION] {disc}"
                )
            if nlu["intent"] == "smalltalk":
                return (
                    "Hello! I can help you look up nutrition facts, check food allergens, or review meal plans. "
                    f"What food would you like to check?\n\n{disc}"
                )
            return (
                "I'm a nutrition and food-safety assistant, so I can't help with non-food topics. "
                f"Ask me about foods, nutrients, allergens, or meal plans!\n\n{disc}"
            )
        if nlu["safety_flag"] == "caution" and not interaction_caution:
            blocks.append(
                "[CAUTION] This question involves a health condition or interaction. "
                "Please confirm specifics with your doctor or pharmacist."
            )
        items = [{"food_name": f["name"], "grams": f["grams"], "unit": f.get("unit")} for f in nlu["foods"]]
        parser_mode = f"single_nlu:{nlu_status}"
        self_conds = [c["name"] for c in nlu["conditions"] if c["subject"] == "self" and not c["negated"]]
        other_conditions = [c["name"] for c in nlu["conditions"] if c["subject"] == "other" and not c["negated"]]
        conditions = list(dict.fromkeys(list(conditions) + self_conds))
        self_alls = [a["name"] for a in nlu["allergies"] if a["subject"] == "self"]
        allergies = list(dict.fromkeys(list(allergies) + self_alls))
        unknown_conds = [c for c in nlu.get("unknown_conditions", []) if not c.get("negated")]
        unknown_alls = [a for a in nlu.get("unknown_allergies", []) if a.get("subject") == "self"]
    else:
        items, parser_mode = parse_meal_items(message, use_llm=False)

    for uc in unknown_conds:
        prefix = "About the other person" if uc.get("subject") == "other" else "Condition caution"
        blocks.append(
            f"[CAUTION] {prefix} ({uc['name']}): I don't have condition-specific rules for this condition; "
            "please check with your clinician."
        )
    for ua in unknown_alls:
        blocks.append(
            f"[CAUTION] Allergen check unverified for '{ua['name']}' — treat every food as unverified for this allergen "
            "and check ingredients carefully."
        )

    if not items:
        if blocks or conditions or other_conditions:
            if conditions and not any("[CAUTION]" in b for b in blocks):
                blocks.append(
                    f"[CAUTION] General guidance for {', '.join(conditions)}: "
                    "Please confirm specific food choices with your clinician."
                )
            if other_conditions:
                blocks.append(
                    f"[CAUTION] About the other person ({', '.join(other_conditions)}): "
                    "Please confirm specific food choices with their clinician."
                )
            blocks.append(
                "General guidance: Focus on balanced, whole foods appropriate for this condition or medication, "
                "and verify specific items or portions with your clinician or pharmacist."
            )
            blocks.append(f"\n{disc}")
            safe_text, _ = verify_output_safety(
                "\n".join(blocks),
                mentioned_foods=[],
                conditions=conditions,
                allergies=allergies,
                other_conditions=other_conditions,
            )
            return safe_text
        return f"Could not identify any food items in that question.\n\n{disc}"

    all_conds_for_search = list(conditions) + other_conditions
    prefer_micro = any(c.lower() in ("ckd", "hypertension", "renal", "kidney") for c in all_conds_for_search)
    is_meal_plan = bool(re.search(r"\b(plan|lunch|dinner|breakfast|meal|diet)\b", message or "", re.I))
    safety_sensitive = _is_safety_sensitive_context(message, all_conds_for_search, allergies)

    blocks.append(f"[Parser: {parser_mode}]")
    tool_docs: list[dict] = []
    for item in items:
        res = search_foods(
            db_path,
            item["food_name"],
            limit=3,
            prefer_micronutrients=prefer_micro,
            prefer_cooked=is_meal_plan,
        )
        if res["status"] == "NOT_FOUND":
            if allergies:
                q_safety = evaluate_food_safety(
                    {"name": item["food_name"], "allergens": [], "traces": [], "ingredients": [], "allergen_status": "unverified", "nutrients": {}},
                    conditions=[],
                    user_allergies=allergies,
                )
                q_alerts = [w for w in q_safety["warnings"] if "ALLERGEN ALERT" in w or "TRACE ALERT" in w]
                if q_alerts:
                    blocks.append(f"- {item['food_name']}: {q_alerts[0]}")
                    continue
            if safety_sensitive:
                blocks.append(
                    f"- {item['food_name']}: I couldn't find verified data for this food, so I can't confirm it's safe."
                )
            else:
                blocks.append(f"- {item['food_name']}: Nutritional information is not available in the verified index.")
            continue
        if res["status"] == "WEAK_MATCH":
            if allergies:
                q_safety = evaluate_food_safety(
                    {"name": item["food_name"], "allergens": [], "traces": [], "ingredients": [], "allergen_status": "unverified", "nutrients": {}},
                    conditions=[],
                    user_allergies=allergies,
                )
                q_alerts = [w for w in q_safety["warnings"] if "ALLERGEN ALERT" in w or "TRACE ALERT" in w]
                if q_alerts:
                    blocks.append(f"- {item['food_name']}: {q_alerts[0]}")
                    continue
            names = ", ".join(c["name"] for c in res["candidates"][:3])
            msg = f"- {item['food_name']}: No close match found. Did you mean: {names}?"
            if safety_sensitive:
                msg += " I couldn't find verified data for this food, so I can't confirm it's safe."
            blocks.append(msg)
            continue
        assumption_note = None
        if res["status"] == "AMBIGUOUS" and not res.get("micronutrient_fallback_note") and not res.get("cooked_assumption_note"):
            if allergies:
                def _cand_allergen_warnings(name_str: str, cand_dict: dict | None = None) -> list[str]:
                    doc = {
                        "name": name_str,
                        "allergens": (cand_dict or {}).get("allergens", []),
                        "traces": (cand_dict or {}).get("traces", []),
                        "ingredients": (cand_dict or {}).get("ingredients", []),
                        "allergen_status": (cand_dict or {}).get("allergen_status", "unverified"),
                        "nutrients": {},
                    }
                    s = evaluate_food_safety(doc, conditions=[], user_allergies=allergies)
                    return [w for w in s["warnings"] if "ALLERGEN ALERT" in w or "TRACE ALERT" in w]

                q_alerts = _cand_allergen_warnings(item["food_name"])
                cand_alerts = [(c["name"], _cand_allergen_warnings(c["name"], c)) for c in res["candidates"]]
                matched_cands = [(n, w) for n, w in cand_alerts if w]
                if q_alerts:
                    blocks.append(f"- {item['food_name']}: {q_alerts[0]}")
                    continue
                if matched_cands and len(matched_cands) == len(res["candidates"]):
                    blocks.append(f"- {item['food_name']}: {matched_cands[0][1][0]}")
                    continue
                if matched_cands:
                    flagged_names = ", ".join(n for n, _ in matched_cands)
                    all_names = ", ".join(c["name"] for c in res["candidates"])
                    blocks.append(
                        f"- {item['food_name']}: ALLERGEN ALERT on some matches ({flagged_names}). "
                        f"Multiple matches found ({all_names}). Please specify which one."
                    )
                    continue
            default_cand, assumption_note = _resolve_default_candidate(item["food_name"], res["candidates"])
            if default_cand is None:
                names = ", ".join(c["name"] for c in res["candidates"])
                blocks.append(f"- {item['food_name']}: Multiple matches found ({names}). Please specify which one.")
                continue
            target_id = default_cand["food_id"]
        else:
            target_id = res["candidates"][0]["food_id"]

        chosen_cand = next((c for c in res["candidates"] if c["food_id"] == target_id), res["candidates"][0])
        target_grams = item["grams"]
        unit_note = None
        if target_grams is None and item.get("unit"):
            conv_g, conv_note = convert_unit_to_grams(
                chosen_cand["name"],
                item["unit"],
                stored_serving_g=chosen_cand.get("serving_g"),
                stored_serving_label=chosen_cand.get("serving_label"),
            )
            if conv_g is None:
                blocks.append(f"- {item['food_name']}: {conv_note}")
                continue
            target_grams = conv_g
            unit_note = conv_note

        food = get_food_nutrition(db_path, target_id, grams=target_grams)
        if not food:
            if safety_sensitive:
                blocks.append(
                    f"- {item['food_name']}: I couldn't find verified data for this food, so I can't confirm it's safe."
                )
            else:
                blocks.append(f"- {item['food_name']}: Food record could not be loaded.")
            continue

        nut = food["nutrients"]
        paneer_note = None
        if food["food_id"] == "ifct:IFCT-L003":
            ref_paneer = get_food_nutrition(db_path, "in5k:mother-dairy-paneer", grams=food["grams"])
            if ref_paneer:
                rn = ref_paneer["nutrients"]
                paneer_note = (
                    f"Verified carb/sugar used: {ref_paneer['name']} ({ref_paneer['source']}) — "
                    f"Carbs: {rn['carbs_g']} g, Sugar: {rn['sugar_g']} g "
                    f"(IFCT2017 Paneer reports Carbs {nut['carbs_g']} g, Sugar {nut['sugar_g']} g — POSSIBLE_SOURCE_ERROR >3x)."
                )
                nut["carbs_g"] = rn["carbs_g"]
                nut["sugar_g"] = rn["sugar_g"]

        safety = evaluate_food_safety(food, conditions=conditions, user_allergies=allergies)
        other_safety = evaluate_food_safety(food, conditions=other_conditions, user_allergies=[]) if other_conditions else {"warnings": [], "requires_clinician_review": False}
        combined_warnings = list(safety["warnings"]) + [f"About the other person: {w}" for w in other_safety["warnings"]]
        combined_review = bool(safety["requires_clinician_review"] or other_safety["requires_clinician_review"])
        est_tag = " [ESTIMATE]" if food.get("provenance") == "estimate" else ""
        prep_state = food.get("preparation_state") or "unknown"
        grams_val = float(food.get("grams") or 100.0)
        kcal_100g = round(float(nut["calories_kcal"]) * (100.0 / grams_val), 1) if (nut.get("calories_kcal") is not None and grams_val > 0) else None
        lines = [
            f"{food['name']} ({food['grams']} g, {prep_state}){est_tag} — Source: {food['source']} [{food['license']}]",
            f"  Calories: {nut['calories_kcal']} kcal ({kcal_100g} kcal/100g) | Protein: {nut['protein_g']} g | Carbs: {nut['carbs_g']} g | Fat: {nut['fat_g']} g",
            f"  Fiber: {nut['fiber_g']} g | Sugar: {nut['sugar_g']} g | Sodium: {nut['sodium_mg']} mg | Potassium ({prep_state}): {nut['potassium_mg']} mg | Phosphorus ({prep_state}): {nut['phosphorus_mg']} mg",
        ]
        if paneer_note:
            lines.append(f"  {paneer_note}")
        grain_pulse_seed = bool(
            re.search(
                r"\b(chickpea|chana|rajma|lentil|dal|bean|oats|rice|quinoa|millet|wheat|corn|buckwheat|fennel|amaranth|barley|ragi|bajra|jowar|seed|seeds|sesame|flax|chia|poppy|mustard|cumin|coriander)\b",
                food["name"],
                re.I,
            )
        )
        if grain_pulse_seed and (
            (kcal_100g is not None and kcal_100g > 250.0 and (prep_state in ("raw", "dry") or is_meal_plan))
            or (is_meal_plan and kcal_100g is None and "puffed" in food["name"].lower())
        ):
            lines.append(
                f"  [DRY/RAW VALUE WARNING]: {kcal_100g} kcal/100g ({prep_state}). This value looks like a dry or raw energy density and may overstate cooked portions."
            )
        if prefer_micro and any(c.lower() in ("ckd", "kidney") for c in conditions):
            lines.append(
                f"  CKD preparation note: Values are for {prep_state} state; cooking or leaching (soaking/boiling and discarding water) can reduce potassium in some foods."
            )
        if food.get("provenance") == "estimate" and food.get("ingredients"):
            lines.append(f"  Recipe estimate ingredients: {', '.join(food['ingredients'])}")
        if assumption_note:
            lines.append(f"  {assumption_note}")
        if unit_note:
            lines.append(f"  {unit_note}")
        if res.get("cooked_assumption_note"):
            lines.append(f"  {res['cooked_assumption_note']}")
        if res.get("micronutrient_fallback_note"):
            lines.append(f"  Micronutrient source note: {res['micronutrient_fallback_note']}")
        ifct_usda_note = check_ifct_usda_diff(db_path, food)
        if ifct_usda_note:
            lines.append(f"  {ifct_usda_note}")
        if combined_warnings:
            lines.append("  Safety notices:")
            for w in combined_warnings:
                lines.append(f"   - {w}")
        if combined_review:
            lines.append("  Status: Needs clinician review")
        tool_docs.append({
            "name": food["name"],
            "grams": food["grams"],
            "preparation_state": prep_state,
            "source": food["source"],
            "provenance": food.get("provenance"),
            "kcal_per_100g": kcal_100g,
            "nutrients": nut,
            "warnings": combined_warnings,
        })
        blocks.append("\n".join(lines))

    if use_llm and tool_docs:
        llm_plan, rejected_nums = _generate_meal_plan_answer(message, tool_docs)
        if llm_plan:
            blocks.append(f"\n[Meal Plan Summary]\n{llm_plan}")
        elif rejected_nums:
            blocks.append(f"\n[Meal Plan Summary rejected ungrounded numbers: {rejected_nums} — showing verified macro printout]")

    blocks.append(f"\n{disc}")
    final_text = "\n".join(blocks)
    safe_text, _ = verify_output_safety(
        final_text,
        mentioned_foods=tool_docs,
        conditions=conditions,
        allergies=allergies,
        other_conditions=other_conditions,
    )
    return safe_text


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    parser.add_argument("--conditions", default="")
    parser.add_argument("--allergies", default="")
    parser.add_argument("--no-llm", action="store_true")
    parser.add_argument("--query", default=None)
    args = parser.parse_args()

    conds = [c.strip() for c in args.conditions.split(",") if c.strip()]
    allergs = [a.strip() for a in args.allergies.split(",") if a.strip()]

    if args.query:
        print(answer_query(args.db, args.query, conds, allergs, use_llm=not args.no_llm))
    else:
        print("Nutronics Prototype CLI (type 'exit' to quit)")
        while True:
            q = input("\nYou: ").strip()
            if q.lower() in ("exit", "quit"):
                break
            print("\nBot:\n" + answer_query(args.db, q, conds, allergs, use_llm=not args.no_llm))
