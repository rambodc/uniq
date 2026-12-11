/** Small SVG visuals for the Overview. Every one draws only the values it is given and renders nothing (or a short note) when
 *  there are too few. No prices anywhere. */
import { useLayoutEffect, useRef, useState } from "react";
import { INTERMEDIATE_COLOR, SURFACE_COLOR, legColor, type Leg, type OverviewModel, type Report } from "./model";

export const fmt = (n: number | null | undefined, d = 0) => (n == null || !Number.isFinite(n) ? "—" : n.toLocaleString("en-CA", { maximumFractionDigits: d, minimumFractionDigits: 0 }));
/** Compact axis tick: "Mar 19 '22" (the year is kept, just tighter). */
export const axisDay = (iso: string) => { const d = new Date(`${iso}T12:00:00`); return Number.isNaN(d.getTime()) ? "" : `${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })} '${String(d.getFullYear()).slice(2)}`; };
export const shortDay = (iso: string | null | undefined) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const dayMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
let uid = 0; const nextId = (p: string) => `${p}${++uid}`;

export function colorOfReport(r: Report, legs: Leg[]) {
  if (/surf/i.test(r.section)) return SURFACE_COLOR;
  if (/inter/i.test(r.section)) return INTERMEDIATE_COLOR;
  return legs[r.leg]?.color || legColor(r.leg);
}

/** Spud → release strip: one bar per day (up to 31 days, else one per report), coloured by hole section or leg, height by depth. */
export function CalendarStrip({ model }: { model: OverviewModel }) {
  const reps = model.reports.filter((r) => r.day);
  const first = model.spudDay || reps[0]?.day; const last = model.releaseDay || reps[reps.length - 1]?.day;
  if (!first || !last || !reps.length) return null;
  const span = Math.round((dayMs(last) - dayMs(first)) / 864e5) + 1;
  const maxMd = Math.max(1, ...reps.map((r) => r.md || 0));
  type Bar = { label: string; color: string; h: number; on: boolean };
  let bars: Bar[];
  if (span > 0 && span <= 31) {
    bars = Array.from({ length: span }, (_, i) => {
      const iso = new Date(dayMs(first) + i * 864e5).toISOString().slice(0, 10);
      const day = reps.filter((r) => r.day === iso); const r = day[day.length - 1];
      return { label: String(Number(iso.slice(8))), color: r ? colorOfReport(r, model.legs) : "var(--wo-empty)", h: r ? 0.3 + ((r.md || 0) / maxMd) * 0.7 : 0.15, on: !!r };
    });
  } else bars = reps.slice(-31).map((r) => ({ label: "", color: colorOfReport(r, model.legs), h: 0.3 + ((r.md || 0) / maxMd) * 0.7, on: true }));
  const w = 12, gap = 3, H = 30;
  return <svg className="wo-cal" viewBox={`0 0 ${bars.length * (w + gap)} ${H + 12}`} role="img" aria-label={`${span} days, ${reps.length} reports`}>
    {bars.map((b, i) => <g key={i}><rect x={i * (w + gap)} y={H - b.h * H} width={w} height={b.h * H} rx={3} fill={b.color} opacity={b.on ? 0.95 : 0.5} />{b.label && <text x={i * (w + gap) + w / 2} y={H + 10} textAnchor="middle">{b.label}</text>}</g>)}
  </svg>;
}

/** Small wellbore graphic: vertical, build, and one lateral per leg (up to six) in each leg's colour. */
export function DepthGauge({ legs }: { legs: Leg[] }) {
  const id = nextId("dg"); const shown = legs.slice(0, 6);
  return <svg className="wo-gauge" viewBox="0 0 96 78" aria-hidden="true">
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={SURFACE_COLOR} /><stop offset="1" stopColor={INTERMEDIATE_COLOR} /></linearGradient></defs>
    <rect x="2" y="6" width="92" height="2" rx="1" className="wo-ground" /><path d="M14 2 l4 4 h-8z" fill={SURFACE_COLOR} />
    <path d="M14 8 V34 Q14 56 34 58" fill="none" stroke={`url(#${id})`} strokeWidth="5" strokeLinecap="round" />
    {shown.map((l, i) => { const y = 58 - i * 6; const x0 = i === 0 ? 34 : 40 + i * 4; const x1 = 92 - i * 7;
      return <g key={l.index}><path d={i === 0 ? `M34 58 H${x1}` : `M${x0 - 6} 58 Q${x0} ${y} ${x0 + 6} ${y} H${x1}`} fill="none" stroke={l.color} strokeWidth={i === 0 ? 5 : 3} strokeLinecap="round" /><circle cx={x1} cy={i === 0 ? 58 : y} r={i === 0 ? 4 : 3} fill={l.color} /></g>; })}
    <text x="2" y="76">0</text><text x="94" y="76" textAnchor="end">TD</text>
  </svg>;
}

