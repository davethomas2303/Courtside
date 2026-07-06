import React, { useState, useEffect, useMemo, useRef } from "react";
import Papa from "papaparse";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from "recharts";

/*
  WARRAGUL COURTSIDE — mention & reach tracker
  Design tokens:
    Ink navy      #17233B  (primary text, scoreboard)
    Court orange  #E8622C  (accent — used sparingly)
    Cool paper    #F6F7F9  (background)
    Line grey     #D8DDE4  (rules, court lines)
    Win green     #2E7D5B  (positive sentiment)
    Loss red      #B4452F  (negative sentiment)
  Type: Barlow Condensed (display/numerals, scoreboard feel), system sans body.
  Signature: the "scoreboard strip" — big tabular numerals under a court-line rule.
*/

// Talks to the Cloudflare Worker API (backed by Workers KV)
const API = {
  key: () => localStorage.getItem("courtside-key") || "",
  setKey: (k) => localStorage.setItem("courtside-key", k),
  async load() {
    const r = await fetch("/api/mentions", { headers: { Authorization: `Bearer ${this.key()}` } });
    if (r.status === 401) { const e = new Error("unauthorized"); e.auth = true; throw e; }
    if (!r.ok) throw new Error("load failed");
    return r.json();
  },
  async save(data) {
    const r = await fetch("/api/mentions", {
      method: "PUT",
      headers: { Authorization: `Bearer ${this.key()}`, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (r.status === 401) { const e = new Error("unauthorized"); e.auth = true; throw e; }
    if (!r.ok) throw new Error("save failed");
  },
};

const ENTITIES = ["Warragul Basketball Association", "Warragul Warriors", "Both"];
const PLATFORMS = ["Facebook", "Instagram", "TikTok", "YouTube", "X / Twitter", "News / Press", "Radio / TV", "Other"];
const TYPES = ["Third-party post", "Club post", "Story / Reel", "News article", "Comment thread", "Broadcast segment", "Newsletter", "Other"];
const SENTIMENTS = ["Positive", "Neutral", "Negative"];

const fmt = (n) => {
  if (n === null || n === undefined || isNaN(n)) return "0";
  if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "K";
  return Math.round(n).toLocaleString();
};

const emptyForm = () => ({
  date: new Date().toISOString().slice(0, 10),
  entity: ENTITIES[0],
  platform: PLATFORMS[0],
  source: "",
  type: TYPES[0],
  reach: "",
  engagement: "",
  sentiment: "Positive",
  url: "",
  notes: "",
});

let uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export default function WarragulMentionTracker() {
  const [mentions, setMentions] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [authed, setAuthed] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const [authError, setAuthError] = useState("");
  const [saveState, setSaveState] = useState("");
  const [tab, setTab] = useState("dashboard");
  const [form, setForm] = useState(emptyForm());
  const [yearFilter, setYearFilter] = useState("All");
  const [entityFilter, setEntityFilter] = useState("All");
  const [importReport, setImportReport] = useState(null);
  const fileRef = useRef(null);

  // ---- load / save ----
  const tryLoad = async () => {
    if (!API.key()) { setAuthed(false); setLoaded(true); return; }
    try {
      const data = await API.load();
      setMentions(Array.isArray(data) ? data : []);
      setAuthed(true);
      setAuthError("");
    } catch (e) {
      setAuthed(false);
      if (e.auth) setAuthError("That passphrase wasn't accepted.");
      else setAuthError("Couldn't reach the server — check your connection.");
    }
    setLoaded(true);
  };

  useEffect(() => { tryLoad(); }, []);

  const submitKey = async () => {
    if (!keyInput.trim()) return;
    API.setKey(keyInput.trim());
    setKeyInput("");
    setLoaded(false);
    await tryLoad();
  };

  const persist = async (next) => {
    setMentions(next);
    try {
      await API.save(next);
      setSaveState("Saved");
      setTimeout(() => setSaveState(""), 1500);
    } catch (e) {
      setSaveState(e.auth ? "Session expired — reload the page" : "Save failed — try again");
    }
  };

  // ---- derived data ----
  const years = useMemo(() => {
    const ys = new Set(mentions.map((m) => (m.date || "").slice(0, 4)).filter(Boolean));
    return ["All", ...Array.from(ys).sort()];
  }, [mentions]);

  const filtered = useMemo(() => {
    return mentions.filter((m) => {
      if (yearFilter !== "All" && (m.date || "").slice(0, 4) !== yearFilter) return false;
      if (entityFilter !== "All" && m.entity !== entityFilter && m.entity !== "Both") return false;
      return true;
    });
  }, [mentions, yearFilter, entityFilter]);

  const stats = useMemo(() => {
    const total = filtered.length;
    const reach = filtered.reduce((s, m) => s + (Number(m.reach) || 0), 0);
    const engagement = filtered.reduce((s, m) => s + (Number(m.engagement) || 0), 0);
    const avg = total ? reach / total : 0;
    const sentiment = { Positive: 0, Neutral: 0, Negative: 0 };
    const byPlatform = {};
    const byMonth = {};
    const sources = {};
    filtered.forEach((m) => {
      sentiment[m.sentiment] = (sentiment[m.sentiment] || 0) + 1;
      byPlatform[m.platform] = byPlatform[m.platform] || { count: 0, reach: 0 };
      byPlatform[m.platform].count += 1;
      byPlatform[m.platform].reach += Number(m.reach) || 0;
      const mo = (m.date || "").slice(0, 7);
      if (mo) {
        byMonth[mo] = byMonth[mo] || { month: mo, mentions: 0, reach: 0 };
        byMonth[mo].mentions += 1;
        byMonth[mo].reach += Number(m.reach) || 0;
      }
      if (m.source) sources[m.source] = (sources[m.source] || 0) + 1;
    });
    const monthly = Object.values(byMonth).sort((a, b) => a.month.localeCompare(b.month));
    const uniqueSources = Object.keys(sources).length;
    const top = [...filtered].sort((a, b) => (Number(b.reach) || 0) - (Number(a.reach) || 0)).slice(0, 5);
    const posShare = total ? Math.round(((sentiment.Positive || 0) / total) * 100) : 0;
    return { total, reach, engagement, avg, sentiment, byPlatform, monthly, uniqueSources, top, posShare };
  }, [filtered]);

  // ---- actions ----
  const addMention = () => {
    if (!form.date || !form.source.trim()) {
      setSaveState("Date and source are required");
      setTimeout(() => setSaveState(""), 2500);
      return;
    }
    const rec = { ...form, id: uid(), reach: Number(form.reach) || 0, engagement: Number(form.engagement) || 0 };
    persist([rec, ...mentions]);
    setForm({ ...emptyForm(), entity: form.entity, platform: form.platform });
  };

  const deleteMention = (id) => persist(mentions.filter((m) => m.id !== id));

  const exportCSV = () => {
    const csv = Papa.unparse(
      mentions.map(({ id, ...rest }) => rest),
      { columns: ["date", "entity", "platform", "source", "type", "reach", "engagement", "sentiment", "url", "notes"] }
    );
    const blob = new Blob([csv], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "warragul-mentions.csv";
    a.click();
  };

  const importCSV = (file) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const norm = (s) => (s || "").toString().trim();
        const numOf = (v) => Number(norm(v).replace(/[,\s]/g, "")) || 0;
        const parseDate = (raw) => {
          const s = norm(raw);
          if (!s || /lifetime/i.test(s)) return "";
          const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
          if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
          const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
          if (mdy) {
            // Meta exports use MM/DD/YYYY; flip if the first number can't be a month
            const [, a, b, y] = mdy;
            const mm = Number(a) > 12 ? b : a;
            const dd = Number(a) > 12 ? a : b;
            return `${y}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
          }
          const d = new Date(s);
          return isNaN(d) ? "" : d.toISOString().slice(0, 10);
        };
        const rows = res.data
          .map((r) => {
            const lower = {};
            Object.keys(r).forEach((k) => (lower[k.toLowerCase().trim()] = r[k]));
            // Prefer real per-post date columns; Meta's "Date" column often just says "Lifetime"
            const date = parseDate(
              lower["publish time"] || lower["publish date"] || lower["created time"] ||
              lower["creation time"] || lower.created || lower.date
            );
            if (!date) return null;
            const engagement =
              numOf(lower.engagement || lower.engagements || lower["post engagements"]) ||
              numOf(lower.reactions) + numOf(lower.comments) + numOf(lower.shares);
            return {
              id: uid(),
              date,
              entity: ENTITIES.includes(norm(lower.entity)) ? norm(lower.entity) : "Both",
              platform: PLATFORMS.find((p) => p.toLowerCase().startsWith(norm(lower.platform).toLowerCase().slice(0, 4))) || norm(lower.platform) || "Facebook",
              source: norm(lower.source || lower.account || lower["page name"] || lower.page || lower["post title"] || lower.title || lower.description).slice(0, 80) || "Imported",
              type: TYPES.includes(norm(lower.type)) ? norm(lower.type) : "Club post",
              reach: numOf(lower.reach) || numOf(lower.impressions) || numOf(lower["people reached"]),
              engagement,
              sentiment: SENTIMENTS.includes(norm(lower.sentiment)) ? norm(lower.sentiment) : "Neutral",
              url: norm(lower.url || lower.link || lower.permalink),
              notes: norm(lower.notes),
            };
          })
          .filter(Boolean);
        if (rows.length) persist([...rows, ...mentions]);
        setImportReport(`${rows.length} of ${res.data.length} rows imported${rows.length < res.data.length ? " (rows without a usable post date were skipped)" : ""}`);
      },
      error: () => setImportReport("Could not read that file — make sure it's a CSV"),
    });
  };

  const clearAll = () => {
    if (window.confirm(`Delete all ${mentions.length} mentions? Export a CSV backup first if you want to keep them. The server also keeps one automatic backup of the previous state.`)) {
      persist([]);
      setImportReport(null);
    }
  };

  // ---- styles ----
  const C = {
    ink: "#17233B", orange: "#E8622C", paper: "#F6F7F9", line: "#D8DDE4",
    green: "#2E7D5B", red: "#B4452F", mut: "#5C6675",
  };
  const disp = { fontFamily: "'Barlow Condensed','Arial Narrow',sans-serif" };
  const num = { ...disp, fontVariantNumeric: "tabular-nums", fontWeight: 600 };
  const inputCls = "w-full px-3 py-2 text-sm bg-white border rounded-none focus:outline-none";
  const inputStyle = { borderColor: C.line, color: C.ink };
  const label = (t) => (
    <div style={{ ...disp, color: C.mut, letterSpacing: "0.08em", fontSize: 12, textTransform: "uppercase", marginBottom: 4 }}>{t}</div>
  );

  const TabBtn = ({ id, children }) => (
    <button
      onClick={() => setTab(id)}
      style={{
        ...disp, letterSpacing: "0.06em", textTransform: "uppercase", fontSize: 15,
        padding: "10px 16px", color: tab === id ? "#fff" : C.ink,
        background: tab === id ? C.ink : "transparent",
        borderBottom: tab === id ? `3px solid ${C.orange}` : "3px solid transparent",
      }}
    >
      {children}
    </button>
  );

  const sentimentColor = (s) => (s === "Positive" ? C.green : s === "Negative" ? C.red : C.mut);

  if (!loaded)
    return <div style={{ ...disp, padding: 40, color: C.mut }}>Loading your mention data…</div>;

  if (!authed)
    return (
      <div style={{ background: C.ink, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <style>{`@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&display=swap');`}</style>
        <div style={{ background: "#fff", padding: 32, maxWidth: 380, width: "100%", borderTop: `4px solid ${C.orange}` }}>
          <div style={{ ...disp, fontSize: 13, letterSpacing: "0.2em", color: C.orange, textTransform: "uppercase" }}>Courtside</div>
          <h1 style={{ ...disp, fontSize: 28, fontWeight: 700, textTransform: "uppercase", color: C.ink }}>Warragul Basketball</h1>
          <p className="text-sm mt-2 mb-4" style={{ color: C.mut }}>Enter the club passphrase to open the mention tracker.</p>
          <input
            type="password"
            className="w-full px-3 py-2 text-sm border"
            style={{ borderColor: C.line, color: C.ink }}
            placeholder="Passphrase"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submitKey()}
          />
          {authError && <div className="text-sm mt-2" style={{ color: C.red }}>{authError}</div>}
          <button onClick={submitKey} className="mt-4 w-full py-2.5 text-white text-sm"
            style={{ background: C.orange, ...disp, letterSpacing: "0.06em", textTransform: "uppercase", fontSize: 15 }}>
            Open tracker
          </button>
        </div>
      </div>
    );

  return (
    <div style={{ background: C.paper, minHeight: "100vh", color: C.ink }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&display=swap');`}</style>

      {/* Header */}
      <div style={{ background: C.ink, color: "#fff", padding: "20px 24px 0" }}>
        <div className="flex items-baseline justify-between flex-wrap gap-2">
          <div>
            <div style={{ ...disp, fontSize: 13, letterSpacing: "0.2em", color: C.orange, textTransform: "uppercase" }}>
              Courtside · Mention &amp; Reach Tracker
            </div>
            <h1 style={{ ...disp, fontSize: 34, fontWeight: 700, lineHeight: 1.1, textTransform: "uppercase" }}>
              Warragul Basketball
            </h1>
          </div>
          <div className="flex gap-2 items-center pb-1">
            <select value={entityFilter} onChange={(e) => setEntityFilter(e.target.value)}
              className="text-sm px-2 py-1" style={{ background: "#22304F", color: "#fff", border: `1px solid #3A4A6E` }}>
              <option>All</option>
              <option>Warragul Basketball Association</option>
              <option>Warragul Warriors</option>
            </select>
            <select value={yearFilter} onChange={(e) => setYearFilter(e.target.value)}
              className="text-sm px-2 py-1" style={{ background: "#22304F", color: "#fff", border: `1px solid #3A4A6E` }}>
              {years.map((y) => <option key={y}>{y}</option>)}
            </select>
          </div>
        </div>

        {/* Scoreboard strip — the signature */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px mt-4" style={{ background: "#3A4A6E" }}>
          {[
            ["Mentions", fmt(stats.total)],
            ["Cumulative reach", fmt(stats.reach)],
            ["Engagements", fmt(stats.engagement)],
            ["Avg reach / mention", fmt(stats.avg)],
          ].map(([l, v]) => (
            <div key={l} style={{ background: C.ink, padding: "12px 4px 16px", textAlign: "center" }}>
              <div style={{ ...num, fontSize: 42, color: "#fff", lineHeight: 1 }}>{v}</div>
              <div style={{ ...disp, fontSize: 12, letterSpacing: "0.12em", color: "#8B97AD", textTransform: "uppercase", marginTop: 4 }}>{l}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap" style={{ borderBottom: `1px solid ${C.line}`, background: "#fff" }}>
        <TabBtn id="dashboard">Dashboard</TabBtn>
        <TabBtn id="log">Log a mention</TabBtn>
        <TabBtn id="list">All mentions ({mentions.length})</TabBtn>
        <TabBtn id="data">Import / Export</TabBtn>
        <TabBtn id="prospectus">Prospectus stats</TabBtn>
        <div className="ml-auto self-center pr-4 text-xs" style={{ color: saveState.includes("fail") || saveState.includes("required") ? C.red : C.green }}>{saveState}</div>
      </div>

      <div className="p-4 md:p-6 max-w-5xl mx-auto">
        {/* ---- DASHBOARD ---- */}
        {tab === "dashboard" && (
          stats.total === 0 ? (
            <div className="p-8 text-center bg-white" style={{ border: `1px dashed ${C.line}` }}>
              <div style={{ ...disp, fontSize: 22, textTransform: "uppercase" }}>No mentions yet</div>
              <p className="text-sm mt-2" style={{ color: C.mut }}>
                Log your first mention, or import a CSV export from Meta Business Suite to get started.
              </p>
              <button onClick={() => setTab("log")} className="mt-4 px-5 py-2 text-white text-sm"
                style={{ background: C.orange, ...disp, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                Log a mention
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="bg-white p-4" style={{ border: `1px solid ${C.line}` }}>
                {label("Mentions by month")}
                <div style={{ height: 220 }}>
                  <ResponsiveContainer>
                    <BarChart data={stats.monthly} margin={{ top: 8, right: -10, left: -20, bottom: 0 }}>
                      <CartesianGrid stroke={C.line} vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: C.mut }} tickLine={false} axisLine={{ stroke: C.line }} />
                      <YAxis yAxisId="mentions" tick={{ fontSize: 11, fill: C.mut }} tickLine={false} axisLine={false} allowDecimals={false} />
                      <YAxis yAxisId="reach" orientation="right" tick={{ fontSize: 11, fill: C.orange }} tickFormatter={fmt} tickLine={false} axisLine={false} />
                      <Tooltip formatter={(v, n) => [fmt(v), n]} contentStyle={{ border: `1px solid ${C.line}`, fontSize: 12 }} />
                      <Bar yAxisId="mentions" dataKey="mentions" fill={C.ink} />
                      <Bar yAxisId="reach" dataKey="reach" fill={C.orange} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-6">
                <div className="bg-white p-4" style={{ border: `1px solid ${C.line}` }}>
                  {label("Reach by platform")}
                  {Object.entries(stats.byPlatform).sort((a, b) => b[1].reach - a[1].reach).map(([p, d]) => {
                    const pct = stats.reach ? (d.reach / stats.reach) * 100 : 0;
                    return (
                      <div key={p} className="mb-3">
                        <div className="flex justify-between text-sm">
                          <span>{p}</span>
                          <span style={num}>{fmt(d.reach)} · {d.count} mention{d.count !== 1 ? "s" : ""}</span>
                        </div>
                        <div style={{ height: 8, background: C.paper, border: `1px solid ${C.line}` }}>
                          <div style={{ width: `${Math.max(pct, 1)}%`, height: "100%", background: C.orange }} />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="bg-white p-4" style={{ border: `1px solid ${C.line}` }}>
                  {label("Sentiment")}
                  <div className="flex gap-px mb-4" style={{ height: 14, border: `1px solid ${C.line}` }}>
                    {SENTIMENTS.map((s) => {
                      const pct = stats.total ? (stats.sentiment[s] / stats.total) * 100 : 0;
                      return pct > 0 ? <div key={s} style={{ width: `${pct}%`, background: sentimentColor(s) }} title={`${s}: ${stats.sentiment[s]}`} /> : null;
                    })}
                  </div>
                  {SENTIMENTS.map((s) => (
                    <div key={s} className="flex justify-between text-sm mb-1">
                      <span className="flex items-center gap-2">
                        <span style={{ width: 10, height: 10, background: sentimentColor(s), display: "inline-block" }} />{s}
                      </span>
                      <span style={num}>{stats.sentiment[s] || 0}</span>
                    </div>
                  ))}
                  {label(" ")}
                  {label("Top mentions by reach")}
                  {stats.top.map((m) => (
                    <div key={m.id} className="text-sm flex justify-between gap-2 mb-1">
                      <span className="truncate">{m.source} <span style={{ color: C.mut }}>· {m.platform}</span></span>
                      <span style={num}>{fmt(m.reach)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )
        )}

        {/* ---- LOG FORM ---- */}
        {tab === "log" && (
          <div className="bg-white p-5 max-w-2xl" style={{ border: `1px solid ${C.line}` }}>
            <div className="grid md:grid-cols-2 gap-4">
              <div>{label("Date")}<input type="date" className={inputCls} style={inputStyle} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
              <div>{label("Entity mentioned")}<select className={inputCls} style={inputStyle} value={form.entity} onChange={(e) => setForm({ ...form, entity: e.target.value })}>{ENTITIES.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div>{label("Platform")}<select className={inputCls} style={inputStyle} value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>{PLATFORMS.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div>{label("Type")}<select className={inputCls} style={inputStyle} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{TYPES.map((x) => <option key={x}>{x}</option>)}</select></div>
              <div className="md:col-span-2">{label("Source (page, outlet or account)")}<input className={inputCls} style={inputStyle} placeholder="e.g. Warragul & Drouin Gazette" value={form.source} onChange={(e) => setForm({ ...form, source: e.target.value })} /></div>
              <div>{label("Reach / impressions")}<input type="number" min="0" className={inputCls} style={inputStyle} placeholder="e.g. 4200" value={form.reach} onChange={(e) => setForm({ ...form, reach: e.target.value })} /></div>
              <div>{label("Engagements (reactions + comments + shares)")}<input type="number" min="0" className={inputCls} style={inputStyle} placeholder="e.g. 180" value={form.engagement} onChange={(e) => setForm({ ...form, engagement: e.target.value })} /></div>
              <div>{label("Sentiment")}
                <div className="flex gap-1">
                  {SENTIMENTS.map((s) => (
                    <button key={s} onClick={() => setForm({ ...form, sentiment: s })}
                      className="flex-1 py-2 text-sm"
                      style={{ border: `1px solid ${form.sentiment === s ? sentimentColor(s) : C.line}`, background: form.sentiment === s ? sentimentColor(s) : "#fff", color: form.sentiment === s ? "#fff" : C.ink }}>
                      {s}
                    </button>
                  ))}
                </div>
              </div>
              <div>{label("Link (optional)")}<input className={inputCls} style={inputStyle} placeholder="https://…" value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} /></div>
              <div className="md:col-span-2">{label("Notes (optional)")}<input className={inputCls} style={inputStyle} placeholder="e.g. U16 grand final coverage" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
            </div>
            <button onClick={addMention} className="mt-5 px-6 py-2.5 text-white text-sm"
              style={{ background: C.orange, ...disp, letterSpacing: "0.06em", textTransform: "uppercase", fontSize: 15 }}>
              Save mention
            </button>
          </div>
        )}

        {/* ---- LIST ---- */}
        {tab === "list" && (
          <div className="bg-white overflow-x-auto" style={{ border: `1px solid ${C.line}` }}>
            <table className="w-full text-sm" style={{ minWidth: 720 }}>
              <thead>
                <tr style={{ ...disp, textTransform: "uppercase", fontSize: 12, letterSpacing: "0.08em", color: C.mut, borderBottom: `2px solid ${C.ink}` }}>
                  {["Date", "Entity", "Platform", "Source", "Reach", "Eng.", "Sentiment", ""].map((h) => (
                    <th key={h} className="text-left px-3 py-2 font-semibold">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr><td colSpan={8} className="px-3 py-6 text-center" style={{ color: C.mut }}>Nothing here for this filter yet.</td></tr>
                )}
                {filtered.map((m) => (
                  <tr key={m.id} style={{ borderBottom: `1px solid ${C.line}` }}>
                    <td className="px-3 py-2 whitespace-nowrap">{m.date}</td>
                    <td className="px-3 py-2">{m.entity === "Warragul Basketball Association" ? "WBA" : m.entity === "Warragul Warriors" ? "Warriors" : "Both"}</td>
                    <td className="px-3 py-2">{m.platform}</td>
                    <td className="px-3 py-2 max-w-xs truncate">
                      {m.url ? <a href={m.url} target="_blank" rel="noreferrer" style={{ color: C.orange }}>{m.source}</a> : m.source}
                      {m.notes && <div className="text-xs truncate" style={{ color: C.mut }}>{m.notes}</div>}
                    </td>
                    <td className="px-3 py-2" style={num}>{fmt(m.reach)}</td>
                    <td className="px-3 py-2" style={num}>{fmt(m.engagement)}</td>
                    <td className="px-3 py-2"><span style={{ color: sentimentColor(m.sentiment) }}>{m.sentiment}</span></td>
                    <td className="px-3 py-2 text-right">
                      <button onClick={() => deleteMention(m.id)} className="text-xs" style={{ color: C.mut }} title="Delete">✕</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* ---- IMPORT / EXPORT ---- */}
        {tab === "data" && (
          <div className="grid md:grid-cols-2 gap-6 max-w-3xl">
            <div className="bg-white p-5" style={{ border: `1px solid ${C.line}` }}>
              {label("Import CSV")}
              <p className="text-sm mb-3" style={{ color: C.mut }}>
                Works with Meta Business Suite post exports or any CSV with columns like
                date, platform, source, reach, engagement. Only a date is required per row —
                everything else falls back to sensible defaults you can edit later.
              </p>
              <input ref={fileRef} type="file" accept=".csv" className="text-sm"
                onChange={(e) => e.target.files[0] && importCSV(e.target.files[0])} />
              {importReport && <div className="text-sm mt-3" style={{ color: C.green }}>{importReport}</div>}
            </div>
            <div className="bg-white p-5" style={{ border: `1px solid ${C.line}` }}>
              {label("Export")}
              <p className="text-sm mb-3" style={{ color: C.mut }}>
                Download everything as CSV — for backup, Excel analysis, or dropping tables straight into your prospectus.
              </p>
              <button onClick={exportCSV} className="px-5 py-2 text-white text-sm"
                style={{ background: C.ink, ...disp, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                Download CSV ({mentions.length} rows)
              </button>
            </div>
            <div className="bg-white p-5 md:col-span-2" style={{ border: `1px solid ${C.red}` }}>
              {label("Start over")}
              <p className="text-sm mb-3" style={{ color: C.mut }}>
                Bad import? This deletes every mention so you can re-import cleanly. The server keeps one automatic
                backup of the previous state, but export a CSV first to be safe.
              </p>
              <button onClick={clearAll} className="px-5 py-2 text-sm"
                style={{ background: "#fff", color: C.red, border: `1px solid ${C.red}`, ...disp, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                Delete all mentions
              </button>
            </div>
          </div>
        )}

        {/* ---- PROSPECTUS ---- */}
        {tab === "prospectus" && (
          <div className="max-w-2xl space-y-4">
            <div className="bg-white p-5" style={{ border: `1px solid ${C.line}`, borderTop: `4px solid ${C.orange}` }}>
              {label(`Sponsor-ready summary · ${yearFilter === "All" ? "all time" : yearFilter}${entityFilter !== "All" ? " · " + entityFilter : ""}`)}
              <p className="text-base leading-relaxed">
                {entityFilter === "All" ? "Warragul Basketball" : entityFilter} generated{" "}
                <strong style={num}>{fmt(stats.total)}</strong> tracked media mentions with a cumulative reach of{" "}
                <strong style={num}>{fmt(stats.reach)}</strong> across{" "}
                <strong style={num}>{Object.keys(stats.byPlatform).length}</strong> channels and{" "}
                <strong style={num}>{stats.uniqueSources}</strong> distinct sources
                {stats.total > 0 ? <>, with <strong style={num}>{stats.posShare}%</strong> positive sentiment</> : ""}.
                Audiences engaged <strong style={num}>{fmt(stats.engagement)}</strong> times through reactions, comments and shares
                — an average reach of <strong style={num}>{fmt(stats.avg)}</strong> per mention.
              </p>
              <button
                onClick={() => {
                  const el = document.createElement("textarea");
                  el.value = `${entityFilter === "All" ? "Warragul Basketball" : entityFilter} generated ${fmt(stats.total)} tracked media mentions with a cumulative reach of ${fmt(stats.reach)} across ${Object.keys(stats.byPlatform).length} channels and ${stats.uniqueSources} distinct sources, with ${stats.posShare}% positive sentiment. Audiences engaged ${fmt(stats.engagement)} times — an average reach of ${fmt(stats.avg)} per mention.`;
                  document.body.appendChild(el); el.select(); document.execCommand("copy"); document.body.removeChild(el);
                  setSaveState("Copied to clipboard");
                  setTimeout(() => setSaveState(""), 1500);
                }}
                className="mt-4 px-4 py-2 text-sm text-white"
                style={{ background: C.ink, ...disp, letterSpacing: "0.06em", textTransform: "uppercase" }}>
                Copy summary text
              </button>
            </div>

            <div className="bg-white p-5" style={{ border: `1px solid ${C.line}` }}>
              {label("Channel breakdown for your prospectus table")}
              <table className="w-full text-sm">
                <thead>
                  <tr style={{ borderBottom: `2px solid ${C.ink}`, ...disp, textTransform: "uppercase", fontSize: 12, letterSpacing: "0.08em", color: C.mut }}>
                    <th className="text-left py-1">Channel</th>
                    <th className="text-right py-1">Mentions</th>
                    <th className="text-right py-1">Reach</th>
                    <th className="text-right py-1">Share of reach</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(stats.byPlatform).sort((a, b) => b[1].reach - a[1].reach).map(([p, d]) => (
                    <tr key={p} style={{ borderBottom: `1px solid ${C.line}` }}>
                      <td className="py-1.5">{p}</td>
                      <td className="text-right" style={num}>{d.count}</td>
                      <td className="text-right" style={num}>{fmt(d.reach)}</td>
                      <td className="text-right" style={num}>{stats.reach ? Math.round((d.reach / stats.reach) * 100) : 0}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs mt-3" style={{ color: C.mut }}>
                Tip for the 2027 prospectus: sponsors respond to trajectory as much as totals — filter by year up top to compare seasons and show growth.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
