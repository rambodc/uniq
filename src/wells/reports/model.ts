// Pure helpers that turn a mud man daily report into what the Reports tab and the report page draw.
// Nothing here invents a value: a missing field stays null and the screen shows a dash or leaves the piece out.
type Doc = Record<string, unknown>;
type DocMap = Record<string, Doc>;
const obj = (v: unknown): Doc => (v && typeof v === "object" ? (v as Doc) : {});
/** A number, or null for empty / non-numeric. */
export const num = (v: unknown): number | null => { if (v == null || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const pos = (v: unknown) => { const n = num(v); return n != null && n > 0 ? n : null; };

export const SECTION_COLORS: Record<string, string> = { surface: "#f5b942", intermediate: "#a78bfa", main: "#1ce7be", production: "#1ce7be", conductor: "#fb7185" };
export const sectionColor = (s: string) => SECTION_COLORS[(s || "").toLowerCase().split(/\s/)[0]] || "#94a3b8";

export type Activity = "Drilling" | "Tripping" | "Circulating" | "Running Casing" | "WOC" | "Rigging Up" | "Other";
export function activityKind(a: string): Activity {
  const s = (a || "").toLowerCase();
  if (/casing|cement(ing)? casing/.test(s)) return "Running Casing";
  if (/woc|wait.*cement|cement/.test(s)) return "WOC";
  if (/trip|pooh|rih|wiper/.test(s)) return "Tripping";
  if (/circ|condition|displac/.test(s)) return "Circulating";
  if (/rig(ging)? ?(up|down)|move|spud/.test(s)) return "Rigging Up";
  if (/drill|slid|rotat|ream/.test(s)) return "Drilling";
  return "Other";
}

/** The mud check that matches the report's fluid system (falls back to the first filled one). */
export function mudOf(report: Doc | null | undefined): Doc {
  const map = obj(report?.mudProperties) as Record<string, Doc>;
  const t = String(report?.propertyType || "").toLowerCase();
  const key = t.includes("brine") ? "brine" : t.includes("oil") ? "oilbased" : t.includes("weight") && !t.includes("unweight") ? "waterbasedweighted" : "waterbasedunweighted";
  return obj(map[key] && Object.keys(map[key]).length > 2 ? map[key] : Object.values(map).find((m) => m && Object.keys(m).length > 2));
}
/** A mud check counts as taken when it has a time or a pH or a non-zero temperature; otherwise its zeros are blanks. */
export const mudTaken = (m: Doc) => !!(m.time || num(m.phStripMeter) != null || num(m.ph) != null || pos(m.temprature));

export type Row = {
  id: string; n: number | null; day: string; section: string; activity: string; kind: Activity; md: number | null; tvd: number | null; inc: number | null;
  density: number | null; fv: number | null; pv: number | null; yp: number | null; temp: number | null; fl: number | null; ph: number | null; taken: boolean;
  losses: number | null; tank: number | null; productsUsed: number | null; summary: string; status: string;
};
const isoDay = (v: unknown) => { const s = String(v || ""); if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10); const d = new Date(s); return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10); };
export function rowOf(id: string, raw: Doc, inventory?: DocMap | null): Row {
  const info = obj(obj(raw.drilling).drillinginfo), m = mudOf(raw), v = obj(raw.volumes), taken = mudTaken(m);
  const md = pos(info.depthMD); let tvd = pos(m.depthTVD); if (tvd != null && md != null && tvd > md + 1) tvd = null;
  const used = inventory ? listOf(obj(inventory.used).lines).filter((l) => (num(l.used) || 0) > 0).length : null;
  const ph = num(m.phStripMeter) ?? num(m.ph);
  return { id, n: num(raw.reportNumber), day: isoDay(raw.reportDay || raw.date), section: String(raw.holeSectionType || ""), activity: String(info.activity || ""), kind: activityKind(String(info.activity || "")),
    md, tvd, inc: num(info.inclination), density: pos(m.density), fv: pos(m.funnelViscosity), pv: taken ? num(m.plasticVis) : null, yp: taken ? num(m.yieldPoint) : null,
    temp: taken ? pos(m.temprature) : null, fl: taken ? num(m.fluidLoss) : null, ph: taken ? ph : null, taken, losses: num(v.totalLosses), tank: num(v.totalTankVol),
    productsUsed: used, summary: lastDay(String(obj(raw.notes).summary || "")), status: String(raw.status || "") };
}
export function rowsOf(reports: DocMap | null, inventories?: Record<string, DocMap> | null): Row[] {
  return Object.entries(reports || {}).map(([id, r]) => rowOf(id, r, inventories?.[id] ?? null)).sort((a, b) => (a.n ?? 0) - (b.n ?? 0) || a.id.localeCompare(b.id));
}
export function listOf(v: unknown): Doc[] {
  if (Array.isArray(v)) return v.filter(Boolean) as Doc[];
  if (v && typeof v === "object") return Object.keys(v as Doc).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).map((k) => (v as Record<string, Doc>)[k]).filter(Boolean);
  return [];
}

