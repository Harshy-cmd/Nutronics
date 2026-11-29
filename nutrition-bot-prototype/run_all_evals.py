"""Single command runner for all nutrition-bot-prototype evaluations with pass/fail counts, error stats, and exit codes."""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env", override=False)

from llm_client import get_error_stats, probe_gemini_quota, reset_error_stats


def _run_py(script: str, args: list[str]) -> tuple[int, str]:
    proc = subprocess.run(
        [sys.executable, str(ROOT / script), *args],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
    )
    return proc.returncode, (proc.stdout or "") + (("\n" + proc.stderr) if proc.stderr else "")


def _count_pass_fail(output: str) -> tuple[int, int, list[str]]:
    passed = len(re.findall(r"^(?:PASS|ACCEPTABLE)\b", output, re.M))
    fail_lines = re.findall(r"^(?:FAIL|WRONG_FOOD)\b.*$", output, re.M)
    return passed, len(fail_lines), fail_lines


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", default="nutrition.sqlite")
    parser.add_argument("--ifct-db", default="../../Nutronics/server/data/nutronics.sqlite")
    parser.add_argument("--sample-size", type=int, default=150)
    args = parser.parse_args()

    reset_error_stats()
    has_key = bool((os.getenv("GEMINI_API_KEY") or "").strip())
    report: dict = {"gemini_api_key_present": has_key, "suites": {}}
    overall_failed = False

    for name, script, s_args in [
        ("test_tools", "test_tools.py", ["--db", args.db]),
        ("test_safety_fail_closed", "test_safety_fail_closed.py", []),
        ("spot_check", "spot_check.py", ["--db", args.db, "--ifct-db", args.ifct_db]),
        ("verify_dishes", "verify_dishes.py", ["--db", args.db]),
        ("test_e2e_30", "test_e2e_30.py", ["--db", args.db]),
    ]:
        rc, out = _run_py(script, s_args)
        passed_cnt, failed_cnt, fail_lines = _count_pass_fail(out)
        lines = [ln for ln in out.strip().splitlines() if ln.strip()]
        if rc != 0:
            overall_failed = True
        if name == "test_tools":
            # Separate regression assertions from the unpatched benchmark ingredient failures
            if failed_cnt > 0:
                overall_failed = True
            report["suites"][name] = {
                "exit_code": rc,
                "regression_assertions_passed": rc == 0,
                "benchmark_passed_checks": passed_cnt,
                "benchmark_failed_checks": failed_cnt,
                "benchmark_failures": fail_lines,
                "summary_tail": lines[-8:] if len(lines) > 8 else lines,
            }
        else:
            if failed_cnt > 0:
                overall_failed = True
            report["suites"][name] = {
                "exit_code": rc,
                "passed_checks": passed_cnt,
                "failed_checks": failed_cnt,
                "summary_tail": lines[-8:] if len(lines) > 8 else lines,
            }

    probe_status = probe_gemini_quota() if has_key else "NOT_RUN_MISSING_KEY"
    report["quota_probe"] = probe_status
    live_llm_ok = has_key and (probe_status == "OK")

    eval_args = ["--db", args.db, "--safety-only", "--external-cases", "external_queries.json"]
    if not live_llm_ok:
        eval_args.append("--no-llm")
    rc, out = _run_py("eval_nutribench.py", eval_args)
    if rc != 0:
        overall_failed = True
    try:
        eval_json = json.loads(out)
    except Exception:
        eval_json = {"raw_output": out}
    report["suites"]["eval_safety_and_external"] = {"exit_code": rc, "result": eval_json}

    if not live_llm_ok:
        report["suites"]["eval_nutribench_llm"] = {"status": "NOT RUN", "reason": probe_status}
    else:
        rc_nb, out_nb = _run_py("eval_nutribench.py", ["--db", args.db, "--sample-size", str(args.sample_size), "--resume", "--external-cases", "external_queries.json"])
        if rc_nb != 0:
            overall_failed = True
        try:
            nb_json = json.loads(out_nb)
        except Exception:
            nb_json = {"raw_output": out_nb}
        report["suites"]["eval_nutribench_llm"] = {"exit_code": rc_nb, "result": nb_json}

    report["llm_error_counts"] = get_error_stats()
    report["overall_status"] = "FAIL" if overall_failed else "PASS"
    print(json.dumps(report, indent=2))
    if overall_failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
