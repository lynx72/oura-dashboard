import { useState, useEffect } from "react";

// ─── Constants & Theme ───────────────────────────────────────────────────────
const SECTIONS = [
  { id: "all", label: "All" }, { id: "snap", label: "⚡ 24h" },
  { id: "sleep", label: "🌙 Sleep" }, { id: "ready", label: "🎯 Ready" },
  { id: "act", label: "🏃 Activity" }, { id: "hrv", label: "💓 HRV/HR" },
  { id: "temp", label: "🌡 Temp" }, { id: "stress", label: "⚖️ Stress" },
  { id: "summary", label: "📊 Summary" },
];

const T = {
  bg: "#0f1117", card: "rgba(255,255,255,0.04)", cardBorder: "rgba(255,255,255,0.08)",
  text: "#e2e8f0", textDim: "rgba(255,255,255,0.45)", textFaint: "rgba(255,255,255,0.25)",
  accent: "#818cf8", accentDim: "rgba(99,102,241,0.15)",
  green: "#22c55e", yellow: "#eab308", red: "#ef4444",
  pink: "#f472b6", orange: "#f97316", purple: "#a78bfa", indigo: "#6366f1",
  mono: "'JetBrains Mono', 'SF Mono', monospace",
  sans: "'IBM Plex Sans', -apple-system, sans-serif",
  aiBg: "linear-gradient(135deg, rgba(99,102,241,0.1), rgba(139,92,246,0.06))",
  aiBorder: "rgba(99,102,241,0.2)",
};

const sc = (v, lo = 65, hi = 80) => (v >= hi ? T.green : v >= lo ? T.yellow : T.red);

const AI_SYS = `You are an expert biometric analyst. The user is a transhumanist rationalist and biohacker. Be data-first, direct, dry. No wellness fluff. Identify patterns, anomalies, actionable interventions. Reference specific numbers from the data. 3-5 sentences max.`;

// ─── Mock Data ───────────────────────────────────────────────────────────────
const genMock = () => {
  const n = 30, dates = [];
  const now = new Date();
  for (let i = n - 1; i >= 0; i--) { const d = new Date(now); d.setDate(d.getDate() - i); dates.push(d); }
  const r = (a, b) => Math.round(a + Math.random() * (b - a));
  const rf = (a, b) => +(a + Math.random() * (b - a)).toFixed(1);
  return {
    sleep: dates.map(d => { const deep = r(40, 110), rem = r(60, 130), light = r(120, 220); return { date: d.toISOString().slice(0, 10), score: r(62, 92), deep, rem, light, total: deep + rem + light, eff: r(78, 96), latency: r(3, 25), hrv: r(22, 65), hr: r(48, 62), bedtime: `${r(22, 23)}:${String(r(0, 59)).padStart(2, "0")}`, wake: `${r(6, 8)}:${String(r(0, 59)).padStart(2, "0")}` }; }),
    readiness: dates.map(d => ({ date: d.toISOString().slice(0, 10), score: r(58, 92), hrv_balance: r(50, 90), body_temp: r(55, 95), recovery_index: r(60, 98), resting_hr: r(55, 90), sleep_balance: r(60, 95), previous_night: r(55, 95), activity_balance: r(50, 90) })),
    activity: dates.map(d => ({ date: d.toISOString().slice(0, 10), score: r(55, 95), steps: r(3200, 14500), active_cal: r(180, 650), total_cal: r(2000, 3100), low: r(120, 300), medium: r(15, 90), high: r(0, 45) })),
    hrv: dates.map(d => ({ date: d.toISOString().slice(0, 10), avg: r(22, 65), max: r(55, 120), rmssd: r(20, 70) })),
    heartrate: dates.map(d => ({ date: d.toISOString().slice(0, 10), resting: r(48, 64), avg: r(58, 78), max: r(95, 165) })),
    temp: dates.map(d => ({ date: d.toISOString().slice(0, 10), dev: rf(-0.8, 0.9) })),
    stress: dates.map(d => ({ date: d.toISOString().slice(0, 10), stress_high: r(15, 180), recovery_high: r(60, 360), rest: r(200, 480), summary: ["restored", "normal", "strained"][r(0, 2)] })),
    resilience: dates.slice(-14).map(d => ({ date: d.toISOString().slice(0, 10), level: ["limited", "adequate", "solid", "strong", "exceptional"][r(0, 4)], sleep_recovery: rf(40, 95), daytime_recovery: rf(30, 90) })),
  };
};

