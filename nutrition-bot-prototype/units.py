"""Household unit to grams conversion table with food-type specificity and approximate ranges."""

from __future__ import annotations

import re

# Each entry: (default_grams, range_str)
# Keyed by (unit_key, food_category) with ("*",) fallback.
UNIT_GRAM_TABLE: dict[tuple[str, str], tuple[float, str]] = {
    # Roti / chapati
    ("roti", "*"): (40.0, "30–50 g"),
    ("chapati", "*"): (40.0, "30–50 g"),
    # Katori (Indian small bowl ~150 ml)
    ("katori", "dal_curry"): (150.0, "130–170 g"),
    ("katori", "rice_grain"): (160.0, "140–180 g"),
    ("katori", "dairy"): (150.0, "130–170 g"),
    ("katori", "*"): (150.0, "130–170 g"),
    # Bowl
    ("bowl", "dal_curry"): (220.0, "180–260 g"),
    ("bowl", "rice_grain"): (200.0, "170–240 g"),
    ("bowl", "*"): (200.0, "160–250 g"),
    # Cup (~240 ml)
    ("cup", "liquid"): (240.0, "220–250 g"),
    ("cup", "rice_grain"): (180.0, "150–200 g"),
    ("cup", "dal_curry"): (240.0, "210–260 g"),
    ("cup", "*"): (200.0, "150–240 g"),
    # Glass (~250 ml)
    ("glass", "milk"): (240.0, "220–250 g"),
    ("glass", "lassi_buttermilk"): (250.0, "220–300 g"),
    ("glass", "*"): (240.0, "200–280 g"),
    # Spoons
    ("tbsp", "oil_ghee"): (14.0, "13–15 g"),
    ("tbsp", "*"): (15.0, "12–18 g"),
    ("tsp", "oil_ghee"): (4.5, "4–5 g"),
    ("tsp", "*"): (5.0, "4–6 g"),
    # Plate / serving / piece / slice / ml
    ("plate", "*"): (300.0, "250–380 g"),
    ("serving", "*"): (150.0, "120–200 g"),
    ("slice", "bread"): (30.0, "25–40 g"),
    ("slice", "*"): (30.0, "20–45 g"),
    ("piece", "paneer_tofu"): (25.0, "20–35 g"),
    ("piece", "samosa_snack"): (60.0, "45–80 g"),
    ("piece", "*"): (50.0, "30–80 g"),
    ("ml", "*"): (1.0, "0.95–1.05 g/ml"),
}

_UNIT_ALIASES: dict[str, str] = {
    "roti": "roti", "rotis": "roti",
    "chapati": "chapati", "chapatis": "chapati", "chapatti": "chapati", "phulka": "roti", "phulkas": "roti",
    "katori": "katori", "katoris": "katori",
    "bowl": "bowl", "bowls": "bowl",
    "cup": "cup", "cups": "cup",
    "glass": "glass", "glasses": "glass",
    "tbsp": "tbsp", "tablespoon": "tbsp", "tablespoons": "tbsp",
    "tsp": "tsp", "teaspoon": "tsp", "teaspoons": "tsp",
    "plate": "plate", "plates": "plate",
    "serving": "serving", "servings": "serving",
    "slice": "slice", "slices": "slice",
    "piece": "piece", "pieces": "piece", "pc": "piece", "pcs": "piece",
    "ml": "ml", "milliliter": "ml", "milliliters": "ml",
}


def _food_category(food_name: str) -> str:
    nl = (food_name or "").lower()
    if any(k in nl for k in ("lassi", "buttermilk", "chaas")):
        return "lassi_buttermilk"
    if "milk" in nl:
        return "milk"
    if any(k in nl for k in ("dal", "sambar", "rasam", "curry", "sabzi", "rajma", "chole", "soup")):
        return "dal_curry"
    if any(k in nl for k in ("rice", "poha", "khichdi", "oats", "quinoa", "pulao", "biryani")):
        return "rice_grain"
    if any(k in nl for k in ("curd", "yogurt", "dahi", "raita")):
        return "dairy"
    if any(k in nl for k in ("ghee", "oil", "butter")):
        return "oil_ghee"
    if "bread" in nl:
        return "bread"
    if any(k in nl for k in ("paneer", "tofu")):
        return "paneer_tofu"
    if any(k in nl for k in ("samosa", "pakora", "idli", "dosa")):
        return "samosa_snack"
    if any(k in nl for k in ("juice", "tea", "chai", "coffee", "water")):
        return "liquid"
    return "*"


def convert_unit_to_grams(
    food_name: str,
    unit_str: str | None,
    *,
    stored_serving_g: float | None = None,
    stored_serving_label: str | None = None,
) -> tuple[float | None, str | None]:
    """Convert a household unit string (e.g. '2 rotis', '1 katori', 'glass') to grams.

    Returns (grams_or_none, assumption_note_or_none).
    If unit_str is provided and cannot be converted, returns (None, clarification_prompt).
    """
    if not unit_str or not unit_str.strip():
        return None, None

    raw = unit_str.strip()
    m = re.match(r"^\s*(\d+(?:\.\d+)?)\s+(.+)$", raw)
    if m:
        qty = float(m.group(1))
        unit_word = m.group(2).strip().lower()
    else:
        qty = 1.0
        unit_word = raw.lower()

    if unit_word in ("g", "gram", "grams"):
        return qty, None

    norm_unit = _UNIT_ALIASES.get(unit_word)
    if not norm_unit:
        return None, f"Unit '{raw}' for {food_name} could not be converted. Please specify weight in grams or a standard size (e.g., cup, katori, glass, tbsp)."

    # Prefer the dish's own stored serving size when it has a non-100g serving_g matching the unit
    if stored_serving_g and stored_serving_g != 100.0 and stored_serving_label:
        if norm_unit in stored_serving_label.lower():
            grams = round(qty * float(stored_serving_g), 1)
            return grams, (
                f"Assuming {raw} of {food_name} is about {grams} g "
                f"(using stored serving '{stored_serving_label}', {stored_serving_g} g each)."
            )

    cat = _food_category(food_name)
    per_unit_g, range_str = UNIT_GRAM_TABLE.get((norm_unit, cat)) or UNIT_GRAM_TABLE[(norm_unit, "*")]
    grams = round(qty * per_unit_g, 1)
    return grams, (
        f"Assuming {raw} of {food_name} is about {grams} g "
        f"(approximate, {per_unit_g} g per {norm_unit}, typical range: {range_str})."
    )
