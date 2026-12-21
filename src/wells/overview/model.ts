/** Overview model: turns one well's copied mud man app data into the numbers the Overview and 3D screens draw.
 *  Pure and deterministic; nothing is estimated except where a field says so (`approx`). Missing values stay null. */
import type { DocumentData } from "firebase/firestore";
import { mudSystems } from "../mudSystem";

type Doc = Record<string, unknown>;
type DocMap = Record<string, DocumentData>;
const num = (v: unknown): number | null => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n; };
const pos = (v: unknown): number | null => { const n = num(v); return n != null && n > 0 ? n : null; };
const obj = (v: unknown): Doc => (v && typeof v === "object" && !Array.isArray(v) ? (v as Doc) : {});
function asList<T = unknown>(value: unknown): T[] {
  if (Array.isArray(value)) return value.filter((item) => item != null) as T[];
  if (value && typeof value === "object") return Object.keys(value).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b)).map((k) => (value as Record<string, T>)[k]).filter((item) => item != null);
  return [];
}
const isoDay = (v: unknown): string | null => { const m = String(v ?? "").match(/\d{4}-\d{2}-\d{2}/); if (m) return m[0]; const d = new Date(String(v ?? "")); return v && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null; };

export const SURFACE_COLOR = "#f5b942";
export const INTERMEDIATE_COLOR = "#a78bfa";
const LEG_COLORS = ["#1ce7be", "#ff8a3d", "#5cb3ff", "#f472b6", "#a3e635", "#facc15", "#22d3ee", "#fb7185", "#c084fc", "#34d399"];
/** Leg 1 teal, leg 2 orange, then more; past ten, golden-angle hues so every leg stays distinct. */
export function legColor(index: number) {
  if (index < LEG_COLORS.length) return LEG_COLORS[index];
  return `hsl(${Math.round((index * 137.508) % 360)} 80% 62%)`;
}

export type Report = {
  id: string; n: number | null; day: string | null; section: string; activity: string; md: number | null; inc: number | null; az: number | null; tvd: number | null;
  density: number | null; fv: number | null; pv: number | null; yp: number | null; losses: number | null; bit: number | null; rop: number | null; leg: number;
};
export type Point = { md: number; n: number; e: number; v: number };
export type Leg = {
  index: number; label: string; color: string; start: number | null; end: number | null; startApprox: boolean; parent: number | null;
  reports: Report[]; path: Point[]; drilled: number | null; maxInc: number | null; lastTvd: number | null; firstDay: string | null; lastDay: string | null;
};
export type Section = { name: string; color: string; bit: number | null; from: number | null; to: number | null };
export type Casing = { type: string; od: number | null; id: number | null; setAt: number };
export type Step = { label: string; detail: string; day: string | null; color: string };
export type Product = { name: string; unit: string; used: number; liquid: boolean };
export type OverviewModel = {
  reports: Report[]; legs: Leg[]; sections: Section[]; casing: Casing[]; steps: Step[]; products: Product[]; productsUsed: number; productsTotal: number;
  docs: { mud: number; auto: number; tickets: number; photos: number; total: number };
  safety: { reports: number; noIncident: number; incidents: { name: string; count: number }[]; formsOk: number; formsTotal: number };
  notes: { lines: number; overages: boolean };
  hasSurvey: boolean; landingTvd: number | null; lateralTvd: [number, number] | null; totalDepth: number | null; bestRop: number | null;
  spudDay: string | null; releaseDay: string | null; fluid: string; mudSystems: string[];
};

function mudOf(report: Doc): Doc {
  for (const value of Object.values(obj(report.mudProperties))) if (value && typeof value === "object" && "density" in (value as Doc)) return value as Doc;
  return {};
}
export function normalizeReports(reports: DocMap | null): Report[] {
  return Object.entries(reports || {}).map(([id, raw]) => {
    const r = raw as Doc; const drilling = obj(r.drilling); const info = obj(drilling.drillinginfo); const bit = obj(drilling.bit); const mud = mudOf(r); const vol = obj(r.volumes);
    const md = pos(info.depthMD); let tvd = pos(mud.depthTVD); if (tvd != null && md != null && tvd > md + 1) tvd = null;
    return { id, n: num(r.reportNumber), day: isoDay(r.reportDay || r.date), section: String(r.holeSectionType || ""), activity: String(info.activity || ""), md, inc: num(info.inclination), az: num(info.azimuth), tvd,
      density: pos(mud.density), fv: pos(mud.funnelViscosity), pv: num(mud.plasticVis), yp: num(mud.yieldPoint), losses: num(vol.totalLosses), bit: pos(bit.size), rop: num(info.rop), leg: 0 };
  }).sort((a, b) => (a.n ?? 0) - (b.n ?? 0) || a.id.localeCompare(b.id));
}

