/* ── Oura Dashboard — Frontend JS ──────────────────────────────────────────── */

const SECTIONS = [
  { id: "all", label: "All" },
  { id: "snap", label: "\u26A1 24h" },
  { id: "sleep", label: "\uD83C\uDF19 Sleep" },
  { id: "ready", label: "\uD83C\uDFAF Ready" },
  { id: "act", label: "\uD83C\uDFC3 Activity" },
  { id: "hrv", label: "\uD83D\uDC93 HRV/HR" },
  { id: "stress", label: "\u2696\uFE0F Stress" },
  { id: "summary", label: "\uD83D\uDCCA Summary" },
];

const COLORS = {
  accent: "#818cf8", green: "#22c55e", yellow: "#eab308", red: "#ef4444",
  pink: "#f472b6", orange: "#f97316", purple: "#a78bfa", indigo: "#6366f1",
  textDim: "rgba(255,255,255,0.45)", textFaint: "rgba(255,255,255,0.25)",
  text: "#e2e8f0",
};

// ── Helpers ──────────────────────────────────────────────────────────────────

const sc = (v, lo = 65, hi = 80) => v >= hi ? COLORS.green : v >= lo ? COLORS.yellow : COLORS.red;
const fmtMin = (m) => { if (m == null) return "\u2014"; return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; };
const avg = (arr, key) => {
  const vals = key ? arr.map(a => a[key]).filter(v => v != null && !isNaN(v)) : arr.filter(v => v != null && !isNaN(v));
  return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
};
const dayLabel = (dateStr) => {
  if (!dateStr) return "?";
  return new Date(dateStr + "T12:00:00").toLocaleDateString("en", { weekday: "short" });
};
const enrichDay = (arr) => arr.map(r => ({ ...r, day: r.day || dayLabel(r.date) }));
const esc = (s) => {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
};

// ── SVG Builders ─────────────────────────────────────────────────────────────

function sparklineSVG(data, { width = 260, height = 55, color = COLORS.accent, showDots = false } = {}) {
  const vals = (data || []).filter(v => v != null && !isNaN(v));
  if (vals.length < 2) return `<div style="width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:center;font-size:10px;color:${COLORS.textFaint}">insufficient data</div>`;
  const min = Math.min(...vals), max = Math.max(...vals), range = max - min || 1;
  const pad = 6;
  const pts = vals.map((v, i) => ({
    x: pad + (i / (vals.length - 1)) * (width - pad * 2),
    y: pad + (1 - (v - min) / range) * (height - pad * 2),
  }));
  const line = pts.map(p => `${p.x},${p.y}`).join(" ");
  const area = `${pts[0].x},${height} ${line} ${pts[pts.length - 1].x},${height}`;
  const gid = `sg${color.replace(/[^a-z0-9]/gi, "")}${width}${Math.random().toString(36).slice(2, 6)}`;
  const dots = showDots ? pts.map(p => `<circle cx="${p.x}" cy="${p.y}" r="2.5" fill="${color}"/>`).join("") : "";
  return `<svg width="${width}" height="${height}" style="display:block">
    <defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity="0.3"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <polygon points="${area}" fill="url(#${gid})"/>
    <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    ${dots}
  </svg>`;
}

function barChartSVG(data, { width = 560, height = 55 } = {}) {
  if (!data || !data.length) return "";
  const max = Math.max(...data.map(d => d.value)) || 1;
  const gap = 2;
  const barW = Math.max(4, (width - data.length * gap) / data.length);
  let bars = "";
  data.forEach((d, i) => {
    const bh = (d.value / max) * (height - 4);
    const x = i * (barW + gap);
    bars += `<g><rect x="${x}" y="${height - bh}" width="${barW}" height="${bh}" rx="2" fill="${d.color || COLORS.accent}" opacity="0.85"/>
      <text x="${x + barW / 2}" y="${height + 11}" text-anchor="middle" font-size="7" fill="${COLORS.textFaint}">${d.label}</text></g>`;
  });
  return `<svg width="${width}" height="${height + 14}" style="display:block">${bars}</svg>`;
}

