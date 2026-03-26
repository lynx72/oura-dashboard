"""
Oura Biometric Dashboard — FastAPI Backend
==========================================
Fetches Oura data server-side, serves the frontend,
and provides AI commentary via Anthropic API.
"""

import json
import os
import time
from datetime import date, timedelta
from pathlib import Path

import requests
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

app = FastAPI(title="Oura Dashboard")

# Simple in-memory cache so AI endpoints don't re-fetch Oura data 8 times
_cache: dict = {"data": None, "ts": 0}

# ── Rate limiting & monitoring ────────────────────────────────────────────────
_rate_limit: dict = {}  # IP -> list of timestamps
_stats: dict = {"chat_requests": 0, "chat_blocked": 0, "total_requests": 0, "started": time.time()}

RATE_LIMIT_WINDOW = 60      # seconds
RATE_LIMIT_MAX_CHAT = 10    # max chat requests per IP per window
DAILY_CHAT_BUDGET = 200     # max total chat requests per day across all IPs
_daily_chat: dict = {"count": 0, "day": date.today().isoformat()}


def check_rate_limit(ip: str) -> bool:
    """Returns True if request is allowed, False if rate-limited."""
    now = time.time()
    # Per-IP rate limit
    if ip not in _rate_limit:
        _rate_limit[ip] = []
    _rate_limit[ip] = [t for t in _rate_limit[ip] if now - t < RATE_LIMIT_WINDOW]
    if len(_rate_limit[ip]) >= RATE_LIMIT_MAX_CHAT:
        return False
    # Daily budget
    today = date.today().isoformat()
    if _daily_chat["day"] != today:
        _daily_chat["count"] = 0
        _daily_chat["day"] = today
    if _daily_chat["count"] >= DAILY_CHAT_BUDGET:
        return False
    _rate_limit[ip].append(now)
    _daily_chat["count"] += 1
    return True

OURA_BASE = "https://api.ouraring.com/v2/usercollection"


# ── Token resolution ─────────────────────────────────────────────────────────

def get_oura_token() -> str:
    cfg = Path(__file__).parent / "oura.cfg"
    if cfg.exists():
        for line in cfg.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#"):
                return line
    return os.environ.get("OURA_TOKEN", "")


# ── Oura API helpers ─────────────────────────────────────────────────────────

def oura_fetch(token: str, endpoint: str, params: dict) -> list:
    url = f"{OURA_BASE}/{endpoint}"
    r = requests.get(url, headers={"Authorization": f"Bearer {token}"}, params=params, timeout=30)
    if r.status_code in (401, 403):
        return []
    if r.status_code != 200:
        return []
    return r.json().get("data", [])


def sec_to_min(s):
    return round((s or 0) / 60)