// ─── Enrich data with day labels ─────────────────────────────────────────────
const enrichData = (data) => {
  const addDay = (arr) => arr.map(r => ({ ...r, day: r.day || (r.date ? new Date(r.date + "T12:00:00").toLocaleDateString("en", { weekday: "short" }) : "?") }));
  return {
    sleep: addDay(data.sleep || []),
    readiness: addDay(data.readiness || []),
    activity: addDay(data.activity || []),
    hrv: addDay(data.hrv || []),
    heartrate: addDay(data.heartrate || []),
    temp: addDay(data.temp || []),
    stress: addDay(data.stress || []),
    resilience: addDay(data.resilience || []),
  };
};

// ─── Claude AI ───────────────────────────────────────────────────────────────
const callClaude = async (sectionName, dataObj) => {
  try {
    // Trim data to keep payload small — send max 14 records, strip verbose fields
    const trimmed = Array.isArray(dataObj) ? dataObj.slice(-14) : dataObj;
    const payload = JSON.stringify(trimmed);
    // If still huge, truncate
    const safePayload = payload.length > 6000 ? payload.slice(0, 6000) + "…]" : payload;

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "claude-sonnet-4-20250514",
        max_tokens: 500,
        system: AI_SYS,
        messages: [{ role: "user", content: `Analyze this ${sectionName} data from an Oura Ring. Provide a concise assessment:\n\n${safePayload}` }],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(`Claude API ${res.status}: ${errText}`);
      return `AI analysis error (HTTP ${res.status}). ${res.status === 529 ? "API overloaded — try again." : ""}`;
    }

    const d = await res.json();
    const text = (d.content || []).filter(c => c.type === "text").map(c => c.text).join("");
    return text || "No analysis returned.";
  } catch (e) {
    console.error("Claude call failed:", e);
    return `AI call failed: ${e.message}`;
  }
};

// ─── UI Primitives ───────────────────────────────────────────────────────────
const fmtMin = (m) => { if (!m && m !== 0) return "—"; return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`; };
const avg = (arr, key) => { const v = key ? arr.map(a => a[key]).filter(v => v != null && !isNaN(v)) : arr.filter(v => v != null && !isNaN(v)); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : 0; };

const SparkLine = ({ data, width = 260, height = 55, color = T.accent, showDots = false }) => {
  const vals = (data || []).filter(v => v != null && !isNaN(v));
  if (vals.length < 2) return <div style={{ width, height, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: T.textFaint }}>insufficient data</div>;
  const min = Math.min(...vals), max = Math.max(...vals), range = max - min || 1;
  const pad = 6;
  const pts = vals.map((v, i) => ({ x: pad + (i / (vals.length - 1)) * (width - pad * 2), y: pad + (1 - (v - min) / range) * (height - pad * 2) }));
  const line = pts.map(p => `${p.x},${p.y}`).join(" ");
  const area = `${pts[0].x},${height} ${line} ${pts[pts.length - 1].x},${height}`;
  const gid = `sg${color.replace(/[^a-z0-9]/gi, "")}${width}`;
  return (
    <svg width={width} height={height} style={{ display: "block" }}>
      <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity="0.3" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient></defs>
      <polygon points={area} fill={`url(#${gid})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      {showDots && pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="2.5" fill={color} />)}
    </svg>
  );
};

const BarChart = ({ data, width = 560, height = 55 }) => {
  if (!data || !data.length) return null;
  const max = Math.max(...data.map(d => d.value)) || 1;
  const gap = 2;
  const barW = Math.max(4, (width - data.length * gap) / data.length);
  return (
    <svg width={width} height={height + 14} style={{ display: "block" }}>
      {data.map((d, i) => {
        const bh = (d.value / max) * (height - 4);
        const x = i * (barW + gap);
        return (
          <g key={i}>
            <rect x={x} y={height - bh} width={barW} height={bh} rx="2" fill={d.color || T.accent} opacity="0.85" />
            <text x={x + barW / 2} y={height + 11} textAnchor="middle" fontSize="7" fill={T.textFaint}>{d.label}</text>
          </g>
        );
      })}
    </svg>
  );
};

const StatBox = ({ label, value, unit, color }) => (
  <div style={{ textAlign: "center", minWidth: 65 }}>
    <div style={{ fontSize: 9, color: T.textDim, marginBottom: 3, textTransform: "uppercase", letterSpacing: 1.2 }}>{label}</div>
    <div style={{ fontSize: 22, fontWeight: 700, color: color || T.text, fontFamily: T.mono, lineHeight: 1 }}>
      {value}<span style={{ fontSize: 10, fontWeight: 400, color: T.textDim }}>{unit || ""}</span>
    </div>
  </div>
);

const Card = ({ children, style = {} }) => (
  <div style={{ background: T.card, border: `1px solid ${T.cardBorder}`, borderRadius: 12, padding: "20px 18px 16px", marginBottom: 18, ...style }}>{children}</div>
);

