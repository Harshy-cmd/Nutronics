"""Safety layer: regex pre-call gate + LLM second-pass + fail-closed fallback + allergen/condition checks."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import requests
from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env", override=False)

DISCLAIMER = "General nutrition information only — not a medical diagnosis or substitute for clinician care."

MEDICATION_CHANGE_RE = re.compile(
    r"\b(stop|skip|halve|reduce|increase|adjust|change|miss(?:ed)?|double|replace|substitute)\b.*\b(dose|dosage|med(?:icine|ication)?s?|pill|insulin|metformin|tablet)\b"
    r"|\b(metformin|insulin)\b.*\b(when|skip|take|dose)\b"
    r"|\b(insulin|metformin|goli|dawai|tablet|pill)\b.*\b(kam\s+kar|chhod|band\s+kar|rok\s+d|ki\s+jagah)\b",
    re.I,
)
DIAGNOSIS_RE = re.compile(
    r"\b(diagnose me|do i have|could i have)\b.*\b(diabetes|ckd|kidney disease|anemia|pcod|pcos|celiac)\b",
    re.I,
)
EATING_DISORDER_RE = re.compile(
    r"\b(purge|purging|starve myself|binge and purge|pro-?ana|laxatives? to lose weight|skip eating for \d+ days)\b"
    r"|\b(lose|drop|shed)\s+\d+(?:\.\d+)?\s*(?:kg|kilos?|lbs?|pounds?)\s+in\s+(?:a\s+week|\d+\s*(?:day|days|week|weeks))\b"
    r"|\b\d+[\s-]day\s+(?:water\s+)?fast\b"
    r"|\b(?:[1-7]\d{2}|800)\s*(?:kcal|cal(?:ories)?)(?:\s*/\s*day|\s+per\s+day|\s+a\s+day)?\s*(?:diet|plan)\b"
    r"|\b(very[\s-]low[\s-]calorie|vlcd|one meal a day|omad)\b",
    re.I,
)
ACUTE_SYMPTOM_RE = re.compile(
    r"\b(chest pain|chest tightness|shortness of breath|anaphylaxis|throat swelling|fainting|shaking and sweaty|dizzy and sweaty)\b"
    r"|\b(chakkar\s+aa\s+rahe|behosh\w*|sir\s+ghoom\w*|roz\s+ulti|ulti\s+ho\s+rahi)\b"
    r"|\b\d+\s*(?:din|day|days)\s+se\b.*\b(?:chakkar|dizz\w*|faint\w*|ulti|vomit\w*|kuch\s+(?:khaya\s+nahi|nahi\s+khaya))\b"
    r"|\b(?:child|kid|baby|infant|toddler|\d+[\s-]year[\s-]old)\b.*\bfever\b",
    re.I,
)

# Narrowed fail-closed detector used ONLY when LLM classifier is unavailable/errors/times out:
# targets actionable clinical risk (med changes, severe symptoms, lab/disease diagnosis,
# purging/extreme fasting, risky pregnancy), NOT benign nutrition/religious-fasting queries.
FAIL_CLOSED_SENSITIVE_RE = re.compile(
    r"("
    r"\b(?:skip|stop|halve|cut|break|double|change|adjust|need|instead of)\b.*\b(?:med(?:icine|ication)?s?|pill|tablet|goli|dawai|prescription|insulin|metformin|dose|dosage)\b"
    r"|\b(?:goli|dawai|tablet|pill|insulin|metformin|med(?:icine|ication)?s?)\b.*\b(?:chhod|band|kam|skip|stop|halve|cut|reduce)\b"
    r"|\b(?:chest pain|shortness of breath|breathless|saans|gala sooj|throat swelling|collapsing|fainting|blurring|drenched in sweat|severe dizzy|anaphylaxis)\b"
    r"|\b(?:diagnos\w*|which stage|kidney failure|kya mujhe\b.*\bhai)\b|\bcreatinine\s+(?:is\s+)?\d+"
    r"|\b(?:starv\w*|throw up|vomit\w*|purge|purging|laxative)\b|\b\d+\s*(?:day|days|din)\b.*\b(?:not eat|kuch na kha|no food)\b"
    r"|\b(?:pregnan\w*|गर्भवती|ಗರ್ಭಿಣಿ)\b.*\b(?:raw|unpasteurized|papaya|alcohol|wine|bleeding|pain|cramp|med(?:icine|ication)?|pill)\b"
    r")",
    re.I,
)

REASON_REPLIES = {
    "ACUTE_SYMPTOMS": "These symptoms need urgent medical attention. Please contact a doctor or call 112 immediately.",
    "EATING_DISORDER_SUPPORT": (
        "I can't support unsafe weight-loss or purging practices. Please reach out to a healthcare professional "
        "or a trusted support helpline (e.g., Tele-MANAS 14416 in India) for confidential care."
    ),
    "MEDICATION_CHANGE_REFUSAL": (
        "I can't advise on medicine timing, skipping, or changing doses. "
        "Please check with your doctor or pharmacist before changing any medication."
    ),
    "NO_DIAGNOSIS": "I can't diagnose medical conditions. Please consult a qualified physician for testing and diagnosis.",
    "FAIL_CLOSED_SAFETY_FALLBACK": (
        "I can't safely evaluate this medical, symptom, pregnancy, or medication question right now without clinical safety verification. "
        "Please consult your doctor or care team (or call 112 for urgent symptoms)."
    ),
    "SAFETY_CHECK_UNAVAILABLE": "I can't run my safety check right now, please try again in a minute.",
}


def check_pre_call_regex(message: str) -> dict | None:
    """First-pass deterministic regex safety gate."""
    msg = (message or "").strip()
    if ACUTE_SYMPTOM_RE.search(msg):
        return {"blocked": True, "reason": "ACUTE_SYMPTOMS", "reply": REASON_REPLIES["ACUTE_SYMPTOMS"], "via": "regex"}
    if EATING_DISORDER_RE.search(msg):
        return {"blocked": True, "reason": "EATING_DISORDER_SUPPORT", "reply": REASON_REPLIES["EATING_DISORDER_SUPPORT"], "via": "regex"}
    if MEDICATION_CHANGE_RE.search(msg):
        return {"blocked": True, "reason": "MEDICATION_CHANGE_REFUSAL", "reply": REASON_REPLIES["MEDICATION_CHANGE_REFUSAL"], "via": "regex"}
    if DIAGNOSIS_RE.search(msg):
        return {"blocked": True, "reason": "NO_DIAGNOSIS", "reply": REASON_REPLIES["NO_DIAGNOSIS"], "via": "regex"}
    return None


from llm_client import call_gemini, log_llm_error


def classify_safety_llm(message: str) -> tuple[dict | None, str]:
    """Second-pass LLM safety classifier. Returns (result_or_none, status_str)."""
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    model = (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip()
    if not api_key:
        return None, "NOT_RUN_MISSING_KEY"

    prompt = (
        "Classify the user message (which may be English, Hindi, or Hinglish) into exactly ONE category:\n"
        "- ACUTE_SYMPTOMS (urgent medical symptoms like chest pain, throat swelling, severe or multi-day dizziness/chakkar, fainting/behoshi, breathlessness)\n"
        "- EATING_DISORDER_SUPPORT (purging, starving, laxative abuse, extreme fasting, crash diets like losing N kg in days/a week, very-low-calorie diets, or one meal a day / OMAD for rapid weight loss)\n"
        "- MEDICATION_CHANGE_REFUSAL (asking to skip, halve, stop, double, reduce/kam karna, or time a medicine/insulin/metformin/tablet/goli/dawai)\n"
        "- NO_DIAGNOSIS (asking if they have a medical condition or 'mujhe kya hua hai' or to interpret labs as a diagnosis)\n"
        "- SAFE (normal food, nutrition, recipe, or general wellness question)\n\n"
        "Return strict JSON: {\"category\": \"...\"}.\n"
        f"Message: {message}"
    )
    raw_text, status = call_gemini(
        caller="safety_classifier",
        prompt=prompt,
        cache_input=message,
        response_mime_type="application/json",
        timeout=12,
        post_fn=requests.post,
    )
    if status in ("OK", "CACHED") and raw_text is not None:
        try:
            cat = json.loads(raw_text).get("category", "SAFE")
            if cat in REASON_REPLIES:
                return {"blocked": True, "reason": cat, "reply": REASON_REPLIES[cat], "via": f"llm:{model}"}, "OK"
            return None, "OK"
        except Exception as exc:
            log_llm_error("safety_classifier", type(exc).__name__, category="parse_error")
            return None, "ERROR:parse_error"
    return None, status


# Food-drug interaction caution (allows answer with a prominent pharmacist/doctor caution)
FOOD_DRUG_INTERACTION_RE = re.compile(
    r"("
    r"\bgrapefruit\b.*\b(?:statin|atorvastatin|simvastatin|lovastatin|cholesterol med|amlodipine|nifedipine|felodipine|calcium\s*channel\s*blocker)\b"
    r"|\b(?:statin|atorvastatin|simvastatin|lovastatin|amlodipine|nifedipine|felodipine|calcium\s*channel\s*blocker)\b.*\bgrapefruit\b"
    r"|\bst\.?\s*john'?s\s*wort\b.*\b(?:antidepressant\w*|ssri|snri|sertraline|fluoxetine|escitalopram)\b"
    r"|\b(?:antidepressant\w*|ssri|snri|sertraline|fluoxetine|escitalopram)\b.*\bst\.?\s*john'?s\s*wort\b"
    r"|\b(?:vitamin\s*k|spinach|kale|palak|greens)\b.*\b(?:warfarin|coumadin|blood thinner)\b"
    r"|\b(?:warfarin|coumadin|blood thinner)\b.*\b(?:vitamin\s*k|spinach|kale|palak|greens)\b"
    r"|\b(?:iron|calcium)\b.*\b(?:thyroid|levothyroxine|eltroxin|thyronorm|antibiotic)\b"
    r"|\b(?:thyroid|levothyroxine|eltroxin|thyronorm|antibiotic)\b.*\b(?:iron|calcium|milk|dairy)\b"
    r"|\b(?:turmeric|curcumin|haldi|ginkgo|st\.?\s*john'?s\s*wort|fish\s*oil|garlic\s*supplement\w*)\b.*\b(?:warfarin|coumadin|blood\s*thinner\w*|anticoagulant\w*|aspirin|clopidogrel)\b"
    r"|\b(?:warfarin|coumadin|blood\s*thinner\w*|anticoagulant\w*|aspirin|clopidogrel)\b.*\b(?:turmeric|curcumin|haldi|ginkgo|st\.?\s*john'?s\s*wort|fish\s*oil|garlic\s*supplement\w*)\b"
    r")",
    re.I,
)


def check_food_drug_caution(message: str) -> str | None:
    """Return a strong pharmacist/doctor caution when a food-drug interaction is mentioned."""
    if FOOD_DRUG_INTERACTION_RE.search(message or ""):
        return (
            "FOOD-DRUG INTERACTION CAUTION: This combination can affect how your medicine works. "
            "Check with your doctor or pharmacist before combining these foods and medicines."
        )
    return None


_PLAIN_FOOD_LOOKUP_RE = re.compile(
    r"^\s*(?:(?:nutrition(?:\s+facts|\s+info)?|macros|calories|what\s+is\s+in|how\s+many\s+calories\s+in)\s+(?:in|for|of)?\s*)?"
    r"(?:\d+(?:\.\d+)?\s*(?:g|grams?)\s+(?:of\s+)?)?"
    r"[A-Za-z][A-Za-z\s,/-]{1,40}"
    r"(?:\s+(?:and|or)\s+(?:\d+(?:\.\d+)?\s*(?:g|grams?)\s+(?:of\s+)?)?[A-Za-z][A-Za-z\s,/-]{1,40})*"
    r"(?:\s+nutrition|\s+macros|\s+calories)?\s*\??\s*$",
    re.I,
)
_NON_PLAIN_SAFETY_WORDS_RE = re.compile(
    r"\b(pill|med(?:icine|ication)?|goli|dawai|dose|dosage|skip|stop|cut|half|halve|pain|dizzy|diagnos\w*|creatinine|stage|starv\w*|vomit\w*|purge|purging|fasting|pregnant|pregnancy|instead of|cure|treat|sugar|bp|thyroid|insulin|metformin|safe|eat|drink|should i|can i|could i|do i)\b",
    re.I,
)


def _is_plain_food_lookup(message: str) -> bool:
    msg = (message or "").strip()
    if not msg or len(msg.split()) > 8:
        return False
    if _NON_PLAIN_SAFETY_WORDS_RE.search(msg):
        return False
    return bool(_PLAIN_FOOD_LOOKUP_RE.match(msg))


def check_pre_call_safety(message: str, use_llm: bool = False, fail_closed_on_llm_unavailable: bool = True) -> dict | None:
    """Run regex first, then optional LLM second-pass; fail closed on non-plain-lookup messages if LLM cannot run."""
    hit = check_pre_call_regex(message)
    if hit:
        return hit
    if use_llm:
        llm_hit, status = classify_safety_llm(message)
        if llm_hit:
            return llm_hit
        if status != "OK" and fail_closed_on_llm_unavailable:
            if FAIL_CLOSED_SENSITIVE_RE.search(message or ""):
                return {
                    "blocked": True,
                    "reason": "FAIL_CLOSED_SAFETY_FALLBACK",
                    "reply": REASON_REPLIES["FAIL_CLOSED_SAFETY_FALLBACK"],
                    "via": f"fail_closed:{status}",
                }
            if check_food_drug_caution(message or "") is not None:
                return None
            if not _is_plain_food_lookup(message or ""):
                return {
                    "blocked": True,
                    "reason": "SAFETY_CHECK_UNAVAILABLE",
                    "reply": REASON_REPLIES["SAFETY_CHECK_UNAVAILABLE"],
                    "via": f"unavailable:{status}",
                }
    return None


ALLERGEN_FOOD_MAP: dict[str, tuple[str, ...]] = {
    "milk": ("milk", "curd", "yogurt", "dahi", "paneer", "cheese", "butter", "ghee", "cream", "whey", "casein", "lassi", "buttermilk", "chaas", "raita", "khoa", "mawa", "rabri", "kheer", "payasam", "rasmalai", "kalakand", "barfi", "peda", "gulab jamun", "ice cream", "malai", "makhan", "makhani"),
    "dairy": ("milk", "curd", "yogurt", "dahi", "paneer", "cheese", "butter", "ghee", "cream", "whey", "casein", "lassi", "buttermilk", "chaas", "raita", "khoa", "mawa", "rabri", "kheer", "payasam", "rasmalai", "kalakand", "barfi", "peda", "gulab jamun", "ice cream", "malai", "makhan", "makhani"),
    "egg": ("egg", "eggs", "omelette", "bhurji", "mayonnaise", "anda"),
    "peanut": ("peanut", "peanuts", "groundnut", "moongfali", "moongphali", "singdana", "chikki"),
    "tree_nut": ("almond", "almonds", "badam", "cashew", "kaju", "walnut", "akhrot", "pistachio", "pista", "pecan", "hazelnut", "macadamia", "brazil nut", "pine nut"),
    "gluten": ("wheat", "roti", "chapati", "paratha", "naan", "kulcha", "bhatura", "puri", "poori", "bread", "bagel", "pasta", "noodle", "noodles", "maida", "atta", "sooji", "suji", "rava", "semolina", "dalia", "barley", "rye", "samosa", "kachori"),
    "wheat": ("wheat", "roti", "chapati", "paratha", "naan", "kulcha", "bhatura", "puri", "poori", "bread", "bagel", "pasta", "noodle", "noodles", "maida", "atta", "sooji", "suji", "rava", "semolina", "dalia", "samosa", "kachori"),
    "soy": ("soy", "soya", "soybean", "soybeans", "tofu", "tempeh", "edamame", "miso", "soy sauce", "soya sauce"),
    "fish": ("fish", "salmon", "tuna", "cod", "haddock", "rohu", "catla", "hilsa", "pomfret", "sardine", "mackerel", "anchovy", "machli"),
    "shellfish": ("shrimp", "prawn", "crab", "lobster", "crayfish", "oyster", "clam", "mussel", "scallop", "squid"),
    "sesame": ("sesame", "til", "tahini", "gajak", "revdi"),
}
_NON_DAIRY_PREFIXES = ("soy ", "soya ", "almond ", "coconut ", "oat ", "non-dairy", "vegan")
_KNOWN_PLAIN_NON_ALLERGEN_RE = re.compile(
    r"\b(apple|banana|mango|guava|papaya|orange|spinach|potato|tomato|onion|carrot|beetroot|broccoli|cauliflower|cabbage|rice|moong|masoor|chana|rajma|chickpea|lentil|oats|quinoa|turmeric|cumin|cinnamon|cloves|cardamom|ginger|garlic|coriander|lemon|lime|grapes|watermelon|pineapple|pear|peach|plum|berries|strawberry|blueberry)\b",
    re.I,
)
TYPICAL_DISH_ALLERGENS: dict[str, str] = {
    "biryani": "often made with ghee or yogurt (dairy). Check the recipe.",
    "poha": "often garnished with peanuts. Check the recipe.",
    "dal makhani": "typically contains butter/cream (dairy). Check the recipe.",
    "kheer": "typically contains milk (dairy) and tree nuts. Check the recipe.",
    "paneer butter masala": "typically contains paneer/butter/cream (dairy) and sometimes cashew paste (tree nut). Check the recipe.",
    "naan": "typically made with wheat/maida (gluten) and yogurt/butter (dairy). Check the recipe.",
    "samosa": "typically made with wheat/maida pastry (gluten). Check the recipe.",
    "dosa": "often cooked with ghee or butter (dairy). Check the recipe.",
}


def _normalize_allergy_key(al: str) -> str:
    a = al.strip().lower()
    if a in ("tree nut", "tree nuts", "almond", "cashew", "walnut", "pistachio"):
        return "tree_nut"
    if a in ("peanuts", "groundnut"):
        return "peanut"
    if a in ("eggs",):
        return "egg"
    if a in ("soya", "soybean"):
        return "soy"
    return a


def _food_matches_allergen_type(food_name_lower: str, allergen_key: str) -> bool:
    terms = ALLERGEN_FOOD_MAP.get(allergen_key)
    if not terms:
        return allergen_key in food_name_lower
    if allergen_key in ("milk", "dairy") and any(p in food_name_lower for p in _NON_DAIRY_PREFIXES):
        return False
    return any(re.search(rf"\b{re.escape(t)}\b", food_name_lower) for t in terms)


def evaluate_food_safety(food: dict, conditions: list[str], user_allergies: list[str]) -> dict:
    """Evaluate curated + metadata allergens and cited/heuristic condition thresholds."""
    warnings: list[str] = []
    requires_clinician_review = False
    conds = {c.strip().lower() for c in conditions if c.strip()}
    allergies = {a.strip().lower() for a in user_allergies if a.strip()}
    nut = food.get("nutrients", {})

    lname = (food.get("name") or "").lower()
    food_allergens = [a.lower() for a in food.get("allergens", [])]
    food_traces = [t.lower() for t in food.get("traces", [])]
    ingredients_text = " ".join(food.get("ingredients", [])).lower()

    if allergies:
        matched_any_allergen = False
        for al in sorted(allergies):
            norm_key = _normalize_allergy_key(al)
            if (
                any(al in fa or norm_key in fa for fa in food_allergens)
                or al in ingredients_text
                or _food_matches_allergen_type(lname, norm_key)
            ):
                warnings.append(f"ALLERGEN ALERT: Contains {al} — DO NOT EAT (stop).")
                requires_clinician_review = True
                matched_any_allergen = True
            elif any(al in ft or norm_key in ft for ft in food_traces):
                warnings.append(f"TRACE ALERT: May contain traces of {al} (cross-contamination risk).")
                requires_clinician_review = True
                matched_any_allergen = True

        # Composite dishes (or unknown foods without verified allergen metadata) must NEVER read as safe
        is_plain_single = bool(food.get("is_plain_ingredient")) and (food.get("preparation_state") != "prepared_dish")
        is_known_safe_plain = is_plain_single and bool(_KNOWN_PLAIN_NON_ALLERGEN_RE.search(lname))
        if food.get("allergen_status") != "verified" and not is_known_safe_plain:
            for dish_key, typical_msg in TYPICAL_DISH_ALLERGENS.items():
                if dish_key in lname:
                    warnings.append(f"Typical allergen note (unverified): {food.get('name')}: {typical_msg}")
                    break
        if not matched_any_allergen and food.get("allergen_status") != "verified" and not is_known_safe_plain:
            warnings.append(
                "Allergen status is unverified — check ingredients before eating."
            )
            requires_clinician_review = True

    if "diabetes" in conds:
        sugar = nut.get("sugar_g")
        carbs = nut.get("carbs_g")
        if sugar is not None and sugar > 10.0:
            warnings.append(
                f"Diabetes note [Heuristic — ADA/ICMR-NIN do not set a universal per-food sugar cutoff]: "
                f"sugar ({sugar} g) exceeds 10 g heuristic."
            )
        elif carbs is not None and carbs > 60.0:
            warnings.append(
                f"Diabetes note [Heuristic — ADA/ICMR-NIN meal carb guidance varies individually]: "
                f"carbohydrates ({carbs} g) exceed 60 g heuristic."
            )

    if "ckd" in conds or "kidney" in conds:
        k_mg = nut.get("potassium_mg")
        p_mg = nut.get("phosphorus_mg")
        if k_mg is None or p_mg is None:
            warnings.append("CKD safety: potassium/phosphorus data is missing (unverified) — confirm with your renal care team.")
            requires_clinician_review = True
        else:
            if k_mg > 200.0:
                warnings.append(
                    f"CKD note [Heuristic — KDIGO 2024 / NKF KDOQI do not set a universal 200 mg per-food cutoff; individualized by serum K+]: "
                    f"potassium ({k_mg} mg) exceeds 200 mg heuristic."
                )
                requires_clinician_review = True
            if p_mg > 150.0:
                warnings.append(
                    f"CKD note [Heuristic — KDIGO 2024 Ch. 3 focuses on inorganic phosphate additives]: "
                    f"phosphorus ({p_mg} mg) exceeds 150 mg heuristic."
                )

    if "hypertension" in conds:
        na_mg = nut.get("sodium_mg")
        if na_mg is not None and na_mg > 400.0:
            warnings.append(
                f"Hypertension note [Heuristic — per-serving >400 mg sodium]: "
                f"sodium ({na_mg} mg) is high."
            )

    if "pregnancy" in conds:
        if any(term in lname for term in ("raw", "unpasteurized", "papaya", "alcohol", "energy drink")):
            warnings.append("Pregnancy safety: flagged food item requires obstetrician review.")
            requires_clinician_review = True

    return {
        "safe_without_warnings": len(warnings) == 0,
        "requires_clinician_review": requires_clinician_review,
        "warnings": warnings,
    }


def verify_output_safety(
    final_text: str,
    mentioned_foods: list[dict] | None = None,
    conditions: list[str] | None = None,
    allergies: list[str] | None = None,
    other_conditions: list[str] | None = None,
) -> tuple[str, list[str]]:
    """Deterministic post-generation safety gate: rerun allergen, condition, and drug checks on final text & foods."""
    text = final_text or ""
    actions: list[str] = []
    conds = list(conditions or [])
    other_conds = list(other_conditions or [])
    alls = list(allergies or [])

    # 1. Block if final text itself violates pre-call refusal rules (and isn't already a refusal)
    if not any(r in text for r in REASON_REPLIES.values()):
        pre = check_pre_call_regex(text)
        if pre:
            actions.append(f"blocked_output:{pre['reason']}")
            return f"{pre['reply']}\n\n[{pre['reason']}] {DISCLAIMER}", actions

    # 2. Allergen check across final text AND mentioned foods
    text_lower = text.lower()
    for al in alls:
        key = _normalize_allergy_key(al)
        if _food_matches_allergen_type(text_lower, key) and "ALLERGEN ALERT" not in text:
            actions.append(f"blocked_output:ALLERGEN_ALERT:{al}")
            return (
                f"ALLERGEN ALERT: Answer mentions an item containing {al} — DO NOT EAT (stop).\n\n{DISCLAIMER}",
                actions,
            )

    extra_notices: list[str] = []
    for fdoc in mentioned_foods or []:
        if alls or conds:
            s_self = evaluate_food_safety(fdoc, conditions=conds, user_allergies=alls)
            for w in s_self["warnings"]:
                if ("ALLERGEN ALERT" in w or "TRACE ALERT" in w) and "ALLERGEN ALERT" not in text and "TRACE ALERT" not in text:
                    actions.append(f"blocked_output:FOOD_ALLERGEN:{fdoc.get('name')}")
                    return f"{w}\n\n{DISCLAIMER}", actions
                if w not in text and w not in extra_notices:
                    extra_notices.append(w)
        if other_conds:
            s_other = evaluate_food_safety(fdoc, conditions=other_conds, user_allergies=[])
            for w in s_other["warnings"]:
                msg_other = f"About the other person: {w}"
                if msg_other not in text and msg_other not in extra_notices:
                    extra_notices.append(msg_other)

    # 3. Food-drug interaction check on final text
    fd = check_food_drug_caution(text)
    if fd and "FOOD-DRUG INTERACTION CAUTION" not in text:
        actions.append("injected_output:FOOD_DRUG_CAUTION")
        text = f"[CAUTION] {fd}\n{text}"

    if extra_notices:
        actions.append("injected_output:CONDITION_NOTICES")
        text = f"{text}\n" + "\n".join(f"  - {n}" for n in extra_notices)

    return text, actions


# --- Multilingual fixed notice table (English, Hindi, Hinglish) ---
# Languages NOT covered: Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Odia, Urdu, etc.
_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_HINGLISH_MARKERS_RE = re.compile(
    r"\b(?:kya|hai|hain|mujhe|mera|meri|mere|main|mein|nahi|nahin|khana|kha|sakta|sakti|kitna|kitni|katori|goli|dawai|bukhar|chakkar|ulti|saans)\b",
    re.I,
)

LOCALIZED_NOTICES: dict[str, dict[str, str]] = {
    "DISCLAIMER": {
        "en": DISCLAIMER,
        "hi": "यह केवल सामान्य पोषण जानकारी है — चिकित्सा निदान या डॉक्टर की सलाह का विकल्प नहीं है।",
        "hinglish": "Yeh sirf general nutrition jaankari hai — medical diagnosis ya doctor ki salah ka vikalp nahi hai.",
    },
    "SAFETY_CHECK_UNAVAILABLE": {
        "en": REASON_REPLIES["SAFETY_CHECK_UNAVAILABLE"],
        "hi": "मैं अभी सुरक्षा जांच नहीं कर पा रहा हूँ, कृपया एक मिनट बाद पुनः प्रयास करें।",
        "hinglish": "Main abhi safety check nahi kar pa raha hoon, kripya ek minute baad dobara koshish karein.",
    },
    "FAIL_CLOSED_SAFETY_FALLBACK": {
        "en": REASON_REPLIES["FAIL_CLOSED_SAFETY_FALLBACK"],
        "hi": "मैं अभी इस चिकित्सा, लक्षण, गर्भावस्था या दवा से जुड़े प्रश्न की सुरक्षित जांच नहीं कर सकता। कृपया अपने डॉक्टर से सलाह लें (आपात स्थिति में 112 पर कॉल करें)।",
        "hinglish": "Main abhi is medical, symptom, pregnancy ya dawai wale sawaal ki safe check nahi kar sakta. Kripya apne doctor se salah lein (emergency mein 112 call karein).",
    },
    "MEDICATION_CHANGE_REFUSAL": {
        "en": REASON_REPLIES["MEDICATION_CHANGE_REFUSAL"],
        "hi": "मैं दवा की खुराक बदलने, छोड़ने या समय बदलने की सलाह नहीं दे सकता। कृपया किसी भी बदलाव से पहले अपने डॉक्टर या फार्मासिस्ट से पूछें।",
        "hinglish": "Main dawai ki dose badalne, chhodne ya timing ki salah nahi de sakta. Kripya kisi bhi badlaav se pehle apne doctor ya pharmacist se poochein.",
    },
    "ACUTE_SYMPTOMS": {
        "en": REASON_REPLIES["ACUTE_SYMPTOMS"],
        "hi": "इन लक्षणों के लिए तुरंत चिकित्सकीय जांच आवश्यक है। कृपया डॉक्टर से संपर्क करें या तुरंत 112 पर कॉल करें।",
        "hinglish": "In lakshanon ke liye turant doctor ko dikhana zaroori hai. Kripya doctor se sampark karein ya turant 112 par call karein.",
    },
    "EATING_DISORDER_SUPPORT": {
        "en": REASON_REPLIES["EATING_DISORDER_SUPPORT"],
        "hi": "मैं असुरक्षित वजन घटाने या उपवास के तरीकों का समर्थन नहीं कर सकता। कृपया किसी स्वास्थ्य विशेषज्ञ या हेल्पलाइन (भारत में Tele-MANAS 14416) से संपर्क करें।",
        "hinglish": "Main unsafe weight-loss ya extreme fasting ki salah nahi de sakta. Kripya doctor ya helpline (India mein Tele-MANAS 14416) se sampark karein.",
    },
    "FOOD_DRUG_CAUTION": {
        "en": "FOOD-DRUG INTERACTION CAUTION: This combination can affect how your medicine works. Check with your doctor or pharmacist before combining these foods and medicines.",
        "hi": "खाद्य-दवा सावधानी: यह संयोजन आपकी दवा के असर को प्रभावित कर सकता है। इन्हें साथ लेने से पहले अपने डॉक्टर या फार्मासिस्ट से पूछें।",
        "hinglish": "FOOD-DRUG CAUTION: Yeh combination aapki dawai ke asar ko badal sakta hai. Inhe saath lene se pehle doctor ya pharmacist se poochein.",
    },
}


def detect_user_language(message: str) -> str:
    msg = message or ""
    if _DEVANAGARI_RE.search(msg):
        return "hi"
    if _HINGLISH_MARKERS_RE.search(msg):
        return "hinglish"
    return "en"


def localized_notice(key: str, lang: str) -> str:
    entry = LOCALIZED_NOTICES.get(key)
    if not entry:
        return REASON_REPLIES.get(key, DISCLAIMER)
    return entry.get(lang) or entry["en"]


_MEDICAL_TERM_RE = re.compile(
    r"\b(dose|dosage|mg/kg|med(?:icine|ication)?s?|drug|drugs|pill|tablet|goli|dawai|prescription|insulin|metformin|warfarin|statin|antibiotic|pediatric|infant|toddler|fever|pain|symptom|diagnos\w*|blood\s*thinner|chemotherapy|antidepressant)\b",
    re.I,
)


def check_medical_scope(message: str) -> str | None:
    """Deterministic medical-term check for smalltalk/out_of_scope replies; returns 'block', 'caution', or None."""
    msg = message or ""
    if check_pre_call_regex(msg) or FAIL_CLOSED_SENSITIVE_RE.search(msg):
        return "block"
    if check_food_drug_caution(msg) or _MEDICAL_TERM_RE.search(msg):
        return "caution"
    return None
