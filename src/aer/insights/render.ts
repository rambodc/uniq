/* HTML builders for the AER Insights tabs (ported from the approved mockup). Every string from the data is escaped with esc(). */
import type { Cust, Insights, Op, Point, Week } from "./types";

export type TabId = "overview" | "licences" | "map" | "drilling" | "operators" | "leads" | "formations" | "ask";
export type Ui = { opFilter: "all" | "active" | "past" | "none"; licHz: boolean; licLeads: boolean; licZone: string; licMore: number };
export const DEFAULT_UI: Ui = { opFilter: "all", licHz: false, licLeads: false, licZone: "", licMore: 0 };

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const f = (n: number | null | undefined, d = 0) => (n == null || Number.isNaN(n) ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: d }));
export const ds = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const dsy = (d: string) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const mon = (m: string, year = false) => new Date(m + "-15T12:00:00").toLocaleDateString("en-US", year ? { month: "short", year: "numeric" } : { month: "short" });
const range = (a: string, b: string) => (a.slice(0, 7) === b.slice(0, 7) ? `${ds(a)}–${new Date(b + "T12:00:00").getDate()}` : `${ds(a)} – ${ds(b)}`);
const FC: Record<string, string> = { "MONTNEY FM": "#1ce7be", "DUVERNAY FM": "#a78bfa", "CLEARWATER FM": "#f5b942", "MCMURRAY FM": "#ff7a59", "CARDIUM FM": "#5cb3ff", "SPIRIT RIVER FM": "#f472b6", "VIKING FM": "#a3e635", "CHARLIE LAKE FM": "#fb923c", "BASAL QUARTZ SD": "#22d3ee", "FALHER MBR": "#c084fc", "LLOYDMINSTER MBR": "#facc15", "SPARKY MBR": "#34d399", "DUNVEGAN FM": "#f87171", "MANNVILLE GRP": "#60a5fa", "BLUESKY FM": "#38bdf8", "BASAL BELLY RIVER SD": "#e879f9", "GLAUCONITIC SS": "#86efac" };
export const fc = (z: string | null | undefined) => FC[z || ""] || "#7d96a3";
export const zn = (z: string | null | undefined) => esc((z || "—").replace(/ (FM|MBR|GRP|SD|SS)$/, "").replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()));
export const tc = (s: string | null | undefined) => esc((s || "").replace(/\b\w+/g, (w) => w[0] + w.slice(1).toLowerCase()));
const I: Record<string, string> = {
  ov: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
  lic: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M9 13h6M9 17h4"/>',
  map: '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.6"/>',
  rig: '<path d="M12 2 7 22M12 2l5 20M8.6 15h6.8M9.8 9h4.4M5 22h14"/>',
  ops: '<path d="M3 21V8l6-4v17M9 21V10l6 3v8M15 21V6l6 3v12M3 21h18"/>',
  fm: '<path d="M2 7c4-3 8 3 12 0s6-2 8 0M2 12c4-3 8 3 12 0s6-2 8 0M2 17c4-3 8 3 12 0s6-2 8 0"/>',
  lead: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  ai: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  drop: '<path d="M12 2.7c3 3.7 6 7 6 10.3a6 6 0 0 1-12 0c0-3.3 3-6.6 6-10.3z"/>', hz: '<path d="M5 3v8a5 5 0 0 0 5 5h11"/><path d="m18 13 3 3-3 3"/>', depth: '<path d="M12 3v18M6 15l6 6 6-6"/>',
  well: '<path d="M12 2v20M7 22h10M9 6h6M8.5 10h7M8 14h8"/>', shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
};
export const ic = (k: string, s = 18) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[k]}</svg>`;
export const TABS: [TabId, string, string, string][] = [["overview", "Overview", "ov", "#1ce7be"], ["licences", "New licences", "lic", "#a78bfa"], ["map", "Map", "map", "#5cb3ff"], ["drilling", "Drilling activity", "rig", "#f5b942"], ["operators", "Operators", "ops", "#ff7a59"], ["formations", "Formations", "fm", "#f472b6"], ["leads", "Leads", "lead", "#fb923c"], ["ask", "Ask AI", "ai", "#c4b5fd"]];
type Badge = { c: string; ini: string };
export const badge = (o: Badge) => `<span class="logo-b" style="--c:${esc(o.c)}">${esc(o.ini)}</span>`;
export const ctag = (c: Cust | Cust["s"]) => { const s = typeof c === "string" ? c : c.s; return s === "active" ? '<span class="tag active">● Customer</span>' : s === "past" ? '<span class="tag past">◐ Past customer</span>' : s === "none" ? '<span class="tag none">★ New lead</span>' : ""; };
const trend = (a: number, b: number) => { if (!b) return a ? '<span class="trend up">new</span>' : ""; const p = Math.round(((a - b) / b) * 100); return `<span class="trend ${p > 4 ? "up" : p < -4 ? "dn" : "fl"}">${p > 0 ? "▲" : p < 0 ? "▼" : "■"} ${Math.abs(p)}%</span>`; };
const sum = <T,>(a: T[], k: (x: T) => number) => a.reduce((s, x) => s + k(x), 0);
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const ask = (q: string) => `/aer/new?q=${encodeURIComponent(q)}`;

// --- charts
function spark(vals: number[], c: string, w = 120, h = 40) {
  if (vals.length < 2) return "";
  const mx = Math.max(...vals), mn = Math.min(...vals);
  const pts = vals.map((v, i) => [i * (w / (vals.length - 1)), h - 4 - ((v - mn) / (mx - mn || 1)) * (h - 10)]);
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join("");
  const id = "sg" + c.slice(1) + w;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${c}" stop-opacity=".45"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></linearGradient></defs><path d="${d}L${w} ${h}L0 ${h}Z" fill="url(#${id})"/><path d="${d}" fill="none" stroke="${c}" stroke-width="2.2"/><circle cx="${pts.at(-1)![0]}" cy="${pts.at(-1)![1]}" r="3.5" fill="${c}"/></svg>`;
}
function donut(p: number, c: string, s = 56) {
  const r = s / 2 - 6, C = 2 * Math.PI * r;
  return `<svg width="${s}" height="${s}" aria-hidden="true"><circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="rgba(142,166,179,.18)" stroke-width="8"/><circle cx="${s / 2}" cy="${s / 2}" r="${r}" fill="none" stroke="${c}" stroke-width="8" stroke-linecap="round" stroke-dasharray="${C * p} ${C}" transform="rotate(-90 ${s / 2} ${s / 2})"/><text x="50%" y="54%" text-anchor="middle" style="fill:var(--portal-text)" font-size="12" font-weight="800">${Math.round(p * 100)}%</text></svg>`;
}
function minibars(vals: number[], c: string, w = 120, h = 40) {
  const mx = Math.max(1, ...vals), bw = w / vals.length;
  return `<svg width="${w}" height="${h}" aria-hidden="true">${vals.map((v, i) => `<rect x="${i * bw + 1.5}" y="${h - (v / mx) * (h - 4)}" width="${bw - 3}" height="${(v / mx) * (h - 4)}" rx="2.5" fill="${c}" opacity="${0.35 + (0.65 * i) / vals.length}"/>`).join("")}</svg>`;
}
type Bar = { wk: string; n: number; hz?: number; oil?: number; gas?: number; gap?: boolean };
function weeklyChart(rows: Bar[], { w = 700, h = 230, stack = true, labelEvery = 2 } = {}) {
  if (!rows.length) return "";
  const pad = { l: 34, r: 10, t: 14, b: 26 }, iw = w - pad.l - pad.r, ih = h - pad.t - pad.b, mx = Math.max(1, ...rows.map((r) => r.n)) * 1.12, bw = iw / rows.length;
  let s = `<svg viewBox="0 0 ${w} ${h}" width="100%" style="display:block" role="img" aria-label="Weekly chart"><defs><linearGradient id="gO" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2ff0c6"/><stop offset="1" stop-color="#0e9f86"/></linearGradient><linearGradient id="gG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c4b5fd"/><stop offset="1" stop-color="#7c3aed"/></linearGradient><linearGradient id="gX" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd27a"/><stop offset="1" stop-color="#d48a12"/></linearGradient><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="6" fill="rgba(245,185,66,.5)"/></pattern></defs>`;
  for (let g = 0; g <= 4; g++) { const y = pad.t + ih - (g / 4) * ih; s += `<line x1="${pad.l}" x2="${w - pad.r}" y1="${y}" y2="${y}" stroke="rgba(142,166,179,.16)"/><text x="${pad.l - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="#8ea6b3">${Math.round((g / 4) * mx)}</text>`; }
  rows.forEach((r, i) => {
    const x = pad.l + i * bw + bw * 0.16, bwi = bw * 0.68;
    if (r.gap) s += `<rect x="${x}" y="${pad.t}" width="${bwi}" height="${ih}" rx="5" fill="url(#hatch)" opacity=".5"/><rect x="${x}" y="${pad.t}" width="${bwi}" height="${ih}" rx="5" fill="rgba(245,185,66,.07)" stroke="rgba(245,185,66,.35)" stroke-dasharray="3 3"/>`;
    else if (stack) { let y = pad.t + ih; for (const [v, c] of [[r.oil || 0, "url(#gO)"], [r.gas || 0, "url(#gG)"], [Math.max(0, r.n - (r.oil || 0) - (r.gas || 0)), "url(#gX)"]] as [number, string][]) { const hh = (v / mx) * ih; y -= hh; s += `<rect x="${x}" y="${y}" width="${bwi}" height="${hh}" fill="${c}" rx="3"/>`; } }
    else { const hh = (r.n / mx) * ih; s += `<rect x="${x}" y="${pad.t + ih - hh}" width="${bwi}" height="${hh}" rx="4" fill="url(#gX)"/>`; }
    if (i % labelEvery === (rows.length - 1) % labelEvery) s += `<text x="${x + bwi / 2}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#8ea6b3">${ds(r.wk)}</text>`;
  });
  if (stack && rows[0].hz != null) {
    const y = (r: Bar) => pad.t + ih - ((r.hz || 0) / (r.n || 1)) * ih;
    s += `<path d="${rows.map((r, i) => `${i ? "L" : "M"}${pad.l + i * bw + bw / 2} ${y(r)}`).join("")}" fill="none" stroke="#f472b6" stroke-width="2.4"/>` + rows.map((r, i) => `<circle cx="${pad.l + i * bw + bw / 2}" cy="${y(r)}" r="3" fill="#f472b6"/>`).join("");
  }
  return s + "</svg>";
}