/** Decorative rock layers with the target zone highlighted (the layers are not data; only the target name is). */
export function Strata() {
  const id = nextId("st"); const cols = ["#7c5a3a", "#a8794b", "#6b7f3a", "#4d6b7a", "T", "#3a3f5c"]; const hs = [12, 12, 13, 13, 14, 16]; let y = 0;
  return <svg className="wo-strata" viewBox="0 0 96 80" aria-hidden="true"><defs><linearGradient id={id} x1="0" x2="1"><stop offset="0" stopColor="#1ce7be" /><stop offset="1" stopColor="#5cb3ff" /></linearGradient></defs>
    {cols.map((c, i) => { const h = hs[i]; const d = `M0 ${y} Q24 ${y - 3} 48 ${y} T96 ${y} V${y + h} Q72 ${y + h + 3} 48 ${y + h} T0 ${y + h} Z`; const top = y; y += h;
      return c === "T" ? <g key={i}><path d={d} fill={`url(#${id})`} /><text x="48" y={top + 10} textAnchor="middle" className="wo-target">TARGET</text></g> : <path key={i} d={d} fill={c} opacity={0.9} />; })}
    <path d="M70 0 V44 Q70 54 80 55 H96" stroke="#fff" strokeWidth="2" fill="none" opacity={0.85} />
  </svg>;
}

export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const id = nextId("sp"); const W = 220, H = 34;
  const mn = Math.min(...values), mx = Math.max(...values);
  const X = (i: number) => 3 + (i / Math.max(1, values.length - 1)) * (W - 6); const Y = (v: number) => H - 4 - ((v - mn) / (mx - mn || 1)) * (H - 8);
  const d = values.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(" ");
  return <svg className="wo-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
    <path d={`${d} L${X(values.length - 1)} ${H} L3 ${H}Z`} fill={`url(#${id})`} /><path d={d} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /><circle cx={X(values.length - 1)} cy={Y(values[values.length - 1])} r="3" fill={color} /></svg>;
}

export function Ring({ value, total, color, label }: { value: number; total: number; color: string; label: string }) {
  const r = 26, C = 2 * Math.PI * r, f = total ? value / total : 0;
  return <svg className="wo-ring" viewBox="0 0 68 68" aria-hidden="true"><circle cx="34" cy="34" r={r} className="wo-ring-bg" strokeWidth="8" fill="none" /><circle cx="34" cy="34" r={r} stroke={color} strokeWidth="8" fill="none" strokeLinecap="round" strokeDasharray={`${C * f} ${C}`} transform="rotate(-90 34 34)" /><text x="34" y="39" textAnchor="middle">{label}</text></svg>;
}
export function Donut({ parts }: { parts: [number, string][] }) {
  const r = 26, C = 2 * Math.PI * r, tot = parts.reduce((a, p) => a + p[0], 0); let off = 0;
  return <svg className="wo-ring" viewBox="0 0 68 68" aria-hidden="true"><circle cx="34" cy="34" r={r} className="wo-ring-bg" strokeWidth="8" fill="none" />
    {tot > 0 && parts.map(([v, c], i) => { if (!v) return null; const el = <circle key={i} cx="34" cy="34" r={r} stroke={c} strokeWidth="8" fill="none" strokeDasharray={`${Math.max(0, (v / tot) * C - 2)} ${C}`} strokeDashoffset={-off} transform="rotate(-90 34 34)" />; off += (v / tot) * C; return el; })}
    <text x="34" y="39" textAnchor="middle">{tot}</text></svg>;
}

/** Measured depth per report, one series per leg (leg 1 includes the vertical and build sections). */
/** Days vs Depth, the standard drilling curve: days since spud across the top, measured depth down the side (0 at the top, deeper lower),
 *  one point per daily report, casing shoes as dashed lines. Only depths from the reports are drawn; no plan or offset line is invented. */