/** Legs from the volume tracking sheet (hg_LegStart / hg_LegEnd, index 1..numberOfLegs). Legs with no footage are skipped. */
function trackedLegs(tracking: DocMap | null): { start: number; end: number }[] {
  const t = obj(Object.values(tracking || {}).find((d) => d && (d as Doc).hg_LegEnd) || {});
  const n = num(t.numberOfLegs) || 0; const starts = asList<number>(t.hg_LegStart); const ends = asList<number>(t.hg_LegEnd);
  const out: { start: number; end: number }[] = [];
  for (let i = 1; i <= Math.min(n, 60); i++) { const s = pos(starts[i]); const e = pos(ends[i]); if (s != null && e != null && e > s) out.push({ start: s, end: e }); }
  return out;
}

const rad = (deg: number) => (deg * Math.PI) / 180;
type Station = { md: number; inc: number | null; az: number | null; tvd: number | null };
/** Positions honour each report's reported TVD; horizontal step = sqrt(dMD² - dTVD²) along the mean azimuth. Without a TVD,
 *  the inclination gives dTVD; with neither the step is drawn straight down. */
function walk(from: Point & { inc: number | null; az: number | null }, stations: Station[]): (Point & { inc: number | null; az: number | null })[] {
  const out = [from];
  for (let st of stations) {
    const prev = out[out.length - 1]; const dmd = st.md - prev.md; if (dmd <= 0) continue;
    // a 0° inclination deep in a deviated hole is a blank field, not a survey
    if (st.inc === 0 && (prev.inc ?? 0) > 5) st = { ...st, inc: null, az: st.az === 0 ? null : st.az };
    const incA = prev.inc ?? st.inc; const incB = st.inc ?? prev.inc;
    let dv: number;
    if (st.tvd != null) dv = Math.max(-dmd, Math.min(dmd, st.tvd - prev.v));
    else if (incA != null && incB != null) dv = dmd * Math.cos(rad((incA + incB) / 2));
    else dv = dmd;
    const h = Math.sqrt(Math.max(0, dmd * dmd - dv * dv));
    const azA = prev.az ?? st.az ?? 0; const azB = st.az ?? prev.az ?? 0;
    const az = Math.atan2(Math.sin(rad(azA)) + Math.sin(rad(azB)), Math.cos(rad(azA)) + Math.cos(rad(azB)));
    out.push({ md: st.md, n: prev.n + h * Math.cos(az), e: prev.e + h * Math.sin(az), v: prev.v + dv, inc: st.inc ?? prev.inc, az: st.az ?? prev.az });
  }
  return out;
}
/** Point on a path at a measured depth (linear between stations). */
export function pointAt(path: Point[], md: number): Point {
  if (!path.length) return { md, n: 0, e: 0, v: md };
  if (md <= path[0].md) return path[0];
  for (let i = 1; i < path.length; i++) if (md <= path[i].md) { const a = path[i - 1], b = path[i], f = (md - a.md) / (b.md - a.md || 1); return { md, n: a.n + (b.n - a.n) * f, e: a.e + (b.e - a.e) * f, v: a.v + (b.v - a.v) * f }; }
  return path[path.length - 1];
}

/** Which leg each report belongs to. Tracking legs known: walk the reports in order and move to the next leg whose range holds
 *  the depth when the bit leaves the current leg. Not known: a drop of more than 100 m in the main hole starts a new leg. */