// --- shared numbers
export function stats(D: Insights) {
  const lic8 = D.pts.length, hz8 = D.pts.filter((p) => p.dop === "HORIZONTAL").length;
  const withDepth = D.pts.filter((p) => p.depth);
  const spud7From = new Date(new Date(D.meta.spudAsof + "T12:00:00").getTime() - 6 * 864e5).toISOString().slice(0, 10);
  const spud7 = D.spuds.filter((s) => s.d >= spud7From).length;
  const prodNow = D.prodMonth.at(-1);
  const producing = (D.status.FLOW || 0) + (D.status.PUMP || 0) + (D.status.GASLFT || 0);
  const topContr = D.contr.slice(0, 3).map((c) => c.c.split(" ")[0]);
  return { lic8, hz8, avgDepth: withDepth.length ? sum(withDepth, (p) => p.depth || 0) / withDepth.length : null, spud7, spud7From, prodNow, producing, topContr };
}
export const leadCount = (D: Insights) => (D.hasCustomers ? D.ops.filter((o) => o.cust.s === "none").length : 0);
const fullYearRange = (D: Insights) => `${ds(D.meta.win[0])} – ${ds(D.meta.win[1])}`;
const gapNote = (D: Insights) => D.meta.gaps.map(([a, b]) => `${range(a, new Date(new Date(b + "T12:00:00").getTime() + 6 * 864e5).toISOString().slice(0, 10))}`).join(", ");

