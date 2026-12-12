/** Clean trajectory layer (preview): builds a cleaned copy of the Overview model for the 3D wellbore and the Days vs Depth
 *  chart. Pure and deterministic; the reported model and the stored data are never changed. Clean is a view, not an edit. */
import { legColor, pointAt, type Leg, type OverviewModel, type Point, type Report } from "./overview/model";

/** Rule constants. */
export const CLEAN = {
  /** Most a hole can plausibly be deepened in one day (m/day). A bigger gain between consecutive reports is held. */
  maxDailyGainM: 1500,
  /** Longest plausible hole for one leg (m MD). A leg end beyond this is treated as a typo and cut back. */
  maxLegLengthM: 8000,
  /** Dogleg severity limit (degrees per 30 m) used to curve each lateral smoothly off its parent. */
  maxDlsDegPer30m: 10,
  /** Turn sharper than this between two drawn segments counts as a sudden turn that Clean rounds off. */
  sharpTurnDeg: 45,
  /** Two laterals are duplicates when they kick off within this MD distance and follow near-identical paths. */
  dupKopM: 50,
  dupPathM: 40,
  /** ...and their ends (TD) must be within this MD distance. */
  dupEndM: 60,
  /** Station spacing of the smoothed curves (m). */
  stepM: 10,
} as const;

export type CleanSummary = {
  trippingIgnored: number; jumpsHeld: number; impossibleLegs: number; legsMerged: number; kickoffsCurved: number; sharpTurns: number; merged: string[];
};
export type CleanResult = { model: OverviewModel; summary: CleanSummary; note: string };

const DAY = 864e5;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const dist = (a: Point, b: Point) => Math.hypot(a.n - b.n, a.e - b.e, a.v - b.v);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type V = { n: number; e: number; v: number };
const sub = (a: V, b: V): V => ({ n: a.n - b.n, e: a.e - b.e, v: a.v - b.v });
const len = (a: V) => Math.hypot(a.n, a.e, a.v);
const unit = (a: V): V => { const l = len(a) || 1; return { n: a.n / l, e: a.e / l, v: a.v / l }; };
const dot = (a: V, b: V) => a.n * b.n + a.e * b.e + a.v * b.v;
const angleBetween = (a: V, b: V) => deg(Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))));

/** Direction of a path arriving at measured depth md. */
function tangentAt(path: Point[], md: number): V {
  const b = pointAt(path, md); const a = pointAt(path, Math.max(path[0]?.md ?? 0, md - 15));
  const d = sub(b, a); if (len(d) > 0.5) return unit(d);
  const c = pointAt(path, md + 15); return unit(sub(c, b));
}

/** Days vs Depth series of one leg: running max of measured depth; a reading shallower than the max so far is a trip / bit depth. */
function cleanLegReports(reports: Report[], s: CleanSummary): Report[] {
  const list = reports.filter((r) => r.day && r.md != null).sort((a, b) => (a.n ?? 0) - (b.n ?? 0) || String(a.day).localeCompare(String(b.day)));
  let hi = -Infinity; let hiDay: string | null = null; let hiN: number | null = null;
  const kept = new Map<string, number>();
  for (const r of list) {
    const md = r.md as number;
    if (md < hi) { s.trippingIgnored++; kept.set(r.id, hi); continue; }
    if (Number.isFinite(hi) && hiDay) {
      const days = Math.max(1, Math.round((Date.parse(r.day as string) - Date.parse(hiDay)) / DAY), (r.n ?? 0) - (hiN ?? 0));
      if (md - hi > CLEAN.maxDailyGainM * days) { s.jumpsHeld++; kept.set(r.id, hi); continue; }
    }
    hi = md; hiDay = r.day; hiN = r.n; kept.set(r.id, md);
  }
  return reports.map((r) => (kept.has(r.id) ? { ...r, md: kept.get(r.id) as number } : r));
}

/** Arc that leaves `from` along direction d0 and turns toward direction d1 at no more than the dogleg limit. */
function kickoffCurve(from: Point, d0: V, d1: V, reach: number): Point[] {
  const turn = angleBetween(d0, d1);
  if (turn < 3 || reach <= 0) return [];
  const radius = 30 / rad(CLEAN.maxDlsDegPer30m);
  const arcLen = Math.min(radius * rad(turn), reach);
  const out: Point[] = [];
  const u = unit(d0); const d1u = unit(d1);
  const k = dot(d1u, u);
  const raw = { n: d1u.n - k * u.n, e: d1u.e - k * u.e, v: d1u.v - k * u.v };
  if (len(raw) < 1e-6) return [];
  const perp = unit(raw);
  let p: V = { n: from.n, e: from.e, v: from.v }; let md = from.md; let travelled = 0;
  const steps = Math.max(1, Math.ceil(arcLen / CLEAN.stepM)); const ds = arcLen / steps;
  for (let i = 1; i <= steps; i++) {
    const th = (travelled + ds / 2) / radius;
    const dir = { n: Math.cos(th) * u.n + Math.sin(th) * perp.n, e: Math.cos(th) * u.e + Math.sin(th) * perp.e, v: Math.cos(th) * u.v + Math.sin(th) * perp.v };
    p = { n: p.n + dir.n * ds, e: p.e + dir.e * ds, v: p.v + dir.v * ds };
    md += ds; travelled += ds;
    out.push({ md, n: p.n, e: p.e, v: p.v });
  }
  return out;
}