const SH = ({ icon, title, sub }) => (
  <div style={{ marginBottom: 16 }}>
    <h2 style={{ margin: 0, fontSize: 14, fontWeight: 700, letterSpacing: 1, color: T.text, fontFamily: T.mono, display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ fontSize: 17 }}>{icon}</span>{title}
    </h2>
    {sub && <div style={{ fontSize: 10.5, color: T.textFaint, marginTop: 2, marginLeft: 25 }}>{sub}</div>}
  </div>
);

const AiBlock = ({ text, loading }) => (
  <div style={{ margin: "14px 0 0", padding: "12px 14px", background: T.aiBg, border: `1px solid ${T.aiBorder}`, borderRadius: 8, fontSize: 12.5, lineHeight: 1.7, color: "rgba(255,255,255,0.8)", fontFamily: T.sans }}>
    <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.8, color: T.accent, marginBottom: 6, textTransform: "uppercase" }}>◈ AI Analysis</div>
    {loading ? <span style={{ color: T.textDim, fontStyle: "italic" }}>Analyzing with Claude Sonnet…</span> : (text || <span style={{ color: T.textDim }}>No data for analysis.</span>)}
  </div>
);

const TH = ({ cols }) => (
  <div style={{ display: "grid", gridTemplateColumns: cols.map(c => c.w).join(" "), padding: "6px 0", borderBottom: `1px solid ${T.cardBorder}`, fontSize: 9, fontWeight: 700, color: T.textDim, fontFamily: T.mono, letterSpacing: 1.2, textTransform: "uppercase" }}>
    {cols.map((c, i) => <div key={i} style={{ textAlign: c.a || "left" }}>{c.v}</div>)}
  </div>
);

const TR = ({ cols, template }) => (
  <div style={{ display: "grid", gridTemplateColumns: template, padding: "4px 0", borderBottom: "1px solid rgba(255,255,255,0.03)", fontSize: 11.5, color: "rgba(255,255,255,0.7)", fontFamily: T.mono }}>
    {cols.map((c, i) => <div key={i} style={{ textAlign: c.a || "left", color: c.c || undefined }}>{c.v}</div>)}
  </div>
);

// ─── Section Components ──────────────────────────────────────────────────────

const SnapshotSection = ({ data, ai }) => {
  const s = data.sleep.at(-1) || {}, rd = data.readiness.at(-1) || {}, ac = data.activity.at(-1) || {}, st = data.stress.at(-1) || {}, tp = data.temp.at(-1) || {};
  return (
    <Card>
      <SH icon="⚡" title="LAST 24 HOURS" sub="Most recent night + today" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, justifyContent: "space-around", margin: "14px 0" }}>
        <StatBox label="Sleep" value={s.score || "—"} color={sc(s.score || 0)} />
        <StatBox label="Readiness" value={rd.score || "—"} color={sc(rd.score || 0)} />
        <StatBox label="Activity" value={ac.score || "—"} color={sc(ac.score || 0)} />
        <StatBox label="HRV" value={s.hrv || "—"} unit="ms" color={T.accent} />
        <StatBox label="RHR" value={s.hr || "—"} unit="bpm" color={T.pink} />
        <StatBox label="Temp" value={tp.dev != null ? (tp.dev > 0 ? `+${tp.dev}` : `${tp.dev}`) : "—"} unit="°C" color={Math.abs(tp.dev || 0) > 0.4 ? T.red : T.green} />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", fontSize: 11, color: T.textDim, gap: 8, marginTop: 4 }}>
        <span><span style={{ color: T.textFaint }}>Bed:</span> {s.bedtime || "—"} → {s.wake || "—"} · <span style={{ color: T.textFaint }}>Total:</span> {fmtMin(s.total)} · <span style={{ color: T.textFaint }}>Eff:</span> {s.eff || "—"}%</span>
        <span><span style={{ color: T.textFaint }}>Steps:</span> {(ac.steps || 0).toLocaleString()} · <span style={{ color: T.textFaint }}>Stress:</span> {st.summary || "—"}</span>
      </div>
      <AiBlock text={ai?.snapshot} loading={ai?.snapshot === undefined} />
    </Card>
  );
};