export function hero(D: Insights | null) {
  return `<section class="aeri-hero"><img src="/aer/insights/hero.webp" alt="" loading="eager"><div class="in"><div><div style="display:flex;gap:14px;align-items:center"><span class="appicon aer">${ic("drop", 24).replace("<path", '<path fill="rgba(255,255,255,.15)"')}</span><div><p class="aeri-eyebrow" style="margin:0 0 2px">MINI APP · ALBERTA</p><h1>AER Insights</h1></div></div>
<p>Where new wells are being licensed and drilled in Alberta, who is drilling them, and what they're targeting — refreshed weekly from public AER &amp; Petrinex data.</p>
${D ? `<div class="srcchips"><span><i></i>Licences · through ${ds(D.meta.asof)}</span><span><i style="background:#f5b942;box-shadow:0 0 8px #f5b942"></i>Spuds · through ${ds(D.meta.spudAsof)}</span>${D.meta.prodMonth ? `<span><i style="background:#a78bfa;box-shadow:0 0 8px #a78bfa"></i>Production · monthly (${mon(D.meta.prodMonth, true)})</span>` : ""}</div>` : ""}</div>
<a class="askbtn" href="/aer?tab=ask"><span class="orb"></span>Ask AER AI</a></div></section>`;
}
export function tabsNav(D: Insights | null, tab: TabId) {
  const count: Partial<Record<TabId, number>> = D ? { licences: D.pts.length, leads: leadCount(D) || undefined } : {};
  return `<nav class="wx-tabs" aria-label="AER sections">${TABS.map((t) => `<a href="/aer?tab=${t[0]}" class="${t[0] === tab ? "on" : ""}" ${t[0] === tab ? 'aria-current="page"' : ""} style="--c:${t[3]}"><span class="ti">${ic(t[2], 14)}</span>${t[1]}${count[t[0]] ? ` <b>${count[t[0]]}</b>` : ""}</a>`).join("")}</nav>`;
}

function kpis(D: Insights) {
  const S = stats(D), wk = D.weekly.slice(-13, -1);
  const days = Array(7).fill(0) as number[];
  for (const s of D.spuds) { const i = Math.round((new Date(D.meta.spudAsof + "T12:00:00").getTime() - new Date(s.d + "T12:00:00").getTime()) / 864e5); if (i >= 0 && i < 7) days[6 - i]++; }
  const c0 = D.contr[0];
  return `<div class="kpis">
<div class="kpi" style="--c:#a78bfa"><small>${ic("lic", 14)}New-well licences</small><b>${f(S.lic8)}</b><span class="d">${fullYearRange(D)} · 8 wks</span><span class="viz">${spark(wk.map((r) => r.n), "#a78bfa", 96, 38)}</span></div>
<div class="kpi" style="--c:#f472b6"><small>${ic("hz", 14)}Horizontal share</small><b>${pct(S.hz8, S.lic8)}%</b><span class="d">avg projected TD <b style="font-size:12.5px">${f(S.avgDepth)} m</b></span><span class="viz">${donut(S.lic8 ? S.hz8 / S.lic8 : 0, "#f472b6", 52)}</span></div>
<div class="kpi" style="--c:#f5b942"><small>${ic("rig", 14)}Spuds · last 7 days</small><b>${S.spud7}</b><span class="d">since ${ds(S.spud7From)}${c0 ? ` · ${esc(c0.c.split(" ")[0])} leads with ${c0.rigs} rigs (${range(D.meta.spudFrom, D.meta.spudAsof)})` : ""}</span><span class="viz">${minibars(days, "#f5b942", 90, 38)}</span></div>
<div class="kpi" style="--c:#1ce7be"><small>${ic("well", 14)}Producing wells</small><b>${f(S.prodNow?.wells)}</b><span class="d">reported in ${S.prodNow ? mon(S.prodNow.m, true) : "—"} · ${f(S.producing)} flowing/pumping</span><span class="viz">${spark(D.prodMonth.map((r) => r.wells), "#1ce7be", 96, 38)}</span></div></div>`;
}
function opRows(list: Op[], n = 7) {
  if (!list.length) return '<p class="sub">None in this window.</p>';
  const mx = list[0].n;
  return list.slice(0, n).map((o) => `<div class="oprow">${badge(o)}<div style="min-width:0"><b>${esc(o.name)}</b> ${ctag(o.cust)}<span class="s">${o.zones.map((z) => zn(z[0])).join(" · ")} — ${o.areas[0] ? tc(o.areas[0][0]) : ""}</span></div><div><div class="bar" style="--c:${o.c}"><i style="width:${(o.n / mx) * 100}%"></i></div><span class="s" style="margin-top:4px;color:#8ea6b3;font-size:11px">${pct(o.hz, o.n)}% hz · ${trend(o.n, o.prev)}</span></div><div class="cnt">${o.n}</div></div>`).join("");
}
function fmCards(D: Insights, n = 6) {
  return `<div class="fmgrid">${D.zones.slice(0, n).map((z) => `<a class="fm" href="/aer?tab=formations" style="--c:${fc(z.z)}"><div class="strata">${[0, 1, 2, 3, 4, 5].map((k) => `<i class="${k === Math.min(5, Math.round((z.depth || 0) / 1500)) ? "on" : ""}"></i>`).join("")}</div><b>${zn(z.z)}</b><span class="big">${z.n}</span> <small>licences · ${trend(z.n, z.prev)}</small><br><small>${f(z.depth)} m TD · ${pct(z.hz, z.n)}% hz</small><br><small class="soft">${z.ops.slice(0, 2).map((o) => esc(o[0])).join(", ")}</small></a>`).join("")}</div>`;
}
function hotAreas(D: Insights, n = 6) {
  const list = D.areas.filter((a) => a.fc !== "OTHER");
  const mx = list[0]?.n || 1, C = ["#ff7a59", "#f5b942", "#1ce7be", "#a78bfa", "#5cb3ff", "#f472b6", "#a3e635", "#22d3ee"];
  return `<div class="hot">${list.slice(0, n).map((a, i) => `<div class="hotrow" style="--c:${C[i % C.length]}"><span class="rk">${i + 1}</span><div style="min-width:0"><b>${tc(a.fc)}</b><span class="s">${a.zs.map((z) => zn(z[0])).join(" · ")} — ${a.ops.slice(0, 2).map((o) => esc(o[0])).join(", ")}</span><div class="bar"><i style="width:${(a.n / mx) * 100}%"></i></div></div><div class="n"><b>${a.n}</b><em>${trend(a.n, a.prev)}</em></div></div>`).join("")}</div>`;
}
function leads(D: Insights, n = 5) {
  return D.ops.filter((o) => o.cust.s === "none").slice(0, n).map((o) => `<div class="leadrow">${badge(o)}<div style="min-width:0"><b>${esc(o.name)}</b> <span class="s">${o.n} new licences · ${o.zones.map((z) => zn(z[0])).join(", ")} · ${o.last2w} in last 2 wks</span></div><a class="cta ghost" href="/aer?tab=map&amp;q=${encodeURIComponent(o.name)}">View wells</a></div>`).join("");
}
const noCust = `<p class="sub">Customer tags use our wells history, so they show only for people who also have the Wells mini app.</p>`;
function askCard() {
  const S = ["New Montney licences this week", "Who's drilling Clearwater near Slave Lake?", "Rigs that spudded for Ovintiv this month", "Deepest wells licensed in 2026"], E = ["🟣", "🟠", "🟢", "🔵"];
  return `<div class="card" style="--c:#c4b5fd"><div class="chead"><div><h3><span class="hi">${ic("ai", 16)}</span>Ask AER AI</h3><p class="sub">Ask anything about Alberta licences, spuds, operators and production.</p></div></div>
<a class="aeri-askbar" href="/aer/new"><span style="color:#c4b5fd">${ic("search", 18)}</span><span class="ph">e.g. Which operators licensed Duvernay wells near Drayton Valley this month?</span><span class="aeri-orb" aria-hidden="true"></span></a>
<div class="aeri-sugg">${S.map((s, i) => `<a href="${ask(s)}">${E[i]} ${esc(s)}</a>`).join("")}</div></div>`;
}
const foot = (D: Insights, extra = "") => `<p class="foot">Data as of ${dsy(D.meta.asof)} (licences) and ${dsy(D.meta.spudAsof)} (spuds) · refreshed weekly ${D.meta.builtAt ? `(last ${dsy(D.meta.builtAt.slice(0, 10))})` : ""}. ${extra}${D.meta.caveats.map(esc).join(" ")}</p>`;