def fetch_all_oura_data(days: int = 30) -> dict:
    token = get_oura_token()
    if not token:
        raise HTTPException(status_code=400, detail="No Oura token. Put it in oura.cfg or set OURA_TOKEN env var.")

    end = date.today().isoformat()
    start = (date.today() - timedelta(days=days)).isoformat()
    p = {"start_date": start, "end_date": end}

    raw_sleep = oura_fetch(token, "daily_sleep", p)
    raw_readiness = oura_fetch(token, "daily_readiness", p)
    raw_activity = oura_fetch(token, "daily_activity", p)
    raw_hr = oura_fetch(token, "heartrate", p)
    raw_stress = oura_fetch(token, "daily_stress", p)
    raw_resilience = oura_fetch(token, "daily_resilience", p)
    raw_sleep_periods = oura_fetch(token, "sleep", p)

    # Parse sleep — merge daily_sleep scores with sleep period durations
    period_data = {}
    for sp in raw_sleep_periods:
        day = sp.get("day", "")
        if not day:
            continue
        # Keep the longest sleep period per day (primary sleep, not naps)
        raw_dur = sp.get("total_sleep_duration", 0) or 0
        existing = period_data.get(day)
        if existing and existing.get("_raw_dur", 0) >= raw_dur:
            continue
        bt = sp.get("bedtime_start", "")
        we = sp.get("bedtime_end", "")
        period_data[day] = {
            "_raw_dur": raw_dur,
            "bedtime": bt[11:16] if len(bt) > 16 else "--:--",
            "wake": we[11:16] if len(we) > 16 else "--:--",
            "deep_dur": sec_to_min(sp.get("deep_sleep_duration", 0)),
            "rem_dur": sec_to_min(sp.get("rem_sleep_duration", 0)),
            "light_dur": sec_to_min(sp.get("light_sleep_duration", 0)),
            "total_dur": sec_to_min(raw_dur),
            "avg_hrv": sp.get("average_hrv", 0) or 0,
            "lowest_hr": sp.get("lowest_heart_rate", 0) or 0,
            "efficiency": sp.get("efficiency", 0) or 0,
            "latency": sec_to_min(sp.get("latency", 0)),
        }

    sleep = []
    for s in raw_sleep:
        day = s.get("day", "")
        pd = period_data.get(day, {})
        sleep.append({
            "date": day, "score": s.get("score", 0),
            "deep": pd.get("deep_dur", 0), "rem": pd.get("rem_dur", 0),
            "light": pd.get("light_dur", 0), "total": pd.get("total_dur", 0),
            "eff": pd.get("efficiency", 0), "latency": pd.get("latency", 0),
            "hrv": pd.get("avg_hrv", 0), "hr": pd.get("lowest_hr", 0),
            "bedtime": pd.get("bedtime", "--:--"), "wake": pd.get("wake", "--:--"),
        })

    # Parse readiness
    readiness = []
    for r in raw_readiness:
        c = r.get("contributors", {})
        readiness.append({
            "date": r.get("day", ""), "score": r.get("score", 0),
            "hrv_balance": c.get("hrv_balance", 0), "body_temp": c.get("body_temperature", 0),
            "recovery_index": c.get("recovery_index", 0), "resting_hr": c.get("resting_heart_rate", 0),
            "sleep_balance": c.get("sleep_balance", 0), "previous_night": c.get("previous_night", 0),
            "activity_balance": c.get("activity_balance", 0),
        })

    # Parse activity
    activity = []
    for a in raw_activity:
        activity.append({
            "date": a.get("day", ""), "score": a.get("score", 0),
            "steps": a.get("steps", 0), "active_cal": a.get("active_calories", 0),
            "total_cal": a.get("total_calories", 0),
            "low": sec_to_min(a.get("low_activity_time", 0)),
            "medium": sec_to_min(a.get("medium_activity_time", 0)),
            "high": sec_to_min(a.get("high_activity_time", 0)),
        })

    # Parse HRV + HR from sleep periods — use longest period per day
    hrv_hr_by_day = {}
    for sp in raw_sleep_periods:
        day = sp.get("day", "")
        if not day:
            continue
        total_dur = sp.get("total_sleep_duration", 0) or 0
        existing = hrv_hr_by_day.get(day)
        if existing and existing["_dur"] >= total_dur:
            continue
        avg_hrv = sp.get("average_hrv", 0) or 0
        hrv_data = sp.get("hrv") or {}
        items = [v for v in (hrv_data.get("items") or []) if v is not None]
        max_hrv = round(max(items)) if items else 0
        hrv_hr_by_day[day] = {
            "date": day,
            "avg": avg_hrv, "max": max_hrv, "rmssd": 0,
            "resting": sp.get("lowest_heart_rate", 0) or 0,
            "avg_hr": sp.get("average_heart_rate", 0) or 0,
            "_dur": total_dur,
        }

    hrv = []
    heartrate = []
    for day in sorted(hrv_hr_by_day.keys()):
        entry = hrv_hr_by_day[day]
        dur = entry.pop("_dur")
        avg_hr = entry.pop("avg_hr")
        resting = entry["resting"]
        hrv.append({"date": day, "avg": entry["avg"], "max": entry["max"], "rmssd": 0})
        heartrate.append({"date": day, "resting": resting, "avg": avg_hr, "max": 0})

    # Parse stress
    stress = []
    for s in raw_stress:
        stress.append({
            "date": s.get("day", ""),
            "stress_high": sec_to_min(s.get("stress_high", 0)),
            "recovery_high": sec_to_min(s.get("recovery_high", 0)),
            "rest": sec_to_min(s.get("rest", 0)),
            "summary": s.get("day_summary", "unknown"),
        })

    # Parse resilience
    resilience = []
    for r in raw_resilience:
        c = r.get("contributors", {})
        resilience.append({
            "date": r.get("day", ""), "level": r.get("level", "unknown"),
            "sleep_recovery": c.get("sleep_recovery", 0),
            "daytime_recovery": c.get("daytime_recovery", 0),
        })

    return {
        "_meta": {"exported": date.today().isoformat(), "days": days, "start": start, "end": end},
        "sleep": sleep, "readiness": readiness, "activity": activity,
        "hrv": hrv, "heartrate": heartrate,
        "stress": stress, "resilience": resilience,
    }