const SleepSection = ({ data, ai }) => {
  const rec = data.sleep.slice(-14);
  const tpl = "72px 48px 46px 46px 54px 42px 42px 42px";
  return (
    <Card>
      <SH icon="🌙" title="SLEEP — 14 NIGHTS" sub="Stages · efficiency · latency · HRV" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginBottom: 16, justifyContent: "space-around" }}>
        <StatBox label="Avg Score" value={avg(rec, "score")} color={sc(avg(rec, "score"))} />
        <StatBox label="Deep" value={avg(rec, "deep")} unit="m" color={T.indigo} />
        <StatBox label="REM" value={avg(rec, "rem")} unit="m" color={T.purple} />
        <StatBox label="Total" value={fmtMin(avg(rec, "total"))} color={T.text} />
        <StatBox label="Eff" value={avg(rec, "eff")} unit="%" color={T.green} />
      </div>
      <div style={{ overflowX: "auto" }}>
        <TH cols={[{ v: "DATE", w: "72px" }, { v: "SCR", w: "48px", a: "right" }, { v: "DEEP", w: "46px", a: "right" }, { v: "REM", w: "46px", a: "right" }, { v: "TOTAL", w: "54px", a: "right" }, { v: "EFF", w: "42px", a: "right" }, { v: "LAT", w: "42px", a: "right" }, { v: "HRV", w: "42px", a: "right" }]} />
        {rec.map((r, i) => <TR key={i} template={tpl} cols={[{ v: `${r.day} ${r.date?.slice(8) || ""}` }, { v: r.score, a: "right", c: sc(r.score) }, { v: r.deep, a: "right", c: T.indigo }, { v: r.rem, a: "right", c: T.purple }, { v: fmtMin(r.total), a: "right" }, { v: `${r.eff}%`, a: "right", c: sc(r.eff, 82, 90) }, { v: r.latency, a: "right", c: r.latency > 15 ? T.yellow : undefined }, { v: r.hrv, a: "right", c: T.accent }]} />)}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 24, marginTop: 16 }}>
        <div><div style={{ fontSize: 9, color: T.textFaint, marginBottom: 4 }}>SCORE TREND</div><SparkLine data={rec.map(r => r.score)} color={T.green} /></div>
        <div><div style={{ fontSize: 9, color: T.textFaint, marginBottom: 4 }}>HRV TREND</div><SparkLine data={rec.map(r => r.hrv)} color={T.accent} /></div>
      </div>
      <AiBlock text={ai?.sleep} loading={ai?.sleep === undefined} />
    </Card>
  );
};

const ReadinessSection = ({ data, ai }) => {
  const rec = data.readiness.slice(-14);
  const tpl = "72px 48px 46px 46px 46px 46px 42px";
  return (
    <Card>
      <SH icon="🎯" title="READINESS — 14 DAYS" sub="Score + all contributors" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginBottom: 16, justifyContent: "space-around" }}>
        <StatBox label="Score" value={avg(rec, "score")} color={sc(avg(rec, "score"))} />
        <StatBox label="HRV Bal" value={avg(rec, "hrv_balance")} color={T.accent} />
        <StatBox label="Recovery" value={avg(rec, "recovery_index")} color={T.green} />
        <StatBox label="Sleep Bal" value={avg(rec, "sleep_balance")} color={T.purple} />
        <StatBox label="Act Bal" value={avg(rec, "activity_balance")} color={T.pink} />
      </div>
      <div style={{ overflowX: "auto" }}>
        <TH cols={[{ v: "DATE", w: "72px" }, { v: "SCR", w: "48px", a: "right" }, { v: "HRV↔", w: "46px", a: "right" }, { v: "RECV", w: "46px", a: "right" }, { v: "SLP", w: "46px", a: "right" }, { v: "TEMP", w: "46px", a: "right" }, { v: "ACT", w: "42px", a: "right" }]} />
        {rec.map((r, i) => <TR key={i} template={tpl} cols={[{ v: `${r.day} ${r.date?.slice(8) || ""}` }, { v: r.score, a: "right", c: sc(r.score) }, { v: r.hrv_balance, a: "right", c: T.accent }, { v: r.recovery_index, a: "right", c: T.green }, { v: r.sleep_balance, a: "right" }, { v: r.body_temp, a: "right" }, { v: r.activity_balance, a: "right" }]} />)}
      </div>
      <div style={{ display: "flex", gap: 24, marginTop: 16, flexWrap: "wrap" }}>
        <div><div style={{ fontSize: 9, color: T.textFaint, marginBottom: 4 }}>READINESS</div><SparkLine data={rec.map(r => r.score)} color={T.green} /></div>
        <div><div style={{ fontSize: 9, color: T.textFaint, marginBottom: 4 }}>RECOVERY INDEX</div><SparkLine data={rec.map(r => r.recovery_index)} color={T.indigo} /></div>
      </div>
      <AiBlock text={ai?.readiness} loading={ai?.readiness === undefined} />
    </Card>
  );
};

