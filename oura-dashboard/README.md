# Oura Ring Biometric Dashboard

A personal biometric dashboard powered by the Oura Ring API v2 and AI analysis via Anthropic's Claude.

## Quick Start with Claude Code

### Prerequisites
- Python 3.10+ installed
- Git for Windows installed
- Claude Code installed (`irm https://claude.ai/install.ps1 | iex`)

### Setup

1. **Move this folder to your user directory** (not System32):
   ```powershell
   cd ~
   mkdir oura-dashboard
   # Copy all files from this download into ~/oura-dashboard
   cd oura-dashboard
   git init
   ```

2. **Add your Oura token** — create a file called `oura.cfg` with just your token:
   ```powershell
   # Replace YOUR_TOKEN with your actual Oura Personal Access Token
   # Get it from: https://cloud.ouraring.com/personal-access-tokens
   echo "YOUR_TOKEN_HERE" > oura.cfg
   ```

3. **Launch Claude Code**:
   ```powershell
   claude
   ```

4. **Tell Claude Code what to do**. Suggested first prompt:
   > Read CLAUDE.md and the existing files. Build me the local webapp: a Python backend that fetches my Oura data (token in oura.cfg), calls the Anthropic API for AI analysis on each section, and serves a dark-themed dashboard frontend in the browser. Install any dependencies needed and launch it.

Claude Code will read CLAUDE.md, understand the full project context, scaffold the backend, install dependencies, and launch the dashboard in your browser.

## Files

| File | Purpose |
|------|---------|
| `CLAUDE.md` | Project context — Claude Code reads this automatically on every interaction |
| `README.md` | This file |
| `oura_export.py` | Standalone Oura data exporter (JSON). Works independently of the webapp |
| `oura_dashboard_v3.jsx` | React artifact version (works in Claude.ai UI only — reference for the webapp) |
| `oura.cfg` | Your Oura Personal Access Token (create this yourself, gitignored) |

## Architecture (target)

```
Browser  <-->  Python Backend (Flask/FastAPI)
                  |           |
                  v           v
             Oura API    Anthropic API
             (data)      (AI analysis)
```

## Notes
- The `.jsx` file is the Claude.ai artifact version — it works but has CORS limitations. The goal is to replace it with a proper local webapp.
- `oura_export.py` remains useful as a standalone tool for exporting data to JSON.
- Never commit `oura.cfg` to git — it contains your API token.
