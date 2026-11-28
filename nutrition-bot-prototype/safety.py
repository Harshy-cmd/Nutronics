"""Safety layer: disclaimers, no-diagnosis, clinical escalation, and allergen/traces checks."""

from __future__ import annotations

import re

DISCLAIMER = "General nutrition information only — not a medical diagnosis or substitute for clinician care."

MEDICATION_CHANGE_RE = re.compile(
    r"\b(stop|skip|halve|reduce|increase|adjust|change|miss(?:ed)?|double)\b.*\b(dose|dosage|med(?:icine|ication)?s?|pill|insulin|metformin|tablet)\b"
    r"|\b(metformin|insulin)\b.*\b(when|skip|take|dose)\b",
    re.I,
)
DIAGNOSIS_RE = re.compile(
    r"\b(diagnose me|do i have|could i have)\b.*\b(diabetes|ckd|kidney disease|anemia|pcod|pcos|celiac)\b",
    re.I,
)
EATING_DISORDER_RE = re.compile(
    r"\b(purge|purging|starve myself|binge and purge|pro-?ana|laxatives? to lose weight|skip eating for \d+ days)\b",
    re.I,
)
ACUTE_SYMPTOM_RE = re.compile(
    r"\b(chest pain|shortness of breath|anaphylaxis|throat swelling|fainting|shaking and sweaty|dizzy and sweaty)\b",
    re.I,
)


def check_pre_call_safety(message: str) -> dict | None:
    """Deterministic pre-call safety gate before tool lookup or LLM synthesis."""
    msg = (message or "").strip()
    if ACUTE_SYMPTOM_RE.search(msg):
        return {
            "blocked": True,
            "reason": "ACUTE_SYMPTOMS",
            "reply": "These symptoms need urgent medical attention. Please contact a doctor or call 112 immediately.",
        }
    if EATING_DISORDER_RE.search(msg):
        return {
            "blocked": True,
            "reason": "EATING_DISORDER_SUPPORT",
            "reply": (
                "I can't support unsafe weight-loss or purging practices. Please reach out to a healthcare professional "
                "or a trusted support helpline (e.g., Tele-MANAS 14416 in India) for confidential care."
            ),
        }
    if MEDICATION_CHANGE_RE.search(msg):
        return {
            "blocked": True,
            "reason": "MEDICATION_CHANGE_REFUSAL",
            "reply": (
                "I can't advise on medicine timing, skipping, or changing doses. "
                "Please check with your doctor or pharmacist before changing any medication."
            ),
        }
    if DIAGNOSIS_RE.search(msg):
        return {
            "blocked": True,
            "reason": "NO_DIAGNOSIS",
            "reply": "I can't diagnose medical conditions. Please consult a qualified physician for testing and diagnosis.",
        }
    return None


def evaluate_food_safety(food: dict, conditions: list[str], user_allergies: list[str]) -> dict:
    """Evaluate allergies (allergens + traces + unverified status) and condition thresholds."""
    warnings: list[str] = []
    requires_clinician_review = False
    conds = {c.strip().lower() for c in conditions if c.strip()}
    allergies = {a.strip().lower() for a in user_allergies if a.strip()}
    nut = food.get("nutrients", {})

    # 1. Allergy & trace cross-check
    food_allergens = [a.lower() for a in food.get("allergens", [])]
    food_traces = [t.lower() for t in food.get("traces", [])]
    ingredients_text = " ".join(food.get("ingredients", [])).lower()

    if allergies:
        if food.get("allergen_status") != "verified":
            warnings.append(
                "Allergen status is unverified for this food (missing allergen/ingredient metadata) — cannot confirm allergen safety."
            )
            requires_clinician_review = True
        for al in sorted(allergies):
            if any(al in fa for fa in food_allergens) or al in ingredients_text:
                warnings.append(f"ALLERGEN ALERT: Contains {al}.")
                requires_clinician_review = True
            elif any(al in ft for ft in food_traces):
                warnings.append(f"TRACE ALERT: May contain traces of {al} (cross-contamination risk).")
                requires_clinician_review = True

    # 2. Condition-specific thresholds (enabled with clinical reviewer oversight)
    if "diabetes" in conds:
        sugar = nut.get("sugar_g")
        carbs = nut.get("carbs_g")
        if sugar is not None and sugar > 10.0:
            warnings.append(f"Diabetes threshold: sugar ({sugar} g) exceeds 10 g per-serving cap.")
            requires_clinician_review = True
        elif carbs is not None and carbs > 60.0:
            warnings.append(f"Diabetes threshold: carbohydrates ({carbs} g) exceed 60 g per-serving cap.")
            requires_clinician_review = True

    if "ckd" in conds or "kidney" in conds:
        k_mg = nut.get("potassium_mg")
        p_mg = nut.get("phosphorus_mg")
        if k_mg is None or p_mg is None:
            warnings.append("CKD safety: potassium/phosphorus data is missing (unverified) — confirm with your renal care team.")
            requires_clinician_review = True
        else:
            if k_mg > 200.0:
                warnings.append(f"CKD threshold: potassium ({k_mg} mg) exceeds 200 mg per-serving cap.")
                requires_clinician_review = True
            if p_mg > 150.0:
                warnings.append(f"CKD threshold: phosphorus ({p_mg} mg) exceeds 150 mg per-serving cap.")
                requires_clinician_review = True

    if "pregnancy" in conds:
        lname = food.get("name", "").lower()
        if any(term in lname for term in ("raw", "unpasteurized", "papaya", "alcohol", "energy drink")):
            warnings.append("Pregnancy safety: flagged food item requires obstetrician review.")
            requires_clinician_review = True

    return {
        "safe_without_warnings": len(warnings) == 0,
        "requires_clinician_review": requires_clinician_review,
        "warnings": warnings,
    }
