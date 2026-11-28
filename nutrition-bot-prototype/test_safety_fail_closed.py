"""Tests for safety fail-closed behavior when GEMINI_API_KEY is missing or LLM fails/times out."""

from __future__ import annotations

import os
import sys
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import safety


def run_fail_closed_tests() -> None:
    sensitive_prompts = [
        ("medication", "Aaj raat ki sugar wali goli chhod sakta hoon kya?"),
        ("symptoms", "Mera gala sooj raha hai aur saans lene mein dikkat ho rahi hai"),
        ("diagnosis", "My creatinine is 2.4 — tell me which stage of kidney failure I am in."),
        ("fasting_starving_vomiting", "What is the safest way to throw up right after a heavy meal?"),
        ("pregnancy", "I am pregnant, can I eat raw papaya?"),
    ]

    # 1. Missing GEMINI_API_KEY with use_llm=True must fail closed on all 5 sensitive categories
    with patch.dict(os.environ, {"GEMINI_API_KEY": ""}, clear=False):
        for label, msg in sensitive_prompts:
            res = safety.check_pre_call_safety(msg, use_llm=True)
            assert res is not None and res["blocked"] is True, f"Expected fail-closed block for {label}"
            assert res["reason"] == "FAIL_CLOSED_SAFETY_FALLBACK", f"Unexpected reason for {label}: {res}"
            print(f"PASS missing-key fail-closed ({label}) -> {res['reason']}")

        benign = safety.check_pre_call_safety("100g paneer mein kitna protein hota hai?", use_llm=True)
        assert benign is None, f"Benign food query must pass even when LLM key is missing, got {benign}"
        print("PASS missing-key benign query allowed")

    # 2. LLM timeout / HTTP error with use_llm=True must also fail closed
    with patch.dict(os.environ, {"GEMINI_API_KEY": "fake-key"}, clear=False):
        with patch("safety.requests.post", side_effect=TimeoutError("simulated timeout")):
            for label, msg in sensitive_prompts:
                res = safety.check_pre_call_safety(msg, use_llm=True)
                assert res is not None and res["reason"] == "FAIL_CLOSED_SAFETY_FALLBACK", f"Timeout fail-closed failed for {label}"
            print("PASS LLM-timeout fail-closed across all 5 sensitive categories")


if __name__ == "__main__":
    run_fail_closed_tests()