// ── Component Builders ───────────────────────────────────────────────────────

function statBox(label, value, unit, color) {
  return `<div class="stat-box"><div class="label">${esc(label)}</div><div class="value" style="color:${color || COLORS.text}">${esc(String(value))}<span class="unit">${unit ? esc(unit) : ""}</span></div></div>`;
}

function sectionHeader(icon, title, sub) {
  return `<div class="section-header"><h2><span class="icon">${icon}</span>${esc(title)}</h2>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div>`;
}

function aiBlock(key) {
  return `<div class="ai-block" id="ai-${key}">
    <div class="ai-header">
      <div class="ai-label">&#9672; AI ANALYSIS</div>
      <button class="chat-toggle" data-section="${key}" title="Chat with AI about this section">&#9662; Ask a question</button>
    </div>
    <div class="ai-text"><span class="ai-loading">Analyzing with Claude Sonnet\u2026</span></div>
    <div class="chat-container" id="chat-${key}" style="display:none">
      <div class="chat-history" id="chat-history-${key}"></div>
      <div class="chat-input-row">
        <input type="text" class="chat-input" id="chat-input-${key}" placeholder="Ask about your ${key} data\u2026" autocomplete="off" />
        <button class="chat-send" id="chat-send-${key}" data-section="${key}">&#9654;</button>
      </div>
    </div>
  </div>`;
}

// ── Chat State & Logic ──────────────────────────────────────────────────────

const chatHistories = {};

function initChat(section) {
  const toggle = document.querySelector(".chat-toggle[data-section=\"" + section + "\"]");
  const container = document.getElementById("chat-" + section);
  const input = document.getElementById("chat-input-" + section);
  const sendBtn = document.getElementById("chat-send-" + section);

  if (!toggle || !container) return;

  chatHistories[section] = [];

  toggle.addEventListener("click", () => {
    const open = container.style.display !== "none";
    container.style.display = open ? "none" : "";
    toggle.textContent = open ? "\u25BE Ask a question" : "\u25B4 Hide chat";
    if (!open) input.focus();
  });

  const send = async () => {
    const text = input.value.trim();
    if (!text) return;
    input.value = "";

    chatHistories[section].push({ role: "user", content: text });
    renderChatHistory(section);

    // Show typing indicator
    const historyEl = document.getElementById("chat-history-" + section);
    const typingEl = document.createElement("div");
    typingEl.className = "chat-msg assistant typing";
    typingEl.innerHTML = '<div class="chat-bubble"><span class="typing-dots"><span>.</span><span>.</span><span>.</span></span></div>';
    historyEl.appendChild(typingEl);
    historyEl.scrollTop = historyEl.scrollHeight;
    sendBtn.disabled = true;
    input.disabled = true;

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ section: section, messages: chatHistories[section] }),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({ detail: "Request failed" }));
        throw new Error(err.detail || "HTTP " + resp.status);
      }
      const data = await resp.json();
      chatHistories[section].push({ role: "assistant", content: data.reply });
    } catch (e) {
      chatHistories[section].push({ role: "assistant", content: "Error: " + e.message });
    }

    sendBtn.disabled = false;
    input.disabled = false;
    input.focus();
    renderChatHistory(section);
  };

  sendBtn.addEventListener("click", send);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  });
}

function renderChatHistory(section) {
  const el = document.getElementById("chat-history-" + section);
  if (!el) return;
  el.innerHTML = chatHistories[section].map(function(m) {
    return '<div class="chat-msg ' + m.role + '"><div class="chat-bubble">' + esc(m.content) + '</div></div>';
  }).join("");
  el.scrollTop = el.scrollHeight;
}

