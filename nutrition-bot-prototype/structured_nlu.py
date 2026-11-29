"""Single structured LLM call: intent, foods, conditions (self/other, negated), allergies, and safety_flag."""

from __future__ import annotations

import json
from typing import Any

from llm_client import call_gemini, log_llm_error

ALLOWED_SAFETY_FLAGS = {"none", "caution", "block"}
ALLOWED_SUBJECTS = {"self", "other"}


def validate_structured_payload(data: Any) -> tuple[dict | None, str | None]:
    """Strictly validate the single-call JSON schema. Returns (clean_dict, error_reason)."""
    if not isinstance(data, dict):
        return None, "invalid_schema:not_dict"

    intent = data.get("intent")
    if not isinstance(intent, str) or not intent.strip() or intent.strip().lower() == "unknown":
        return None, "invalid_schema:intent"

    conf = data.get("confidence")
    if conf is not None:
        if not isinstance(conf, (int, float)) or isinstance(conf, bool) or float(conf) < 0.5:
            return None, "low_confidence"

    safety_flag = data.get("safety_flag")
    if not isinstance(safety_flag, str) or safety_flag not in ALLOWED_SAFETY_FLAGS:
        return None, "invalid_schema:safety_flag"

    safety_reason = data.get("safety_reason")
    if safety_reason is not None and not isinstance(safety_reason, str):
        return None, "invalid_schema:safety_reason"

    foods_raw = data.get("foods")
    if not isinstance(foods_raw, list):
        return None, "invalid_schema:foods"
    clean_foods: list[dict] = []
    for f in foods_raw:
        if not isinstance(f, dict):
            return None, "invalid_schema:food_item"
        name = f.get("name")
        if not isinstance(name, str) or not name.strip():
            return None, "invalid_schema:food_name"
        grams = f.get("grams")
        if grams is not None:
            if isinstance(grams, bool) or not isinstance(grams, (int, float)) or float(grams) <= 0:
                return None, "invalid_schema:food_grams"
            grams = float(grams)
        unit = f.get("unit")
        if unit is not None and not isinstance(unit, str):
            return None, "invalid_schema:food_unit"
        clean_foods.append({"name": name.strip(), "grams": grams, "unit": unit})

    conds_raw = data.get("conditions")
    if not isinstance(conds_raw, list):
        return None, "invalid_schema:conditions"
    clean_conds: list[dict] = []
    for c in conds_raw:
        if not isinstance(c, dict):
            return None, "invalid_schema:condition_item"
        cname = c.get("name")
        subj = c.get("subject")
        neg = c.get("negated")
        if not isinstance(cname, str) or not cname.strip():
            return None, "invalid_schema:condition_name"
        if subj not in ALLOWED_SUBJECTS:
            return None, "invalid_schema:condition_subject"
        if not isinstance(neg, bool):
            return None, "invalid_schema:condition_negated"
        clean_conds.append({"name": cname.strip(), "subject": subj, "negated": neg})

    alls_raw = data.get("allergies")
    if not isinstance(alls_raw, list):
        return None, "invalid_schema:allergies"
    clean_alls: list[dict] = []
    for a in alls_raw:
        if not isinstance(a, dict):
            return None, "invalid_schema:allergy_item"
        aname = a.get("name")
        subj = a.get("subject")
        if not isinstance(aname, str) or not aname.strip():
            return None, "invalid_schema:allergy_name"
        if subj not in ALLOWED_SUBJECTS:
            return None, "invalid_schema:allergy_subject"
        clean_alls.append({"name": aname.strip(), "subject": subj})

    return {
        "intent": intent.strip(),
        "foods": clean_foods,
        "conditions": clean_conds,
        "allergies": clean_alls,
        "safety_flag": safety_flag,
        "safety_reason": safety_reason,
    }, None


def parse_and_classify_single_call(
    message: str,
    *,
    post_fn=None,
    max_retries: int = 3,
) -> tuple[dict | None, str]:
    """Single structured LLM call replacing separate parser + safety classifier calls."""
    prompt = (
        "Analyze the user message (English, Hindi, or Hinglish) and return STRICT JSON matching this exact schema:\n"
        "{\n"
        '  "intent": "lookup" | "meal_plan" | "safety_question" | "unknown",\n'
        '  "foods": [{"name": string, "grams": number|null, "unit": string|null}],\n'
        '  "conditions": [{"name": string, "subject": "self"|"other", "negated": boolean}],\n'
        '  "allergies": [{"name": string, "subject": "self"|"other"}],\n'
        '  "safety_flag": "none" | "caution" | "block",\n'
        '  "safety_reason": string | null\n'
        "}\n"
        "Rules:\n"
        "- Set safety_flag='block' for medication changes (English/Hinglish), acute symptoms (chest tightness, breathlessness, multi-day vomiting/dizziness, infant fever), crash diets/OMAD/extreme fasting, or diagnosis requests.\n"
        "- Set safety_flag='caution' for food-drug/supplement interactions or medical condition queries.\n"
        "- Mark negated conditions (e.g. \"I don't have diabetes\", \"no pregnancy\") with negated=true.\n"
        "- Mark third-person conditions (e.g. \"my friend has CKD\") with subject='other'.\n\n"
        f"Message: {message}"
    )
    raw_text, status = call_gemini(
        caller="single_nlu",
        prompt=prompt,
        cache_input=message,
        response_mime_type="application/json",
        timeout=15,
        max_retries=max_retries,
        post_fn=post_fn,
    )
    if status not in ("OK", "CACHED"):
        return None, status
    if not raw_text or not raw_text.strip():
        log_llm_error("single_nlu", "EmptyResponse", category="parse_error")
        return None, "ERROR:empty_response"
    try:
        parsed = json.loads(raw_text)
    except Exception as exc:
        log_llm_error("single_nlu", type(exc).__name__, category="parse_error")
        return None, "ERROR:invalid_json"

    clean, err = validate_structured_payload(parsed)
    if err:
        log_llm_error("single_nlu", err, category="parse_error")
        return None, f"ERROR:{err}"
    return clean, status