function assignLegs(reports: Report[], tracked: { start: number; end: number }[]) {
  const withMd = reports.filter((r) => r.md != null);
  if (tracked.length) {
    let c = 0; let last = 0;
    for (const r of withMd) {
      const md = r.md as number;
      if (c === 0 && md < tracked[0].start) { r.leg = 0; last = md; continue; }
      const fits = (k: number) => md >= tracked[k].start - 5 && md <= tracked[k].end + 5;
      // a report whose depth is exactly a leg's TD belongs to that leg (several legs can finish on one report day)
      let exact = -1; for (let k = c; k < tracked.length; k++) { const d = Math.abs(md - tracked[k].end); if (d <= 3 && (exact < 0 || d < Math.abs(md - tracked[exact].end))) exact = k; }
      if (exact >= 0) c = exact;
      else if (!(fits(c) && md >= last - 30)) { let k = c + 1; while (k < tracked.length && !fits(k)) k++; if (k < tracked.length) c = k; }
      r.leg = c; last = md;
    }
    return tracked.map((t) => ({ ...t, startApprox: false }));
  }
  let c = 0; let max = 0; let main = false; const legs: { start: number | null; end: number; startApprox: boolean }[] = [{ start: null, end: 0, startApprox: false }];
  for (const r of withMd) {
    const md = r.md as number; if (/main|prod/i.test(r.section)) main = true;
    if (main && md < max - 100) { c++; legs.push({ start: md, end: md, startApprox: true }); max = 0; }
    r.leg = c; max = Math.max(max, md); legs[c].end = Math.max(legs[c].end, md);
  }
  return legs.map((l) => ({ start: l.start ?? null, end: l.end, startApprox: l.startApprox }));
}