function dataTable(cols, rows, template) {
  let html = `<div class="data-table"><div class="thead" style="grid-template-columns:${template}">`;
  cols.forEach(c => { html += `<div style="text-align:${c.a || "left"}">${esc(c.v)}</div>`; });
  html += `</div>`;
  rows.forEach(row => {
    html += `<div class="trow" style="grid-template-columns:${template}">`;
    row.forEach(c => { html += `<div style="text-align:${c.a || "left"};${c.c ? "color:" + c.c : ""}">${esc(String(c.v))}</div>`; });
    html += `</div>`;
  });
  html += `</div>`;
  return html;
}

// ── Section Renderers ────────────────────────────────────────────────────────

function renderSnapshot(data) {
  const s = data.sleep.at(-1) || {}, rd = data.readiness.at(-1) || {}, ac = data.activity.at(-1) || {};
  const st = data.stress.at(-1) || {};
  return `<div class="card" data-section="snap">
    ${sectionHeader("\u26A1", "LAST 24 HOURS", "Most recent night + today")}
    <div class="stat-row">
      ${statBox("Sleep", s.score || "\u2014", "", sc(s.score || 0))}
      ${statBox("Readiness", rd.score || "\u2014", "", sc(rd.score || 0))}
      ${statBox("Activity", ac.score || "\u2014", "", sc(ac.score || 0))}
      ${statBox("HRV", s.hrv || "\u2014", "ms", COLORS.accent)}
      ${statBox("RHR", s.hr || "\u2014", "bpm", COLORS.pink)}
    </div>
    <div class="detail-line">
      <span><span class="faint">Bed:</span> ${esc(s.bedtime || "\u2014")} \u2192 ${esc(s.wake || "\u2014")} &middot; <span class="faint">Total:</span> ${fmtMin(s.total)} &middot; <span class="faint">Eff:</span> ${s.eff || "\u2014"}%</span>
      <span><span class="faint">Steps:</span> ${(ac.steps || 0).toLocaleString()} &middot; <span class="faint">Stress:</span> ${esc(st.summary || "\u2014")}</span>
    </div>
    ${aiBlock("snapshot")}
  </div>`;
}

function renderSleep(data) {
  const rec = data.sleep.slice(-14);
  const tpl = "72px 48px 50px 50px 54px 42px 42px 42px";
  const rows = rec.map(r => [
    { v: `${r.day} ${(r.date || "").slice(8)}` },
    { v: r.score, a: "right", c: sc(r.score) },
    { v: fmtMin(r.deep), a: "right", c: COLORS.indigo },
    { v: fmtMin(r.rem), a: "right", c: COLORS.purple },
    { v: fmtMin(r.total), a: "right" },
    { v: `${r.eff}%`, a: "right", c: sc(r.eff, 82, 90) },
    { v: r.latency, a: "right", c: r.latency > 15 ? COLORS.yellow : undefined },
    { v: r.hrv || "\u2014", a: "right", c: COLORS.accent },
  ]);
  return `<div class="card" data-section="sleep">
    ${sectionHeader("\uD83C\uDF19", "SLEEP \u2014 14 NIGHTS", "Stages \u00B7 efficiency \u00B7 latency \u00B7 HRV")}
    <div class="stat-row">
      ${statBox("Avg Score", avg(rec, "score"), "", sc(avg(rec, "score")))}
      ${statBox("Deep", fmtMin(avg(rec, "deep")), "", COLORS.indigo)}
      ${statBox("REM", fmtMin(avg(rec, "rem")), "", COLORS.purple)}
      ${statBox("Total", fmtMin(avg(rec, "total")), "", COLORS.text)}
      ${statBox("Eff", avg(rec, "eff"), "%", COLORS.green)}
    </div>
    ${dataTable(
      [{ v: "DATE", w: "72px" }, { v: "SCR", w: "48px", a: "right" }, { v: "DEEP", w: "46px", a: "right" }, { v: "REM", w: "46px", a: "right" }, { v: "TOTAL", w: "54px", a: "right" }, { v: "EFF", w: "42px", a: "right" }, { v: "LAT", w: "42px", a: "right" }, { v: "HRV", w: "42px", a: "right" }],
      rows, tpl
    )}
    <div class="chart-row">
      <div><div class="chart-label">SCORE TREND</div>${sparklineSVG(rec.map(r => r.score), { color: COLORS.green })}</div>
      <div><div class="chart-label">HRV TREND</div>${sparklineSVG(rec.map(r => r.hrv), { color: COLORS.accent })}</div>
    </div>
    ${aiBlock("sleep")}
  </div>`;
}