// ---- notes ----
const DAY_HEAD = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[- ]?\d{1,2}\s*:?$/i;
/** Split a summary into day blocks ("Oct-1" headings); text with no headings is one block with no day. */
/** Money never shows in the wells app: drop any summary or recommendation sentence that carries a cost or a dollar amount. */
export const hasMoney = (s: string) => /\$|\b(costs?|price[sd]?|pricing)\b/i.test(s);
export function summaryDays(text: string): { day: string; lines: string[] }[] {
  const out: { day: string; lines: string[] }[] = [];
  for (const raw of (text || "").split(/\r?\n/)) {
    const line = raw.trim(); if (!line) continue;
    if (DAY_HEAD.test(line)) { out.push({ day: line.replace(/:$/, ""), lines: [] }); continue; }
    if (!out.length) out.push({ day: "", lines: [] });
    out[out.length - 1].lines.push(...line.split(/\.\s+(?=[A-Z0-9])/).map((s) => s.replace(/\.$/, "").trim()).filter((s) => s && !hasMoney(s)));
  }
  return out;
}
export function lastDay(text: string) { const d = summaryDays(text); return d.length ? d[d.length - 1].lines.join(". ") : ""; }
/** All-caps lines read as shouting; show them in sentence case (product names restored). */
export function calm(s: string) {
  const up = s.replace(/[^A-Z]/g, "").length, low = s.replace(/[^a-z]/g, "").length;
  if (up <= low * 1.2) return s;
  return (s.charAt(0) + s.slice(1).toLowerCase()).replace(/\bph\b/g, "pH").replace(/\bm3'?s?\b/g, "m³").replace(/kg\/m3/g, "kg/m³").replace(/\b(uni[a-z]+)/g, (w) => "Uni" + w.charAt(3).toUpperCase() + w.slice(4)).replace(/\bhz\b/g, "HZ");
}
export type RecGroup = { title: string; sub: string; items: string[] };
export function parseRecs(text: string) {
  const groups: RecGroup[] = []; const notes: string[] = []; const alerts: string[] = [];
  for (const raw of (text || "").split(/\r?\n/)) {
    const l = raw.trim(); if (!l || hasMoney(l)) continue;
    if (/^\*{2,}/.test(l)) { alerts.push(l.replace(/\*/g, "").trim()); continue; }
    if (/^[-•*]\s*/.test(l)) { if (!groups.length) groups.push({ title: "", sub: "", items: [] }); groups[groups.length - 1].items.push(l.replace(/^[-•*]\s*/, "")); continue; }
    if (/[!.]$/.test(l) && !/:$/.test(l)) { notes.push(l); continue; }
    groups.push({ title: l.replace(/\((.*)\)/, "").trim().replace(/:$/, "").replace(/^gentlemen:\s*/i, "").trim(), sub: (l.match(/\((.*)\)/) || [])[1] || "", items: [] });
  }
  return { groups: groups.filter((g) => g.items.length || g.title), notes, alerts };
}
/** Targets the engineer wrote into the recommendation, if any. */
export function targetsOf(text: string) {
  const t = text || "";
  const visc = t.match(/viscosity (?:at|of|to) (\d+(?:\.\d+)?)\s*s\/l/i);
  const wl = t.match(/(?:water ?loss|fluid ?loss)[^\n]*?(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*(?:cc|ml)/i);
  const dens = t.match(/density reaches (\d{3,4})/i);
  const surf = t.match(/(\d+(?:\.\d+)?)\s*m3'?s?\s*of surface volume/i);
  return { visc: visc ? +visc[1] : null, waterloss: wl ? [+wl[1], +wl[2]] as [number, number] : null, densityAlert: dens ? +dens[1] : null, surfaceVolume: surf ? +surf[1] : null };
}

// ---- products ----
export type Pack = "sack" | "pail" | "litre" | "other";
export function packOf(unit: string): Pack {
  const u = (unit || "").toLowerCase();
  if (/kg|lb|sack|bag|sx/.test(u)) return "sack";
  if (/^\s*1\s*l\b|litre|liter/.test(u)) return "litre";
  if (/\d+\s*l\b|pail|jug|drum|tote/.test(u)) return "pail";
  return "other";
}
export type UsedLine = { name: string; unit: string; used: number; remaining: number | null; pack: Pack };
export function usedProducts(inventory: DocMap | null | undefined): UsedLine[] {
  return listOf(obj(obj(inventory).used).lines).filter((l) => (num(l.used) || 0) > 0)
    .map((l) => ({ name: String(l.productname || "Product"), unit: String(l.unit || ""), used: num(l.used) as number, remaining: num(l.remaining), pack: packOf(String(l.unit || "")) }));
}

// ---- equipment ----
export type Casing = { type: string; od: number | null; id: number | null; setAt: number | null; top: number | null; from: number | null; onReport: boolean };
/** Casing strings on this report, plus strings that earlier reports listed and this one does not (marked with their report). */
export function casingProgram(report: Doc, all: { n: number | null; raw: Doc }[], n: number | null): Casing[] {
  const read = (raw: Doc) => listOf(raw.casing).map((c) => ({ type: String(c.casingType || "Casing"), od: pos(c.casingOutsideDia), id: pos(c.casingInsideDia), setAt: pos(c.casingSetAt), top: num(c.casingTop) }));
  const mine = read(report).map((c) => ({ ...c, from: n, onReport: true }));
  const key = (c: { od: number | null; setAt: number | null }) => `${c.od}@${c.setAt}`;
  const seen = new Set(mine.map(key)); const out: Casing[] = [...mine];
  for (const r of all.filter((x) => x.n != null && n != null && x.n < n).sort((a, b) => (b.n ?? 0) - (a.n ?? 0))) for (const c of read(r.raw)) if (!seen.has(key(c))) { seen.add(key(c)); out.push({ ...c, from: r.n, onReport: false }); }
  return out.filter((c) => c.setAt != null).sort((a, b) => (a.setAt ?? 0) - (b.setAt ?? 0));
}
export type StringPart = { type: string; length: number; od: number | null; id: number | null };
export const drillString = (report: Doc): StringPart[] => listOf(report.drillingAssembly).sort((a, b) => (num(a.id) ?? 0) - (num(b.id) ?? 0)).map((p) => ({ type: String(p.type || "Part"), length: pos(p.length) || 0, od: pos(p.outsideDia), id: pos(p.insideDia) })).filter((p) => p.length > 0);
export type Annulus = { len: number | null; hole: number | null; od: number | null; av: number | null; cv: number | null; dp: number | null; flow: string };
export const annulus = (report: Doc): Annulus[] => listOf(obj(report.hydraulics).annularh).map((h) => ({ len: pos(h.h_len), hole: pos(h.a_id), od: pos(h.b_od), av: num(h.annVel), cv: num(h.critVel), dp: num(h.pDrop), flow: String(h.flowType || "") })).filter((h) => h.av != null || h.dp != null);
export const partLabel = (t: string) => /^(dp|drill pipe)$/i.test(t.trim()) ? "Drill pipe" : t;
/** Name each annular interval by matching its pipe OD to a string part (bit up), else by sizes. */
export function annulusNames(rows: Annulus[], parts: StringPart[], casings: Casing[]) {
  const bitUp = [...parts].reverse(); let i = 0;
  return rows.map((h) => {
    const inCasing = casings.some((c) => c.id != null && h.hole != null && Math.abs(c.id - h.hole) < 2);
    const p = bitUp.slice(i).find((x) => x.od != null && h.od != null && Math.abs(x.od - h.od) < 1); if (p) i = bitUp.indexOf(p) + 1;
    return `${p ? partLabel(p.type) : "Pipe"} × ${inCasing ? "casing" : "open hole"}`;
  });
}
export type Pump = { name: string; kind: string; model: string; make: string; liner: number | null; stroke: number | null; output: number | null; spm: number | null };
export function pumps(report: Doc): Pump[] {
  const p = obj(obj(report.drilling).pump);
  return ["", "2"].map((s, i) => ({ name: `Pump ${i + 1}`, kind: String(p["duplexTriplex" + s] || ""), model: String(p["model" + s] || ""), make: String(p["make" + s] || ""), liner: pos(p["liner" + s]), stroke: pos(p["stroke" + s]), output: pos(p["output" + s]), spm: pos(p["strokePerMin" + s]) }))
    .filter((x) => x.kind || x.model || x.liner || x.output || x.spm);
}