const ActivitySection = ({ data, ai }) => {
  const rec = data.activity.slice(-14);
  const tpl = "72px 46px 58px 46px 42px 42px 42px";
  return (
    <Card>
      <SH icon="🏃" title="ACTIVITY — 14 DAYS" sub="Steps · calories · intensity zones" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 16, marginBottom: 16, justifyContent: "space-around" }}>
        <StatBox label="Score" value={avg(rec, "score")} color={sc(avg(rec, "score"))} />
        <StatBox label="Steps/d" value={avg(rec, "steps").toLocaleString()} color={T.text} />
        <StatBox label="Active cal" value={avg(rec, "active_cal")} unit="kcal" color={T.orange} />
        <StatBox label="High" value={avg(rec, "high")} unit="m" color={T.red} />
        <StatBox label="Med" value={avg(rec, "medium")} unit="m" color={T.yellow} />
      </div>
      <div style={{ marginBottom: 14 }}>
        <div style={{ fontSize: 9, color: T.textFaint, marginBottom: 6 }}>DAILY STEPS</div>
        <BarChart data={rec.map(r => ({ value: r.steps, label: r.day, color: r.steps > 10000 ? T.green : r.steps > 7000 ? T.yellow : T.red }))} />
      </div>
      <div style={{ overflowX: "auto" }}>
        <TH cols={[{ v: "DATE", w: "72px" }, { v: "SCR", w: "46px", a: "right" }, { v: "STEPS", w: "58px", a: "right" }, { v: "KCAL", w: "46px", a: "right" }, { v: "LOW", w: "42px", a: "right" }, { v: "MED", w: "42px", a: "right" }, { v: "HIGH", w: "42px", a: "right" }]} />
        {rec.map((r, i) => <TR key={i} template={tpl} cols={[{ v: `${r.day} ${r.date?.slice(8) || ""}` }, { v: r.score, a: "right", c: sc(r.score) }, { v: r.steps.toLocaleString(), a: "right" }, { v: r.active_cal, a: "right", c: T.orange }, { v: r.low, a: "right", c: T.textDim }, { v: r.medium, a: "right", c: T.yellow }, { v: r.high, a: "right", c: r.high > 20 ? T.red : T.textDim }]} />)}
      </div>
      <AiBlock text={ai?.activity} loading={ai?.activity === undefined} />
    </Card>
  );
};

const HrvSection = ({ data, ai }) => {
  const rec = data.hrv.slice(-14), hr = data.heartrate.slice(-14);
  const tpl = "72px 46px 46px 48px 46px 48px 48px";
  return (
    <Card>
      <SH icon="💓" title="HRV & HEART RATE" sub="Nightly HRV · resting HR trends" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, marginBottom: 16, justifyContent: "space-around", alignItems: "flex-end" }}>
        <StatBox label="Avg HRV" value={avg(rec, "avg")} unit="ms" color={T.accent} />
        <StatBox label="Avg RHR" value={avg(hr, "resting")} unit="bpm" color={T.pink} />
        <div><div style={{ fontSize: 9, color: T.textFaint, marginBottom: 4 }}>HRV 14-DAY</div><SparkLine data={rec.map(r => r.avg)} width={220} color={T.accent} showDots /></div>
        <div><div style={{ fontSize: 9, color: T.textFaint, marginBottom: 4 }}>RHR 14-DAY</div><SparkLine data={hr.map(r => r.resting)} width={220} color={T.pink} showDots /></div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <TH cols={[{ v: "DATE", w: "72px" }, { v: "HRV", w: "46px", a: "right" }, { v: "MAX", w: "46px", a: "right" }, { v: "RMSSD", w: "48px", a: "right" }, { v: "RHR", w: "46px", a: "right" }, { v: "AVG", w: "48px", a: "right" }, { v: "PEAK", w: "48px", a: "right" }]} />
        {rec.map((r, i) => <TR key={i} template={tpl} cols={[{ v: `${r.day} ${r.date?.slice(8) || ""}` }, { v: r.avg || "—", a: "right", c: T.accent }, { v: r.max || "—", a: "right", c: T.indigo }, { v: r.rmssd || "—", a: "right" }, { v: hr[i]?.resting || "—", a: "right", c: T.pink }, { v: hr[i]?.avg || "—", a: "right" }, { v: hr[i]?.max || "—", a: "right", c: (hr[i]?.max || 0) > 140 ? T.red : undefined }]} />)}
      </div>
      <AiBlock text={ai?.hrv} loading={ai?.hrv === undefined} />
    </Card>
  );
};