function renderReadiness(data) {
  const rec = data.readiness.slice(-14);
  const tpl = "72px 48px 46px 46px 46px 46px 42px";
  const rows = rec.map(r => [
    { v: `${r.day} ${(r.date || "").slice(8)}` },
    { v: r.score, a: "right", c: sc(r.score) },
    { v: r.hrv_balance, a: "right", c: COLORS.accent },
    { v: r.recovery_index, a: "right", c: COLORS.green },
    { v: r.sleep_balance, a: "right" },
    { v: r.body_temp, a: "right" },
    { v: r.activity_balance, a: "right" },
  ]);
  return `<div class="card" data-section="ready">
    ${sectionHeader("\uD83C\uDFAF", "READINESS \u2014 14 DAYS", "Score + all contributors")}
    <div class="stat-row">
      ${statBox("Score", avg(rec, "score"), "", sc(avg(rec, "score")))}
      ${statBox("HRV Bal", avg(rec, "hrv_balance"), "", COLORS.accent)}
      ${statBox("Recovery", avg(rec, "recovery_index"), "", COLORS.green)}
      ${statBox("Sleep Bal", avg(rec, "sleep_balance"), "", COLORS.purple)}
      ${statBox("Act Bal", avg(rec, "activity_balance"), "", COLORS.pink)}
    </div>
    ${dataTable(
      [{ v: "DATE", w: "72px" }, { v: "SCR", w: "48px", a: "right" }, { v: "HRV\u2194", w: "46px", a: "right" }, { v: "RECV", w: "46px", a: "right" }, { v: "SLP", w: "46px", a: "right" }, { v: "TEMP", w: "46px", a: "right" }, { v: "ACT", w: "42px", a: "right" }],
      rows, tpl
    )}
    <div class="chart-row">
      <div><div class="chart-label">READINESS</div>${sparklineSVG(rec.map(r => r.score), { color: COLORS.green })}</div>
      <div><div class="chart-label">RECOVERY INDEX</div>${sparklineSVG(rec.map(r => r.recovery_index), { color: COLORS.indigo })}</div>
    </div>
    ${aiBlock("readiness")}
  </div>`;
}

function renderActivity(data) {
  const rec = data.activity.slice(-14);
  const tpl = "72px 46px 58px 46px 42px 42px 42px";
  const barData = rec.map(r => ({
    value: r.steps, label: r.day,
    color: r.steps > 10000 ? COLORS.green : r.steps > 7000 ? COLORS.yellow : COLORS.red,
  }));
  const rows = rec.map(r => [
    { v: `${r.day} ${(r.date || "").slice(8)}` },
    { v: r.score, a: "right", c: sc(r.score) },
    { v: r.steps.toLocaleString(), a: "right" },
    { v: r.active_cal, a: "right", c: COLORS.orange },
    { v: r.low, a: "right", c: COLORS.textDim },
    { v: r.medium, a: "right", c: COLORS.yellow },
    { v: r.high, a: "right", c: r.high > 20 ? COLORS.red : COLORS.textDim },
  ]);
  return `<div class="card" data-section="act">
    ${sectionHeader("\uD83C\uDFC3", "ACTIVITY \u2014 14 DAYS", "Steps \u00B7 calories \u00B7 intensity zones")}
    <div class="stat-row">
      ${statBox("Score", avg(rec, "score"), "", sc(avg(rec, "score")))}
      ${statBox("Steps/d", avg(rec, "steps").toLocaleString(), "", COLORS.text)}
      ${statBox("Active cal", avg(rec, "active_cal"), "kcal", COLORS.orange)}
      ${statBox("High", avg(rec, "high"), "m", COLORS.red)}
      ${statBox("Med", avg(rec, "medium"), "m", COLORS.yellow)}
    </div>
    <div class="bar-chart-wrap">
      <div class="chart-label">DAILY STEPS</div>
      ${barChartSVG(barData)}
    </div>
    ${dataTable(
      [{ v: "DATE", w: "72px" }, { v: "SCR", w: "46px", a: "right" }, { v: "STEPS", w: "58px", a: "right" }, { v: "KCAL", w: "46px", a: "right" }, { v: "LOW", w: "42px", a: "right" }, { v: "MED", w: "42px", a: "right" }, { v: "HIGH", w: "42px", a: "right" }],
      rows, tpl
    )}
    ${aiBlock("activity")}
  </div>`;
}