# ── AI commentary ────────────────────────────────────────────────────────────

AI_SYSTEM = (
    "You are an expert biometric analyst. The user is a transhumanist rationalist "
    "and biohacker. Be data-first, direct, dry. No wellness fluff. Identify patterns, "
    "anomalies, actionable interventions. Reference specific numbers from the data. "
    "3-5 sentences max."
)


def load_ai_cache() -> dict:
    """Load pre-generated AI commentary from ai_cache.json if it exists."""
    cache_path = Path(__file__).parent / "ai_cache.json"
    if cache_path.exists():
        try:
            return json.loads(cache_path.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def get_anthropic_key() -> str:
    """Read Anthropic API key from anthropic.cfg or env var."""
    cfg = Path(__file__).parent / "anthropic.cfg"
    if cfg.exists():
        for line in cfg.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#"):
                return line
    return os.environ.get("ANTHROPIC_API_KEY", "")


def get_anthropic_client():
    try:
        import anthropic
        key = get_anthropic_key()
        if not key:
            return None
        return anthropic.Anthropic(api_key=key)
    except Exception:
        return None


def call_claude(section_key: str, section_name: str, data_obj) -> str:
    # Use live API if available, fall back to cache
    client = get_anthropic_client()
    if not client:
        cached = load_ai_cache()
        if section_key in cached:
            return cached[section_key]
        return "AI analysis unavailable — set ANTHROPIC_API_KEY env var or anthropic.cfg to enable live analysis."
    try:
        trimmed = data_obj[-14:] if isinstance(data_obj, list) else data_obj
        payload = json.dumps(trimmed, default=str)
        if len(payload) > 6000:
            payload = payload[:6000] + "...]"
        resp = client.messages.create(
            model="claude-sonnet-4-20250514",
            max_tokens=500,
            system=AI_SYSTEM,
            messages=[{"role": "user", "content": f"Analyze this {section_name} data from an Oura Ring. Provide a concise assessment:\n\n{payload}"}],
        )
        return resp.content[0].text if resp.content else "No analysis returned."
    except Exception as e:
        return f"AI analysis error: {e}"


def avg_key(arr, key):
    vals = [r.get(key, 0) for r in arr if r.get(key) is not None]
    return round(sum(vals) / len(vals)) if vals else 0


def generate_all_ai(data: dict) -> dict:
    sections = [
        ("snapshot", "24-hour snapshot", {
            "lastSleep": data["sleep"][-1] if data["sleep"] else {},
            "lastReadiness": data["readiness"][-1] if data["readiness"] else {},
            "lastActivity": data["activity"][-1] if data["activity"] else {},
            "lastStress": data["stress"][-1] if data["stress"] else {},
        }),
        ("sleep", "14-night sleep quality", data["sleep"][-14:]),
        ("readiness", "14-day readiness scores and contributors", data["readiness"][-14:]),
        ("activity", "14-day activity (steps, calories, intensity)", data["activity"][-14:]),
        ("hrv", "HRV and heart rate trends", {"hrv": data["hrv"][-14:], "hr": data["heartrate"][-14:]}),
        ("stress", "stress, recovery, and resilience", {"stress": data["stress"][-14:], "resilience": data["resilience"][-14:]}),
        ("summary", "30-day executive summary with top 3 interventions ranked by expected impact", {
            "sleepAvg": avg_key(data["sleep"], "score"),
            "readyAvg": avg_key(data["readiness"], "score"),
            "actAvg": avg_key(data["activity"], "score"),
            "hrvAvg": avg_key(data["hrv"], "avg"),
            "recentSleep": data["sleep"][-7:],
            "recentStress": data["stress"][-7:],
        }),
    ]
    result = {}
    for key, name, d in sections:
        result[key] = call_claude(key, name, d)
    return result


# ── API routes ────────────────────────────────────────────────────────────────

def get_cached_data(days: int = 30, max_age: int = 300) -> dict:
    """Return cached Oura data if fresh (default 5 min), else re-fetch."""
    if _cache["data"] and (time.time() - _cache["ts"]) < max_age:
        return _cache["data"]
    data = fetch_all_oura_data(days)
    _cache["data"] = data
    _cache["ts"] = time.time()
    return data


@app.get("/api/data")
def get_data(days: int = 30):
    """Fetch all Oura data."""
    return get_cached_data(days)


@app.get("/api/analyze")
def get_analysis(days: int = 30):
    """Fetch Oura data + AI commentary for all 8 sections."""
    data = get_cached_data(days)
    ai = generate_all_ai(data)
    return {"data": data, "ai": ai}


@app.get("/api/analyze/{section}")
def get_section_analysis(section: str, days: int = 30):
    """Get AI analysis for a single section (called incrementally by frontend)."""
    data = get_cached_data(days)

    section_map = {
        "snapshot": ("24-hour snapshot", {
            "lastSleep": data["sleep"][-1] if data["sleep"] else {},
            "lastReadiness": data["readiness"][-1] if data["readiness"] else {},
            "lastActivity": data["activity"][-1] if data["activity"] else {},
            "lastStress": data["stress"][-1] if data["stress"] else {},
        }),
        "sleep": ("14-night sleep quality", data["sleep"][-14:]),
        "readiness": ("14-day readiness scores and contributors", data["readiness"][-14:]),
        "activity": ("14-day activity (steps, calories, intensity)", data["activity"][-14:]),
        "hrv": ("HRV and heart rate trends", {"hrv": data["hrv"][-14:], "hr": data["heartrate"][-14:]}),
        "stress": ("stress, recovery, and resilience", {"stress": data["stress"][-14:], "resilience": data["resilience"][-14:]}),
        "summary": ("30-day executive summary with top 3 interventions ranked by expected impact", {
            "sleepAvg": avg_key(data["sleep"], "score"),
            "readyAvg": avg_key(data["readiness"], "score"),
            "actAvg": avg_key(data["activity"], "score"),
            "hrvAvg": avg_key(data["hrv"], "avg"),
            "recentSleep": data["sleep"][-7:],
            "recentStress": data["stress"][-7:],
        }),
    }

    if section not in section_map:
        raise HTTPException(status_code=404, detail=f"Unknown section: {section}")

    name, d = section_map[section]
    return {"section": section, "text": call_claude(section, name, d)}


# ── Chat endpoint ─────────────────────────────────────────────────────────────

CHAT_SYSTEM = (
    "You are an expert biometric analyst embedded in an Oura Ring dashboard. "
    "The user is a transhumanist rationalist and biohacker. Be data-first, direct, dry. "
    "No wellness fluff. Reference specific numbers from the data provided. "
    "You have access to the user's Oura Ring biometric data which is included below. "
    "Answer questions about their sleep, readiness, activity, HRV, heart rate, "
    "stress, and resilience patterns. Be concise but thorough."
)


class ChatMessage(BaseModel):
    role: str  # "user" or "assistant"
    content: str


class ChatRequest(BaseModel):
    section: str
    messages: list[ChatMessage]


def get_section_context(section: str, data: dict) -> str:
    """Build a data context string for the given section."""
    section_data = {
        "snapshot": {
            "lastSleep": data["sleep"][-1] if data["sleep"] else {},
            "lastReadiness": data["readiness"][-1] if data["readiness"] else {},
            "lastActivity": data["activity"][-1] if data["activity"] else {},
            "lastStress": data["stress"][-1] if data["stress"] else {},
        },
        "sleep": data["sleep"][-14:],
        "readiness": data["readiness"][-14:],
        "activity": data["activity"][-14:],
        "hrv": {"hrv": data["hrv"][-14:], "hr": data["heartrate"][-14:]},
        "stress": {"stress": data["stress"][-14:], "resilience": data["resilience"][-14:]},
        "summary": {
            "sleepAvg": avg_key(data["sleep"], "score"),
            "readyAvg": avg_key(data["readiness"], "score"),
            "actAvg": avg_key(data["activity"], "score"),
            "hrvAvg": avg_key(data["hrv"], "avg"),
            "recentSleep": data["sleep"][-7:],
            "recentStress": data["stress"][-7:],
            "allSleep": data["sleep"],
            "allReadiness": data["readiness"],
            "allActivity": data["activity"],
        },
    }
    d = section_data.get(section, {})
    payload = json.dumps(d, default=str)
    if len(payload) > 8000:
        payload = payload[:8000] + "...]"
    return payload


# Load cached initial analyses for seeding chat context
_initial_analyses: dict = {}


def get_initial_analysis(section: str) -> str:
    """Get the initial AI analysis text for a section (from cache)."""
    if not _initial_analyses:
        _initial_analyses.update(load_ai_cache())
    return _initial_analyses.get(section, "")


@app.post("/api/chat")
def chat(req: ChatRequest, request: Request):
    """Multi-turn chat for a specific dashboard section."""
    ip = request.client.host if request.client else "unknown"
    _stats["chat_requests"] += 1
    if not check_rate_limit(ip):
        _stats["chat_blocked"] += 1
        raise HTTPException(status_code=429, detail="Rate limit exceeded. Max 10 requests/minute or daily budget reached.")
    client = get_anthropic_client()
    if not client:
        raise HTTPException(status_code=503, detail="Anthropic API key not configured. Set ANTHROPIC_API_KEY env var.")

    data = get_cached_data(30)
    context = get_section_context(req.section, data)
    initial_analysis = get_initial_analysis(req.section)

    section_labels = {
        "snapshot": "Last 24 Hours",
        "sleep": "Sleep (14 nights)",
        "readiness": "Readiness (14 days)",
        "activity": "Activity (14 days)",
        "hrv": "HRV & Heart Rate",
        "stress": "Stress & Resilience",
        "summary": "30-Day Executive Summary",
    }
    label = section_labels.get(req.section, req.section)

    system = (
        f"{CHAT_SYSTEM}\n\n"
        f"CURRENT SECTION: {label}\n\n"
        f"BIOMETRIC DATA:\n{context}\n\n"
    )
    if initial_analysis:
        system += f"YOUR INITIAL ANALYSIS OF THIS DATA:\n{initial_analysis}\n\n"
    system += "Answer the user's follow-up questions about this data. Be specific and reference numbers."

    # Build messages for the API
    api_messages = [{"role": m.role, "content": m.content} for m in req.messages]

    try:
        resp = client.messages.create(
            model="claude-sonnet-4-20250514",
            max_tokens=800,
            system=system,
            messages=api_messages,
        )
        text = resp.content[0].text if resp.content else "No response."
        return {"reply": text}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"AI error: {e}")


# ── Monitoring ────────────────────────────────────────────────────────────────

@app.get("/api/stats")
def get_stats():
    """Monitoring endpoint — chat usage, rate limiting, uptime."""
    uptime_s = time.time() - _stats["started"]
    unique_ips = len(_rate_limit)
    today = date.today().isoformat()
    daily_used = _daily_chat["count"] if _daily_chat["day"] == today else 0
    return {
        "uptime_hours": round(uptime_s / 3600, 1),
        "chat_requests_total": _stats["chat_requests"],
        "chat_requests_blocked": _stats["chat_blocked"],
        "chat_today": daily_used,
        "chat_daily_budget": DAILY_CHAT_BUDGET,
        "chat_budget_remaining": DAILY_CHAT_BUDGET - daily_used,
        "unique_ips_seen": unique_ips,
        "active_ips": {ip: len(ts) for ip, ts in _rate_limit.items() if ts},
    }


# ── Serve frontend ────────────────────────────────────────────────────────────

app.mount("/static", StaticFiles(directory=Path(__file__).parent / "static"), name="static")


@app.get("/", response_class=HTMLResponse)
def serve_index():
    index = Path(__file__).parent / "static" / "index.html"
    return HTMLResponse(index.read_text(encoding="utf-8"))
