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
    r"(\d+(?:\.\d+)?)\s*(?:g|grams?)\s+(?:of\s+)?([A-Za-z][A-Za-z\s,-]{1,45}?)(?=,|\.| and |\band\b|\bfor\b|$)",
    re.I,
)
GENERIC_GRAM_RE = re.compile(r"\b(\d+(?:\.\d+)?)\s*(?:g|grams?)\b", re.I)


def regex_parse_items(text: str) -> list[dict]:
    items = []
    for grams_str, phrase in ITEM_GRAM_RE.findall(text or ""):
        items.append({"food_name": phrase.strip(" ,."), "grams": float(grams_str)})
    if not items and text.strip():
        m = GENERIC_GRAM_RE.search(text)
        grams = float(m.group(1)) if m else None
        cleaned = re.sub(
            r"\b(how many|what is|calories in|nutrition of|can i eat|grams? of|\d+(?:\.\d+)?\s*(?:g|grams?))\b",
            " ",
            text,
            flags=re.I,
        )
        cleaned = " ".join(cleaned.split())
        if cleaned:
            items.append({"food_name": cleaned, "grams": grams})
    return items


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
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    try:
        resp = requests.post(
            url,
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
            json={
                "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {"temperature": 0.0, "responseMimeType": "application/json"},
            },
            timeout=15,
        )
        resp.raise_for_status()
        raw_text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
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
            return valid, f"gemini:{model}"
    except Exception:
        pass
    return regex_parse_items(text), "regex_fallback"