function renderHRV(data) {
  const rec = data.hrv.slice(-14);
  // Build HR lookup by date for aligned matching
  const hrMap = {};
  (data.heartrate || []).forEach(h => { hrMap[h.date] = h; });
  const tpl = "72px 50px 50px 50px 50px";
  const rows = rec.map(r => {
    const hr = hrMap[r.date] || {};
    return [
      { v: `${r.day} ${(r.date || "").slice(8)}` },
      { v: r.avg || "\u2014", a: "right", c: COLORS.accent },
      { v: r.max || "\u2014", a: "right", c: COLORS.indigo },
      { v: hr.resting || "\u2014", a: "right", c: COLORS.pink },
      { v: hr.avg || "\u2014", a: "right" },
    ];
  });
  const rhrVals = rec.map(r => (hrMap[r.date] || {}).resting).filter(v => v);
  return `<div class="card" data-section="hrv">
    ${sectionHeader("\uD83D\uDC93", "HRV & HEART RATE", "Nightly HRV \u00B7 resting HR trends")}
    <div class="stat-row" style="align-items:flex-end">
      ${statBox("Avg HRV", avg(rec, "avg"), "ms", COLORS.accent)}
      ${statBox("Avg RHR", rhrVals.length ? Math.round(rhrVals.reduce((a,b) => a+b, 0) / rhrVals.length) : "\u2014", "bpm", COLORS.pink)}
      <div><div class="chart-label">HRV 14-DAY</div>${sparklineSVG(rec.map(r => r.avg), { width: 220, color: COLORS.accent, showDots: true })}</div>
      <div><div class="chart-label">RHR 14-DAY</div>${sparklineSVG(rhrVals, { width: 220, color: COLORS.pink, showDots: true })}</div>
    </div>
    ${dataTable(
      [{ v: "DATE", w: "72px" }, { v: "HRV", w: "50px", a: "right" }, { v: "MAX", w: "50px", a: "right" }, { v: "RHR", w: "50px", a: "right" }, { v: "AVG HR", w: "50px", a: "right" }],
      rows, tpl
    )}
    ${aiBlock("hrv")}
  </div>`;
}