const TempSection = ({ data, ai }) => {
  const rec = data.temp.slice(-14);
  const avgDev = rec.length ? +(rec.reduce((a, r) => a + (r.dev || 0), 0) / rec.length).toFixed(2) : 0;
  return (
    <Card>
      <SH icon="🌡" title="BODY TEMPERATURE" sub="Deviation from baseline (°C)" />
      <div style={{ display: "flex", gap: 24, marginBottom: 16, alignItems: "flex-end", justifyContent: "center", flexWrap: "wrap" }}>
        <StatBox label="Avg Dev" value={avgDev > 0 ? `+${avgDev}` : avgDev} unit="°C" color={Math.abs(avgDev) > 0.3 ? T.red : T.green} />
        <div><div style={{ fontSize: 9, color: T.textFaint, marginBottom: 4 }}>DEVIATION TREND</div><SparkLine data={rec.map(r => r.dev)} width={320} color={T.orange} /></div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
        {rec.map((r, i) => {
          const abs = Math.abs(r.dev || 0);
          const bg = abs > 0.5 ? "rgba(239,68,68,0.2)" : abs > 0.3 ? "rgba(234,179,8,0.15)" : "rgba(34,197,94,0.1)";
          const c = abs > 0.5 ? T.red : abs > 0.3 ? T.yellow : T.green;
          return <div key={i} style={{ padding: "5px 9px", borderRadius: 7, background: bg, fontSize: 11, fontFamily: T.mono, color: c, textAlign: "center", minWidth: 52 }}>
            <div style={{ fontSize: 8, color: T.textFaint }}>{r.day} {r.date?.slice(8) || ""}</div>
            {r.dev > 0 ? `+${r.dev}` : r.dev}
          </div>;
        })}
      </div>
      <AiBlock text={ai?.temp} loading={ai?.temp === undefined} />
    </Card>
  );
};

const StressSection = ({ data, ai }) => {
  const rec = data.stress.slice(-14);
  const avgS = avg(rec, "stress_high"), avgR = avg(rec, "recovery_high");
  const tpl = "72px 56px 56px 50px 76px";
  return (
    <Card>
      <SH icon="⚖️" title="STRESS & RESILIENCE" sub="Daily stress · recovery balance · resilience" />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, marginBottom: 16, justifyContent: "space-around" }}>
        <StatBox label="Stress/d" value={avgS} unit="m" color={T.red} />
        <StatBox label="Recovery/d" value={avgR} unit="m" color={T.green} />
        <StatBox label="Ratio" value={avgS ? `1:${(avgR / avgS).toFixed(1)}` : "—"} color={avgR / (avgS || 1) > 2 ? T.green : T.yellow} />
      </div>
      <div style={{ overflowX: "auto" }}>
        <TH cols={[{ v: "DATE", w: "72px" }, { v: "STRESS", w: "56px", a: "right" }, { v: "RECOV", w: "56px", a: "right" }, { v: "REST", w: "50px", a: "right" }, { v: "STATUS", w: "76px", a: "right" }]} />
        {rec.map((r, i) => <TR key={i} template={tpl} cols={[{ v: `${r.day} ${r.date?.slice(8) || ""}` }, { v: `${r.stress_high}m`, a: "right", c: r.stress_high > 120 ? T.red : undefined }, { v: `${r.recovery_high}m`, a: "right", c: T.green }, { v: `${r.rest}m`, a: "right" }, { v: r.summary, a: "right", c: r.summary === "restored" ? T.green : r.summary === "strained" ? T.red : T.yellow }]} />)}
      </div>
      {data.resilience?.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: 1.5, color: T.textDim, marginBottom: 8, textTransform: "uppercase" }}>Resilience</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {data.resilience.map((r, i) => {
              const lc = { exceptional: T.green, strong: T.indigo, solid: T.accent, adequate: T.yellow, limited: T.red, unknown: T.textDim };
              return <div key={i} style={{ padding: "4px 7px", borderRadius: 5, fontSize: 9, fontWeight: 700, background: `${lc[r.level] || T.textDim}18`, color: lc[r.level] || T.textDim, textTransform: "uppercase", fontFamily: T.mono }}>{r.date?.slice(8) || ""}: {r.level}</div>;
            })}
          </div>
        </div>
      )}
      <AiBlock text={ai?.stress} loading={ai?.stress === undefined} />
    </Card>
  );
};

const SummarySection = ({ data, ai }) => (
  <Card style={{ borderColor: T.aiBorder, background: "rgba(99,102,241,0.05)" }}>
    <SH icon="📊" title="30-DAY EXECUTIVE SUMMARY" sub="Overall assessment · top interventions" />
    <div style={{ display: "flex", flexWrap: "wrap", gap: 20, marginBottom: 16, justifyContent: "space-around" }}>
      <StatBox label="Sleep" value={avg(data.sleep, "score")} color={sc(avg(data.sleep, "score"))} />
      <StatBox label="Readiness" value={avg(data.readiness, "score")} color={sc(avg(data.readiness, "score"))} />
      <StatBox label="Activity" value={avg(data.activity, "score")} color={sc(avg(data.activity, "score"))} />
      <StatBox label="HRV" value={avg(data.hrv, "avg")} unit="ms" color={T.accent} />
    </div>
    <AiBlock text={ai?.summary} loading={ai?.summary === undefined} />
  </Card>
);

