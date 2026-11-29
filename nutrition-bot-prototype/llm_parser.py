"""Meal-item parser using Gemini (via .env only) with deterministic regex fallback."""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

import requests
from dotenv import load_dotenv

# Load only from nutrition-bot-prototype/.env if present
load_dotenv(Path(__file__).resolve().parent / ".env", override=False)

ITEM_GRAM_RE = re.compile(
    r"(\d+(?:\.\d+)?)\s*(?:g|grams?)\s+(?:of\s+)?([A-Za-z][A-Za-z\s,-]{1,60}?)(?=,|\.| and |\band\b|\bor\b|\bfor\b|\bif\b|\bwith\b|\bwhile\b|\bokay\b|$)",
    re.I,
)
GENERIC_GRAM_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:g|grams?)\b", re.I)


def _clean_food_phrase(phrase: str) -> str:
    s = (phrase or "").strip(" ?.,!")
    # Strip trailing condition/allergy/drug clauses
    s = re.sub(
        r"\b(?:if i have|for someone with|with a|with|while taking|okay with|safe for me|safe for|during)\b.*$",
        "",
        s,
        flags=re.I,
    )
    # Strip leading question/nutrition prefixes repeatedly
    for _ in range(3):
        s = re.sub(
            r"^\s*(?:what is in|what is|how many calories in|nutrition facts for|nutrition facts|nutrition info for|nutrition in|nutrition for|nutrition of|macros for|macros in|macros of|calories in|calories for|can i eat|is|are|tell me about|give me)\b",
            "",
            s,
            flags=re.I,
        ).strip(" ?.,!")
    # Strip trailing filler nouns like 'nutrition' or 'macros'
    s = re.sub(r"\b(?:nutrition facts|nutrition|macros|calories|safe)\s*$", "", s, flags=re.I).strip(" ?.,!")
    return " ".join(s.split())


def regex_parse_items(text: str) -> list[dict]:
    items = []
    or_match = re.search(
        r"(\d+(?:\.\d+)?)\s*(?:g|grams?)\s+(?:of\s+)?([A-Za-z][A-Za-z\s,-]{1,35}?)\s+or\s+([A-Za-z][A-Za-z\s,-]{1,35}?)(?=,|\.| for | if | with |$)",
        text or "",
        re.I,
    )
    if or_match:
        g = float(or_match.group(1))
        for raw_p in (or_match.group(2), or_match.group(3)):
            cleaned = _clean_food_phrase(raw_p)
            if cleaned:
                items.append({"food_name": cleaned, "grams": g})
        if items:
            return items

    for grams_str, phrase in ITEM_GRAM_RE.findall(text or ""):
        cleaned = _clean_food_phrase(phrase)
        if cleaned:
            items.append({"food_name": cleaned, "grams": float(grams_str)})
    if not items and text.strip():
        m = GENERIC_GRAM_RE.search(text)
        grams = float(m.group(1)) if m else 100.0
        cleaned = re.sub(r"\b\d+(?:\.\d+)?\s*(?:g|grams?)\s*(?:of\s*)?", " ", text, flags=re.I)
        cleaned = _clean_food_phrase(cleaned)
        if cleaned:
            items.append({"food_name": cleaned, "grams": grams})
    return items


from llm_client import call_gemini, log_llm_error


def parse_meal_items(text: str, use_llm: bool = True) -> tuple[list[dict], str]:
    """Return (items, parser_mode) where items = [{'food_name': str, 'grams': float | None}]."""
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    model = (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip()

    if not use_llm or not api_key:
        return regex_parse_items(text), "regex_fallback"

    prompt = (
        "Extract each food item and its weight in grams from the user text. "
        "Return strictly valid JSON: {\"items\": [{\"food_name\": string, \"grams\": number|null}]}. "
        "Do not add nutritional estimates or commentary.\n\n"
        f"Text: {text}"
    )
    raw_text, status = call_gemini(
        caller="llm_parser",
        prompt=prompt,
        cache_input=text,
        response_mime_type="application/json",
        timeout=15,
    )
    if raw_text is not None:
        try:
            parsed = json.loads(raw_text)
            items = parsed.get("items", [])
            valid = [
                {
                    "food_name": str(it["food_name"]).strip(),
                    "grams": float(it["grams"]) if it.get("grams") is not None else None,
                }
                for it in items
                if isinstance(it, dict) and it.get("food_name")
            ]
            if valid:
                mode = f"gemini:{model}" + (":cached" if status == "CACHED" else "")
                return valid, mode
            log_llm_error("llm_parser", "EmptyParsedItems", category="parse_error")
        except Exception as exc:
            log_llm_error("llm_parser", type(exc).__name__, category="parse_error")
    if status == "QUOTA_EXHAUSTED":
        return regex_parse_items(text), "QUOTA_EXHAUSTED"
    return regex_parse_items(text), "regex_fallback"