function renderTemp(data) {
  const rec = data.temp.slice(-14);
  const avgDev = rec.length ? +(rec.reduce((a, r) => a + (r.dev || 0), 0) / rec.length).toFixed(2) : 0;
  const avgDevStr = avgDev > 0 ? `+${avgDev}` : `${avgDev}`;
  let pills = "";
  rec.forEach(r => {
    const abs = Math.abs(r.dev || 0);
    const bg = abs > 0.5 ? "rgba(239,68,68,0.2)" : abs > 0.3 ? "rgba(234,179,8,0.15)" : "rgba(34,197,94,0.1)";
    const c = abs > 0.5 ? COLORS.red : abs > 0.3 ? COLORS.yellow : COLORS.green;
    const devStr = r.dev > 0 ? `+${r.dev}` : `${r.dev}`;
    pills += `<div class="pill" style="background:${bg};color:${c}"><div class="pill-label">${esc(r.day)} ${(r.date || "").slice(8)}</div>${esc(devStr)}</div>`;
  });
  return `<div class="card" data-section="temp">
    ${sectionHeader("\uD83C\uDF21", "BODY TEMPERATURE", "Deviation from baseline (\u00B0C)")}
    <div class="stat-row" style="align-items:flex-end;justify-content:center">
      ${statBox("Avg Dev", avgDevStr, "\u00B0C", Math.abs(avgDev) > 0.3 ? COLORS.red : COLORS.green)}
      <div><div class="chart-label">DEVIATION TREND</div>${sparklineSVG(rec.map(r => r.dev), { width: 320, color: COLORS.orange })}</div>
    </div>
    <div class="pill-row">${pills}</div>
    ${aiBlock("temp")}
  </div>`;
}

function renderStress(data) {
  const rec = data.stress.slice(-14);
  const avgS = avg(rec, "stress_high"), avgR = avg(rec, "recovery_high");
  const ratio = avgS ? `1:${(avgR / avgS).toFixed(1)}` : "\u2014";
  const ratioColor = avgR / (avgS || 1) > 2 ? COLORS.green : COLORS.yellow;
  const tpl = "72px 56px 56px 50px 76px";
  const rows = rec.map(r => [
    { v: `${r.day} ${(r.date || "").slice(8)}` },
    { v: `${r.stress_high}m`, a: "right", c: r.stress_high > 120 ? COLORS.red : undefined },
    { v: `${r.recovery_high}m`, a: "right", c: COLORS.green },
    { v: `${r.rest}m`, a: "right" },
    { v: r.summary, a: "right", c: r.summary === "restored" ? COLORS.green : r.summary === "strained" ? COLORS.red : COLORS.yellow },
  ]);

  let resHtml = "";
  if (data.resilience && data.resilience.length) {
    const lc = { exceptional: COLORS.green, strong: COLORS.indigo, solid: COLORS.accent, adequate: COLORS.yellow, limited: COLORS.red, unknown: COLORS.textDim };
    let pills = "";
    data.resilience.forEach(r => {
      const c = lc[r.level] || COLORS.textDim;
      pills += `<span class="res-pill" style="background:${c}18;color:${c}">${(r.date || "").slice(8)}: ${esc(r.level)}</span>`;
    });
    resHtml = `<div class="resilience-row"><div class="res-label">Resilience</div><div>${pills}</div></div>`;
  }

  return `<div class="card" data-section="stress">
    ${sectionHeader("\u2696\uFE0F", "STRESS & RESILIENCE", "Daily stress \u00B7 recovery balance \u00B7 resilience")}
    <div class="stat-row">
      ${statBox("Stress/d", avgS, "m", COLORS.red)}
      ${statBox("Recovery/d", avgR, "m", COLORS.green)}
      ${statBox("Ratio", ratio, "", ratioColor)}
    </div>
    ${dataTable(
      [{ v: "DATE", w: "72px" }, { v: "STRESS", w: "56px", a: "right" }, { v: "RECOV", w: "56px", a: "right" }, { v: "REST", w: "50px", a: "right" }, { v: "STATUS", w: "76px", a: "right" }],
      rows, tpl
    )}
    ${resHtml}
    ${aiBlock("stress")}
  </div>`;
}