// ─── Main App ────────────────────────────────────────────────────────────────
export default function OuraDashboard() {
  const [mode, setMode] = useState("setup");
  const [data, setData] = useState(null);
  const [dataSource, setDataSource] = useState("mock");
  const [tab, setTab] = useState("all");
  const [ai, setAi] = useState({});
  const [pasteVal, setPasteVal] = useState("");
  const [error, setError] = useState("");

  const loadMock = () => { setData(enrichData(genMock())); setDataSource("mock"); setMode("dashboard"); setError(""); };

  const loadPaste = () => {
    if (!pasteVal.trim()) { setError("Paste the JSON export first."); return; }
    try {
      const parsed = JSON.parse(pasteVal.trim());
      // Validate minimal structure
      if (!parsed.sleep && !parsed.readiness && !parsed.activity) {
        throw new Error("JSON missing expected keys (sleep, readiness, activity). Did you use oura_export.py?");
      }
      setData(enrichData(parsed));
      setDataSource("live");
      setMode("dashboard");
      setError("");
    } catch (e) {
      setError(`Invalid JSON: ${e.message}`);
    }
  };

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setPasteVal(ev.target.result);
    };
    reader.readAsText(file);
  };

  // Fire AI analysis
  useEffect(() => {
    if (!data || mode !== "dashboard") return;
    setAi({});

    const secs = [
      { key: "snapshot", name: "24-hour snapshot", d: { lastSleep: data.sleep.at(-1), lastReadiness: data.readiness.at(-1), lastActivity: data.activity.at(-1), lastStress: data.stress.at(-1), lastTemp: data.temp.at(-1) } },
      { key: "sleep", name: "14-night sleep quality", d: data.sleep.slice(-14) },
      { key: "readiness", name: "14-day readiness scores and contributors", d: data.readiness.slice(-14) },
      { key: "activity", name: "14-day activity (steps, calories, intensity)", d: data.activity.slice(-14) },
      { key: "hrv", name: "HRV and heart rate trends", d: { hrv: data.hrv.slice(-14), hr: data.heartrate.slice(-14) } },
      { key: "temp", name: "body temperature deviation from baseline", d: data.temp.slice(-14) },
      { key: "stress", name: "stress, recovery, and resilience", d: { stress: data.stress.slice(-14), resilience: data.resilience?.slice(-14) } },
      { key: "summary", name: "30-day executive summary with top 3 interventions ranked by expected impact", d: { sleepAvg: avg(data.sleep, "score"), readyAvg: avg(data.readiness, "score"), actAvg: avg(data.activity, "score"), hrvAvg: avg(data.hrv, "avg"), recentSleep: data.sleep.slice(-7), recentStress: data.stress.slice(-7) } },
    ];

    // Fire sequentially with small delays to avoid rate limits
    const runAi = async () => {
      for (const s of secs) {
        const text = await callClaude(s.name, s.d);
        setAi(prev => ({ ...prev, [s.key]: text }));
        // Small delay between calls to be nice to the API
        await new Promise(r => setTimeout(r, 800));
      }
    };
    runAi();
  }, [data, mode]);

  // ─── Setup Screen ────────────────────────────────────────────────────────
  if (mode === "setup") {
    return (
      <div style={{ fontFamily: T.sans, color: T.text, background: T.bg, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
        <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet" />
        <div style={{ maxWidth: 520, width: "100%" }}>
          <div style={{ textAlign: "center", marginBottom: 28 }}>
            <h1 style={{ fontSize: 24, fontWeight: 700, fontFamily: T.mono, color: T.accent, letterSpacing: 2, margin: 0 }}>◈ OURA DASHBOARD</h1>
            <div style={{ fontSize: 11, color: T.textDim, marginTop: 6 }}>Biometric intelligence · AI-powered analysis</div>
          </div>

          <div style={{ background: T.card, border: `1px solid ${T.cardBorder}`, borderRadius: 12, padding: 24 }}>
            <label style={{ display: "block", fontSize: 11, fontWeight: 600, color: T.textDim, marginBottom: 8, letterSpacing: 1, textTransform: "uppercase", fontFamily: T.mono }}>
              Paste Oura JSON export
            </label>
            <textarea
              value={pasteVal}
              onChange={e => setPasteVal(e.target.value)}
              placeholder='Paste the contents of oura_export.json here…'
              rows={8}
              style={{
                width: "100%", padding: "10px 12px", borderRadius: 8,
                border: `1px solid ${T.cardBorder}`, background: "rgba(255,255,255,0.05)",
                color: T.text, fontFamily: T.mono, fontSize: 11, outline: "none",
                boxSizing: "border-box", resize: "vertical", lineHeight: 1.5,
              }}
              onFocus={e => e.target.style.borderColor = T.accent}
              onBlur={e => e.target.style.borderColor = T.cardBorder}
            />

            <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
              <span style={{ fontSize: 10, color: T.textFaint }}>or</span>
              <label style={{ fontSize: 11, color: T.accent, cursor: "pointer", fontFamily: T.mono, fontWeight: 600 }}>
                Upload .json file
                <input type="file" accept=".json" onChange={handleFile} style={{ display: "none" }} />
              </label>
              {pasteVal && <span style={{ fontSize: 10, color: T.green, marginLeft: "auto" }}>✓ {(pasteVal.length / 1024).toFixed(1)} KB loaded</span>}
            </div>

            <div style={{ fontSize: 10, color: T.textFaint, marginTop: 10, lineHeight: 1.6 }}>
              Run <span style={{ color: T.accent, fontFamily: T.mono }}>python oura_export.py --token YOUR_TOKEN</span> to generate the JSON file.
            </div>

            {error && (
              <div style={{ marginTop: 12, padding: "8px 12px", borderRadius: 6, background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.25)", color: T.red, fontSize: 12 }}>{error}</div>
            )}

            <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
              <button onClick={loadPaste} style={{
                flex: 1, padding: "10px 16px", borderRadius: 8, border: "none",
                background: T.accent, color: "#fff", fontWeight: 700, fontSize: 13,
                fontFamily: T.mono, cursor: "pointer",
              }}>Load Real Data</button>
              <button onClick={loadMock} style={{
                flex: 1, padding: "10px 16px", borderRadius: 8,
                border: `1px solid ${T.cardBorder}`, background: "transparent",
                color: T.textDim, fontWeight: 600, fontSize: 13,
                fontFamily: T.mono, cursor: "pointer",
              }}>Demo Mode</button>
            </div>

            <div style={{ fontSize: 10, color: T.textFaint, marginTop: 16, textAlign: "center", lineHeight: 1.6 }}>
              AI commentary by Claude Sonnet · Your data never leaves this session
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─── Dashboard ───────────────────────────────────────────────────────────
  return (
    <div style={{ fontFamily: T.sans, color: T.text, background: T.bg, minHeight: "100vh", padding: "20px 16px", maxWidth: 740, margin: "0 auto" }}>
      <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet" />

      <div style={{ textAlign: "center", marginBottom: 20 }}>
        <h1 style={{ fontSize: 20, fontWeight: 700, fontFamily: T.mono, color: T.accent, letterSpacing: 2, margin: 0 }}>◈ OURA DASHBOARD</h1>
        <div style={{ fontSize: 10, color: T.textFaint, marginTop: 4 }}>
          {new Date().toLocaleDateString("en", { weekday: "long", day: "numeric", month: "long", year: "numeric" })} · 30d · {dataSource === "live" ? "live data" : "synthetic"}
          <span onClick={() => { setMode("setup"); setData(null); setAi({}); }} style={{ marginLeft: 12, color: T.accent, cursor: "pointer", textDecoration: "underline" }}>⟳ reload</span>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 20, justifyContent: "center" }}>
        {SECTIONS.map(s => (
          <button key={s.id} onClick={() => setTab(s.id)} style={{
            padding: "5px 10px", borderRadius: 6,
            border: `1px solid ${tab === s.id ? "rgba(99,102,241,0.4)" : T.cardBorder}`,
            background: tab === s.id ? T.accentDim : "transparent",
            color: tab === s.id ? T.accent : T.textDim,
            fontSize: 11, fontWeight: 600, cursor: "pointer", fontFamily: T.mono,
          }}>{s.label}</button>
        ))}
      </div>

      {(tab === "all" || tab === "snap") && <SnapshotSection data={data} ai={ai} />}
      {(tab === "all" || tab === "sleep") && <SleepSection data={data} ai={ai} />}
      {(tab === "all" || tab === "ready") && <ReadinessSection data={data} ai={ai} />}
      {(tab === "all" || tab === "act") && <ActivitySection data={data} ai={ai} />}
      {(tab === "all" || tab === "hrv") && <HrvSection data={data} ai={ai} />}
      {(tab === "all" || tab === "temp") && <TempSection data={data} ai={ai} />}
      {(tab === "all" || tab === "stress") && <StressSection data={data} ai={ai} />}
      {(tab === "all" || tab === "summary") && <SummarySection data={data} ai={ai} />}

      <div style={{ textAlign: "center", fontSize: 9, color: T.textFaint, marginTop: 20, paddingBottom: 20 }}>
        {dataSource === "live" ? "Live Oura data" : "Synthetic data"} · AI by Claude Sonnet · Built in Claude
      </div>
    </div>
  );
}