function maxTurn(path: Point[]): number {
  let m = 0;
  for (let i = 2; i < path.length; i++) { const a = sub(path[i - 1], path[i - 2]), b = sub(path[i], path[i - 1]); if (len(a) > 1 && len(b) > 1) m = Math.max(m, angleBetween(a, b)); }
  return m;
}

/** Are two laterals effectively the same hole? Same kick-off depth and near-identical path. */
function duplicate(a: Leg, b: Leg): boolean {
  if (a.start == null || b.start == null || Math.abs(a.start - b.start) > CLEAN.dupKopM) return false;
  if (a.path.length < 2 || b.path.length < 2) return false;
  const from = Math.max(a.start, b.start);
  const to = Math.min(a.end ?? a.path[a.path.length - 1].md, b.end ?? b.path[b.path.length - 1].md);
  if (to <= from) return dist(a.path[a.path.length - 1], b.path[b.path.length - 1]) <= CLEAN.dupPathM;
  let worst = 0;
  for (let md = from; md <= to; md += 25) worst = Math.max(worst, dist(pointAt(a.path, md), pointAt(b.path, md)));
  worst = Math.max(worst, dist(pointAt(a.path, to), pointAt(b.path, to)));
  // the ends must agree too: a short leg that shares the start of a longer one is its own leg, not a duplicate
  if (a.end != null && b.end != null && Math.abs(a.end - b.end) > CLEAN.dupEndM) return false;
  worst = Math.max(worst, dist(a.path[a.path.length - 1], b.path[b.path.length - 1]));
  return worst <= CLEAN.dupPathM;
}