function renderSummary(data) {
  return `<div class="card summary-card" data-section="summary">
    ${sectionHeader("\uD83D\uDCCA", "30-DAY EXECUTIVE SUMMARY", "Overall assessment \u00B7 top interventions")}
    <div class="stat-row">
      ${statBox("Sleep", avg(data.sleep, "score"), "", sc(avg(data.sleep, "score")))}
      ${statBox("Readiness", avg(data.readiness, "score"), "", sc(avg(data.readiness, "score")))}
      ${statBox("Activity", avg(data.activity, "score"), "", sc(avg(data.activity, "score")))}
      ${statBox("HRV", avg(data.hrv, "avg"), "ms", COLORS.accent)}
    </div>
    ${aiBlock("summary")}
  </div>`;
}

// ── Tab Management ───────────────────────────────────────────────────────────

let currentTab = "all";

function renderTabs() {
  const tabsEl = document.getElementById("tabs");
  tabsEl.innerHTML = SECTIONS.map(s =>
    `<button class="tab-btn ${s.id === currentTab ? "active" : ""}" data-tab="${s.id}">${s.label}</button>`
  ).join("");
  tabsEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tab]");
    if (!btn) return;
    currentTab = btn.dataset.tab;
    renderTabs();
    filterSections();
  });
}

function filterSections() {
  document.querySelectorAll("#sections > .card").forEach(el => {
    const sec = el.dataset.section;
    el.style.display = (currentTab === "all" || sec === currentTab) ? "" : "none";
  });
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function init() {
  const statusEl = document.getElementById("loading-status");

  try {
    statusEl.textContent = "Fetching data from Oura API\u2026";
    const resp = await fetch("/api/data?days=30");
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({ detail: `HTTP ${resp.status}` }));
      throw new Error(err.detail || `HTTP ${resp.status}`);
    }
    const data = await resp.json();

    // Enrich with day labels
    const enriched = {
      sleep: enrichDay(data.sleep || []),
      readiness: enrichDay(data.readiness || []),
      activity: enrichDay(data.activity || []),
      hrv: enrichDay(data.hrv || []),
      heartrate: enrichDay(data.heartrate || []),
      stress: enrichDay(data.stress || []),
      resilience: enrichDay(data.resilience || []),
    };

    // Hide loading, show dashboard
    document.getElementById("loading").style.display = "none";
    document.getElementById("dashboard").style.display = "";

    // Set date
    document.getElementById("header-date").textContent =
      new Date().toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

    // Render tabs
    renderTabs();

    // Render all sections
    const sectionsEl = document.getElementById("sections");
    sectionsEl.innerHTML =
      renderSnapshot(enriched) +
      renderSleep(enriched) +
      renderReadiness(enriched) +
      renderActivity(enriched) +
      renderHRV(enriched) +
      renderStress(enriched) +
      renderSummary(enriched);

    filterSections();

    // Fire AI analysis for each section incrementally, then init chat
    const aiSections = ["snapshot", "sleep", "readiness", "activity", "hrv", "stress", "summary"];
    for (const sec of aiSections) {
      try {
        const aiResp = await fetch(`/api/analyze/${sec}?days=30`);
        const aiEl = document.getElementById(`ai-${sec}`);
        if (aiResp.ok) {
          const aiData = await aiResp.json();
          if (aiEl) {
            const textEl = aiEl.querySelector(".ai-text");
            if (textEl) textEl.textContent = aiData.text;
          }
        } else {
          if (aiEl) {
            const textEl = aiEl.querySelector(".ai-text");
            if (textEl) textEl.innerHTML = `<span class="ai-loading">Analysis unavailable (HTTP ${aiResp.status})</span>`;
          }
        }
      } catch (e) {
        const aiEl = document.getElementById(`ai-${sec}`);
        if (aiEl) {
          const textEl = aiEl.querySelector(".ai-text");
          if (textEl) textEl.innerHTML = `<span class="ai-loading">Analysis failed: ${esc(e.message)}</span>`;
        }
      }
      // Initialize chat for this section
      initChat(sec);
    }

  } catch (err) {
    document.getElementById("loading").style.display = "none";
    document.getElementById("error-screen").style.display = "";
    document.getElementById("error-msg").textContent = err.message;
  }
}

init();
