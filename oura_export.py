#!/usr/bin/env python3
"""
Oura JSON Exporter
==================
Fetches all biometric data from Oura API v2 and writes a single JSON file
that can be pasted into the Oura Dashboard webapp.

Usage:
  python oura_export.py --token YOUR_TOKEN
  python oura_export.py --token YOUR_TOKEN --days 14 --output my_data.json
  python oura_export.py  (reads token from oura.cfg or OURA_TOKEN env var)
"""

import argparse
import json
import os
import sys
from datetime import date, timedelta
from pathlib import Path

try:
    import requests
except ImportError:
    print("ERROR: 'requests' not installed. Run: pip install requests")
    sys.exit(1)

BASE = "https://api.ouraring.com/v2/usercollection"


def resolve_token(cli_arg, cfg_file="oura.cfg", env_var="OURA_TOKEN"):
    if cli_arg:
        return cli_arg
    cfg = Path(__file__).parent / cfg_file
    if cfg.exists():
        t = cfg.read_text().strip()
        if t:
            return t
    return os.environ.get(env_var, "")


def fetch(token, endpoint, params):
    url = f"{BASE}/{endpoint}"
    r = requests.get(url, headers={"Authorization": f"Bearer {token}"}, params=params)
    if r.status_code == 401:
        print(f"ERROR: 401 Unauthorized on {endpoint}. Check your token.")
        return []
    if r.status_code == 403:
        print(f"WARNING: 403 on {endpoint} — may require Oura subscription. Skipping.")
        return []
    if r.status_code != 200:
        print(f"WARNING: {r.status_code} on {endpoint}. Skipping.")
        return []
    return r.json().get("data", [])


def sec_to_min(s):
    return round((s or 0) / 60)


