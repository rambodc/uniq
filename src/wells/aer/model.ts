/** Per-well AER data (wellsApp/main/wells/{id}/aer/data, written monthly by the box from public AER/Petrinex data).
 *  Pure helpers only (no Firebase), so they are unit-tested. Volumes are metric: oil/water/condensate m³, gas e³m³ (1,000 m³). */
export type Series = { oil?: (number | null)[]; gas?: (number | null)[]; water?: (number | null)[]; cond?: (number | null)[]; hrs?: (number | null)[] };
export type Leg = { uwi: string; td?: number; tvd?: number; fin?: string; status?: string; statusDate?: string; prod?: boolean; bh?: { lat: number; lon: number }; series?: Series };
export type WellAer = {
  v: number; hasData: boolean; noProduction?: boolean; prov?: string; licence?: string; match?: string; uwis?: string[]; m0?: string; prodThrough?: string; builtAt?: string;
  prod?: Series; tot?: { oil?: number; gas?: number; water?: number; months?: number; first?: string; last?: string; peakOil?: number; peakOilM?: string; inj?: number };
  inj?: { vol?: (number | null)[]; hrs?: (number | null)[] };
  lic?: { issued?: string; status?: string; statusDate?: string; licensee?: string; type?: string; substance?: string; class?: string; orient?: string; termFm?: string; projTd?: number; surface?: string; lat?: number; lon?: number };
  well?: { uwi?: string; field?: string; pool?: string; fluid?: string; mode?: string; type?: string; structure?: string; statusDate?: string; spud?: string; finished?: string; td?: number; tvd?: number; kb?: number; fac?: string; facType?: string; facStart?: string; scheme?: string };
  legs?: Leg[]; frac?: { s?: string; e?: string; stages?: number; waterM3?: number; ingredients?: number }[];
  casing?: { detected?: string; type?: string; top?: number; bottom?: number; resolution?: string; resolved?: string; status?: string }[];
  spud?: { contractor?: string; rig?: string; date?: string };
};
/** How the box matched the well to AER: exact UWI, licence number, or (when neither worked) the one licence on its legal land. */
export const matchLabel = (m?: string) => (m === "uwi" ? "UWI" : m === "land" ? "location (legal land)" : "licence");
export type Kind = "oil" | "gas" | "water";
export const COLORS = { oil: "#1ce7be", gas: "#f5b942", water: "#5cb3ff", hrs: "#a78bfa", inj: "#38bdf8", bad: "#ff7a59" } as const;
export const LEG_COLORS = ["#1ce7be", "#f472b6", "#a78bfa", "#f5b942", "#5cb3ff", "#a3e635", "#ff7a59", "#2dd4bf"];