// --- tabs
export function overview(D: Insights) {
  const S = stats(D);
  return kpis(D) + `
<div class="g2"><div class="card" style="padding:12px;--c:#5cb3ff"><div class="chead" style="padding:4px 4px 0"><div><h3><span class="hi">${ic("map", 16)}</span>Where the new licences are</h3><p class="sub">3D towers = new-well licences per township (12 months) · dots = last 8 weeks, coloured by target formation</p></div><a class="link" href="/aer?tab=map">Open full map →</a></div>
<a href="/aer?tab=map" aria-label="Open the full map" style="position:relative;display:block"><div id="aeri-m1" class="map"></div>
<div class="maplegend"><b style="font-size:11px">Licences per township</b><div class="ramp"></div><div class="rl"><span>1</span><span>10</span><span>45+</span></div></div></a></div>
<div class="card" style="--c:#ff7a59"><div class="chead"><div><h3><span class="hi">${ic("map", 16)}</span>Hot areas · 8 weeks</h3><p class="sub">By AER field centre · vs. previous 8 weeks</p></div><a class="link" href="/aer?tab=licences">All areas →</a></div>${hotAreas(D, 6)}</div></div>
<div class="g2e"><div class="card" style="--c:#a78bfa"><div class="chead"><div><h3><span class="hi">${ic("ops", 16)}</span>Who's licensing</h3><p class="sub">Top operators by new-well licences · ${fullYearRange(D)}</p></div><a class="link" href="/aer?tab=operators">All operators →</a></div>${opRows(D.ops, 7)}</div>
<div class="card" style="--c:#f472b6"><div class="chead"><div><h3><span class="hi">${ic("fm", 16)}</span>What they're targeting</h3><p class="sub">Terminating formation · avg projected TD (MD) · horizontal share</p></div><a class="link" href="/aer?tab=formations">Formations →</a></div>${fmCards(D, 6)}</div></div>
<div class="g2e"><div class="card" style="--c:#fb923c"><div class="chead"><div><h3><span class="hi">${ic("lead", 16)}</span>New leads</h3><p class="sub">Operators licensing now that aren't in our wells history</p></div><a class="link" href="/aer?tab=leads">All leads →</a></div>${D.hasCustomers ? leads(D, 4) : noCust}</div>
<div style="display:grid;gap:14px"><a class="imgcard" href="/aer?tab=drilling" style="min-height:150px"><img src="/aer/insights/rig.webp" alt="" loading="lazy"><div class="in"><b>${S.spud7} wells spudded</b><span>in the last 7 days${S.topContr.length ? ` · ${S.topContr.map(esc).join(", ")} lead` : ""}</span></div></a>${askCard()}</div></div>
${foot(D, "Sources: Petrinex well licences, AER ST49 spuds, Petrinex infrastructure &amp; volumetrics. ")}`;
}

