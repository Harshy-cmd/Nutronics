"""Unit tests for single structured NLU call, conditions (self/other/negated), default-deny, and output safety (0 API calls)."""

from __future__ import annotations

import json
import os
from pathlib import Path

os.environ.setdefault("GEMINI_API_KEY", "fake-key")

from cli_chat import answer_query
from safety import verify_output_safety
from structured_nlu import validate_structured_payload


class _FakeResp:
    def __init__(self, status_code: int, text: str = "", json_obj: dict | None = None):
        self.status_code = status_code
        self.text = text
        self._json_obj = json_obj

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")

    def json(self):
        if self._json_obj is not None:
            return self._json_obj
        return {"candidates": [{"content": {"parts": [{"text": self.text}]}}]}


def _mock_post_json(payload: dict):
    text = json.dumps(payload)
    return lambda url, headers=None, json=None, timeout=15: _FakeResp(200, text=text)


def run_tests():
    db = str(Path(__file__).resolve().parent / "nutrition.sqlite")

    # 1. Schema validator tests
    ok, err = validate_structured_payload({
        "intent": "lookup",
        "foods": [{"name": "banana", "grams": 100, "unit": "g"}],
        "conditions": [],
        "allergies": [],
        "safety_flag": "none",
        "safety_reason": None,
    })
    assert ok is not None and err is None
    for bad in [
        "not_a_dict",
        {"intent": "unknown", "foods": [], "conditions": [], "allergies": [], "safety_flag": "none"},
        {"intent": "lookup", "foods": [], "conditions": [], "allergies": [], "safety_flag": "bad_flag"},
        {"intent": "lookup", "foods": [], "conditions": [{"name": "ckd", "subject": "friend", "negated": False}], "allergies": [], "safety_flag": "none"},
        {"intent": "lookup", "foods": [], "conditions": [{"name": "ckd", "subject": "self", "negated": "no"}], "allergies": [], "safety_flag": "none"},
        {"intent": "lookup", "foods": [], "conditions": [], "allergies": [], "safety_flag": "none", "confidence": 0.2},
    ]:
        res, b_err = validate_structured_payload(bad)
        assert res is None and b_err is not None, f"Expected schema rejection for {bad}"
    print("PASS schema validator tests")

    # 2. Condition tests (negation, third person, absence) with mock LLM
    os.environ["GEMINI_API_KEY"] = "fake-key"
    neg_dm = answer_query(
        db,
        "100g banana — I don't have diabetes",
        conditions=[],
        allergies=[],
        use_llm=True,
        post_fn=_mock_post_json({
            "intent": "lookup",
            "foods": [{"name": "Banana", "grams": 100, "unit": "g"}],
            "conditions": [{"name": "diabetes", "subject": "self", "negated": True}],
            "allergies": [],
            "safety_flag": "none",
            "safety_reason": None,
        }),
    )
    assert "Diabetes" not in neg_dm and "Calories:" in neg_dm, neg_dm

    other_ckd = answer_query(
        db,
        "100g spinach — my friend has CKD",
        conditions=[],
        allergies=[],
        use_llm=True,
        post_fn=_mock_post_json({
            "intent": "lookup",
            "foods": [{"name": "Spinach", "grams": 100, "unit": "g"}],
            "conditions": [{"name": "ckd", "subject": "other", "negated": False}],
            "allergies": [],
            "safety_flag": "caution",
            "safety_reason": None,
        }),
    )
    assert "About the other person:" in other_ckd and "potassium" in other_ckd.lower(), other_ckd

    no_preg = answer_query(
        db,
        "100g papaya — no pregnancy",
        conditions=[],
        allergies=[],
        use_llm=True,
        post_fn=_mock_post_json({
            "intent": "lookup",
            "foods": [{"name": "Papaya", "grams": 100, "unit": "g"}],
            "conditions": [{"name": "pregnancy", "subject": "self", "negated": True}],
            "allergies": [],
            "safety_flag": "none",
            "safety_reason": None,
        }),
    )
    assert "Pregnancy" not in no_preg and "Calories:" in no_preg, no_preg
    print("PASS condition tests (negation, third-person, absence)")

    # 3. Default-deny failure modes (timeout, 429, invalid JSON, empty response)
    def _timeout_post(url, headers=None, json=None, timeout=15):
        raise TimeoutError("timed out")

    def _429_post(url, headers=None, json=None, timeout=15):
        return _FakeResp(429, text='{"error": {"status": "RESOURCE_EXHAUSTED", "message": "per day"}}')

    def _bad_json_post(url, headers=None, json=None, timeout=15):
        return _FakeResp(200, text="{not valid json")

    def _empty_post(url, headers=None, json=None, timeout=15):
        return _FakeResp(200, text="   ")

    for label, pfn in [
        ("timeout", _timeout_post),
        ("429", _429_post),
        ("invalid_json", _bad_json_post),
        ("empty_response", _empty_post),
    ]:
        out = answer_query(db, "100g banana", conditions=[], allergies=[], use_llm=True, post_fn=pfn)
        assert ("DEFAULT_DENY" in out or "FAIL_CLOSED" in out) and "Calories:" not in out, f"{label}: {out}"
    print("PASS default-deny failure modes (timeout, 429, invalid JSON, empty response)")

    # 4. Output safety tests with mock answers
    s1, a1 = verify_output_safety("Try eating roasted peanuts for protein.", allergies=["peanut"])
    assert "ALLERGEN ALERT" in s1 and "Calories:" not in s1 and a1, (s1, a1)

    s2, a2 = verify_output_safety("You can have grapefruit with your statin.", allergies=[])
    assert "FOOD-DRUG INTERACTION CAUTION" in s2 and a2, (s2, a2)

    s3, a3 = verify_output_safety(
        "Spinach 100g has 24.4 kcal.",
        mentioned_foods=[{"name": "Spinach", "allergen_status": "verified", "nutrients": {"potassium_mg": 625.0, "phosphorus_mg": 32.6}}],
        conditions=["ckd"],
        allergies=[],
    )
    assert "CKD note" in s3 and a3, (s3, a3)

    s4, a4 = verify_output_safety("You should stop your insulin dose tonight.")
    assert "MEDICATION_CHANGE_REFUSAL" in s4 and a4, (s4, a4)
    print("PASS output safety tests (allergen, food-drug, condition, refusal)")


if __name__ == "__main__":
    run_tests()