export function DaysDepthChart({ model }: { model: OverviewModel }) {
  const box = useRef<HTMLDivElement>(null); const [w, setW] = useState(0);
  useLayoutEffect(() => { const el = box.current; if (!el) return; const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth))); ro.observe(el); setW(Math.round(el.clientWidth)); return () => ro.disconnect(); }, []);
  // Depth on a day = the deepest measured depth the well has reached up to that day (per leg), never less than before: a later
  // report that shows a shallower number (bit depth while tripping, a typo) holds the previous maximum. Real report depths only.
  const runMax = (list: Report[]) => { let hi = -Infinity; return list.filter((r) => r.day && r.md != null).sort((a, b) => (a.n ?? 0) - (b.n ?? 0) || String(a.day).localeCompare(String(b.day))).map((r) => { hi = Math.max(hi, r.md as number); return { ...r, md: hi }; }); };
  const legPts = model.legs.map((leg) => ({ leg, own: runMax(leg.reports) }));
  const reps = legPts.flatMap((x) => x.own).sort((a, b) => String(a.day).localeCompare(String(b.day)));
  const first = reps.length ? (reps[0].day as string) : null;
  const spud = model.spudDay && first && model.spudDay <= first ? model.spudDay : first;
  const dayNo = (iso: string) => Math.round((dayMs(iso) - dayMs(spud as string)) / 864e5);
  const enough = reps.length >= 2 && new Set(reps.map((r) => r.day)).size >= 2;
  if (!enough) return <p className="wx-note">No depth-by-day data in the daily reports for this well yet, so there is no curve to draw.</p>;
  const W = Math.max(280, w || 640), narrow = W < 520, H = narrow ? 340 : Math.min(440, Math.max(340, Math.round(W * 0.42)));
  const p = { l: narrow ? 46 : 58, r: narrow ? 16 : 24, t: 34, b: 14 };
  const lastDay = Math.max(...reps.map((r) => dayNo(r.day as string)), 1);
  const maxMd = Math.max(...reps.map((r) => r.md as number)) * 1.06;
  const X = (d: number) => p.l + (d / lastDay) * (W - p.l - p.r), Y = (m: number) => p.t + (m / maxMd) * (H - p.t - p.b);
  const mStep = [100, 250, 500, 1000, 2000, 5000].find((s) => maxMd / s <= (narrow ? 6 : 8)) || 5000;
  const mTicks: number[] = []; for (let m = 0; m <= maxMd; m += mStep) mTicks.push(m);
  const dStep = [1, 2, 5, 10, 20, 50].find((s) => lastDay / s <= (narrow ? 7 : 14)) || 50;
  const dTicks: number[] = []; for (let d = 0; d <= lastDay; d += dStep) dTicks.push(d);
  const shoes = model.casing.filter((c) => c.setAt > 0 && c.setAt <= maxMd);
  const end = reps.reduce((a, r) => ((r.md as number) >= (a.md as number) ? r : a), reps[0]);
  return <div ref={box} className="wo-dd">
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Days since spud against measured depth, ${reps.length} daily reports, deepest ${fmt(Math.max(...reps.map((r) => r.md as number)))} m`}>
      {mTicks.map((m) => <g key={`m${m}`}><line x1={p.l} x2={W - p.r} y1={Y(m)} y2={Y(m)} className="wo-gridline" /><text x={p.l - 8} y={Y(m) + 4} textAnchor="end">{fmt(m)}</text></g>)}
      {dTicks.map((d) => <g key={`d${d}`}><line x1={X(d)} x2={X(d)} y1={p.t} y2={H - p.b} className="wo-gridline" /><text x={X(d)} y={p.t - 10} textAnchor="middle">{d}</text></g>)}
      <text x={p.l} y={11} className="wo-ax">Days since spud →</text><text x={W - p.r} y={11} textAnchor="end" className="wo-ax">Measured depth (m) ↓</text>
      {shoes.map((c, i) => <g key={`c${i}`}><line x1={p.l} x2={W - p.r} y1={Y(c.setAt)} y2={Y(c.setAt)} stroke="#a78bfa" strokeWidth="1.2" strokeDasharray="5 4" opacity=".85" />
        {!narrow && <text x={W - p.r - 4} y={Y(c.setAt) - 4} textAnchor="end" style={{ fill: "#a78bfa" }}>{c.od ? `${fmt(c.od, 1)} mm ` : ""}casing @ {fmt(c.setAt)} m</text>}</g>)}
      {legPts.map(({ leg, own }) => {
        if (!own.length) return null;
        const pts = own.map((r) => `${X(dayNo(r.day as string))} ${Y(r.md as number)}`);
        return <g key={leg.index}>
          {leg.index === 0 && <path d={`M${X(0)} ${Y(0)} L${pts[0]}`} fill="none" stroke={leg.color} strokeWidth="2" strokeDasharray="3 4" />}
          <path d={`M${pts.join(" L")}`} fill="none" stroke={leg.color} strokeWidth="3" strokeLinejoin="round" />
          {own.map((r) => <circle key={r.id} cx={X(dayNo(r.day as string))} cy={Y(r.md as number)} r="4" className="wo-dot" stroke={colorOfReport(r, model.legs)} strokeWidth="2.5"><title>{`Day ${dayNo(r.day as string)} · ${axisDay(r.day as string)} · deepest so far ${fmt(r.md as number)} m MD`}</title></circle>)}
        </g>;
      })}
      <circle cx={X(0)} cy={Y(0)} r="4" fill="#f5b942" stroke="none"><title>Spud</title></circle>
      <text x={X(dayNo(end.day as string))} y={Y(end.md as number) + 20} textAnchor="end" className="wo-ax" style={{ fill: "var(--portal-text)" }}>{fmt(end.md as number)} m · day {dayNo(end.day as string)}</text>
    </svg>
  </div>;
}