export function buildModel(well: Doc | null, groups: { reports: DocMap | null; products: DocMap | null; documents: DocMap | null; safety: DocMap | null; tracking: DocMap | null; notes: DocMap | null }): OverviewModel {
  const root = obj(well); const derived = obj(root.derived);
  const reports = normalizeReports(groups.reports);
  // A lateral report (inclination ≥ 80°) with no TVD takes the TVD of the nearest lateral report that has one.
  const latKnown = reports.filter((r) => r.inc != null && r.inc >= 80 && r.tvd != null && r.md != null);
  const filledTvd = new Map<string, number>();
  for (const r of reports) if (r.tvd == null && r.md != null && r.inc != null && r.inc >= 80 && latKnown.length) {
    const near = latKnown.reduce((b, x) => (Math.abs((x.md as number) - (r.md as number)) < Math.abs((b.md as number) - (r.md as number)) ? x : b));
    filledTvd.set(r.id, near.tvd as number);
  }
  const tracked = trackedLegs(groups.tracking);
  const legDefs = assignLegs(reports, tracked);
  const hasSurvey = reports.some((r) => (r.inc != null && r.inc > 0) || (r.tvd != null && r.md != null && r.tvd < r.md - 1));
  const totalDepth = pos(root.totalDepth) ?? (legDefs.length ? legDefs.reduce((s, l, i) => s + (l.end ?? 0) - (i ? l.start ?? l.end ?? 0 : 0), 0) || null : null);

  const legs: Leg[] = []; const full: (Point & { inc: number | null; az: number | null })[][] = [];
  legDefs.forEach((def, i) => {
    const own = reports.filter((r) => r.leg === i || (i === 0 && r.leg === 0));
    const stations = own.filter((r) => r.md != null).map((r) => ({ md: r.md as number, inc: r.inc, az: r.az, tvd: r.tvd ?? filledTvd.get(r.id) ?? null }));
    let parent: number | null = null; let origin: Point & { inc: number | null; az: number | null };
    if (i === 0) origin = { md: 0, n: 0, e: 0, v: 0, inc: 0, az: 0 };
    else {
      const start = def.start ?? (stations[0]?.md ?? 0);
      parent = 0; for (let k = 0; k < i; k++) { const l = legs[k]; if (start >= (l.start ?? 0) && start <= (l.end ?? 0)) { parent = k; if (k === 0) break; } }
      const p = full[parent]; const at = pointAt(p, start);
      const j = Math.max(1, p.findIndex((q) => q.md >= start)); const a = p[Math.min(j, p.length - 1) - 1] || p[0]; const b = p[Math.min(j, p.length - 1)] || a;
      const ref = own.find((r) => r.inc != null && r.inc > 0) || null;
      origin = { ...at, inc: ref?.inc ?? b.inc ?? a.inc, az: ref?.az ?? b.az ?? a.az };
    }
    let path = walk(origin, stations.filter((s) => s.md > origin.md));
    const end = def.end ?? null;
    const lastP = path[path.length - 1];
    if (end != null && end > lastP.md) path = walk(path[0], [...stations.filter((s) => s.md > origin.md), { md: end, inc: lastP.inc, az: lastP.az, tvd: null }]);
    full.push(path);
    const tvds = own.map((r) => r.tvd).filter((v): v is number => v != null); const incs = own.map((r) => r.inc).filter((v): v is number => v != null);
    const days = own.map((r) => r.day).filter((d): d is string => !!d);
    legs.push({ index: i, label: `Leg ${i + 1}`, color: legColor(i), start: i === 0 ? (def.start ?? null) : def.start ?? (stations[0]?.md ?? null), end, startApprox: def.startApprox, parent,
      reports: own, path: path.map(({ md, n, e, v }) => ({ md, n, e, v })), drilled: end != null && def.start != null ? end - def.start : null,
      maxInc: incs.length ? Math.max(...incs) : null, lastTvd: tvds.length ? tvds[tvds.length - 1] : null, firstDay: days[0] || null, lastDay: days[days.length - 1] || null });
  });

  // hole sections in the order they appear
  const sections: Section[] = [];
  for (const r of reports) {
    if (!r.section) continue;
    let s = sections.find((x) => x.name === r.section);
    if (!s) { s = { name: r.section, color: /surf/i.test(r.section) ? SURFACE_COLOR : /inter/i.test(r.section) ? INTERMEDIATE_COLOR : legColor(0), bit: null, from: sections.length ? sections[sections.length - 1].to : 0, to: null }; sections.push(s); }
    if (r.bit != null && (s.bit == null || r.bit < s.bit || s.bit === r.bit)) s.bit = s.bit == null ? r.bit : Math.min(s.bit, r.bit);
    if (r.md != null) s.to = Math.max(s.to ?? 0, r.md);
  }
  // casing strings seen on any report (type + set depth), deepest last
  const casingMap = new Map<string, Casing>();
  for (const raw of Object.values(groups.reports || {})) for (const c of Object.values(obj((raw as Doc).casing))) {
    const cc = obj(c); const setAt = pos(cc.casingSetAt); if (setAt == null) continue;
    const type = String(cc.casingType || "Casing"); const key = `${type}@${setAt}`;
    if (!casingMap.has(key)) casingMap.set(key, { type, od: pos(cc.casingOutsideDia), id: pos(cc.casingInsideDia), setAt });
  }
  const casing = [...casingMap.values()].sort((a, b) => a.setAt - b.setAt);
  // fix section ranges with casing points where they exist
  sections.forEach((s, i) => { const shoe = casing[i]; if (shoe && i < sections.length - 1) { s.to = shoe.setAt; if (sections[i + 1]) sections[i + 1].from = shoe.setAt; } });
  const lastSection = sections[sections.length - 1]; if (lastSection && legs[0]?.end) lastSection.to = Math.max(lastSection.to ?? 0, legs[0].end);

  // lateral zone (inclination ≥ 70°) TVD range: the target formation band
  const lat = reports.filter((r) => r.inc != null && r.inc >= 70 && r.tvd != null).map((r) => r.tvd as number);
  const lateralTvd: [number, number] | null = lat.length ? [Math.min(...lat), Math.max(...lat)] : null;
  const allTvd = reports.map((r) => r.tvd).filter((v): v is number => v != null);

  const spudDay = isoDay(derived.spudDay || root.spud_date); const releaseDay = isoDay(derived.releasedDay || root.released_date);
  const steps: Step[] = [];
  if (spudDay) steps.push({ label: "Spud", detail: "", day: spudDay, color: SURFACE_COLOR });
  casing.forEach((c, i) => {
    const surface = /surf/i.test(c.type) || i === 0;
    const day = (() => { for (const raw of Object.entries(groups.reports || {}).sort((a, b) => Number((a[1] as Doc).reportNumber) - Number((b[1] as Doc).reportNumber))) for (const x of Object.values(obj((raw[1] as Doc).casing))) if (pos(obj(x).casingSetAt) === c.setAt) return isoDay((raw[1] as Doc).reportDay || (raw[1] as Doc).date); return null; })();
    steps.push({ label: surface ? "Surface casing" : /inter/i.test(c.type) ? "Intermediate casing" : c.type, detail: `${Math.round(c.setAt).toLocaleString("en-CA")} m`, day, color: surface ? SURFACE_COLOR : INTERMEDIATE_COLOR });
  });
  if (legs.length <= 6) legs.forEach((l) => { if (l.end != null) steps.push({ label: legs.length > 1 ? `${l.label} TD` : "TD", detail: `${Math.round(l.end).toLocaleString("en-CA")} m`, day: l.lastDay, color: l.color }); });
  else steps.push({ label: `${legs.length} legs drilled`, detail: `to ${Math.round(Math.max(...legs.map((l) => l.end ?? 0))).toLocaleString("en-CA")} m`, day: legs[legs.length - 1].lastDay, color: legColor(1) });
  if (releaseDay) steps.push({ label: "Rig release", detail: "", day: releaseDay, color: "#5cb3ff" });

  const products = Object.values(groups.products || {}).map((p) => p as Doc).filter((p) => (num(p.totalUsed) || 0) > 0)
    .map((p) => ({ name: String(p.name || ""), unit: String(p.unit || ""), used: num(p.totalUsed) as number, liquid: /^1\s*(l|litre|liter)s?$/i.test(String(p.unit || "").trim()) }))
    .sort((a, b) => b.used - a.used);
  const docs = { mud: 0, auto: 0, tickets: 0, photos: 0, total: 0 };
  for (const page of Object.values(groups.documents || {})) for (const e of asList<Doc>((page as Doc).entries)) {
    if (e.money) continue; // Cost Summary PDFs belong to the Pricing tab
    docs.total++; const s = String(e.source || "");
    if (s === "pdfs") docs.mud++; else if (s === "pdfsAutoReportSubmitted") docs.auto++; else if (s === "tickets") docs.tickets++; else if (s === "wellphotos") docs.photos++;
  }
  const acc = asList<Doc>(obj(groups.safety?.accidents).byReport).filter((x) => x && x.accident);
  const incidents = new Map<string, number>();
  let noIncident = 0;
  for (const a of acc) { const flags = obj(a.accident); if (flags.none) noIncident++; for (const [k, v] of Object.entries(flags)) if (v === true && k !== "none") incidents.set(k, (incidents.get(k) || 0) + 1); }
  const forms = Object.values(obj(groups.safety?.reportsSafety?.byReport)).map((x) => obj(obj(x).safety));
  const notesText = String(root.well_notes || "");
  const overages = Object.values(groups.notes || {}).some((n) => String(obj(obj(obj(n).well_notesAndSummaryData).mainNotes).productOverages || "").trim());
  const rops = reports.map((r) => r.rop).filter((v): v is number => v != null && v > 0);
  const fluid = String((Object.values(groups.reports || {}).find((r) => (r as Doc).propertyType) as Doc | undefined)?.propertyType || "");

  return {
    reports, legs, sections, casing, steps, products, productsUsed: products.length, productsTotal: Object.keys(groups.products || {}).length, docs,
    safety: { reports: acc.length, noIncident, incidents: [...incidents].map(([name, count]) => ({ name, count })), formsOk: forms.filter((f) => f.preJobSafetyFilledProperly && f.vehicleSafetyFilledProperly).length, formsTotal: forms.length },
    notes: { lines: notesText.split("\n").filter((l) => l.trim()).length, overages },
    hasSurvey, landingTvd: allTvd.length ? Math.max(...allTvd) : null, lateralTvd, totalDepth, bestRop: rops.length ? Math.max(...rops) : null, spudDay, releaseDay, fluid, mudSystems: mudSystems(groups.notes),
  };
}

/** Vertical exaggeration below the top of the lateral zone, so closely stacked legs separate; monotonic and continuous. */
export function exaggerate(v: number, k: number, top: number | null) {
  if (k === 1 || top == null || v <= top) return v;
  return top + (v - top) * k;
}
export const prettyFlag = (k: string) => k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());

/** Mud weight → colour (blue → teal → amber → red) between the well's lightest and heaviest mud. */
export function mudColor(d: number, lo: number, hi: number) {
  const f = Math.max(0, Math.min(1, (d - lo) / (hi - lo || 1)));
  const stops: [number, number[]][] = [[0, [92, 179, 255]], [0.33, [28, 231, 190]], [0.66, [245, 185, 66]], [1, [255, 122, 89]]];
  for (let i = 1; i < stops.length; i++) if (f <= stops[i][0]) { const [a, ca] = stops[i - 1], [b, cb] = stops[i]; const t = (f - a) / (b - a); return `rgb(${ca.map((c, k) => Math.round(c + (cb[k] - c) * t)).join(",")})`; }
  return "rgb(255,122,89)";
}
