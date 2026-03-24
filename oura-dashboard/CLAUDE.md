# Oura Ring Biometric Dashboard

## Project Overview
Personal biometric dashboard that fetches data from the Oura Ring API v2, displays it in a web UI, and runs AI-powered analysis on each section using the Anthropic API.

## Current State
- `oura_export.py` — standalone Python script that fetches 30 days of Oura data and exports JSON. Works, tested.
- `oura_dashboard_v3.jsx` — React artifact (Claude.ai only) that renders all 8 sections. Works in Claude UI but has CORS limitations for direct API calls.

## Goal
Unify into a proper local webapp:
- **Python backend** (Flask or FastAPI) that fetches Oura data server-side (no CORS)
- **Anthropic API** for per-section AI analysis (server-side, no key needed from user if using Claude Max OAuth — otherwise use ANTHROPIC_API_KEY env var)
- **Frontend** served by the backend — renders all 8 dashboard sections in a browser

## Dashboard Sections (all 8)
1. **Last 24 Hours** — most recent night + today snapshot
2. **Sleep (14 nights)** — score, deep/REM/light/total, efficiency, latency, HRV
3. **Readiness (14 days)** — score + all contributors (HRV balance, recovery index, sleep balance, activity balance, body temp)
4. **Activity (14 days)** — score, steps, calories, low/medium/high intensity minutes
5. **HRV & Heart Rate** — nightly HRV avg/max/RMSSD, resting/avg/max HR
6. **Body Temperature** — deviation from personal baseline (°C)
7. **Stress & Resilience** — stress_high/recovery_high minutes, day summary, resilience level
8. **30-Day Executive Summary** — overall assessment, top 3 interventions ranked by expected impact

## Oura API v2 Endpoints Used
- `daily_sleep` — sleep scores and contributor breakdowns
- `sleep` — sleep period details (bedtime_start, bedtime_end, HRV)
- `daily_readiness` — readiness scores and contributors
- `daily_activity` — activity scores, steps, calories, intensity zones
- `heartrate` — raw HR samples (aggregated into daily summaries)
- `daily_body_temperature` or `daily_temperature` — temp deviation
- `daily_stress` — stress/recovery minutes and day summary
- `daily_resilience` — resilience level and contributors

## Configuration
- Oura token: stored in `oura.cfg` (plain text, one line) or `OURA_TOKEN` env var
- Anthropic API key: `ANTHROPIC_API_KEY` env var (or use Claude Max OAuth in Claude Code context)

## AI Commentary Style
- System prompt persona: expert biometric analyst, data-first, direct, dry, no wellness fluff
- 3-5 sentences per section, reference specific numbers
- Executive summary should rank interventions by expected impact

## Tech Preferences
- Python backend (Flask or FastAPI, whichever is simpler)
- Frontend: vanilla HTML/JS/CSS or lightweight framework — keep it simple
- Dark theme UI (background #0f1117, indigo/green/pink accent palette)
- Monospace font for data (JetBrains Mono), sans-serif for prose (IBM Plex Sans)
- Charts: inline SVG sparklines and bar charts (no heavy charting library needed)

## User Context
- Windows machine
- Not a professional developer — keep setup steps minimal
- Has Python 3 installed and working
- Has pip and requests library available
- Oura Ring Gen 3/4 with active subscription (all endpoints available)

## Conventions
- Config files over interactive prompts for credentials
- Oura API returns durations in seconds — always convert to minutes for display
- Score color coding: green >=80, yellow >=65, red <65
- All timestamps in local time