export function cleanModel(model: OverviewModel): CleanResult {
  const s: CleanSummary = { trippingIgnored: 0, jumpsHeld: 0, impossibleLegs: 0, legsMerged: 0, kickoffsCurved: 0, sharpTurns: 0, merged: [] };
  // 1. depths per leg: never decrease, no impossible daily jumps
  const legs: Leg[] = model.legs.map((l) => ({ ...l, reports: cleanLegReports(l.reports, s), path: l.path.map((p) => ({ ...p })) }));
  const cleanedMd = new Map<string, number>(); for (const l of legs) for (const r of l.reports) if (r.md != null) cleanedMd.set(r.id, r.md);
  const reports = model.reports.map((r) => (cleanedMd.has(r.id) ? { ...r, md: cleanedMd.get(r.id) as number } : r));

  // 2. impossible leg lengths
  for (const l of legs) {
    const length = l.end ?? l.path[l.path.length - 1]?.md ?? 0;
    if (length > CLEAN.maxLegLengthM) {
      s.impossibleLegs++;
      const plausible = Math.max(l.start ?? 0, ...l.reports.map((r) => r.md ?? 0).filter((x) => x <= CLEAN.maxLegLengthM));
      const cut = plausible > (l.start ?? 0) ? plausible : CLEAN.maxLegLengthM;
      const trimmed = l.path.filter((p) => p.md <= cut);
      if (trimmed.length && trimmed[trimmed.length - 1].md < cut) trimmed.push({ ...pointAt(l.path, cut), md: cut });
      l.path = trimmed.length >= 2 ? trimmed : l.path;
      l.end = cut; l.drilled = l.start != null ? cut - l.start : l.drilled;
    }
  }

  // 3. merge duplicate laterals (the earlier leg is kept and takes the duplicate's reports)
  const mergedInto = new Map<number, number>();
  for (let i = 1; i < legs.length; i++) {
    if (mergedInto.has(legs[i].index)) continue;
    for (let j = i + 1; j < legs.length; j++) {
      if (mergedInto.has(legs[j].index)) continue;
      if (duplicate(legs[i], legs[j])) { mergedInto.set(legs[j].index, legs[i].index); s.merged.push(`${legs[j].index + 1}->${legs[i].index + 1}`); }
    }
  }
  let kept = legs;
  if (mergedInto.size) {
    s.legsMerged = mergedInto.size;
    for (const [dup, into] of mergedInto) {
      const a = legs.find((l) => l.index === into) as Leg; const b = legs.find((l) => l.index === dup) as Leg;
      a.reports = [...a.reports, ...b.reports].sort((x, y) => (x.n ?? 0) - (y.n ?? 0));
      if ((b.end ?? 0) > (a.end ?? 0)) { a.end = b.end; a.path = b.path; a.drilled = a.start != null && b.end != null ? b.end - a.start : a.drilled; }
    }
    kept = legs.filter((l) => !mergedInto.has(l.index));
    const remap = new Map<number, number>(); kept.forEach((l, i) => remap.set(l.index, i));
    const toNew = (idx: number) => remap.get(mergedInto.get(idx) ?? idx) ?? 0;
    kept = kept.map((l, i) => ({ ...l, index: i, label: `Leg ${i + 1}`, color: legColor(i), parent: l.parent == null ? null : toNew(l.parent), reports: l.reports.map((r) => ({ ...r, leg: i })) }));
    for (const r of reports) r.leg = toNew(r.leg);
  }

  // 4. geometry: each lateral leaves its parent along the parent's direction and curves to its own, within the dogleg limit
  const byIndex = new Map(kept.map((l) => [l.index, l]));
  for (const l of kept) {
    if (l.index === 0 || l.path.length < 2) continue;
    const parent = byIndex.get(l.parent ?? 0) ?? kept[0];
    if (!parent || parent.path.length < 2) continue;
    const kop = l.start ?? l.path[0].md;
    const d0 = tangentAt(parent.path, kop);
    const target = l.path.find((p) => p.md > kop + 60) ?? l.path[l.path.length - 1];
    const d1 = sub(target, l.path[0]);
    if (len(d1) < 1) continue;
    const turn = angleBetween(d0, d1);
    const before = maxTurn(l.path);
    const reach = Math.max(0, l.path[l.path.length - 1].md - kop) * 0.6;
    const curve = kickoffCurve({ ...l.path[0], md: kop }, d0, d1, reach);
    if (!curve.length) continue;
    const curveEnd = curve[curve.length - 1];
    const rest = l.path.filter((p) => p.md > curveEnd.md + 1);
    const shift = sub(curveEnd, pointAt(l.path, curveEnd.md));
    const endMd = l.path[l.path.length - 1].md;
    const blended = rest.map((p) => { const f = Math.max(0, 1 - (p.md - curveEnd.md) / Math.max(1, endMd - curveEnd.md)); return { ...p, n: p.n + shift.n * f, e: p.e + shift.e * f, v: p.v + shift.v * f }; });
    s.kickoffsCurved++;
    if (before > CLEAN.sharpTurnDeg || turn > CLEAN.sharpTurnDeg) s.sharpTurns++;
    l.path = [{ ...l.path[0], md: kop }, ...curve, ...blended];
  }
  // main hole: round off sudden turns between its own stations
  if (kept[0] && kept[0].path.length > 2) {
    const p = kept[0].path; const out: Point[] = [p[0]];
    for (let i = 1; i < p.length - 1; i++) {
      const a = sub(p[i], p[i - 1]), b = sub(p[i + 1], p[i]);
      if (len(a) > 1 && len(b) > 1 && angleBetween(a, b) > CLEAN.sharpTurnDeg) {
        s.sharpTurns++;
        const back = Math.min(len(a) / 2, 60), fwd = Math.min(len(b) / 2, 60);
        const ua = unit(a), ub = unit(b);
        const p0 = { md: p[i].md - back, n: p[i].n - ua.n * back, e: p[i].e - ua.e * back, v: p[i].v - ua.v * back };
        const p2 = { md: p[i].md + fwd, n: p[i].n + ub.n * fwd, e: p[i].e + ub.e * fwd, v: p[i].v + ub.v * fwd };
        for (let t = 0; t <= 6; t++) { const u = t / 6; const w0 = (1 - u) * (1 - u), w1 = 2 * (1 - u) * u, w2 = u * u;
          out.push({ md: w0 * p0.md + w1 * p[i].md + w2 * p2.md, n: w0 * p0.n + w1 * p[i].n + w2 * p2.n, e: w0 * p0.e + w1 * p[i].e + w2 * p2.e, v: w0 * p0.v + w1 * p[i].v + w2 * p2.v }); }
      } else out.push(p[i]);
    }
    out.push(p[p.length - 1]);
    kept[0].path = out;
  }

  const parts: string[] = [];
  if (s.trippingIgnored) parts.push(`${plural(s.trippingIgnored, "reading")} ignored (tripping)`);
  if (s.jumpsHeld) parts.push(`${plural(s.jumpsHeld, "impossible jump")} held`);
  if (s.impossibleLegs) parts.push(`${plural(s.impossibleLegs, "impossible leg length")} cut back`);
  if (s.legsMerged) parts.push(`${plural(s.legsMerged, "leg")} merged`);
  if (s.kickoffsCurved) parts.push(`${plural(s.kickoffsCurved, "kick-off")} curved`);
  if (s.sharpTurns) parts.push(`${plural(s.sharpTurns, "sharp turn")} rounded`);
  const note = parts.length ? `Clean: ${parts.join(", ")}` : "Clean: nothing needed changing on this well";
  return { model: { ...model, legs: kept, reports }, summary: s, note };
}