/** "2024-01" + n months -> list of YYYY-MM. */
export function monthList(m0: string, n: number): string[] {
  const out: string[] = []; let [y, m] = m0.split("-").map(Number);
  for (let i = 0; i < n; i++) { out.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { y++; m = 1; } }
  return out;
}
export const daysIn = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
export const monthLabel = (ym: string) => new Date(`${ym}-15T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" });
export const shortMonth = (ym: string) => `${new Date(`${ym}-15T12:00:00`).toLocaleDateString("en-US", { month: "short" })} ${ym.slice(2, 4)}`;
export const dateLabel = (d?: string) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
export const num = (v: number | null | undefined, digits = 0) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }));
export const titleCase = (s?: string) => String(s || "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\b(Ltd|Inc|Corp)\b(?!\.)/g, "$1.");
const FLUID: Record<string, string> = { "CR-BIT": "Crude bitumen", "CR-OIL": "Crude oil", OIL: "Oil", GAS: "Gas", WATER: "Water", "SHALE-GAS": "Shale gas", "COAL-GAS": "Coalbed gas" };
const MODE: Record<string, string> = { PUMP: "pumping", FLOW: "flowing", ACTIVE: "active", ABAN: "abandoned", SUSP: "suspended", INJ: "injecting", "GAS LIFT": "gas lift", CLOSED: "closed", ABZONE: "zone abandoned", "DRL & C": "drilled and cased", COMP: "completed" };
export function statusText(well?: WellAer["well"]): string {
  if (!well) return "Status not reported";
  const fluid = well.fluid && well.fluid !== "N/A" ? FLUID[well.fluid] || titleCase(well.fluid) : "";
  const mode = well.mode && well.mode !== "N/A" ? MODE[well.mode] || well.mode.toLowerCase() : "";
  const type = well.type && well.type !== "N/A" ? well.type.toLowerCase() : "";
  const text = [fluid, [mode, type].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
  return text || "Status not reported";
}
export type Point = { m: string; oil: number | null; gas: number | null; water: number | null; hrs: number | null };
/** Monthly points for the total, or for one leg's own series. */
export function points(aer: WellAer, leg?: Leg): Point[] {
  const s = leg?.series || aer.prod || {}; const n = Math.max(s.oil?.length || 0, s.gas?.length || 0, s.water?.length || 0);
  if (!aer.m0 || !n) return [];
  return monthList(aer.m0, n).map((m, i) => ({ m, oil: s.oil?.[i] ?? null, gas: s.gas?.[i] ?? null, water: s.water?.[i] ?? null, hrs: s.hrs?.[i] ?? null }));
}
export const hasVolume = (p: Point) => !!(p.oil || p.gas || p.water);
/** Drop leading months before the first reported volume (history starts at the oldest Petrinex month for every well). */
export function fromFirst(pts: Point[]): Point[] { const i = pts.findIndex(hasVolume); return i < 0 ? [] : pts.slice(i); }
export function waterCut(p: Point): number | null { const o = p.oil || 0, w = p.water || 0; return o + w ? (w / (o + w)) * 100 : null; }
export function gor(p: Point): number | null { return p.oil ? ((p.gas || 0) * 1000) / p.oil : null; }
export function dailyRate(v: number | null, m: string): number | null { return v == null ? null : v / daysIn(m); }
export function uptime(p: Point): number | null { return p.hrs == null ? null : Math.min(100, (p.hrs / (daysIn(p.m) * 24)) * 100); }
/** % change of the last 3 months' average vs the 3 before; null if not enough data. */
export function trend(pts: Point[], k: Kind): number | null {
  if (pts.length < 6) return null;
  const avg = (a: Point[]) => a.reduce((s, p) => s + (p[k] || 0), 0) / a.length;
  const a = avg(pts.slice(-3)), b = avg(pts.slice(-6, -3));
  return b ? ((a - b) / b) * 100 : null;
}
export function cumulative(pts: Point[], k: Kind): number[] { let s = 0; return pts.map((p) => (s += p[k] || 0)); }
/** Runs of ≥ `min` months with no volumes, between the first and last reported month. */
export function gaps(pts: Point[], min = 1): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = []; let start = -1;
  const first = pts.findIndex(hasVolume); let last = -1; pts.forEach((p, i) => { if (hasVolume(p)) last = i; });
  for (let i = Math.max(first, 0); i <= last; i++) {
    const none = !hasVolume(pts[i]);
    if (none && start < 0) start = i;
    if (!none && start >= 0) { if (i - start >= min) out.push({ from: start, to: i - 1 }); start = -1; }
  }
  return out;
}
export const legLabel = (uwi: string) => `/${uwi.split("/").pop()}`;
export type TimelineEvent = { date: string; title: string; sub: string; color: string; gap?: boolean; month?: boolean };
/** The well's story from licence, spud, drilling, frac, status, battery tie-in, shut-in gaps, re-entries and latest volumes. */
export function timeline(aer: WellAer): TimelineEvent[] {
  const ev: TimelineEvent[] = []; const w = aer.well || {}, l = aer.lic || {};
  const add = (date: string | undefined, title: string, sub: string, color: string, extra: Partial<TimelineEvent> = {}) => { if (date) ev.push({ date: date.slice(0, 10), title, sub, color, ...extra }); };
  add(l.issued, "Licence issued", titleCase(l.licensee).replace(/ (Inc|Ltd|Corp)\.$/, ""), "#a78bfa");
  const spud = aer.spud?.date || w.spud;
  add(spud, "Spud", aer.spud?.contractor ? `${titleCase(aer.spud.contractor).replace(/ (Inc|Ltd)\.$/, "")}${aer.spud.rig ? ` · rig ${aer.spud.rig}` : ""}` : "", "#f5b942");
  const legs = aer.legs || [];
  const firstFin = legs.map((g) => g.fin).filter(Boolean).sort()[0] || w.finished;
  add(firstFin, "Drilling finished", w.td ? `TD ${num(w.td)} m${w.tvd ? ` · TVD ${num(w.tvd)} m` : ""}` : "", "#5cb3ff");
  // a leg finished more than 6 months after the first one = re-entry / later leg
  for (const g of legs) if (g.fin && firstFin && Date.parse(g.fin) - Date.parse(firstFin) > 180 * 864e5) add(g.fin, "Re-entry drilled", `new leg ${legLabel(g.uwi)}${g.td ? ` · TD ${num(g.td)} m` : ""}`, "#5cb3ff");
  for (const f of aer.frac || []) add(f.s, "Frac", [f.stages ? `${f.stages} stages` : "", f.waterM3 ? `${num(f.waterM3)} m³ water` : ""].filter(Boolean).join(" · "), "#ff7a59");
  add(w.statusDate, statusText(w).replace(/^./, (c) => c.toUpperCase()), "status set by operator", "#1ce7be");
  if (w.facStart) add(w.facStart, "Tied in to facility", titleCase(w.fac).slice(0, 40), "#2dd4bf");
  const pts = points(aer);
  for (const g of gaps(pts, 3)) add(`${pts[g.from].m}-01`, "No volumes reported", `${monthLabel(pts[g.from].m)} → ${monthLabel(pts[g.to].m)} · ${g.to - g.from + 1} months`, COLORS.bad, { gap: true, month: true });
  const lastIdx = pts.map(hasVolume).lastIndexOf(true);
  if (lastIdx >= 0) add(`${pts[lastIdx].m}-28`, "Latest volumes", `${monthLabel(pts[lastIdx].m)}${pts[lastIdx].oil ? ` · ${num(pts[lastIdx].oil)} m³ oil` : pts[lastIdx].gas ? ` · ${num(pts[lastIdx].gas, 1)} e³m³ gas` : ""}`, "#a78bfa", { month: true });
  // keep one event per (date,title); order by date
  const seen = new Set<string>();
  return ev.filter((e) => { const k = `${e.date}|${e.title}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.date.localeCompare(b.date));
}