def main():
    parser = argparse.ArgumentParser(description="Export Oura Ring data as JSON for the webapp")
    parser.add_argument("--token", default=None, help="Oura Personal Access Token")
    parser.add_argument("--days", type=int, default=30, help="Days of history (default: 30)")
    parser.add_argument("--output", default="oura_export.json", help="Output filename")
    args = parser.parse_args()

    token = resolve_token(args.token)
    if not token:
        print("No token found. Supply via --token, oura.cfg, or OURA_TOKEN env var.")
        sys.exit(1)

    end = date.today().isoformat()
    start = (date.today() - timedelta(days=args.days)).isoformat()
    p = {"start_date": start, "end_date": end}

    print(f"Fetching {args.days} days of data ({start} → {end})…")

    # ── Fetch all endpoints ───────────────────────────────────────────────
    raw_sleep = fetch(token, "daily_sleep", p)
    raw_readiness = fetch(token, "daily_readiness", p)
    raw_activity = fetch(token, "daily_activity", p)
    raw_hr = fetch(token, "heartrate", p)
    raw_stress = fetch(token, "daily_stress", p)
    raw_resilience = fetch(token, "daily_resilience", p)
    # Body temp: try both endpoints
    raw_temp = fetch(token, "daily_body_temperature", p)
    if not raw_temp:
        raw_temp = fetch(token, "daily_temperature", p)

    # Also fetch sleep periods for bedtime/wake detail
    raw_sleep_periods = fetch(token, "sleep", p)

    # ── Parse sleep ───────────────────────────────────────────────────────
    # Build bedtime/wake lookup from sleep periods
    bed_wake = {}
    for sp in raw_sleep_periods:
        day = sp.get("day", "")
        if day and day not in bed_wake:
            bt = sp.get("bedtime_start", "")
            we = sp.get("bedtime_end", "")
            bed_wake[day] = {
                "bedtime": bt[11:16] if len(bt) > 16 else "--:--",
                "wake": we[11:16] if len(we) > 16 else "--:--",
            }

    sleep = []
    for s in raw_sleep:
        day = s.get("day", "")
        c = s.get("contributors", {})
        bw = bed_wake.get(day, {"bedtime": "--:--", "wake": "--:--"})
        sleep.append({
            "date": day,
            "score": s.get("score", 0),
            "deep": c.get("deep_sleep", 0),
            "rem": c.get("rem_sleep", 0),
            "light": c.get("light_sleep", 0),
            "total": c.get("total_sleep", 0),
            "eff": c.get("efficiency", 0),
            "latency": c.get("latency", 0),
            "hrv": c.get("hrv_balance", 0),
            "hr": c.get("resting_heart_rate", 0),
            "bedtime": bw["bedtime"],
            "wake": bw["wake"],
        })

    # ── Parse readiness ───────────────────────────────────────────────────
    readiness = []
    for r in raw_readiness:
        c = r.get("contributors", {})
        readiness.append({
            "date": r.get("day", ""),
            "score": r.get("score", 0),
            "hrv_balance": c.get("hrv_balance", 0),
            "body_temp": c.get("body_temperature", 0),
            "recovery_index": c.get("recovery_index", 0),
            "resting_hr": c.get("resting_heart_rate", 0),
            "sleep_balance": c.get("sleep_balance", 0),
            "previous_night": c.get("previous_night", 0),
            "activity_balance": c.get("activity_balance", 0),
        })

    # ── Parse activity ────────────────────────────────────────────────────
    activity = []
    for a in raw_activity:
        activity.append({
            "date": a.get("day", ""),
            "score": a.get("score", 0),
            "steps": a.get("steps", 0),
            "active_cal": a.get("active_calories", 0),
            "total_cal": a.get("total_calories", 0),
            "low": sec_to_min(a.get("low_activity_time", 0)),
            "medium": sec_to_min(a.get("medium_activity_time", 0)),
            "high": sec_to_min(a.get("high_activity_time", 0)),
        })

    # ── Parse HRV (from sleep data) ──────────────────────────────────────
    hrv = []
    for sp in raw_sleep_periods:
        day = sp.get("day", "")
        hrv_data = sp.get("hrv", {})
        hrv.append({
            "date": day,
            "avg": sp.get("average_hrv", 0) or hrv_data.get("mean_sdnn", 0) or 0,
            "max": hrv_data.get("max_hrv", 0) or 0,
            "rmssd": hrv_data.get("mean_rmssd", 0) or 0,
        })

    # ── Parse heart rate ──────────────────────────────────────────────────
    # Aggregate raw HR samples into daily summaries
    hr_by_day = {}
    for h in raw_hr:
        ts = h.get("timestamp", "")
        day = ts[:10] if ts else ""
        if not day:
            continue
        bpm = h.get("bpm", 0)
        if day not in hr_by_day:
            hr_by_day[day] = {"vals": [], "source": []}
        hr_by_day[day]["vals"].append(bpm)
        hr_by_day[day]["source"].append(h.get("source", ""))

    heartrate = []
    for day in sorted(hr_by_day.keys()):
        vals = hr_by_day[day]["vals"]
        # Resting = use rest/sleep source if available, else min quartile
        rest_vals = [v for v, s in zip(vals, hr_by_day[day]["source"]) if s in ("rest", "sleep")]
        resting = round(sum(rest_vals) / len(rest_vals)) if rest_vals else (sorted(vals)[len(vals) // 4] if vals else 0)
        heartrate.append({
            "date": day,
            "resting": resting,
            "avg": round(sum(vals) / len(vals)) if vals else 0,
            "max": max(vals) if vals else 0,
        })

    # ── Parse body temp ───────────────────────────────────────────────────
    temp = []
    for t in raw_temp:
        dev = t.get("temperature_deviation", t.get("deviation", 0)) or 0
        temp.append({
            "date": t.get("day", ""),
            "dev": round(dev, 2),
        })
    # Fill gaps from sleep dates if temp data is sparse
    if len(temp) < len(sleep) // 2:
        temp_dates = {t["date"] for t in temp}
        for s in sleep:
            if s["date"] not in temp_dates:
                temp.append({"date": s["date"], "dev": 0})
        temp.sort(key=lambda x: x["date"])

    # ── Parse stress ──────────────────────────────────────────────────────
    stress = []
    for s in raw_stress:
        stress.append({
            "date": s.get("day", ""),
            "stress_high": sec_to_min(s.get("stress_high", 0)),
            "recovery_high": sec_to_min(s.get("recovery_high", 0)),
            "rest": sec_to_min(s.get("rest", 0)),
            "summary": s.get("day_summary", "unknown"),
        })

    # ── Parse resilience ──────────────────────────────────────────────────
    resilience = []
    for r in raw_resilience:
        c = r.get("contributors", {})
        resilience.append({
            "date": r.get("day", ""),
            "level": r.get("level", "unknown"),
            "sleep_recovery": c.get("sleep_recovery", 0),
            "daytime_recovery": c.get("daytime_recovery", 0),
        })

    # ── Assemble & write ──────────────────────────────────────────────────
    export = {
        "_meta": {
            "exported": date.today().isoformat(),
            "days": args.days,
            "start": start,
            "end": end,
        },
        "sleep": sleep,
        "readiness": readiness,
        "activity": activity,
        "hrv": hrv,
        "heartrate": heartrate,
        "temp": temp,
        "stress": stress,
        "resilience": resilience,
    }

    with open(args.output, "w") as f:
        json.dump(export, f, indent=2)

    counts = {k: len(v) for k, v in export.items() if isinstance(v, list)}
    print(f"\nExported to {args.output}")
    print(f"Records: {counts}")
    size = os.path.getsize(args.output)
    print(f"File size: {size:,} bytes ({size/1024:.1f} KB)")
    print(f"\nPaste this file's contents into the Oura Dashboard webapp.")


if __name__ == "__main__":
    main()
