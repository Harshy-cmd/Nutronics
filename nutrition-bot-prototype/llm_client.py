"""Shared Gemini HTTP client with RPM throttling, exponential backoff, disk cache, and sanitized error logging."""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env", override=False)

LOG_PATH = ROOT / "llm_errors.log"
STATS_PATH = ROOT / "llm_error_stats.json"
DAILY_COUNTS_PATH = ROOT / "llm_daily_counts.json"
CACHE_DB_PATH = ROOT / "llm_cache.sqlite"
PACIFIC_TZ = ZoneInfo("America/Los_Angeles")

_LOCK = threading.Lock()
_LAST_CALL_TS = 0.0
_STEP_TIMESTAMPS: list[float] = []
_CACHE_ENABLED = True


def set_cache_enabled(enabled: bool) -> None:
    global _CACHE_ENABLED
    _CACHE_ENABLED = bool(enabled)


def _init_cache(conn: sqlite3.Connection) -> None:
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS llm_cache (
            cache_key TEXT PRIMARY KEY,
            purpose TEXT NOT NULL,
            model TEXT NOT NULL,
            response_text TEXT NOT NULL,
            created_at TEXT NOT NULL
        )
        """
    )
    conn.commit()


def _cache_get(cache_key: str) -> str | None:
    conn = sqlite3.connect(str(CACHE_DB_PATH))
    try:
        _init_cache(conn)
        row = conn.execute("SELECT response_text FROM llm_cache WHERE cache_key = ?", (cache_key,)).fetchone()
        return row[0] if row else None
    finally:
        conn.close()


def _cache_set(cache_key: str, purpose: str, model: str, response_text: str) -> None:
    conn = sqlite3.connect(str(CACHE_DB_PATH))
    try:
        _init_cache(conn)
        conn.execute(
            "INSERT OR REPLACE INTO llm_cache (cache_key, purpose, model, response_text, created_at) VALUES (?, ?, ?, ?, ?)",
            (cache_key, purpose, model, response_text, datetime.now(timezone.utc).isoformat()),
        )
        conn.commit()
    finally:
        conn.close()


def reset_error_stats() -> None:
    with _LOCK:
        _STEP_TIMESTAMPS.clear()
    if STATS_PATH.exists():
        STATS_PATH.unlink()


def _compute_peak_rpm(timestamps: list[float]) -> int:
    if not timestamps:
        return 0
    ts = sorted(timestamps)
    peak = 0
    left = 0
    for right, t in enumerate(ts):
        while t - ts[left] > 60.0:
            left += 1
        peak = max(peak, right - left + 1)
    return peak


def _pacific_today_str() -> str:
    return datetime.now(PACIFIC_TZ).strftime("%Y-%m-%d")


def _get_daily_cap() -> int:
    return int(os.getenv("GEMINI_DAILY_CAP", "450"))


def _get_daily_requests_today() -> int:
    today = _pacific_today_str()
    if not DAILY_COUNTS_PATH.exists():
        return 0
    try:
        data = json.loads(DAILY_COUNTS_PATH.read_text(encoding="utf-8"))
        return int(data.get(today, 0))
    except Exception:
        return 0


def _inc_daily_requests_today() -> None:
    today = _pacific_today_str()
    data = {}
    if DAILY_COUNTS_PATH.exists():
        try:
            data = json.loads(DAILY_COUNTS_PATH.read_text(encoding="utf-8"))
        except Exception:
            data = {}
    data[today] = int(data.get(today, 0)) + 1
    DAILY_COUNTS_PATH.write_text(json.dumps(data, indent=2), encoding="utf-8")


def get_error_stats() -> dict:
    default = {
        "requests_made": 0,
        "requests_made_today": _get_daily_requests_today(),
        "peak_rpm": 0,
        "retries": 0,
        "cache_hits": 0,
        "cache_misses": 0,
        "repeated_calls": {},
        "quota_exhausted": False,
        "last_429": None,
        "default_deny_by_reason": {},
        "rate_limit_429": 0,
        "timeout": 0,
        "parse_error": 0,
        "other_error": 0,
        "total_errors": 0,
    }
    if not STATS_PATH.exists():
        return default
    try:
        data = json.loads(STATS_PATH.read_text(encoding="utf-8"))
        for k, v in default.items():
            data.setdefault(k, v)
        data["requests_made_today"] = _get_daily_requests_today()
        return data
    except Exception:
        return default


def is_quota_exhausted() -> bool:
    return bool(get_error_stats().get("quota_exhausted", False))


def _update_stats(fn) -> None:
    with _LOCK:
        stats = get_error_stats()
        fn(stats)
        STATS_PATH.write_text(json.dumps(stats, indent=2), encoding="utf-8")


def _inc_request_counter(cache_key: str, is_retry: bool = False) -> None:
    def _up(s):
        _STEP_TIMESTAMPS.append(time.time())
        s["requests_made"] = int(s.get("requests_made", 0)) + 1
        s["peak_rpm"] = max(int(s.get("peak_rpm", 0)), _compute_peak_rpm(_STEP_TIMESTAMPS))
        _inc_daily_requests_today()
        s["requests_made_today"] = _get_daily_requests_today()
        if is_retry:
            s["retries"] = int(s.get("retries", 0)) + 1
        else:
            rc = s.setdefault("repeated_calls", {})
            rc[cache_key[:12]] = int(rc.get(cache_key[:12], 0)) + 1
    _update_stats(_up)


def _inc_cache_stat(hit: bool) -> None:
    def _up(s):
        k = "cache_hits" if hit else "cache_misses"
        s[k] = int(s.get(k, 0)) + 1
    _update_stats(_up)


def record_default_deny(reason_code: str) -> None:
    """Log default-deny reason code (no user text) and increment default_deny_by_reason counter."""
    code = (reason_code or "unknown").strip()[:80]
    log_llm_error("default_deny", code, category="other_error")
    def _up(s):
        dd = s.setdefault("default_deny_by_reason", {})
        dd[code] = int(dd.get(code, 0)) + 1
    _update_stats(_up)


def _parse_retry_delay_seconds(retry_delay: str | None) -> float:
    if not retry_delay:
        return 60.0
    s = str(retry_delay).strip().lower().rstrip("s")
    try:
        val = float(s)
        return max(1.0, min(val, 120.0))
    except ValueError:
        return 60.0


def _parse_429_error(body_text: str) -> dict:
    """Parse Gemini 429 error JSON without secrets and classify as per-minute, per-day, or other."""
    info = {
        "status": None,
        "message": None,
        "quotaMetric": None,
        "quotaId": None,
        "retryDelay": None,
        "classification": "other",
        "raw_error": None,
    }
    try:
        parsed = json.loads(body_text or "{}")
        err = parsed.get("error") if isinstance(parsed, dict) else None
        if isinstance(err, dict):
            info["status"] = err.get("status")
            info["message"] = err.get("message")
            for d in err.get("details", []) or []:
                if not isinstance(d, dict):
                    continue
                if "violations" in d and isinstance(d["violations"], list) and d["violations"]:
                    v = d["violations"][0]
                    if isinstance(v, dict):
                        info["quotaMetric"] = v.get("quotaMetric")
                        info["quotaId"] = v.get("quotaId")
                if "retryDelay" in d:
                    info["retryDelay"] = d.get("retryDelay")
            info["raw_error"] = err
    except Exception:
        info["message"] = (body_text or "")[:300]

    combined = " ".join(
        str(x or "") for x in (info["quotaId"], info["quotaMetric"], info["message"])
    ).lower()
    if any(k in combined for k in ("perday", "per_day", "per day", "rpd", "daily")):
        info["classification"] = "per-day"
    elif any(k in combined for k in ("perminute", "per_minute", "per minute", "rpm")) or info["retryDelay"]:
        info["classification"] = "per-minute"
    return info


def _mark_quota_exhausted(classification: str = "per-day") -> None:
    if classification == "per-day":
        _update_stats(lambda s: s.__setitem__("quota_exhausted", True))


def probe_gemini_quota() -> str:
    """Send one tiny request to verify if Gemini quota is available. Returns 'OK', 'QUOTA_EXHAUSTED', or 'ERROR:...'."""
    if _get_daily_requests_today() >= _get_daily_cap():
        _mark_quota_exhausted("per-day")
        return "QUOTA_EXHAUSTED"
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key:
        return "NOT_RUN_MISSING_KEY"
    model = (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    _inc_request_counter("quota_probe", is_retry=False)
    try:
        resp = requests.post(
            url,
            headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
            json={"contents": [{"role": "user", "parts": [{"text": "Reply OK"}]}], "generationConfig": {"maxOutputTokens": 4}},
            timeout=10,
        )
        if resp.status_code == 429:
            info = _parse_429_error(getattr(resp, "text", "") or "")
            _update_stats(lambda s: s.__setitem__("last_429", info))
            log_llm_error("quota_probe", f"HTTP_429_{info['classification']}", http_status=429, category="rate_limit_429")
            if info["classification"] == "per-day":
                _mark_quota_exhausted("per-day")
                return "QUOTA_EXHAUSTED"
            # Per-minute 429 on probe: wait retryDelay (or 60s) and retry once
            delay = _parse_retry_delay_seconds(info.get("retryDelay"))
            time.sleep(delay)
            _inc_request_counter("quota_probe", is_retry=True)
            resp2 = requests.post(
                url,
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                json={"contents": [{"role": "user", "parts": [{"text": "Reply OK"}]}], "generationConfig": {"maxOutputTokens": 4}},
                timeout=10,
            )
            if resp2.status_code == 429:
                info2 = _parse_429_error(getattr(resp2, "text", "") or "")
                _update_stats(lambda s: s.__setitem__("last_429", info2))
                if info2["classification"] == "per-day":
                    _mark_quota_exhausted("per-day")
                    return "QUOTA_EXHAUSTED"
                return "RATE_LIMITED_PER_MINUTE"
            resp2.raise_for_status()
            return "OK"
        resp.raise_for_status()
        return "OK"
    except Exception as exc:
        log_llm_error("quota_probe", type(exc).__name__, category="other_error")
        return f"ERROR:{type(exc).__name__}"


def log_llm_error(caller: str, exc_type: str, http_status: int | None = None, category: str = "other_error") -> None:
    """Log exception type and HTTP status ONLY (never API key or user text)."""
    ts = datetime.now(timezone.utc).isoformat()
    line = f"{ts} caller={caller} category={category} exc_type={exc_type} http_status={http_status}\n"
    with _LOCK:
        with LOG_PATH.open("a", encoding="utf-8") as f:
            f.write(line)
        stats = get_error_stats()
        stats[category] = int(stats.get(category, 0)) + 1
        stats["total_errors"] = int(stats.get("total_errors", 0)) + 1
        STATS_PATH.write_text(json.dumps(stats, indent=2), encoding="utf-8")


def _throttle(rpm: int) -> None:
    global _LAST_CALL_TS
    if rpm <= 0:
        return
    min_interval = 60.0 / float(rpm)
    with _LOCK:
        now = time.monotonic()
        wait = (_LAST_CALL_TS + min_interval) - now
        if wait > 0:
            time.sleep(wait)
        _LAST_CALL_TS = time.monotonic()


def call_gemini(
    *,
    caller: str,
    prompt: str,
    cache_input: str,
    response_mime_type: str = "application/json",
    response_schema: dict | None = None,
    timeout: int = 15,
    max_retries: int = 3,
    post_fn=None,
) -> tuple[str | None, str]:
    """Call Gemini with disk cache, RPM throttle, exponential backoff, and sanitized error logging.

    Returns (text_or_none, status_str). `status_str` is 'OK', 'CACHED', or 'ERROR:<category>'.
    """
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    model = (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip()
    if not api_key:
        return None, "NOT_RUN_MISSING_KEY"

    do_post = post_fn or requests.post
    is_real_http = getattr(do_post, "__module__", "") == "requests.api"
    use_cache = _CACHE_ENABLED and (api_key != "fake-key") and is_real_http
    cache_key = hashlib.sha256(f"{caller}:{model}:{cache_input}".encode("utf-8")).hexdigest()
    if use_cache:
        cached = _cache_get(cache_key)
        if cached is not None:
            _inc_cache_stat(True)
            return cached, "CACHED"
        _inc_cache_stat(False)

    if is_real_http and (is_quota_exhausted() or _get_daily_requests_today() >= _get_daily_cap()):
        _mark_quota_exhausted("per-day")
        return None, "QUOTA_EXHAUSTED"

    rpm = int(os.getenv("GEMINI_RPM", "10"))
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"

    last_cat = "other_error"
    for attempt in range(max_retries + 1):
        if is_real_http:
            _throttle(rpm)
        try:
            if is_real_http:
                _inc_request_counter(cache_key, is_retry=(attempt > 0))
            gen_cfg: dict = {"temperature": 0.0, "responseMimeType": response_mime_type}
            if response_schema is not None:
                gen_cfg["responseSchema"] = response_schema
            resp = do_post(
                url,
                headers={"Content-Type": "application/json", "x-goog-api-key": api_key},
                json={
                    "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                    "generationConfig": gen_cfg,
                },
                timeout=timeout,
            )
            status_code = getattr(resp, "status_code", 200)
            if status_code == 429 or status_code >= 500:
                cat = "rate_limit_429" if status_code == 429 else "other_error"
                last_cat = cat
                if status_code == 429:
                    info = _parse_429_error(getattr(resp, "text", "") or "")
                    _update_stats(lambda s: s.__setitem__("last_429", info))
                    log_llm_error(caller, f"HTTP_429_{info['classification']}", http_status=429, category=cat)
                    if info["classification"] == "per-day":
                        _mark_quota_exhausted("per-day")
                        return None, "QUOTA_EXHAUSTED"
                    if attempt < max_retries:
                        delay = _parse_retry_delay_seconds(info.get("retryDelay"))
                        log_llm_error(caller, f"HTTP_429_RETRY_WAIT_{delay:.1f}s", http_status=429, category="rate_limit_429")
                        time.sleep(delay)
                        continue
                    return None, "ERROR:rate_limit_429"
                log_llm_error(caller, f"HTTP_{status_code}", http_status=status_code, category=cat)
                if attempt < max_retries:
                    time.sleep(2 ** (attempt + 1))
                    continue
                return None, f"ERROR:{cat}"
            resp.raise_for_status()
            text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
            if use_cache:
                _cache_set(cache_key, caller, model, text)
            return text, "OK"
        except (TimeoutError, requests.exceptions.Timeout) as exc:
            last_cat = "timeout"
            log_llm_error(caller, type(exc).__name__, http_status=None, category="timeout")
            if attempt < max_retries and post_fn is None:
                time.sleep(2 ** (attempt + 1))
                continue
            return None, "ERROR:timeout"
        except requests.exceptions.HTTPError as exc:
            sc = getattr(getattr(exc, "response", None), "status_code", None)
            cat = "rate_limit_429" if sc == 429 else "other_error"
            last_cat = cat
            log_llm_error(caller, type(exc).__name__, http_status=sc, category=cat)
            if attempt < max_retries and sc in (429, 500, 502, 503, 504):
                time.sleep(2 ** (attempt + 1))
                continue
            return None, f"ERROR:{cat}"
        except Exception as exc:
            last_cat = "other_error"
            log_llm_error(caller, type(exc).__name__, http_status=None, category="other_error")
            return None, f"ERROR:{type(exc).__name__}"

    return None, f"ERROR:{last_cat}"