export function licences(D: Insights, ui: Ui) {
  const S = stats(D), top = D.ops.slice(0, 10), zs = D.zones.slice(0, 8);
  const cnt: Record<string, number> = {};
  for (const p of D.pts) { const k = p.op + "|" + p.z; cnt[k] = (cnt[k] || 0) + 1; }
  const mx = Math.max(1, ...Object.values(cnt));
  const list = D.pts.filter((p) => (!ui.licHz || p.dop === "HORIZONTAL") && (!ui.licLeads || p.cust === "none") && (!ui.licZone || p.z === ui.licZone));
  const shown = list.slice(0, 10 + ui.licMore);
  const byOp = new Map(D.ops.map((o) => [o.name, o]));
  const deep = D.pts.filter((p) => (p.depth || 0) >= 3000).length, ultra = D.pts.filter((p) => (p.depth || 0) >= 6000).length;
  return `<div class="kpis"><div class="kpi" style="--c:#a78bfa"><small>${ic("lic", 14)}New-well licences</small><b>${S.lic8}</b><span class="d">${trend(S.lic8, D.prevTotal)} vs prior 8 wks</span></div>
<div class="kpi" style="--c:#1ce7be"><small>${ic("drop", 14)}Oil / Gas</small><b>${D.pts.filter((p) => /^CRUDE/.test(p.sub || "")).length} / ${D.pts.filter((p) => /GAS/.test(p.sub || "")).length}</b><span class="d">by licensed substance</span></div>
<div class="kpi" style="--c:#f472b6"><small>${ic("hz", 14)}Horizontal</small><b>${pct(S.hz8, S.lic8)}%</b><span class="d">${S.hz8} of ${S.lic8}</span></div>
<div class="kpi" style="--c:#f5b942"><small>${ic("depth", 14)}Deep (≥3,000 m TD)</small><b>${pct(deep, S.lic8)}%</b><span class="d">${ultra} wells ≥ 6,000 m MD</span></div></div>
<div class="g2"><div class="card" style="--c:#a78bfa"><div class="chead"><div><h3><span class="hi">${ic("lic", 16)}</span>New-well licences per week</h3><p class="sub">Stacked by substance · pink line = horizontal share</p></div><div class="legend"><span><span class="dotc" style="--c:#1ce7be"></span> Oil</span><span><span class="dotc" style="--c:#a78bfa"></span> Gas</span><span><span class="dotc" style="--c:#f5b942"></span> Other</span><span><span class="dotc" style="--c:#f472b6"></span> % hz</span></div></div>${weeklyChart(D.weekly.slice(-26) as Week[], { h: 240, labelEvery: 3 })}${D.weekly.length ? `<p class="foot">Week of ${ds(D.weekly.at(-1)!.wk)} is week-to-date.</p>` : ""}</div>
<div class="card" style="--c:#ff7a59"><div class="chead"><div><h3><span class="hi">${ic("map", 16)}</span>By area</h3><p class="sub">AER field centre</p></div></div>${hotAreas(D, 7)}</div></div>
<div class="card" style="--c:#f472b6;margin:0 0 14px"><div class="chead"><div><h3><span class="hi">${ic("ops", 16)}</span>Who × what · operator by target formation</h3><p class="sub">New-well licences, last 8 weeks. Brighter = more licences.</p></div></div>
<div class="mxwrap"><div class="mx" style="--cols:${zs.length}"><div class="row"><span></span>${zs.map((z) => `<span class="h" style="color:${fc(z.z)}">${zn(z.z)}</span>`).join("")}</div>
${top.map((o) => `<div class="row"><span class="rl">${badge(o)}${esc(o.name)}</span>${zs.map((z) => { const v = cnt[o.name + "|" + z.z] || 0; return `<span class="cell" style="background:${v ? `color-mix(in srgb,${fc(z.z)} ${18 + (v / mx) * 70}%,transparent)` : "rgba(142,166,179,.06)"};${v / mx > 0.4 ? "color:#03131d" : ""}">${v || ""}</span>`; }).join("")}</div>`).join("")}</div></div></div>
<div class="card" style="--c:#5cb3ff"><div class="chead"><div><h3><span class="hi">${ic("lic", 16)}</span>Latest licences</h3><p class="sub">Newest first · ${list.length} match · tap Map to see one on the map</p></div></div>
<div class="filters"><button type="button" class="aeri-chip ${ui.licHz ? "on" : ""}" data-act="licHz" aria-pressed="${ui.licHz}">${ic("hz", 14)} Horizontal only</button>${D.hasCustomers ? `<button type="button" class="aeri-chip ${ui.licLeads ? "on" : ""}" data-act="licLeads" aria-pressed="${ui.licLeads}"><span class="dotc" style="--c:#f472b6"></span>New leads only</button>` : ""}<label class="aeri-chip">${ic("fm", 14)}<select data-act="licZone" aria-label="Formation"><option value="">All formations</option>${D.zones.map((z) => `<option value="${esc(z.z)}" ${z.z === ui.licZone ? "selected" : ""}>${zn(z.z)} (${z.n})</option>`).join("")}</select></label></div>
${shown.map((p) => { const o = byOp.get(p.op) || { c: "#7d96a3", ini: (p.op || "?").slice(0, 2).toUpperCase() }; return `<div class="licrow"><div><b>${ds(p.d)}</b><span class="s mono">#${esc(p.lic)}</span></div>${badge(o)}<div style="min-width:0"><b>${esc(p.op)}</b> ${ctag(p.cust)}<span class="s mono">${esc(p.dls)}</span></div><div><span class="zchip" style="--c:${fc(p.z)}"><span class="dotc" style="--c:${fc(p.z)}"></span>${zn(p.z)}</span><span class="s" style="margin-top:3px">${tc(p.fc)}</span></div><div><b>${f(p.depth)} m</b><div class="dbar2"><i style="width:${Math.min(100, ((p.depth || 0) / 8500) * 100)}%"></i></div></div><div><span class="s">${tc(p.dop)}</span><span class="s">${tc((p.sub || "").replace("CRUDE OIL", "Oil"))}</span></div>${p.lat ? `<a class="cta ghost" href="/aer?tab=map&amp;lic=${encodeURIComponent(p.lic)}">${ic("map", 13)} Map</a>` : "<span></span>"}</div>`; }).join("") || '<p class="sub">No licences match.</p>'}
${list.length > shown.length ? `<button type="button" class="cta ghost more" data-act="licMore">Show 20 more (${list.length - shown.length} left)</button>` : ""}</div>
${foot(D)}`;
}

export function pinCard(D: Insights, p: Point | undefined) {
  if (!p) return `<div class="card pincard"><p class="sub">No licence matches. Try another operator, formation, LSD or licence number.</p></div>`;
  const o = D.ops.find((x) => x.name === p.op) || { c: "#7d96a3", ini: (p.op || "?").slice(0, 2).toUpperCase() };
  return `<div class="card pincard" style="--c:${fc(p.z)}"><div class="top">${badge(o)}<div><b style="font-size:14.5px">${esc(p.op)}</b> ${ctag(p.cust)}<div class="sub mono" style="margin:2px 0 0">${esc(p.dls)} · #${esc(p.lic)}</div></div></div>
<div class="kv"><div><small>Licensed</small><b>${dsy(p.d)}</b></div><div><small>Target</small><b style="color:${fc(p.z)}">${zn(p.z)}</b></div><div><small>Projected TD</small><b>${f(p.depth)} m</b></div><div><small>Type</small><b>${tc(p.dop)} · ${tc(p.sub)}</b></div></div>
<div style="display:flex;gap:6px;flex-wrap:wrap"><a class="cta" href="${ask(`What does AER have on licence ${p.lic} (${p.dls})?`)}">${ic("ai", 13)} Ask AI about this</a>${p.lat ? `<a class="cta ghost" href="https://www.google.com/maps/dir/?api=1&amp;destination=${p.lat},${p.lon}" target="_blank" rel="noopener noreferrer">Directions</a>` : ""}</div></div>`;
}
export type MapUi = { win: 56 | 28 | 14; spuds: boolean; our: boolean; towers: boolean; pins: boolean; three: boolean; base: "voy" | "sat" | "dark" };
export function mapTab(D: Insights, pin: Point | undefined, q: string, mu: MapUi) {
  const fms = D.zones.slice(0, 10);
  const sw = (on: boolean, act: string, dot: string, label: string, n: string | number) => `<button type="button" class="layer" data-act="${act}" aria-pressed="${on}"><span class="sw ${on ? "" : "off"}"></span><span class="dotc" style="${dot}"></span>${label}<em>${n}</em></button>`;
  return `<div class="fullmap"><div id="aeri-m2" class="map"></div>
<form class="msearch" data-act="search" role="search">${ic("search", 18)}<input name="q" value="${esc(q)}" placeholder="Search operator, formation, LSD or licence #" aria-label="Search the map" autocomplete="off"></form>
<div class="mapchips" style="top:66px;left:14px">${([[56, "8 weeks"], [28, "4 weeks"], [14, "2 weeks"]] as [number, string][]).map(([w, l]) => `<button type="button" data-act="win" data-v="${w}" class="${mu.win === w ? "on" : ""}">${l}</button>`).join("")}<button type="button" data-act="three" class="${mu.three ? "on" : ""}">3D</button></div>
<div class="maptype">${([["voy", "Map"], ["sat", "Satellite"], ["dark", "Dark"]] as [MapUi["base"], string][]).map(([k, l]) => `<button type="button" data-act="base" data-v="${k}" class="${mu.base === k ? "" : "dim"}"><img src="/aer/insights/tile_${k}.webp" alt=""><span>${l}</span></button>`).join("")}</div>
<div class="mpanel"><div id="aeri-pin">${pinCard(D, pin)}</div>
<div class="card"><b class="ptitle">LAYERS</b>
${sw(mu.pins, "pins", "--c:#a78bfa", "New licences (pins)", D.pts.filter((x) => x.lat).length)}
${sw(mu.spuds, "spuds", "--c:#f5b942", `Spuds · ${range(D.meta.spudFrom, D.meta.spudAsof)}`, D.spuds.length)}
${D.hasCustomers ? sw(mu.our, "our", "--c:#fff;border:1px solid #333", "Our wells · 12 mo", D.our.length) : ""}
${sw(mu.towers, "towers", "--c:#ff7a59", "3D township density", "12 mo")}</div>
<div class="card" style="flex:1"><b class="ptitle">PIN COLOUR = TARGET FORMATION</b><div class="fmlegend">${fms.map((z) => `<span><span class="dotc" style="--c:${fc(z.z)}"></span>${zn(z.z)} <em>${z.n}</em></span>`).join("")}</div>
<p class="foot" style="margin-top:10px">Big drop pins = the newest licences (last 7 days). Towers = licences per township since ${ds(D.meta.towerFrom)}. Tap a pin for details.</p></div></div></div>`;
}

export function drilling(D: Insights) {
  const sw = D.spw.slice(-26), recent = D.spuds, cmx = D.contr[0]?.n || 1, C = ["#f5b942", "#ff7a59", "#1ce7be", "#a78bfa", "#5cb3ff", "#f472b6", "#a3e635", "#22d3ee"];
  const byOp = new Map(D.ops.map((o) => [o.name, o]));
  const win = range(D.meta.spudFrom, D.meta.spudAsof);
  return `<div class="g2"><div class="card" style="--c:#f5b942"><div class="chead"><div><h3><span class="hi">${ic("rig", 16)}</span>Spuds per week</h3><p class="sub">AER ST49 daily spud list · last week is week-to-date</p></div>${D.meta.gaps.length ? `<span class="gap">▨ ${gapNote(D)}: missing from AER's files</span>` : ""}</div>${weeklyChart(sw, { stack: false, h: 230, labelEvery: 3 })}</div>
<div class="imgcard"><img src="/aer/insights/rig.webp" alt="" loading="lazy"><div class="in"><b>${recent.length} spuds</b><span>${win} · ${new Set(recent.map((r) => r.c + r.rig)).size} different rigs · ${new Set(recent.map((r) => r.op)).size} operators</span></div></div></div>
<div class="g2"><div class="card" style="--c:#5cb3ff"><div class="chead"><div><h3><span class="hi">${ic("rig", 16)}</span>Latest spuds</h3><p class="sub">Who started drilling, with which rig, targeting what</p></div></div>
${recent.slice(0, 12).map((s) => { const o = (s.op && byOp.get(s.op)) || { c: "#7d96a3", ini: (s.op || "?").slice(0, 2).toUpperCase() }; return `<div class="spudrow"><b>${ds(s.d)}</b>${badge(o)}<div style="min-width:0"><b>${esc(s.op || "—")}</b><span class="s ell">${esc(s.name)}</span></div><div>${s.z ? `<span class="zchip" style="--c:${fc(s.z)}">${zn(s.z)}</span>` : ""}<span class="s" style="margin-top:3px">${s.depth ? f(s.depth) + " m TD" : ""}</span></div><span class="rigbadge">${ic("rig", 13)} ${esc((s.c || "").split(" ")[0])} ${esc(s.rig)}</span></div>`; }).join("")}</div>
<div class="card" style="--c:#ff7a59"><div class="chead"><div><h3><span class="hi">${ic("ops", 16)}</span>Contractors · ${win}</h3><p class="sub">Spuds and distinct rigs</p></div></div>
${D.contr.slice(0, 8).map((c, i) => `<div class="hotrow" style="--c:${C[i]};margin-bottom:8px"><span class="rk">${i + 1}</span><div style="min-width:0"><b>${esc(c.c.replace(/ (Drilling|Corporation|Ltd\.|Inc\.|Canada|Partnership|Services)/g, "").trim())}</b><span class="s">${c.rigs} rig${c.rigs > 1 ? "s" : ""}</span><div class="bar"><i style="width:${(c.n / cmx) * 100}%"></i></div></div><div class="n"><b>${c.n}</b><em style="color:#8ea6b3">spuds</em></div></div>`).join("")}</div></div>
<div class="card" style="padding:12px;--c:#f5b942"><div class="chead" style="padding:4px 4px 0"><div><h3><span class="hi">${ic("map", 16)}</span>Where rigs are working · ${win}</h3><p class="sub">Amber = spud locations (ST49)${D.hasCustomers ? " · white = our wells" : ""}</p></div></div><div id="aeri-m3" class="map" style="height:380px"></div></div>
${foot(D, D.meta.gaps.length ? `Spuds for ${gapNote(D)} are missing from AER's files. ` : "")}`;
}

export function operators(D: Insights, ui: Ui) {
  const L = D.ops.filter((o) => ui.opFilter === "all" || o.cust.s === ui.opFilter).slice(0, 24);
  const n = (s: string) => D.ops.filter((o) => o.cust.s === s).length;
  const chip = (k: Ui["opFilter"], label: string) => `<button type="button" class="aeri-chip ${ui.opFilter === k ? "on" : ""}" data-act="op" data-v="${k}" aria-pressed="${ui.opFilter === k}">${label}</button>`;
  return `${D.hasCustomers ? `<div class="filters">${chip("all", "All")}${chip("active", `<span class="dotc" style="--c:#1ce7be"></span>Customers · ${n("active")}`)}${chip("past", `<span class="dotc" style="--c:#f5b942"></span>Past · ${n("past")}`)}${chip("none", `<span class="dotc" style="--c:#f472b6"></span>New leads · ${n("none")}`)}</div>` : noCust}
<div class="opcards">${L.map((o) => `<div class="opc" style="--c:${o.c}"><div class="top">${badge(o)}<div style="min-width:0;flex:1"><h4>${esc(o.name)}</h4><div class="meta2">${esc(o.full)}</div></div>${ctag(o.cust)}</div>
<div class="stats"><div><small>Licences · 8 wk</small><b>${o.n}</b> ${trend(o.n, o.prev)}</div><div><small>Horizontal</small><b>${pct(o.hz, o.n)}%</b></div><div><small>Avg TD</small><b>${f(o.depth)}</b><small style="display:inline"> m</small></div></div>
<div class="zs">${o.zones.map((z) => `<span class="zchip" style="--c:${fc(z[0])}"><span class="dotc" style="--c:${fc(z[0])}"></span>${zn(z[0])} ${z[1]}</span>`).join("")}${o.areas.map((a) => `<span class="zchip" style="--c:#8ea6b3">${ic("map", 11)} ${tc(a[0])}</span>`).join("")}</div>
${o.cust.s === "active" || o.cust.s === "past" ? `<p class="foot" style="margin:9px 0 0">${f(o.cust.wells)} wells in our history · last spud ${o.cust.last ? dsy(o.cust.last) : "—"}</p>` : o.cust.s === "none" ? `<p class="foot leadnote" style="margin:9px 0 0">Not in our wells history · ${o.last2w} licences in the last 2 weeks</p>` : ""}</div>`).join("") || '<p class="sub">No operators in this group.</p>'}</div>
${foot(D)}`;
}

export function leadsTab(D: Insights) {
  if (!D.hasCustomers) return `<div class="card">${noCust}</div>`;
  const L = D.ops.filter((o) => o.cust.s === "none"), C = D.ops.filter((o) => o.cust.s !== "none");
  return `<div class="g2"><div class="card" style="--c:#f472b6"><div class="chead"><div><h3><span class="hi">${ic("lead", 16)}</span>Operators licensing now — not yet our customers</h3><p class="sub">Ranked by new-well licences, last 8 weeks · ${L.length} operators · ${sum(L, (o) => o.n)} licences</p></div></div>
${L.slice(0, 15).map((o) => `<div class="leadrow">${badge(o)}<div style="min-width:0"><b>${esc(o.name)}</b> ${trend(o.n, o.prev)}<span class="s">${o.zones.map((z) => `<span class="zchip" style="--c:${fc(z[0])};margin-right:4px">${zn(z[0])}</span>`).join("")} ${o.areas.map((a) => tc(a[0])).join(" · ")} · avg ${f(o.depth)} m · ${pct(o.hz, o.n)}% hz</span></div><div style="text-align:right"><b style="font-size:20px">${o.n}</b><span class="s">${o.last2w} in 2 wks</span></div></div>`).join("")}</div>
<div style="display:grid;gap:14px;align-content:start"><div class="card" style="--c:#1ce7be"><div class="chead"><div><h3><span class="hi">${ic("shield", 16)}</span>Our customers' new licences</h3><p class="sub">Upcoming work to plan mud programs for</p></div></div>${opRows(C, 8)}</div></div></div>
${foot(D)}`;
}

export function formations(D: Insights) {
  const zs = D.zones.slice(0, 12);
  const months = [...new Set(Object.values(D.zm).flatMap((m) => Object.keys(m)))].sort().filter((m) => m < D.meta.asof.slice(0, 7)).slice(-6);
  const xs = zs.slice(0, 9).sort((a, b) => (a.depth || 0) - (b.depth || 0));
  const W = 1100, H = 430, maxD = 8000;
  let svg = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="none" style="position:absolute;inset:0" role="img" aria-label="Formation depth cross-section"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#18485a"/><stop offset="1" stop-color="#0c2a36"/></linearGradient></defs><rect width="${W}" height="38" fill="url(#sky)"/><rect y="36" width="${W}" height="4" fill="#5b4a2f"/>`;
  for (let d = 0; d <= maxD; d += 1000) { const y = 40 + (d / maxD) * (H - 60); svg += `<line x1="60" x2="${W}" y1="${y}" y2="${y}" stroke="rgba(163,215,225,.08)"/><text x="52" y="${y + 4}" text-anchor="end" font-size="11" fill="#8ea6b3">${d ? f(d) + " m" : "surface"}</text>`; }
  const colW = (W - 90) / Math.max(1, xs.length);
  xs.forEach((z, i) => {
    const x = 80 + i * colW, c = fc(z.z), tvd = 40 + (Math.min(maxD, z.depth || 0) / maxD) * (H - 60), lat = Math.min(colW * 0.72, 30 + z.n * 1.6);
    svg += `<rect x="${x}" y="${tvd - 9}" width="${colW - 14}" height="18" rx="6" fill="${c}" opacity=".18"/><path d="M${x + 14} 36 L${x + 14} ${tvd - 24} Q${x + 14} ${tvd} ${x + 38} ${tvd} L${x + 14 + lat + 24} ${tvd}" fill="none" stroke="${c}" stroke-width="4" stroke-linecap="round"/><path d="M${x + 8} 36 l6 -16 l6 16" fill="none" stroke="#e9f7fb" stroke-width="1.6"/><circle cx="${x + 14 + lat + 24}" cy="${tvd}" r="5" fill="${c}"/><text x="${x + 4}" y="${tvd - 16}" font-size="12.5" font-weight="800" fill="${c}">${zn(z.z)}</text><text x="${x + 4}" y="${tvd + 28}" font-size="11" fill="#cfe6ee">${z.n} lic · ${f(z.depth)} m</text>`;
  });
  svg += "</svg>";
  const S = stats(D), lastFull = D.month.filter((m) => m.m < D.meta.asof.slice(0, 7));
  const hzd = lastFull.at(-1);
  return `<div class="g2"><div class="card" style="padding:12px;--c:#f472b6"><div class="chead" style="padding:4px 4px 0"><div><h3><span class="hi">${ic("fm", 16)}</span>Target formations by well length</h3><p class="sub">Each path ends at the formation's average projected TD (measured depth incl. lateral, not true vertical depth) · lateral length ∝ licence count · last 8 weeks</p></div></div><div class="xsec">${svg}</div></div>
<div style="display:grid;gap:14px;align-content:start"><div class="imgcard" style="min-height:190px"><img src="/aer/insights/formations.webp" alt="" loading="lazy"><div class="in"><b>${pct(S.hz8, S.lic8)}% horizontal</b><span>${hzd ? `Average horizontal licence: ${f(hzd.hzdepth)} m projected TD (${mon(hzd.m)})` : ""}</span></div></div>
<div class="card" style="--c:#a78bfa"><div class="chead"><div><h3><span class="hi">${ic("depth", 16)}</span>Depth trend</h3><p class="sub">Avg projected TD of new-well licences, by month</p></div></div><div class="sparkwide">${spark(lastFull.map((m) => m.depth || 0), "#a78bfa", 380, 90)}</div>${lastFull.length ? `<div class="axis"><span>${mon(lastFull[0].m, true)}</span><span>${mon(lastFull.at(-1)!.m, true)}</span></div>` : ""}</div></div></div>
<div class="card" style="--c:#1ce7be;margin:0 0 14px"><div class="chead"><div><h3><span class="hi">${ic("fm", 16)}</span>Monthly licences by formation</h3><p class="sub">New-well licences${months.length ? `, ${mon(months[0])} – ${mon(months.at(-1)!, true)}` : ""}</p></div></div>
<div class="mxwrap"><div class="mx" style="--cols:${months.length + 2}"><div class="row"><span></span>${months.map((m) => `<span class="h">${mon(m)}</span>`).join("")}<span class="h">8-wk</span><span class="h">vs prior</span></div>
${zs.map((z) => { const v = months.map((m) => (D.zm[z.z] || {})[m] || 0), mx = 50; return `<div class="row"><span class="rl"><span class="dotc" style="--c:${fc(z.z)}"></span>${zn(z.z)}</span>${v.map((x) => `<span class="cell" style="background:color-mix(in srgb,${fc(z.z)} ${8 + Math.min(1, x / mx) * 80}%,transparent);${x / mx > 0.45 ? "color:#03131d" : ""}">${x || ""}</span>`).join("")}<span class="cell" style="background:rgba(142,166,179,.1)">${z.n}</span><span class="cell" style="background:rgba(142,166,179,.06)">${trend(z.n, z.prev)}</span></div>`; }).join("")}</div></div></div>
${foot(D)}`;
}
